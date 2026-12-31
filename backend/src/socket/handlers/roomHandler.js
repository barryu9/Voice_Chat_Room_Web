const { onRequest } = require('../request');
const { getRoom, broadcastAllRoomOnlineCounts, removeRoom } = require('../../mediasoup/roomManager');
const { getConnection, broadcastOnlineUsers } = require('./connection');
const { EVENTS } = require('../events');

async function startAutoDelete(roomId, io) {
  const room = getRoom(roomId);
  if (!room || room.deleting || room.users.size) return;
  const { getConfig, getDurationMs } = require('../../services/configService');
  const delayMs = getDurationMs(await getConfig('config:user_channel_auto_delete'));
  if (getRoom(room.roomId) !== room || room.users.size || room.deleting) return;
  clearAutoDelete(room.roomId);
  room.autoDeleteTimer = setTimeout(async () => {
    const id = room.roomId;
    if (getRoom(id) !== room || room.users.size || room.deleting) return;
    room.deleting = true;
    try {
      const { deleteUserChannel, getAllChannels, serializeChannels } = require('../../services/channelService');
      if (!await deleteUserChannel(id) || getRoom(id) !== room) return;
      removeRoom(id);
      await room.close();
      io.emit('room:list', { rooms: serializeChannels(await getAllChannels()) });
    } catch (error) {
      console.error('[AutoDelete]', error.message);
    } finally {
      if (getRoom(id) === room) room.deleting = false;
    }
  }, delayMs);
  room.autoDeleteTimer.unref();
}

function clearAutoDelete(roomId) {
  const room = getRoom(roomId);
  if (room) {
    clearTimeout(room.autoDeleteTimer);
    room.autoDeleteTimer = null;
  }
}

