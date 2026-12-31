const { getRoom } = require('../mediasoup/roomManager');
const { getConfig, getDurationMs } = require('./configService');

async function muteUsers(roomId, userIds, byAdmin) {
  const room = getRoom(roomId);
  const duration = getDurationMs(await getConfig('config:mute_duration'));
  if (!room || room.deleting || getRoom(room.roomId) !== room) throw new Error('频道已关闭');
  const expiresAt = Date.now() + duration;
  for (const userId of userIds) {
    clearTimeout(room.mutes.get(userId)?.timer);
    const timer = setTimeout(() => unmuteUsers(room.roomId, [userId]), duration);
    timer.unref();
    room.mutes.set(userId, { expiresAt, byAdmin, timer });
  }
  return { expiresAt, remaining: duration };
}

// Manual and timed unmute have identical semantics. Releasing a restriction
// must never turn a member's microphone back on without their consent.
function unmuteUsers(roomId, userIds) {
  const room = getRoom(roomId);
  if (!room) return;
  for (const userId of userIds) {
    clearTimeout(room.mutes.get(userId)?.timer);
    if (!room.mutes.delete(userId)) continue;
    for (const [sid, user] of room.users) {
      if (user.userId !== userId) continue;
      for (const { producerId } of room.getProducersForUser(sid)) {
        room.getProducer(producerId).muted = false;
      }
      room.io.sockets.sockets.get(sid)?.emit('user:server-unmuted', { userId });
    }
  }
  room.io.to(roomId).emit('user:server-muted-list', { muted: getMutedList(roomId) });
}

function isUserMuted(roomId, userId) {
  return (getRoom(roomId)?.mutes.get(userId)?.expiresAt ?? 0) > Date.now();
}

function getMutedList(roomId) {
  const result = [];
  const now = Date.now();
  for (const [userId, { expiresAt, byAdmin }] of getRoom(roomId)?.mutes ?? []) {
    if (expiresAt > now) result.push({ userId, expiresAt, remaining: expiresAt - now, byAdmin });
  }
  return result;
}

module.exports = { muteUsers, unmuteUsers, isUserMuted, getMutedList };
