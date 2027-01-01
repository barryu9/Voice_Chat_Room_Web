const { randomBytes, randomUUID } = require('node:crypto');
const { deviceAlias } = require('../../services/guestIdentity');
const { isBanned } = require('../../services/banService');
const { getAllChannels, serializeChannels, getAnnouncements, getSiteName, getSetting } = require('../../services/channelService');
const { getRoom } = require('../../mediasoup/roomManager');
const { isUserIdAdmin, removeAdmin, adminProfile } = require('../../services/adminService');
const { containsBlockedWord } = require('../../utils/blockedWords');
const { EVENTS } = require('../events');
const { onRequest } = require('../request');

const connections = new Map();
const RECONNECT_GRACE_MS = 60000;
const FAST_RECONNECT_MS = 5000;

const ADMIN_VIEW = Symbol('admin');

function rosterScope(conn) {
  if (isUserIdAdmin(conn.userId)) return ADMIN_VIEW;
  return getRoom(conn.currentRoom)?.hasPassword ? conn.currentRoom : null;
}

function getOnlineUsers() {
  return Array.from(connections.values())
    .filter(conn => !conn.disconnected)
    .map(conn => ({
      userId: conn.userId, nickname: conn.nickname,
      roomId: conn.currentRoom,
      inVoice: !!getRoom(conn.currentRoom)?.getProducersForUser(conn.socketId).length,
      isAdmin: isUserIdAdmin(conn.userId),
    }));
}

// Everyone can see who is online. A password-protected room's location and
// call state are only visible to its own members and authenticated moderators.
function visibleUsers(users, scope) {
  if (scope === ADMIN_VIEW) return users;
  return users.map(user => user.roomId !== scope && getRoom(user.roomId)?.hasPassword
    ? { ...user, roomId: null, inVoice: false } : user);
}

// Older lobbies assume every advertised table has a local board. Negotiate
// rendering support per connection, independently of seat and access checks.
function lobbyGames(socket) {
  const declared = socket.handshake.auth?.gameKinds;
  if (!Array.isArray(declared)) return ['moon','harbor'];
  return require('../../games/catalog').games.map(game => game.id).filter(id => declared.includes(id));
}

function visibleRooms(conn, rooms) {
  return rooms.filter(room => !room.gameKind || conn.gameKinds.includes(room.gameKind));
}

function emitToGuests(io, event, payload) {
  const groups = new Map();
  const list = event === EVENTS.SERVER.ROOM_LIST;
  for (const conn of connections.values()) {
    if (conn.disconnected || (payload.gameKind && !conn.gameKinds.includes(payload.gameKind))) continue;
    const key = list ? conn.gameKinds.join(',') : '';
    if (!groups.has(key)) groups.set(key, {
      ids: [], data: list ? { ...payload, rooms:visibleRooms(conn,payload.rooms) } : payload,
    });
    groups.get(key).ids.push(conn.socketId);
  }
  for (const {ids,data} of groups.values()) io.to(ids).emit(event,data);
}

function broadcastOnlineUsers(io) {
  const groups = new Map();
  for (const conn of connections.values()) {
    if (conn.disconnected) continue;
    const scope = rosterScope(conn);
    if (!groups.has(scope)) groups.set(scope, []);
    groups.get(scope).push(conn.socketId);
  }
  const users = getOnlineUsers();
  for (const [scope, recipients] of groups) {
    io.to(recipients).emit(EVENTS.SERVER.ONLINE_USERS, { users: visibleUsers(users, scope) });
  }
}

function clearReconnectTimers(conn) {
  clearTimeout(conn.reconnectTimer);
  clearTimeout(conn.reconnectNotifyTimer);
}

function endConnection(sid, io) {
  const conn = connections.get(sid);
  if (!conn) return;
  clearReconnectTimers(conn);
  const { removeFromRoom } = require('./roomHandler');
  removeFromRoom(conn, io, conn.disconnected ? 'disconnect' : 'leave');
  removeAdmin(sid);
  connections.delete(sid);
  broadcastOnlineUsers(io);
}