function handleRoomEvents(socket, io) {

  let joinVersion = 0;
  onRequest(socket, EVENTS.CLIENT.ROOM_LIST, async (_, cb) => {
    const { getAllChannels, serializeChannels } = require('../../services/channelService');
    const rooms = serializeChannels(await getAllChannels());
    socket.emit(EVENTS.SERVER.ROOM_LIST, { rooms });
    if (typeof cb === 'function') cb(rooms);
  });

  onRequest(socket, EVENTS.CLIENT.ROOM_JOIN, async ({ roomId, password }) => {
    const joining = ++joinVersion;
    const conn = getConnection(socket.id);
    if (!conn) return;

    const { isKicked, getKickRemaining } = require('../../services/kickService');
    const { isUserIdAdmin } = require('../../services/adminService');
    if (isKicked(roomId, conn.deviceId) && !isUserIdAdmin(conn.userId)) {
      const remaining = getKickRemaining(roomId, conn.deviceId);
      let msg = '你已被踢出该频道';
      if (remaining != null && remaining > 0) {
        const sec = Math.ceil(remaining / 1000);
        const min = Math.floor(sec / 60);
        const s = sec % 60;
        msg = min > 0 ? `你已被踢出该频道，${min}分${s}秒后可重新加入` : `${s}秒后可重新加入`;
      }
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: msg });
      return;
    }

    const room = getRoom(roomId);
    if (!room || room.deleting) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: '频道不存在或已关闭' });
      return;
    }

    const ch = await require('../../models/Channel').findOne({ roomId }).lean();
    if (!socket.connected || getConnection(socket.id) !== conn || joining !== joinVersion) return;
    if (!ch || room !== getRoom(roomId) || !room.router || room.router.closed) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: '频道不可用' });
      return;
    }
    const alreadyJoined = conn.currentRoom === roomId && room.users.has(socket.id);
    if (!alreadyJoined && ch.password && !isUserIdAdmin(conn.userId) && ch.creatorUserId !== conn.userId) {
      const { getStatus, recordAttempt, lock, clear, MAX_ATTEMPTS } = require('../../services/passwordRateLimit');
      const { getConfig, getDurationMs } = require('../../services/configService');

      if (typeof password !== 'string' || !password) {
        socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: '请输入频道密码' });
        return;
      }
      const status = getStatus(roomId, conn.deviceId);
      if (status.locked) {
        const waitMin = Math.ceil(status.waitSeconds / 60);
        socket.emit(EVENTS.SERVER.ERROR, {
          event: EVENTS.CLIENT.ROOM_JOIN,
          message: `密码错误次数过多，请 ${waitMin} 分钟后再试`,
        });
        return;
      }

      const { verifyPassword } = require('../../services/channelPassword');
      const valid = await verifyPassword(password, ch.password);
      if (getConnection(socket.id) !== conn || room !== getRoom(roomId) || joining !== joinVersion) return;
      if (!valid) {
        const count = recordAttempt(roomId, conn.deviceId);
        if (count >= MAX_ATTEMPTS) {
          const cdMin = await getConfig('config:pwd_retry_cooldown');
          if (getRoom(roomId) !== room || !socket.connected) return;
          lock(roomId, conn.deviceId, getDurationMs(cdMin));
          socket.emit(EVENTS.SERVER.ERROR, {
            event: EVENTS.CLIENT.ROOM_JOIN,
            message: `密码错误次数过多，请 ${cdMin} 分钟后再试`,
          });
        } else {
          socket.emit(EVENTS.SERVER.ERROR, {
            event: EVENTS.CLIENT.ROOM_JOIN,
            message: `密码错误 (${count}/${MAX_ATTEMPTS})`,
          });
        }
        return;
      }

      clear(roomId, conn.deviceId);
    }

    // Check after the database read, in the same turn as seat assignment.
    if (!socket.connected || getConnection(socket.id) !== conn || joining !== joinVersion) return;
    if (room.deleting || room !== getRoom(roomId) || room.router.closed || isKicked(roomId, conn.deviceId) && !isUserIdAdmin(conn.userId)) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: '频道不可用' });
      return;
    }
    if (!alreadyJoined && room.isFull()) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message: '频道人数已满' });
      return;
    }
    if (conn.currentRoom && !alreadyJoined) leaveCurrentRoom(socket, io);

    conn.currentRoom = roomId;
    room.addUser(socket.id, { socketId: socket.id, userId: conn.userId, nickname: conn.nickname, deviceId: conn.deviceId });
    socket.join(roomId);

    clearAutoDelete(roomId);
    const { refreshActivity } = require('../../services/channelService');
    refreshActivity(roomId).catch(() => {});

    const { getMutedList } = require('../../services/muteService');
    const mutedList = getMutedList(roomId);
    socket.emit('user:server-muted-list', { muted: mutedList });

    // Only send voice-connected users (those with active producers)
    const voiceUsers = [];
    for (const [sid, user] of room.users) {
      if (room.getProducersForUser(sid).length > 0) {
        voiceUsers.push(user);
      }
    }
    socket.emit(EVENTS.SERVER.ROOM_USERS, { roomId, users: voiceUsers, count: voiceUsers.length, vcStates: room.getVcStates() });

    for (const [pid, info] of room.producers) {
      if (info.socketId !== socket.id) {
        socket.emit(EVENTS.SERVER.NEW_PRODUCER, {
          producerId: pid,
          userId: info.userId,
          deviceId: info.deviceId,
          kind: info.kind,
        });
      }
    }

    broadcastAllRoomOnlineCounts(io);
    broadcastOnlineUsers(io);

    const { getAnnouncement, getSiteName, getAnnouncements } = require('../../services/channelService');
    const [announcement, siteName, announcements] = await Promise.all([getAnnouncement(), getSiteName(), getAnnouncements()]);
    if (conn.currentRoom !== roomId || joining !== joinVersion) return;
    socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: announcement, type: 'info', siteName });
    socket.emit(EVENTS.SERVER.ANNOUNCEMENTS_UPDATED, { announcements });
  });

  // Voice changer status relay
  onRequest(socket, EVENTS.CLIENT.VC_STATUS, (data) => {
    const conn = getConnection(socket.id);
    if (!conn || !conn.currentRoom) return;
    const room = getRoom(conn.currentRoom);
    if (!room) return;

    if (typeof data.enabled !== 'boolean' || (data.presetLabel != null && (typeof data.presetLabel !== 'string' || data.presetLabel.length > 64))) return;
    if (data.enabled) {
      room.setVcState(conn.userId, { enabled: true, presetLabel: data.presetLabel || '' });
    } else {
      room.removeVcState(conn.userId);
    }
    room.broadcast(conn.currentRoom, EVENTS.SERVER.VC_STATUS, {
      deviceId: conn.deviceId, userId: conn.userId,
      enabled: !!data.enabled,
      presetLabel: data.presetLabel || '',
    });
  });

  socket.on(EVENTS.CLIENT.ROOM_LEAVE, () => {
    ++joinVersion;
    leaveCurrentRoom(socket, io);
  });
}

function leaveCurrentRoom(socket, io) {
  removeFromRoom(getConnection(socket.id), io, 'leave');
}

function removeFromRoom(conn, io, reason) {
  if (!conn?.currentRoom) return;
  const roomId = conn.currentRoom;
  const room = getRoom(roomId);
  conn.currentRoom = null;
  conn.recoveredVoice = false;
  io.sockets.sockets.get(conn.socketId)?.leave(roomId);
  if (!room) return;

  room.closeVoice(conn.socketId, reason);
  room.removeUser(conn.socketId);
  room.removeVcState(conn.userId);
  broadcastAllRoomOnlineCounts(io);
  broadcastOnlineUsers(io);
  if (room.users.size === 0) {
    require('../../services/channelService').refreshActivity(roomId)
      .catch(error => console.warn('[Room] Activity update failed', error.message));
    if (room.type === 'user') startAutoDelete(roomId, io).catch(error => console.error('[AutoDelete]', error.message));
  }
}

module.exports = { handleRoomEvents, leaveCurrentRoom, removeFromRoom, startAutoDelete, clearAutoDelete };
