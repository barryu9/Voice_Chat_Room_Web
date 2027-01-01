const { getRooms, getRoom } = require('../../mediasoup/roomManager');
const { isAdmin, isUserIdAdmin } = require('../../services/adminService');
const { normalized, chatCheck, muteChat, recordLimit } = require('../../services/abuseService');
const { clientAddress } = require('../../config/requestPolicy');
const { TRUSTED_PROXY_IP } = require('../../config/env');
const { onRequest } = require('../request');
const { randomUUID } = require('node:crypto');
const { containsBlockedWord } = require('../../utils/blockedWords');
const { isUserMuted } = require('../../services/muteService');
const { onMemberAction } = require('../memberAction');
const { EVENTS } = require('../events');

const TTL_MS = 30 * 60 * 1000;
const LIMIT = 50;

const policy = { chatEnabled: true, chatLinks: true, chatInterval: 2 };
const policyKeys = { 'config:chat_enabled': 'chatEnabled', 'config:chat_links': 'chatLinks', 'config:chat_interval': 'chatInterval' };
const chatPolicy = () => ({ ...policy });
async function loadChatPolicy() {
  const config = await require('../../services/configService').getAllConfig();
  for (const key of Object.keys(policyKeys)) updateChatPolicy(key, config[key]);
}
function updateChatPolicy(key, value) {
  if (!Object.hasOwn(policyKeys, key)) return;
  policy[policyKeys[key]] = value;
  if (!policy.chatEnabled) for (const room of getRooms().values()) room.clearChat();
}

function forget(room, index) {
  const [m] = room.messages.splice(index, 1);
  room.reports.delete(m.id);
  room.messageDevices.delete(m.id);
}
function pruneMessages(room, now) {
  while (room.messages.length && room.messages[0].expiresAt <= now) forget(room, 0);
}

function scheduleExpiry(room) {
  clearTimeout(room.messageTimer);
  if (!room.messages.length) return;
  room.messageTimer = setTimeout(() => {
    pruneMessages(room, Date.now());
    scheduleExpiry(room);
  }, Math.max(1, room.messages[0].expiresAt - Date.now()));
  room.messageTimer.unref();
}

function publish(room, update) {
  // Send only to actual members. A user-chosen channel ID must never
  // accidentally match an unrelated Socket.IO socket's private room.
  for (const sid of room.users.keys()) {
    room.io.sockets.sockets.get(sid)?.emit(EVENTS.SERVER.CHAT_UPDATE, { roomId: room.roomId, ...update });
  }
}