function recoverConnection(conn, socket, io, nickname) {
  const oldSid = conn.socketId;
  clearReconnectTimers(conn);
  const room = getRoom(conn.currentRoom);
  const previous = room?.getUser(oldSid);
  if (previous) {
    // Keep the reserved seat, including in a full or password-protected room.
    // Replace both media transports; the old PeerConnections cannot be reused.
    conn.recoveredVoice = room.closeVoice(oldSid, 'reconnect') || conn.recoveredVoice;
    room.removeUser(oldSid);
    room.addUser(socket.id, { ...previous, nickname, reconnecting: false });
    socket.join(room.roomId);
  } else {
    conn.currentRoom = null;
    conn.recoveredVoice = false;
  }
  connections.delete(oldSid);
  io.sockets.sockets.get(oldSid)?.disconnect(true);
  conn.nickname = nickname;
  conn.socketId = socket.id;
  conn.disconnected = false;
}

function handleConnection(socket, io) {
  let loggingIn = false;
  onRequest(socket, EVENTS.CLIENT.USER_LOGIN, async ({ nickname, deviceId: inputId, recoverSession, recoveryToken }) => {
    const fail = message => socket.emit(EVENTS.SERVER.LOGIN_ERROR, { message });
    if (loggingIn || connections.has(socket.id)) return;
    if (typeof nickname !== 'string' || typeof inputId !== 'string' || !inputId.trim() || inputId.length > 128) {
      return fail('缺少昵称或设备标识');
    }
    const trimmed = nickname.trim();
    if (!trimmed || trimmed.length > 16 || containsBlockedWord(trimmed)) return fail('昵称无效或包含违规词汇');
    loggingIn = true;
    try {
      // Never use a client-provided device identifier as the public member ID.
      const deviceId = deviceAlias(inputId);
      if (await isBanned(deviceId, inputId)) return fail('已被封禁');
      const { getConfig } = require('../../services/configService');
      const [multiLogin, channels, announcements, siteName, version, loginFooter] = await Promise.all([
        getConfig('config:multi_login'), getAllChannels(), getAnnouncements(), getSiteName(), getSetting('version'), getSetting('loginFooter'),
      ]);
      if (!socket.connected) return;

      const matches = [...connections.values()].filter(item => item.deviceId === deviceId);
      // deviceId is public and may be shared. Only the opaque token handed to
      // this browser session can restore its userId, room and admin privileges.
      const recovered = recoverSession === true && typeof recoveryToken === 'string'
        ? matches.find(item => item.recoveryToken === recoveryToken)
        : undefined;
      if (recovered) {
        recoverConnection(recovered, socket, io, trimmed);
      } else {
        for (const item of matches) {
          if (item.disconnected && !multiLogin) endConnection(item.socketId, io);
          else if (!multiLogin) return fail('该设备已经在其他地方登录过了');
          else socket.emit('dev:multi-login', { message: '本设备登录了多个账号' });
        }
      }

      const conn = recovered || {
        socketId: socket.id, userId: randomUUID(), nickname: trimmed, deviceId,
        currentRoom: null, disconnected: false, recoveredVoice: false,
        recoveryToken: randomBytes(32).toString('base64url'),
      };
      // Only needed while counting temporary channels from older releases.
      if (!recovered) Object.defineProperty(conn, 'legacyDeviceId', { value: inputId });
      conn.gameKinds = lobbyGames(socket);
      connections.set(socket.id, conn);
      socket.emit(EVENTS.SERVER.LOGIN_SUCCESS, {
        userId: conn.userId, nickname: trimmed, deviceId, rooms: visibleRooms(conn,serializeChannels(channels)),
        recoveryToken: conn.recoveryToken, recoveredRoom: conn.currentRoom,
        recoveredVoice: !!conn.recoveredVoice, isAdmin: isUserIdAdmin(conn.userId), adminProfile: adminProfile(conn.userId),
      });
      broadcastOnlineUsers(io);
      socket.emit(EVENTS.SERVER.ANNOUNCEMENTS_UPDATED, { announcements });
      socket.emit(EVENTS.SERVER.ANNOUNCEMENT, { siteName });
      socket.emit('site:info', { siteName, version, loginFooter });
    } finally {
      loggingIn = false;
    }
  });

  socket.on(EVENTS.CLIENT.ONLINE_USERS_GET, () => {
    const conn = connections.get(socket.id);
    if (conn) socket.emit(EVENTS.SERVER.ONLINE_USERS, { users: visibleUsers(getOnlineUsers(), rosterScope(conn)) });
  });
  socket.on('latency:ping', cb => {
    if (typeof cb === 'function') cb({ time: Date.now() });
  });
  onRequest(socket, 'site:info', async () => {
    const [siteName, version, loginFooter] = await Promise.all([getSiteName(), getSetting('version'), getSetting('loginFooter')]);
    socket.emit('site:info', { siteName, version: version || '2026.05.24.v1', loginFooter });
  });
  onRequest(socket, 'latency:report', ({ latency }) => {
    const conn = connections.get(socket.id);
    if (!conn?.currentRoom || !Number.isFinite(latency) || latency < 0) return;
    socket.to(conn.currentRoom).emit('latency:update', { userId: conn.userId, deviceId: conn.deviceId, latency });
  });
  onRequest(socket, 'user:updateNickname', ({ nickname }) => {
    const trimmed = typeof nickname === 'string' ? nickname.trim() : '';
    const conn = connections.get(socket.id);
    if (getRoom(conn?.currentRoom)?.table) {
      socket.emit('error', { event: 'user:updateNickname', message: '离开游戏桌后再修改昵称' });
      return;
    }
    if (!conn || !trimmed || trimmed.length > 16 || containsBlockedWord(trimmed)) {
      return socket.emit(EVENTS.SERVER.ERROR, { event: 'user:updateNickname', message: '昵称无效或包含违规词汇' });
    }
    conn.nickname = trimmed;
    const room = getRoom(conn.currentRoom);
    const user = room?.getUser(socket.id);
    if (user) {
      user.nickname = trimmed;
      room.broadcast(room.roomId, 'user:nickname-changed', {
        userId: conn.userId, deviceId: conn.deviceId, nickname: trimmed,
      });
    }
    socket.emit('user:nickname-updated', { nickname: trimmed });
    broadcastOnlineUsers(io);
  });

  socket.on(EVENTS.CLIENT.USER_LOGOUT, () => endConnection(socket.id, io));
  socket.on('disconnect', reason => {
    const conn = connections.get(socket.id);
    if (!conn) return;
    if (reason === 'server shutting down') {
      clearReconnectTimers(conn);
      removeAdmin(socket.id);
      connections.delete(socket.id);
      return;
    }
    if (reason === 'client namespace disconnect' || reason === 'server namespace disconnect') {
      endConnection(socket.id, io);
      return;
    }
    conn.disconnected = true;
    const tableRoom = getRoom(conn.currentRoom);
    if (tableRoom?.table) {
      conn.recoveredVoice = tableRoom.closeVoice(socket.id, 'disconnect') || conn.recoveredVoice;
      tableRoom.table.lost(conn.userId, 'offline');
    }
    broadcastOnlineUsers(io);
    clearReconnectTimers(conn);
    conn.reconnectNotifyTimer = setTimeout(() => {
      const room = getRoom(conn.currentRoom);
      const user = room?.getUser(socket.id);
      if (!conn.disconnected || !user || !room.getProducersForUser(socket.id).length) return;
      user.reconnecting = true;
      room.broadcast(room.roomId, EVENTS.SERVER.USER_RECONNECTING, user);
    }, FAST_RECONNECT_MS);
    conn.reconnectTimer = setTimeout(() => {
      if (conn.disconnected) endConnection(socket.id, io);
    }, RECONNECT_GRACE_MS);
    conn.reconnectNotifyTimer.unref();
    conn.reconnectTimer.unref();
  });
}

function getConnections() {
  return connections;
}

function getConnection(socketId) {
  return connections.get(socketId);
}

module.exports = { handleConnection, getConnections, getConnection, broadcastOnlineUsers, emitToGuests, visibleRooms };
