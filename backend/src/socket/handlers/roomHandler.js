const { onRequest } = require('../request');
const { getRoom, broadcastAllRoomOnlineCounts, removeRoom } = require('../../mediasoup/roomManager');
const { getConnection, broadcastOnlineUsers, emitToGuests, visibleRooms } = require('./connection');
const { EVENTS } = require('../events');
const { GameError } = require('../../games/rules');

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
      await room.close({ discardGame: true });
      emitToGuests(io, 'room:list', { rooms: serializeChannels(await getAllChannels()) });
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
    const conn = getConnection(socket.id);
    if (!conn) return;
    const { getAllChannels, serializeChannels } = require('../../services/channelService');
    const rooms = visibleRooms(conn,serializeChannels(await getAllChannels()));
    socket.emit(EVENTS.SERVER.ROOM_LIST, { rooms });
    if (typeof cb === 'function') cb(rooms);
  });

  onRequest(socket, EVENTS.CLIENT.ROOM_JOIN, async ({ roomId, password, invite, tableVersion, seatKey, watch, preferredRules }) => {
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
    const usingInvite = !alreadyJoined && invite !== undefined;
    if (!usingInvite && !alreadyJoined && ch.password && !isUserIdAdmin(conn.userId) && ch.creatorUserId !== conn.userId) {
      const { checkRoomPassword } = require('../../services/passwordRateLimit');
      const message = await checkRoomPassword(room, socket, conn.deviceId, password, ch.password);
      if (!socket.connected || getConnection(socket.id) !== conn || joining !== joinVersion) return;
      if (message) {
        socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message });
        return;
      }
    }

    const fail = message => socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ROOM_JOIN, message });
    let joined = false;
    const attach = previous => {
      if (!socket.connected || getConnection(socket.id) !== conn || joining !== joinVersion) return false;
      if (room.deleting || room !== getRoom(roomId) || room.router.closed ||
          (isKicked(roomId, conn.deviceId) && !isUserIdAdmin(conn.userId))) {
        fail('频道不可用');
        return false;
      }
      // When a tab is refreshed, the old socket can still hold its grace
      // reservation. Only the verified seat ticket may displace it.
      const reserved = previous && [...room.users].find(([sid, user]) =>
        user.userId === previous && sid !== socket.id && getConnection(sid)?.disconnected);
      // A script checks participant and spectator capacities separately inside
      // its serialized join. All other rooms use the single channel limit.
      if (!alreadyJoined && !reserved && !room.table?.pack.watchLimit && room.isFull()) {
        fail('频道人数已满');
        return false;
      }
      if (usingInvite && !require('./invitations').consumeInvite(room, invite)) {
        fail('邀请已过期、已撤销或次数已用完');
        return false;
      }
      if (reserved) removeFromRoom(getConnection(reserved[0]), io, 'disconnect');
      if (conn.currentRoom && !alreadyJoined) leaveCurrentRoom(socket, io);
      conn.currentRoom = roomId;
      room.addUser(socket.id, { userId: conn.userId, nickname: conn.nickname, deviceId: conn.deviceId });
      socket.join(roomId);
      clearAutoDelete(roomId);
      joined = true;
      return true;
    };
    if (room.table) {
      if (tableVersion !== 1 || !conn.gameKinds.includes(ch.gameKind)) return fail('此桌需要新版客户端，请刷新页面');
      try {
        await room.table.join(conn, seatKey, attach, watch === true, preferredRules);
      } catch (error) {
        if (joined && conn.currentRoom === roomId) leaveCurrentRoom(socket, io);
        if (error instanceof GameError) return fail(error.message);
        throw error;
      }
    } else attach();
    if (!joined || !socket.connected || conn.currentRoom !== roomId || joining !== joinVersion) return;
    const { refreshActivity } = require('../../services/channelService');
    refreshActivity(roomId).catch(() => {});

    const { getMutedList } = require('../../services/muteService');
    const mutedList = getMutedList(roomId);
    socket.emit('user:server-muted-list', { muted: mutedList });

    // Only send voice-connected users (those with active producers)
    const voiceUsers = [];
    for (const [sid, user] of room.users) {
      const [producer] = room.getProducersForUser(sid);
      if (producer) voiceUsers.push({ ...user, micMuted: producer.selfMuted ||
        !!room.table && !room.table.audio.canHear(user.userId, conn.userId) });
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

  // This is a presence indicator for the built-in effects. The SFU cannot
  // verify the contents of an external microphone or a virtual audio device.
  onRequest(socket, EVENTS.CLIENT.VC_STATUS, (data) => {
    const conn = getConnection(socket.id);
    if (!conn || !conn.currentRoom) return;
    const room = getRoom(conn.currentRoom);
    if (!room?.effectsAllowed || room.table || !room.users.has(socket.id) || !room.getProducersForUser(socket.id).length) return;
    if (typeof data.enabled !== 'boolean') return;
    const label = data.enabled ? data.presetLabel : '';
    if (data.enabled && (typeof label !== 'string' || !/^[\p{Script=Han}A-Za-z0-9]{1,12}$/u.test(label))) return;
    const previous = room.vcStates.get(conn.userId);
    if ((previous?.presetLabel ?? '') === label) return;
    room.setVcState(conn.userId, data.enabled ? { enabled: true, presetLabel: label } : null);
    room.broadcast(conn.currentRoom, EVENTS.SERVER.VC_STATUS, {
      userId: conn.userId, enabled: data.enabled, presetLabel: label,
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
  room.table?.lost(conn.userId, reason);
  room.removeVcState(conn.userId);
  broadcastAllRoomOnlineCounts(io);
  broadcastOnlineUsers(io);
  if (room.users.size === 0) {
    room.clearChat();
    require('../../services/channelService').refreshActivity(roomId)
      .catch(error => console.warn('[Room] Activity update failed', error.message));
    if (room.type === 'user') startAutoDelete(roomId, io).catch(error => console.error('[AutoDelete]', error.message));
  }
}

module.exports = { handleRoomEvents, leaveCurrentRoom, removeFromRoom, startAutoDelete, clearAutoDelete };
