const MAX_ATTEMPTS = 5;

const { getRoom } = require('../mediasoup/roomManager');

function recordAttempt(roomId, deviceId) {
  const attempts = getRoom(roomId).passwordAttempts;
  const entry = attempts.get(deviceId) || { count: 0, lockedUntil: 0 };
  entry.count++;
  attempts.set(deviceId, entry);
  return entry.count;
}

function lock(roomId, deviceId, cooldownMs) {
  const attempts = getRoom(roomId).passwordAttempts;
  attempts.set(deviceId, { count: MAX_ATTEMPTS, lockedUntil: Date.now() + cooldownMs });
}

function getStatus(roomId, deviceId) {
  const attempts = getRoom(roomId).passwordAttempts;
  const entry = attempts.get(deviceId);
  if (!entry) return { locked: false, remaining: MAX_ATTEMPTS, waitSeconds: 0 };

  if (entry.lockedUntil > Date.now()) {
    const waitSeconds = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    return { locked: true, remaining: 0, waitSeconds };
  }

  if (entry.lockedUntil > 0 && entry.lockedUntil <= Date.now()) {
    attempts.delete(deviceId);
    return { locked: false, remaining: MAX_ATTEMPTS, waitSeconds: 0 };
  }

  return { locked: false, remaining: MAX_ATTEMPTS - entry.count, waitSeconds: 0 };
}

function clear(roomId, deviceId) {
  getRoom(roomId)?.passwordAttempts.delete(deviceId);
}

module.exports = { recordAttempt, lock, getStatus, clear, MAX_ATTEMPTS };
