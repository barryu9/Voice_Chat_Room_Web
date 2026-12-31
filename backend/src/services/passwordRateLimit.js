const { verifyPassword } = require('./channelPassword');
const { getConfig, getDurationMs } = require('./configService');
const { createAttemptWindow } = require('./attemptWindow');
const { clientAddress } = require('../config/requestPolicy');
const { TRUSTED_PROXY_IP } = require('../config/env');

const MAX_ATTEMPTS = 5;
const MAX_ENTRIES = 2048;
const FAILED_WINDOW_MS = 15 * 60000;
const byAddress = createAttemptWindow(40, 5 * 60000);
let pending = 0;

// Reserve the slot before starting async verification. Cancelling a join or
// changing sockets must not erase a failed check or allow unlimited queued work.
async function checkRoomPassword(room, socket, deviceId, password, stored) {
  if (typeof password !== 'string' || !password) return '请输入频道密码';
  const address = clientAddress(socket, TRUSTED_PROXY_IP);
  const now = Date.now();
  const attempts = room.passwordAttempts;
  const prev = attempts.get(deviceId);
  if (prev?.checking) return '正在验证密码，请稍候';
  const wait = Math.max(byAddress.remaining(address, now), Math.ceil(((prev?.lockedUntil || 0) - now) / 1000));
  if (wait > 0) return `密码错误次数过多，请 ${Math.ceil(wait / 60)} 分钟后再试`;

  if (attempts.size >= MAX_ENTRIES) {
    for (const [key, entry] of attempts) {
      if (!entry.checking && entry.expires <= now) attempts.delete(key);
    }
  }
  if (pending >= 16 || (attempts.size >= MAX_ENTRIES && !attempts.has(deviceId))) {
    return '验证请求较多，请稍后重试';
  }

  const entry = prev?.expires > now ? prev : { count: 0, expires: now + FAILED_WINDOW_MS };
  entry.checking = true;
  attempts.set(deviceId, entry);
  pending++;
  try {
    if (await verifyPassword(password, stored)) {
      attempts.delete(deviceId);
      return null;
    }
    byAddress.record(address);
    if (++entry.count < MAX_ATTEMPTS) return `密码错误 (${entry.count}/${MAX_ATTEMPTS})`;
    const minutes = await getConfig('config:pwd_retry_cooldown');
    entry.lockedUntil = entry.expires = Date.now() + getDurationMs(minutes);
    return `密码错误次数过多，请 ${minutes} 分钟后再试`;
  } finally {
    entry.checking = false;
    pending--;
  }
}

module.exports = { checkRoomPassword };
