const { onRequest } = require('../request');
const SiteSettings = require('../../models/SiteSettings');
const mongoose = require('mongoose');
const { isAdmin, authenticate, isUserIdAdmin, getSession, securityAction } = require('../../services/adminService');
const { addBan, removeBan, getBanList } = require('../../services/banService');
const { applyMicrophone } = require('../../services/microphoneService');
const { muteUsers, unmuteUsers, getMutedList } = require('../../services/muteService');
const { kickUser, unkickUser, getKickedList } = require('../../services/kickService');
const { validSetting, getUserChannelConfig, getConfig, getDurationMs } = require('../../services/configService');
const { openNewRoom, createChannel, updateChannel, deleteChannel, serializeChannels } = require('../../services/channelService');
const { getRoom, getRooms, removeRoom, renameRoom, setGlobalEffects } = require('../../mediasoup/roomManager');
const { getWorker, workerResponseTime } = require('../../mediasoup/mediasoupManager');
const { getConnection, emitToGuests } = require('./connection');
const { leaveCurrentRoom } = require('./roomHandler');
const { EVENTS } = require('../events');

function handleAdminEvents(socket, io) {

  async function isChannelCreator(roomId) {
    if (!roomId) return false;
    const conn = getConnection(socket.id);
    if (!conn) return false;
    const ch = await require('../../models/Channel').exists({ roomId, type: 'user', creatorUserId: conn.userId });
    return !!ch && getConnection(socket.id) === conn && !conn.disconnected && conn.currentRoom === roomId;
  }


  onRequest(socket, 'admin:security', async (data, ack) => {
    if (typeof ack === 'function') ack(await securityAction(socket, data));
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_AUTH, async data => {
    const result = await authenticate(data, socket, io);
    socket.emit(EVENTS.SERVER.ADMIN_AUTH_RESULT, result);
    if (result.success) require('./connection').broadcastOnlineUsers(io);
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_CHANNEL_CREATE, async ({ name, maxUsers, roomId, sortOrder, audioBitrate, password, voiceChangerEnabled, gameKind }) => {
    if (!isAdmin(socket.id)) return;

    const rid = (roomId && roomId.trim()) ? roomId.trim() : name.toLowerCase().replace(/\s+/g, '-');
    try {
      const channel = await createChannel({ name, roomId: rid, maxUsers, sortOrder, audioBitrate, password, voiceChangerEnabled, gameKind });

      const room = await openNewRoom(channel, io);

      emitToGuests(io, EVENTS.SERVER.ROOM_INFO_UPDATED, {
        roomId: rid, name: channel.name, maxUsers: channel.maxUsers,
        ...(room.table && { gameKind: channel.gameKind, table: room.table.summary() }),
        sortOrder: channel.sortOrder, audioBitrate: channel.audioBitrate,
        hasPassword: !!channel.password, voiceChangerEnabled: channel.voiceChangerEnabled,
      });
      socket.emit('admin:channel-created', { roomId: rid, name: channel.name });
      socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道 "${name}" 已创建`, type: 'success' });
      return true;
    } catch (e) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_CHANNEL_CREATE, message: '频道已存在或创建失败' });
    }
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_CHANNEL_UPDATE, async ({ roomId, newRoomId, name, maxUsers, sortOrder, audioBitrate, password, voiceChangerEnabled }) => {
    if (!isAdmin(socket.id)) return;

    try {
      const targetRoomId = newRoomId?.trim() || roomId;
      if (targetRoomId !== roomId && getRoom(targetRoomId)) {
        throw new Error('目标频道 ID 已被占用');
      }
      const previousRoom = getRoom(roomId);
      if (previousRoom?.deleting) throw new Error('频道正在关闭');
      const channel = await updateChannel(roomId, {
        name, maxUsers, newRoomId: targetRoomId !== roomId ? targetRoomId : undefined,
        sortOrder, audioBitrate, password, voiceChangerEnabled,
      });
      if (!channel) throw new Error('频道不存在');

      const room = targetRoomId !== roomId ? renameRoom(roomId, targetRoomId, io) : previousRoom;
      if (targetRoomId !== roomId && previousRoom && !room) {
        throw new Error('频道运行时迁移失败');
      }
      if (room && targetRoomId !== roomId) {
        for (const socketId of room.users.keys()) {
          const connection = getConnection(socketId);
          if (connection) connection.currentRoom = targetRoomId;
        }
      }
      if (room) {
        if (password !== undefined || targetRoomId !== roomId) room.invites.clear();
        const visibilityChanged = room.hasPassword !== !!channel.password || targetRoomId !== roomId;
        room.hasPassword = !!channel.password;
        room.name = channel.name;
        room.maxUsers = channel.maxUsers;
        room.audioBitrate = channel.audioBitrate;
        room.setChannelEffects(channel.voiceChangerEnabled);
        if (visibilityChanged) require('./connection').broadcastOnlineUsers(io);
      }

      emitToGuests(io, EVENTS.SERVER.ROOM_INFO_UPDATED, {
        roomId, newRoomId: targetRoomId,
        ...(room?.table && { gameKind: channel.gameKind, table: room.table.summary() }),
        name: channel.name, maxUsers: channel.maxUsers,
        sortOrder: channel.sortOrder, audioBitrate: channel.audioBitrate,
        hasPassword: !!channel.password, voiceChangerEnabled: channel.voiceChangerEnabled,
      });
      socket.emit('admin:channel-updated', { roomId, name: channel.name });
      socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道 "${name}" 已更新`, type: 'success' });
      return true;
    } catch (e) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_CHANNEL_UPDATE, message: '频道名已存在或更新失败' });
    }
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_CHANNEL_DELETE, async ({ roomId }) => {
    if (!isAdmin(socket.id)) return;

    if (typeof roomId !== 'string' || !await deleteChannel(roomId)) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_CHANNEL_DELETE, message: '默认频道或不存在的频道无法删除' });
      return;
    }
    const room = getRoom(roomId);
    if (room) {
      const usersToKick = [...room.users.entries()];
      for (const [sid] of usersToKick) {
        const targetSocket = io.sockets.sockets.get(sid);
        if (targetSocket) {
          leaveCurrentRoom(targetSocket, io);
          targetSocket.emit('room:closed', { roomId, message: '频道已被管理员删除' });
        }
      }
    }

    removeRoom(roomId);
    if (room) await room.close({ discardGame: true });

    emitToGuests(io, EVENTS.SERVER.ROOM_INFO_UPDATED, { roomId, deleted: true });
    socket.emit('admin:channel-deleted', { roomId });
    socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道已删除`, type: 'warning' });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_SETTINGS_UPDATE, async ({ key, value }) => {
    if (!isAdmin(socket.id)) return;

    if (!validSetting(key, value)) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_SETTINGS_UPDATE, key, message: '设置名称或数值不合法' });
      return;
    }
    await SiteSettings.findOneAndUpdate(
      { key },
      { key, value, updatedBy: getSession(getConnection(socket.id)?.userId)?.username || 'admin' },
      { upsert: true, returnDocument: 'after' }
    );

    if (key === 'announcement') {
      emitToGuests(io, EVENTS.SERVER.ANNOUNCEMENT, { message: value, type: 'info' });
    }

    if (key.startsWith('config:chat_')) {
      const chat = require('./chat');
      chat.updateChatPolicy(key, value);
      io.emit('config:chat-updated', chat.chatPolicy());
    }
    socket.emit(EVENTS.SERVER.SETTINGS_UPDATED, { key, value });
    if (key === 'siteName') {
      io.emit(EVENTS.SERVER.ANNOUNCEMENT, { siteName: value });
    }
    if (key === 'version' || key === 'loginFooter') {
      io.emit('site:info-updated', { key, value });
    }
    if (key === 'config:voice_changer_enabled') {
      setGlobalEffects(value);
      io.emit('config:voice-changer-updated', { enabled: value });
    } else if (key.startsWith('config:user_channel_')) {
      io.emit('user:channel-config', await getUserChannelConfig());
    }
    return true;
  });

  onRequest(socket, 'admin:config-getall', async () => {
    if (!isAdmin(socket.id)) return;
    const { getAllConfig } = require('../../services/configService');
    const config = await getAllConfig();
    socket.emit('admin:config-list', { config });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_DIAGNOSTICS_GET, async () => {
    if (!isAdmin(socket.id)) return;
    const workerResponseMs = await workerResponseTime();
    if (!socket.connected || !isAdmin(socket.id)) return;
    const protocols = { udp: 0, tcp: 0, pending: 0 };
    const totals = { rooms: 0, roomUsers: 0, voiceUsers: 0, transports: 0, producers: 0, consumers: 0 };
    const rooms = [];
    for (const room of getRooms().values()) {
      for (const transport of room.transports.values()) {
        const protocol = transport.iceSelectedTuple?.protocol;
        if (protocol === 'udp' || protocol === 'tcp') protocols[protocol]++;
        else protocols.pending++;
      }
      const entry = { roomId: room.roomId, name: room.name, users: room.users.size, voiceUsers: room.getVoiceUserCount(), transports: room.transports.size, producers: room.producers.size, consumers: room.consumers.size };
      totals.rooms += 1;
      totals.roomUsers += entry.users;
      totals.voiceUsers += entry.voiceUsers;
      totals.transports += entry.transports;
      totals.producers += entry.producers;
      totals.consumers += entry.consumers;
      rooms.push(entry);
    }
    const memory = process.memoryUsage();
    socket.emit(EVENTS.SERVER.ADMIN_DIAGNOSTICS, {
      generatedAt: new Date().toISOString(), uptimeSeconds: Math.floor(process.uptime()),
      memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
      limitedRequests: require('../../services/abuseService').blockedCount(),
      socketCount: io.of('/').sockets.size, workerPid: getWorker()?.pid ?? null,
      workerResponseMs, protocols, databaseState: mongoose.connection.readyState, totals, rooms,
    });
  });

  onRequest(socket, 'user:channel-config', async () => {
    socket.emit('user:channel-config', await getUserChannelConfig());
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_ANNOUNCEMENT_CREATE, async ({ message }) => {
    if (!isAdmin(socket.id)) return;
    if (typeof message !== 'string' || !message.trim() || message.length > 4096) throw new Error('公告内容无效');

    const doc = await SiteSettings.findOne({ key: 'announcements' });
    const list = doc?.value ? JSON.parse(doc.value) : [];
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      message: message.trim(),
      createdAt: new Date().toISOString(),
      active: true,
    };
    list.push(entry);

    await SiteSettings.findOneAndUpdate(
      { key: 'announcements' },
      { key: 'announcements', value: JSON.stringify(list) },
      { upsert: true, returnDocument: 'after' }
    );

    const active = list.filter((a) => a.active);
    emitToGuests(io, EVENTS.SERVER.ANNOUNCEMENTS_UPDATED, { announcements: active });
    socket.emit('admin:announcement-created', { id: entry.id, message: entry.message });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_ANNOUNCEMENT_DELETE, async ({ id }) => {
    if (!isAdmin(socket.id)) return;

    const doc = await SiteSettings.findOne({ key: 'announcements' });
    if (!doc?.value) throw new Error('公告不存在');

    const list = JSON.parse(doc.value);
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('公告不存在');
    list[idx].active = false;

    await SiteSettings.findOneAndUpdate(
      { key: 'announcements' },
      { value: JSON.stringify(list) }
    );

    const active = list.filter((a) => a.active);
    emitToGuests(io, EVENTS.SERVER.ANNOUNCEMENTS_UPDATED, { announcements: active });
    socket.emit('admin:announcement-deleted', { id });
    return true;
  });

  onRequest(socket, 'admin:announcements:list', async () => {
    if (!isAdmin(socket.id)) return;
    const doc = await SiteSettings.findOne({ key: 'announcements' });
    const list = doc?.value ? JSON.parse(doc.value) : [];
    socket.emit('admin:announcements:list', { announcements: list });
  });

  // Room controls act on one live session. Only a site-wide ban applies to
  // every session of a device. Older callers may supply a unique room alias.
  async function moderationTarget(event, { targetUserId, targetDeviceId }, durationKey) {
    const conn = getConnection(socket.id);
    const room = conn?.currentRoom && getRoom(conn.currentRoom);
    if (!room) return;
    const byAdmin = isAdmin(socket.id);
    if (!byAdmin && !(await isChannelCreator(room.roomId))) return;
    const duration = durationKey ? getDurationMs(await getConfig(durationKey)) : undefined;
    if (getConnection(socket.id) !== conn || conn.disconnected || getRoom(conn.currentRoom) !== room ||
        room.deleting || (byAdmin && !isAdmin(socket.id))) return;
    const targets = [...room.users].filter(([, user]) =>
      targetUserId !== undefined ? user.userId === targetUserId : user.deviceId === targetDeviceId);
    const fail = message => socket.emit(EVENTS.SERVER.ERROR, { event, message });
    if (targets.length !== 1) {
      fail(targets.length ? '同一设备有多位成员，请刷新页面后选择具体成员' : '该成员已离开频道');
      return;
    }
    const [sid, user] = targets[0];
    const targetSocket = io.sockets.sockets.get(sid);
    if (!targetSocket || sid === socket.id || isUserIdAdmin(user.userId)) {
      fail('该成员暂时离线或不允许此操作');
      return;
    }
    return { room, sid, user, targetSocket, byAdmin, duration };
  }

  onRequest(socket, EVENTS.CLIENT.ADMIN_KICK, async data => {
    const target = await moderationTarget(EVENTS.CLIENT.ADMIN_KICK, data, 'config:kick_duration');
    if (!target) return;
    const { room, user, targetSocket, byAdmin, duration } = target;
    // The cooldown remains device-wide for this room. Do not disconnect
    // existing sibling sessions here or in any other room.
    kickUser(room, user.deviceId, user.nickname, duration);
    leaveCurrentRoom(targetSocket, io);
    targetSocket.emit(EVENTS.SERVER.KICKED, { reason: '你已被踢出频道', byAdmin });
    io.to(room.roomId).emit(EVENTS.SERVER.KICKED_LIST, { kicked: getKickedList(room.roomId) });
    socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: '已踢出用户', type: 'warning' });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_KICKLIST, async () => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;
    if (!conn?.currentRoom) return;
    const list = getKickedList(conn.currentRoom);
    socket.emit(EVENTS.SERVER.KICKED_LIST, { kicked: list });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_UNKICK, async ({ deviceId }) => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;
    if (!conn?.currentRoom) return;
    unkickUser(conn.currentRoom, deviceId);
    io.to(conn.currentRoom).emit(EVENTS.SERVER.KICKED_LIST, { kicked: getKickedList(conn.currentRoom) });
    socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: '已解除踢出', type: 'success' });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_BAN, async ({ targetUserId, targetDeviceId: alias, reason }) => {
    if (!isAdmin(socket.id)) return;
    const { getConnections } = require('./connection');
    const connections = getConnections();
    const targetDeviceId = targetUserId === undefined ? alias
      : [...connections.values()].find(conn => conn.userId === targetUserId)?.deviceId;
    const targets = [...connections.values()].filter(conn => conn.deviceId === targetDeviceId);
    if (!targets.length) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_BAN, message: '该成员已离线，请刷新后重试' });
      return;
    }
    if (targets.some(conn => isUserIdAdmin(conn.userId))) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_BAN, message: '无法对管理员进行封禁' });
      return;
    }
    // Persist the ban first. A database failure must leave the live call intact.
    await addBan(targetDeviceId, targets[0]?.nickname || '', typeof reason === 'string' ? reason.slice(0, 256) : '违反规则');
    for (const [sid, target] of connections) {
      if (target.deviceId !== targetDeviceId || isUserIdAdmin(target.userId)) continue;
      const client = io.sockets.sockets.get(sid);
      if (!client) continue;
      leaveCurrentRoom(client, io);
      client.emit(EVENTS.SERVER.BANNED, { reason: '你已被封禁' });
      client.disconnect(true);
    }
    require('./connection').broadcastOnlineUsers(io);
    socket.emit(EVENTS.SERVER.ADMIN_BANNED, { userId: targetUserId, deviceId: targetDeviceId });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_UNBAN, async ({ deviceId }) => {
    if (!isAdmin(socket.id)) return;
    if (typeof deviceId !== 'string' || !deviceId) throw new Error('设备标识无效');
    await removeBan(deviceId);
    socket.emit(EVENTS.SERVER.ADMIN_UNBANNED, { deviceId });
    return true;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_BANLIST, async () => {
    if (!isAdmin(socket.id)) return;
    const bans = await getBanList();
    socket.emit(EVENTS.SERVER.ADMIN_BANLIST, { bans });
  });

  async function silenceMember(target, timed) {
    const { room, sid, user, targetSocket, byAdmin, duration } = target;
    const { userId } = user;
    const info = timed ? muteUsers(room.roomId, [userId], byAdmin, duration) : null;
    // Silence the browser immediately as well, including any pending open.
    const changes = room.getProducersForUser(sid).map(({ producerId }) =>
      applyMicrophone(room, room.getProducer(producerId), true));
    if (info) {
      if (room.table) changes.push(room.table.restrict(userId));
      targetSocket.emit('user:server-muted', { userId, ...info, byAdmin });
      io.to(room.roomId).emit('user:server-muted-list', { muted: getMutedList(room.roomId) });
    } else {
      targetSocket.emit('temp-muted', { userId, byAdmin });
    }
    await Promise.all(changes);
  }

  onRequest(socket, EVENTS.CLIENT.ADMIN_MUTE_TARGET, async data => {
    const target = await moderationTarget(EVENTS.CLIENT.ADMIN_MUTE_TARGET, data, 'config:mute_duration');
    if (target) await silenceMember(target, true);
    return !!target;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_UNMUTE_TARGET, async data => {
    const target = await moderationTarget(EVENTS.CLIENT.ADMIN_UNMUTE_TARGET, data);
    if (target) unmuteUsers(target.room.roomId, [target.user.userId]);
    return !!target;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_TEMP_MUTE, async data => {
    const target = await moderationTarget(EVENTS.CLIENT.ADMIN_TEMP_MUTE, data);
    if (target) await silenceMember(target, false);
    return !!target;
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_CHANNELS_REORDER, async ({ channels }) => {
    if (!isAdmin(socket.id)) return;
    if (!Array.isArray(channels)) return;

    const { reorderChannels } = require('../../services/channelService');
    await reorderChannels(channels);
    socket.emit('admin:channels-reordered', { success: true });

    const { getAllChannels } = require('../../services/channelService');
    const { getRooms } = require('../../mediasoup/roomManager');
    const allChannels = await getAllChannels();
    const rooms = getRooms();
    const enriched = allChannels.map((ch) => {
      const room = rooms.get(ch.roomId);
      return {
        ...ch,
        onlineCount: room ? room.users.size : 0,
        voiceCount: room ? room.getVoiceUserCount() : 0,
      };
    });
    emitToGuests(io, EVENTS.SERVER.ROOM_LIST, { rooms: serializeChannels(enriched) });
    return true;
  });

}

module.exports = { handleAdminEvents };
