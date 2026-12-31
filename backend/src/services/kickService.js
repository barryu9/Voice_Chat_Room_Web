const { getRoom } = require('../mediasoup/roomManager');
const { EVENTS } = require('../socket/events');

function kickUser(room, deviceId, nickname, duration) {
  clearTimeout(room.kicks.get(deviceId)?.timer);
  const expiresAt = Date.now() + duration;
  const timer = setTimeout(() => {
    room.kicks.delete(deviceId);
    room.io.to(room.roomId).emit(EVENTS.SERVER.KICKED_LIST, { kicked: getKickedList(room.roomId) });
  }, duration);
  timer.unref();
  room.kicks.set(deviceId, { nickname, expiresAt, timer });
}

function unkickUser(roomId, deviceId) {
  const room = getRoom(roomId);
  if (!room) return;
  clearTimeout(room.kicks.get(deviceId)?.timer);
  room.kicks.delete(deviceId);
}

function isKicked(roomId, deviceId) {
  return getKickRemaining(roomId, deviceId) > 0;
}

function getKickRemaining(roomId, deviceId) {
  const expiresAt = getRoom(roomId)?.kicks.get(deviceId)?.expiresAt;
  return expiresAt ? Math.max(0, expiresAt - Date.now()) : 0;
}

function getKickedList(roomId) {
  const result = [];
  for (const [deviceId, { nickname, expiresAt }] of getRoom(roomId)?.kicks ?? []) {
    if (expiresAt > Date.now()) result.push({ deviceId, nickname, expiresAt });
  }
  return result;
}

module.exports = { kickUser, unkickUser, isKicked, getKickedList, getKickRemaining };
