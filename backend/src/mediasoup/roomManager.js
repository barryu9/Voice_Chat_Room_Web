const { createRouter } = require('./mediasoupManager');
const { createAudioLevelObserver } = require('./audioObserver');
const { EVENTS } = require('../socket/events');

const rooms = new Map();
let effectsEnabled = true;

function setGlobalEffects(enabled) {
  effectsEnabled = enabled;
  if (!enabled) for (const room of rooms.values()) room.clearVcStates();
}

class Room {
  constructor(roomId, name, maxUsers, audioBitrate, io) {
    this.roomId = roomId;
    this.name = name;
    this.maxUsers = maxUsers;
    this.type = 'fixed';
    this.table = null;
    this.hasPassword = false;
    this.audioBitrate = audioBitrate || 48;
    this.router = null;
    this.audioObserver = null;
    this.producers = new Map();
    this.consumers = new Map();
    this.transports = new Map();
    this.pendingTransports = new Map();
    this.users = new Map();
    // Room-scoped restrictions follow renames and are released on deletion.
    this.invites = new Map();
    this.messages = [];
    this.reports = new Map();
    this.messageDevices = new Map();
    this.messageTimer = null;
    this.mutes = new Map();
    this.kicks = new Map();
    this.passwordAttempts = new Map();
    this.autoDeleteTimer = null;
    this.deleting = false;
    this.voiceChangerEnabled = true;
    this.vcStates = new Map();    // userId → { enabled, presetLabel }
    this.io = io;
  }

  async init() {
    this.router = await createRouter(this.audioBitrate);
    this.audioObserver = await createAudioLevelObserver(this.router, this.roomId, this.io);
    console.log(`[Room] "${this.roomId}" created with Router`);
  }

  addUser(socketId, userInfo) {
    this.users.set(socketId, userInfo);
  }

  removeUser(socketId) {
    this.users.delete(socketId);
  }

  getUser(socketId) {
    return this.users.get(socketId);
  }

  getUserCount() {
    return this.users.size;
  }

  isFull() {
    return this.users.size >= this.maxUsers;
  }

  addTransport(transportId, transport) {
    this.transports.set(transportId, transport);
    transport.observer.once('close', () => this.transports.delete(transportId));
  }

  ownedTransport(socketId, transportId, direction) {
    const transport = this.transports.get(transportId);
    if (!transport || transport.closed || transport.appData.socketId !== socketId) return null;
    if (direction && transport.appData.direction !== direction) return null;
    return transport;
  }

  // A voice session has a single mic and a single receive transport. Remove
  // records before close() so transportclose callbacks cannot double-broadcast.
  closeVoice(socketId, reason = 'leave') {
    this.pendingTransports.delete(socketId);
    const producers = this.getProducersForUser(socketId);
    for (const { producerId, instance, userId, deviceId } of producers) {
      this.removeProducer(producerId);
      instance.close();
      this.removeConsumersForProducer(producerId);
      this.broadcast(this.roomId, EVENTS.SERVER.PRODUCER_CLOSED, { producerId, userId, deviceId, reason });
    }
    for (const [cid, info] of this.consumers) {
      if (info.socketId !== socketId) continue;
      this.removeConsumer(cid);
      info.instance.close();
    }
    for (const [tid, transport] of this.transports) {
      if (transport.appData.socketId !== socketId) continue;
      this.removeTransport(tid);
      transport.close();
    }
    if (!producers.length) return false;
    const { userId, deviceId } = producers[0];
    this.table?.lost(userId, 'voice');
    this.removeVcState(userId);
    this.broadcast(this.roomId, EVENTS.SERVER.USER_LEFT, {
      userId, deviceId, nickname: this.getUser(socketId)?.nickname, reason,
    });
    return true;
  }

  getTransport(transportId) {
    return this.transports.get(transportId);
  }

  removeTransport(transportId) {
    this.transports.delete(transportId);
  }

  addProducer(producerId, producerInfo) {
    this.producers.set(producerId, producerInfo);
  }

  getProducer(producerId) {
    return this.producers.get(producerId);
  }

  removeProducer(producerId) {
    const info = this.producers.get(producerId);
    this.producers.delete(producerId);
    return info;
  }

  addConsumer(consumerId, consumerInfo) {
    this.consumers.set(consumerId, consumerInfo);
  }

  getConsumer(consumerId) {
    return this.consumers.get(consumerId);
  }

  removeConsumer(consumerId) {
    this.consumers.delete(consumerId);
  }

  removeConsumersForProducer(producerId) {
    for (const [cid, info] of this.consumers) {
      if (info.producerId !== producerId) continue;
      this.consumers.delete(cid);
      info.instance.close();
    }
  }

