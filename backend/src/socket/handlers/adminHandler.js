const { onRequest } = require('../request');
const SiteSettings = require('../../models/SiteSettings');
const mongoose = require('mongoose');
const { isAdmin, authenticate, isUserIdAdmin } = require('../../services/adminService');
const { addBan, removeBan, getBanList } = require('../../services/banService');
const { muteUsers, unmuteUsers, getMutedList } = require('../../services/muteService');
const { kickUser, unkickUser, getKickedList } = require('../../services/kickService');
const { validSetting, getUserChannelConfig } = require('../../services/configService');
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


  onRequest(socket, EVENTS.CLIENT.ADMIN_AUTH, ({ password }) => {
    const result = authenticate(password, socket);
    socket.emit(EVENTS.SERVER.ADMIN_AUTH_RESULT, result);
    if (result.success) require('./connection').broadcastOnlineUsers(io);
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_CHANNEL_CREATE, async ({ name, maxUsers, roomId, sortOrder, audioBitrate, password, voiceChangerEnabled }) => {
    if (!isAdmin(socket.id)) return;

    const rid = (roomId && roomId.trim()) ? roomId.trim() : name.toLowerCase().replace(/\s+/g, '-');
    try {
      const channel = await createChannel({ name, roomId: rid, maxUsers, sortOrder, audioBitrate, password, voiceChangerEnabled });

      await openNewRoom(channel, io);

      emitToGuests(io, EVENTS.SERVER.ROOM_INFO_UPDATED, {
        roomId: rid, name: channel.name, maxUsers: channel.maxUsers,
        sortOrder: channel.sortOrder, audioBitrate: channel.audioBitrate,
        hasPassword: !!channel.password, voiceChangerEnabled: channel.voiceChangerEnabled,
      });
      socket.emit('admin:channel-created', { roomId: rid, name: channel.name });
      socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道 "${name}" 已创建`, type: 'success' });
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
        name: channel.name, maxUsers: channel.maxUsers,
        sortOrder: channel.sortOrder, audioBitrate: channel.audioBitrate,
        hasPassword: !!channel.password, voiceChangerEnabled: channel.voiceChangerEnabled,
      });
      socket.emit('admin:channel-updated', { roomId, name: channel.name });
      socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道 "${name}" 已更新`, type: 'success' });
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
    if (room) await room.close();

    emitToGuests(io, EVENTS.SERVER.ROOM_INFO_UPDATED, { roomId, deleted: true });
    socket.emit('admin:channel-deleted', { roomId });
    socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: `频道已删除`, type: 'warning' });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_SETTINGS_UPDATE, async ({ key, value }) => {
    if (!isAdmin(socket.id)) return;

    if (!validSetting(key, value)) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_SETTINGS_UPDATE, key, message: '设置名称或数值不合法' });
      return;
    }
    await SiteSettings.findOneAndUpdate(
      { key },
      { key, value, updatedBy: getConnection(socket.id)?.deviceId || 'admin' },
      { upsert: true, returnDocument: 'after' }
    );

    if (key === 'announcement') {
      emitToGuests(io, EVENTS.SERVER.ANNOUNCEMENT, { message: value, type: 'info' });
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
  });

  onRequest(socket, 'admin:announcements:list', async () => {
    if (!isAdmin(socket.id)) return;
    const doc = await SiteSettings.findOne({ key: 'announcements' });
    const list = doc?.value ? JSON.parse(doc.value) : [];
    socket.emit('admin:announcements:list', { announcements: list });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_KICK, async ({ targetDeviceId }) => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;

    const { getConfig, getDurationMs } = require('../../services/configService');
    const original = conn?.currentRoom;
    const duration = getDurationMs(await getConfig('config:kick_duration'));
    if (!conn || getConnection(socket.id) !== conn || conn.currentRoom !== original) return;
    const byAdmin = isAdmin(socket.id);
    let kicked = false;
    for (const room of getRooms().values()) {
      if (!byAdmin && room.roomId !== original) continue;
      let changed = false;
      for (const [sid, user] of room.users) {
        if (user.deviceId !== targetDeviceId || isUserIdAdmin(user.userId)) continue;
        const targetSocket = io.sockets.sockets.get(sid);
        if (!targetSocket) continue;
        // Block re-entry before notifying the member.
        kickUser(room, targetDeviceId, user.nickname, duration);
        leaveCurrentRoom(targetSocket, io);
        targetSocket.emit(EVENTS.SERVER.KICKED, { reason: '你已被踢出频道', byAdmin });
        changed = kicked = true;
      }
      if (changed) io.to(room.roomId).emit(EVENTS.SERVER.KICKED_LIST, { kicked: getKickedList(room.roomId) });
    }
    if (kicked) socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { message: '已踢出用户', type: 'warning' });
    else socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_KICK, message: '目标不在线或为管理员' });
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
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_UNBAN, async ({ deviceId }) => {
    if (!isAdmin(socket.id)) return;
    if (typeof deviceId !== 'string' || !deviceId) throw new Error('设备标识无效');
    await removeBan(deviceId);
    socket.emit(EVENTS.SERVER.ADMIN_UNBANNED, { deviceId });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_BANLIST, async () => {
    if (!isAdmin(socket.id)) return;
    const bans = await getBanList();
    socket.emit(EVENTS.SERVER.ADMIN_BANLIST, { bans });
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_MUTE_TARGET, async ({ targetDeviceId }) => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;
    if (!conn?.currentRoom) return;

    const room = getRoom(conn.currentRoom);
    if (!room) return;

    const targets = [];
    let foundTarget = false;
    for (const [sid, user] of room.users) {
      if (user.deviceId === targetDeviceId) {
        foundTarget = true;
        if (!isUserIdAdmin(user.userId)) {
          targets.push({ sid, userId: user.userId });
        }
      }
    }

    if (foundTarget && targets.length === 0) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_MUTE_TARGET, message: '无法对管理员进行禁言' });
      return;
    }

    if (targets.length > 0) {
      const userIds = targets.map(t => t.userId);
      const info = await muteUsers(room.roomId, userIds, isAdmin(socket.id));

      for (const t of targets) {
        const producers = room.getProducersForUser(t.sid);
        for (const p of producers) {
          const infoP = room.getProducer(p.producerId);
          if (infoP?.instance) {
            infoP.muted = true;
            infoP.selfMuted = true;
            await infoP.instance.pause();
            room.broadcast(room.roomId, EVENTS.SERVER.SELF_MUTED, { userId: t.userId, muted: true });
          }
        }
        const targetSocket = io.sockets.sockets.get(t.sid);
        if (targetSocket) {
          const byAdmin = isAdmin(socket.id);
          targetSocket.emit('user:server-muted', {
            userId: t.userId,
            expiresAt: info.expiresAt,
            remaining: info.remaining,
            byAdmin,
          });
        }
      }

      io.to(room.roomId).emit('user:server-muted-list', { muted: getMutedList(room.roomId) });
    }
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_UNMUTE_TARGET, async ({ targetDeviceId }) => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;
    if (!conn?.currentRoom) return;

    const room = getRoom(conn.currentRoom);
    if (!room) return;

    const targets = [];
    for (const [sid, user] of room.users) {
      if (user.deviceId === targetDeviceId && !isUserIdAdmin(user.userId)) {
        targets.push({ sid, userId: user.userId });
      }
    }

    if (targets.length > 0) {
      const userIds = targets.map(t => t.userId);
      unmuteUsers(room.roomId, userIds);
    }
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
  });

  onRequest(socket, EVENTS.CLIENT.ADMIN_TEMP_MUTE, async ({ targetUserId }) => {
    const conn = getConnection(socket.id);
    if (!isAdmin(socket.id) && !(await isChannelCreator(conn?.currentRoom))) return;
    if (!conn?.currentRoom) return;

    const room = getRoom(conn.currentRoom);
    if (!room) return;

    let foundTarget = false;
    let mutedCount = 0;
    for (const [sid, user] of room.users) {
      if (user.userId === targetUserId) {
        foundTarget = true;
        if (isUserIdAdmin(user.userId)) continue;
        const targetSocket = io.sockets.sockets.get(sid);
        if (targetSocket) {
          const byAdmin = isAdmin(socket.id);
          for (const { producerId } of room.getProducersForUser(sid)) {
            const producer = room.getProducer(producerId);
            producer.selfMuted = true;
            await producer.instance.pause();
            room.broadcast(room.roomId, EVENTS.SERVER.SELF_MUTED, { userId: targetUserId, muted: true });
          }
          targetSocket.emit('temp-muted', { userId: targetUserId, byAdmin });
          mutedCount++;
        }
      }
    }
    if (foundTarget && mutedCount === 0) {
      socket.emit(EVENTS.SERVER.ERROR, { event: EVENTS.CLIENT.ADMIN_TEMP_MUTE, message: '无法对管理员进行强制关麦' });
    }
  });
}

module.exports = { handleAdminEvents };
