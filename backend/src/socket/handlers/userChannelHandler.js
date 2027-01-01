const { onRequest } = require('../request');
const { openNewRoom, createUserChannel, getUserChannelCount, updateUserChannel, deleteUserChannel, getAllChannels, serializeChannels } = require('../../services/channelService');
const { removeRoom, getRoom } = require('../../mediasoup/roomManager');
const { getConnection, emitToGuests } = require('./connection');
const { containsBlockedWord } = require('../../utils/blockedWords');
const { getUserChannelConfig } = require('../../services/configService');
const creatingDevices = new Set();
const { leaveCurrentRoom } = require('./roomHandler');

function handleUserChannelEvents(socket, io) {

  onRequest(socket, 'user:channel-create', async (data) => {
    const conn = getConnection(socket.id);
    if (!conn) return;

    if (creatingDevices.has(conn.deviceId)) {
      socket.emit('user:channel-error', { event: 'user:channel-create', message: '频道正在创建，请勿重复提交' });
      return;
    }
    creatingDevices.add(conn.deviceId);
    try {
      return await createForUser(conn, data);
    } finally {
      creatingDevices.delete(conn.deviceId);
    }
  });

  async function createForUser(conn, data) {
    const { maxNameLen, maxPerDevice, maxUsers, allowedBitrates, enabled } = await getUserChannelConfig();
    if (!enabled) {
      socket.emit('user:channel-error', { message: '临时频道功能已被管理员关闭' });
      return;
    }

    const count = await getUserChannelCount(conn.deviceId, conn.legacyDeviceId);
    if (count >= maxPerDevice) {
      socket.emit('user:channel-error', { message: `最多只能创建 ${maxPerDevice} 个频道` });
      return;
    }

    if (typeof data.name !== 'string' || data.name.trim().length === 0 || data.name.trim().length > maxNameLen) {
      socket.emit('user:channel-error', { message: `频道名需为 1-${maxNameLen} 个字符` });
      return;
    }

    if (containsBlockedWord(data.name.trim())) {
      socket.emit('user:channel-error', { message: '频道名包含违规词汇' });
      return;
    }

    const bitrates = String(allowedBitrates).split(',').map(Number);
    if (data.audioBitrate && !bitrates.includes(data.audioBitrate)) {
      data.audioBitrate = bitrates[0] || 48;
    }

    try {
      if (getConnection(socket.id) !== conn || !socket.connected) return;
      const ch = await createUserChannel({
        name: data.name.trim(),
        gameKind: data.gameKind,
        maxUsers: Math.max(2, Math.min(Math.floor(Number(data.maxUsers) || 10), maxUsers)),
        audioBitrate: data.audioBitrate || bitrates[0] || 48,
        password: data.password || '',
        voiceChangerEnabled: data.voiceChangerEnabled !== false,
        creatorUserId: conn.userId,
        creatorNickname: conn.nickname,
        creatorDeviceId: conn.deviceId,
      });

      const room = await openNewRoom(ch, io);

      if (!socket.connected || getConnection(socket.id) !== conn) {
        await require('./roomHandler').startAutoDelete(ch.roomId, io);
        return;
      }
      // Auto-join creator
      if (conn.currentRoom) leaveCurrentRoom(socket, io);
      conn.currentRoom = ch.roomId;
      room.addUser(socket.id, { userId: conn.userId, nickname: conn.nickname, deviceId: conn.deviceId });
      socket.join(ch.roomId);
      if (room.table) await room.table.join(conn, null, () => true);
      const { refreshActivity } = require('../../services/channelService');
      refreshActivity(ch.roomId).catch(() => {});

      require('./connection').broadcastOnlineUsers(io);
      const { EVENTS } = require('../events');
      const { broadcastAllRoomOnlineCounts } = require('../../mediasoup/roomManager');
      broadcastAllRoomOnlineCounts(io);

      // Notify frontend to navigate into room
      socket.emit(EVENTS.SERVER.ROOM_USERS, { roomId: ch.roomId, users: [], count: 0 });

      const allCh = await getAllChannels();
      emitToGuests(io, 'room:list', { rooms: serializeChannels(allCh) });
      socket.emit('user:channel-created', { roomId: ch.roomId });
      return true;
    } catch (e) {
      socket.emit('user:channel-error', { message: '创建失败' });
    }
  }

  onRequest(socket, 'user:channel-update', async (data) => {
    const conn = getConnection(socket.id);
    if (!conn) return;

    if (typeof data.roomId !== 'string') throw new Error('频道 ID 无效');
    const { maxNameLen, maxUsers, allowedBitrates, enabled } = await getUserChannelConfig();
    if (!enabled) {
      socket.emit('user:channel-error', { message: '临时频道功能已被管理员关闭' });
      return;
    }

    const { isAdmin } = require('../../services/adminService');
    const isOwner = isAdmin(socket.id) || await require('../../models/Channel').exists({
      type: 'user', roomId: data.roomId, creatorUserId: conn.userId,
    });
    if (!isOwner) { socket.emit('user:channel-error', { message: '无权限修改' }); return; }

    if (data.name !== undefined && (typeof data.name !== 'string' || data.name.trim().length === 0 || data.name.trim().length > maxNameLen)) {
      socket.emit('user:channel-error', { message: `频道名需为 1-${maxNameLen} 个字符` });
      return;
    }
    if (data.name && containsBlockedWord(data.name.trim())) {
      socket.emit('user:channel-error', { message: '频道名包含违规词汇' });
      return;
    }

    if (data.maxUsers !== undefined) {
      const requestedMaxUsers = Number(data.maxUsers);
      if (!Number.isInteger(requestedMaxUsers) || requestedMaxUsers < 2 || requestedMaxUsers > maxUsers) {
        socket.emit('user:channel-error', { message: `人数上限需为 2-${maxUsers}` });
        return;
      }
    }

    const bitrates = String(allowedBitrates).split(',').map(Number);
    if (data.audioBitrate !== undefined && !bitrates.includes(Number(data.audioBitrate))) {
      socket.emit('user:channel-error', { message: '不支持该音质设置' });
      return;
    }

    const userId = isAdmin(socket.id) ? null : conn.userId;
    const updates = {
      name: data.name?.trim(),
      maxUsers: data.maxUsers === undefined ? undefined : Number(data.maxUsers),
      audioBitrate: data.audioBitrate === undefined ? undefined : Number(data.audioBitrate),
      password: data.password,
      voiceChangerEnabled: data.voiceChangerEnabled,
    };
    const ch = await updateUserChannel(data.roomId, userId, updates);
    if (!ch) {
      socket.emit('user:channel-error', { message: '无法修改' });
      return;
    }

    const room = getRoom(data.roomId);
    if (room) {
      if (data.password !== undefined) room.invites.clear();
      if (ch.name) room.name = ch.name;
      if (ch.maxUsers) room.maxUsers = ch.maxUsers;
      if (ch.audioBitrate) room.audioBitrate = ch.audioBitrate;
      room.setChannelEffects(ch.voiceChangerEnabled);
      if (room.hasPassword !== !!ch.password) {
        room.hasPassword = !!ch.password;
        require('./connection').broadcastOnlineUsers(io);
      }
    }

    const allCh = await getAllChannels();
    emitToGuests(io, 'room:list', { rooms: serializeChannels(allCh) });
    socket.emit('user:channel-updated', { roomId: data.roomId });
    return true;
  });

  onRequest(socket, 'user:channel-delete', async (data) => {
    const conn = getConnection(socket.id);
    if (!conn) return;

    const { isAdmin } = require('../../services/adminService');
    const { getAllChannels: getChs } = require('../../services/channelService');
    const channels = await getChs();
    const ch = channels.find(c => {
      if (c.roomId !== data.roomId || c.type !== 'user') return false;
      if (isAdmin(socket.id)) return true;
      return c.creatorUserId === conn.userId;
    });
    if (!ch) {
      socket.emit('user:channel-error', { message: '无权限删除' });
      return;
    }

    if (!await deleteUserChannel(data.roomId)) throw new Error('频道不存在');
    const room = getRoom(data.roomId);
    if (room) {
      const usersToKick = [...room.users.entries()];
      for (const [sid] of usersToKick) {
        const targetSocket = io.sockets.sockets.get(sid);
        if (targetSocket) {
          leaveCurrentRoom(targetSocket, io);
          const msg = isAdmin(socket.id) ? '频道已被管理员删除' : '频道已被创建者删除';
          targetSocket.emit('room:closed', { roomId: data.roomId, message: msg });
        }
      }
    }

    removeRoom(data.roomId);
    if (room) await room.close({ discardGame: true });

    const allCh = await getAllChannels();
    emitToGuests(io, 'room:list', { rooms: serializeChannels(allCh) });
    socket.emit('user:channel-deleted', { roomId: data.roomId });
    return true;
  });

}

module.exports = { handleUserChannelEvents };
