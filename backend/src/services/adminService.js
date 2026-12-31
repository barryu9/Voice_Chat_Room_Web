const { timingSafeEqual } = require('node:crypto');
const config = require('../config/env');
const { clientAddress } = require('../config/requestPolicy');
const { createAttemptWindow } = require('./attemptWindow');

const passwordBytes = Buffer.from(config.ADMIN_PASSWORD);
const failuresByGuest = createAttemptWindow(5, 5 * 60000);
const failuresByAddress = createAttemptWindow(30, 5 * 60000);

const adminUserIds = new Set();

function isAdmin(socketId) {
  const { getConnection } = require('../socket/handlers/connection');
  const conn = getConnection(socketId);
  if (!conn) return false;
  return adminUserIds.has(conn.userId);
}

function isUserIdAdmin(userId) {
  return adminUserIds.has(userId);
}

function authenticate(password, socket) {
  const { getConnection } = require('../socket/handlers/connection');
  const conn = getConnection(socket.id);
  if (!conn || conn.disconnected) return { success: false, message: '请先进入聊天室' };
  const guest = conn.deviceId;
  const address = clientAddress(socket, config.TRUSTED_PROXY_IP);
  const limited = seconds => ({
    success: false, retryAfter: seconds, message: `尝试次数过多，请在 ${seconds} 秒后再试`,
  });
  const wait = Math.max(failuresByGuest.remaining(guest), failuresByAddress.remaining(address));
  if (wait) return limited(wait);

  const supplied = typeof password === 'string' && password.length <= 1024 ? Buffer.from(password) : null;
  if (supplied && supplied.length === passwordBytes.length && timingSafeEqual(supplied, passwordBytes)) {
    failuresByGuest.clear(guest);
    adminUserIds.add(conn.userId);
    return { success: true };
  }
  const seconds = Math.max(failuresByGuest.record(guest), failuresByAddress.record(address));
  return seconds ? limited(seconds) : { success: false, message: '密码错误' };
}

function removeAdmin(socketId) {
  const { getConnection } = require('../socket/handlers/connection');
  const conn = getConnection(socketId);
  if (conn?.userId) {
    adminUserIds.delete(conn.userId);
  }
}

module.exports = { isAdmin, authenticate, removeAdmin, isUserIdAdmin };