  getProducersForUser(socketId) {
    const result = [];
    for (const [pid, info] of this.producers) {
      if (info.socketId === socketId) {
        result.push({ producerId: pid, ...info });
      }
    }
    return result;
  }

  getVoiceUserCount() {
    const voiceUsers = new Set();
    for (const [, info] of this.producers) {
      voiceUsers.add(info.socketId);
    }
    return voiceUsers.size;
  }

  setChannelEffects(enabled) {
    this.voiceChangerEnabled = enabled !== false;
    if (!this.voiceChangerEnabled) this.clearVcStates();
  }

  get effectsAllowed() {
    return effectsEnabled && this.voiceChangerEnabled;
  }

  clearVcStates() {
    for (const userId of this.vcStates.keys()) {
      this.broadcast(this.roomId, EVENTS.SERVER.VC_STATUS, { userId, enabled: false, presetLabel: '' });
    }
    this.vcStates.clear();
  }

  setVcState(userId, state) {
    if (state) {
      this.vcStates.set(userId, state);
    } else {
      this.vcStates.delete(userId);
    }
  }

  getVcStates() {
    const states = {};
    for (const [userId, state] of this.vcStates) {
      states[userId] = state;
    }
    return states;
  }

  removeVcState(userId) {
    this.vcStates.delete(userId);
  }

  broadcast(roomId, event, data) {
    this.io.to(roomId).emit(event, data);
  }

  clearChat() {
    clearTimeout(this.messageTimer);
    this.messageTimer = null;
    this.messages = [];
    this.reports.clear();
    this.messageDevices.clear();
  }

  async close({ discardGame = false } = {}) {
    this.clearChat();
    this.deleting = true;
    if (this.table) await this.table.dispose(discardGame);
    clearTimeout(this.autoDeleteTimer);
    for (const record of this.mutes.values()) clearTimeout(record.timer);
    for (const record of this.kicks.values()) clearTimeout(record.timer);
    this.invites.clear();
    this.mutes.clear();
    this.kicks.clear();
    this.passwordAttempts.clear();
    this.pendingTransports.clear();
    this.producers.clear();
    this.consumers.clear();
    for (const [, transport] of this.transports) {
      try { transport.close(); } catch (e) { /* ignore */ }
    }
    this.transports.clear();
    this.vcStates.clear();
    this.users.clear();
    if (this.audioObserver) {
      try { this.audioObserver.close(); } catch (e) { /* ignore */ }
    }
    if (this.router) {
      try { this.router.close(); } catch (e) { /* ignore */ }
    }
    console.log(`[Room] "${this.roomId}" destroyed`);
  }
}

function getRooms() {
  return rooms;
}

function getRoom(roomId) {
  return rooms.get(roomId);
}

function createRoom(roomId, name, maxUsers, audioBitrate, io) {
  const room = new Room(roomId, name, maxUsers, audioBitrate, io);
  rooms.set(roomId, room);
  return room;
}

function removeRoom(roomId) {
  rooms.delete(roomId);
}

function renameRoom(roomId, newRoomId, io) {
  if (roomId === newRoomId) return rooms.get(roomId) || null;
  const room = rooms.get(roomId);
  if (!room || rooms.has(newRoomId)) return null;

  // Socket.IO room membership and the connection's current room must move with
  // the mediasoup room; changing only the MongoDB channel ID leaves both stale.
  for (const socketId of room.users.keys()) {
    const client = io.sockets.sockets.get(socketId);
    client?.leave(roomId);
    client?.join(newRoomId);
  }
  rooms.delete(roomId);
  room.roomId = newRoomId;
  room.audioObserver?.setRoomId?.(newRoomId);
  rooms.set(newRoomId, room);
  return room;
}

async function destroyRoom(roomId) {
  const room = rooms.get(roomId);
  if (room) {
    await room.close();
    rooms.delete(roomId);
  }
}

function broadcastAllRoomOnlineCounts(io) {
  const counts = [];
  for (const [roomId, room] of rooms) {
    counts.push({
      roomId,
      onlineCount: room.users.size,
      voiceCount: room.getVoiceUserCount(),
      ...(room.table && { table: room.table.summary() }),
    });
  }
  require('../socket/handlers/connection').emitToGuests(io, EVENTS.SERVER.ROOM_ONLINE_UPDATED, { counts });
}

module.exports = { setGlobalEffects, rooms, getRooms, getRoom, createRoom, removeRoom, renameRoom, destroyRoom, broadcastAllRoomOnlineCounts };