function handleChat(socket) {
  const ip = clientAddress(socket, TRUSTED_PROXY_IP);
  const closed = { error: '管理员已关闭文字聊天' };
  onMemberAction(socket, EVENTS.CLIENT.CHAT_HISTORY, ({ room }) => {
    if (!policy.chatEnabled) return closed;
    const now = Date.now();
    pruneMessages(room, now);
    return { messages: room.messages, now };
  });
  onMemberAction(socket, EVENTS.CLIENT.CHAT_SEND, ({ room, conn, data }) => {
    if (room.table) return { error: '桌游房间暂不开放公共文字聊天' };
    if (!policy.chatEnabled) return closed;
    const now = Date.now();
    if (isUserMuted(room.roomId, conn.userId)) return { error: '禁言期间无法发送消息' };
    if (typeof data.text !== 'string' || data.text.length > 600) return { error: '消息最多 300 字' };
    const text = data.text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
    if (!text || [...text].length > 300 || !text.replace(/[\s\u200b-\u200f\ufeff]/g, '')) return { error: '消息需为 1 至 300 字' };
    const content = normalized(text);
    if (!content || text.split('\n').length > 4) return { error: '请减少空白和换行' };
    if (containsBlockedWord(text) || containsBlockedWord(content)) return { error: '消息包含违规词汇' };
    const links = content.match(/https?:\/\/(?:www\.)?|www\./g)?.length ?? 0;
    if (!policy.chatLinks && links) return { error: '管理员已关闭聊天链接' };
    if (links > 2) return { error: '每条消息最多 2 个链接' };
    const error = chatCheck(conn.deviceId, ip, content, policy.chatInterval, now);
    if (error) {
      recordLimit('chat', ip, conn);
      return { error };
    }
    const message = { id: randomUUID(), userId: conn.userId, nickname: conn.nickname, text,
      sentAt: now, expiresAt: now + TTL_MS };
    pruneMessages(room, now);
    room.messageDevices.set(message.id, conn.deviceId);
    room.messages.push(message);
    if (room.messages.length > LIMIT) forget(room, 0);
    scheduleExpiry(room);
    publish(room, { message });
    return { id: message.id };
  });
  onMemberAction(socket, EVENTS.CLIENT.CHAT_REMOVE, ({ room, conn, manager, data }) => {
    if (!policy.chatEnabled) return closed;
    const index = room.messages.findIndex(m => m.id === data.id && (manager || m.userId === conn.userId));
    if (index < 0) return { error: '消息已失效或无权移除' };
    forget(room, index);
    scheduleExpiry(room);
    publish(room, { removed: data.id });
    return { id: data.id };
  });

  onMemberAction(socket, 'chat:report', ({ room, conn, data }) => {
    if (!policy.chatEnabled) return closed;
    pruneMessages(room, Date.now());
    const item = room.messages.find(m => m.id === data.id);
    if (!item || item.userId === conn.userId) return { error: '消息已失效或不可举报' };
    const report = room.reports.get(item.id) ?? { devices: new Set(), count: 0 };
    if (report.devices.has(conn.deviceId)) return { error: '已经举报过这条消息' };
    if (report.devices.size >= 100) return { error: '此消息的举报已达上限' };
    report.devices.add(conn.deviceId);
    report.count++;
    room.reports.set(item.id, report);
    if (report.count === 1) {
      for (const peer of socket.nsp.sockets.values()) {
        if (isAdmin(peer.id)) peer.emit('admin:report-created');
      }
    }
    return { id: item.id };
  });

  onRequest(socket, 'admin:reports', (_, ack) => {
    if (typeof ack !== 'function') return;
    if (!isAdmin(socket.id)) return ack({ error: '需要管理员权限' });
    const reports = [];
    for (const room of getRooms().values()) {
      pruneMessages(room, Date.now());
      for (const message of room.messages) {
        const count = room.reports.get(message.id)?.count;
        if (count) reports.push({ ...message, count, roomId: room.roomId, roomName: room.name });
      }
    }
    ack({ success: true, reports: reports.sort((a, b) => b.sentAt - a.sentAt).slice(0, 50) });
  });

  onRequest(socket, 'admin:report-resolve', ({ roomId, id, action }, ack) => {
    if (typeof ack !== 'function') return;
    if (!isAdmin(socket.id)) return ack({ error: '需要管理员权限' });
    const room = getRoom(roomId);
    if (room) pruneMessages(room, Date.now());
    const index = room?.messages.findIndex(item => item.id === id);
    if (!room?.reports.get(id)?.count || index < 0 || !['dismiss', 'remove', 'silence'].includes(action)) {
      return ack({ error: '举报已处理或消息已过期' });
    }
    if (action === 'silence') {
      const author = room.messages[index].userId;
      if (isUserIdAdmin(author) || author === require('./connection').getConnection(socket.id).userId) {
        return ack({ error: '不能限制此账号' });
      }
      muteChat(room.messageDevices.get(id));
    }
    if (action === 'dismiss') {
      // Keep the deduplication set only until the original message expires.
      room.reports.get(id).count = 0;
    } else {
      forget(room, index);
      publish(room, { removed: id });
      scheduleExpiry(room);
    }
    ack({ success: true });
    return true;
  });
}

module.exports = { handleChat, pruneMessages, loadChatPolicy, updateChatPolicy, chatPolicy };
