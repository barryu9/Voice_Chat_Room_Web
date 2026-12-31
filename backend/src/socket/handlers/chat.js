const { randomUUID } = require('node:crypto');
const { containsBlockedWord } = require('../../utils/blockedWords');
const { isUserMuted } = require('../../services/muteService');
const { onMemberAction } = require('../memberAction');
const { EVENTS } = require('../events');

const TTL_MS = 30 * 60 * 1000;
const LIMIT = 50;

function pruneMessages(room, now) {
  while (room.messages.length && room.messages[0].expiresAt <= now) room.messages.shift();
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
  onMemberAction(socket, EVENTS.CLIENT.CHAT_HISTORY, ({ room }) => {
    const now = Date.now();
    pruneMessages(room, now);
    return { messages: room.messages, now };
  });
  onMemberAction(socket, EVENTS.CLIENT.CHAT_SEND, ({ room, conn, data }) => {
    const now = Date.now();
    if (isUserMuted(room.roomId, conn.userId)) return { error: '禁言期间无法发送消息' };
    if (typeof data.text !== 'string' || data.text.length > 600) return { error: '消息最多 300 字' };
    const text = data.text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
    if (!text || [...text].length > 300 || !text.replace(/[\s\u200b-\u200f\ufeff]/g, '')) return { error: '消息需为 1 至 300 字' };
    if (containsBlockedWord(text)) return { error: '消息包含违规词汇' };
    if (now - (conn.lastChatAt ?? 0) < 800) return { error: '发送太快，请稍后再试' };
    conn.lastChatAt = now;
    const message = { id: randomUUID(), userId: conn.userId, nickname: conn.nickname, text,
      sentAt: now, expiresAt: now + TTL_MS };
    pruneMessages(room, now);
    room.messages.push(message);
    if (room.messages.length > LIMIT) room.messages.shift();
    scheduleExpiry(room);
    publish(room, { message });
    return { id: message.id };
  });
  onMemberAction(socket, EVENTS.CLIENT.CHAT_REMOVE, ({ room, conn, manager, data }) => {
    const index = room.messages.findIndex(m => m.id === data.id && (manager || m.userId === conn.userId));
    if (index < 0) return { error: '消息已失效或无权移除' };
    room.messages.splice(index, 1);
    scheduleExpiry(room);
    publish(room, { removed: data.id });
    return { id: data.id };
  });
}

module.exports = { handleChat, pruneMessages };
