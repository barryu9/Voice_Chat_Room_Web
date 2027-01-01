const { createHash } = require('node:crypto');
const { TRUSTED_PROXY_IP } = require('../config/env');
const { clientAddress } = require('../config/requestPolicy');
const { createAttemptWindow } = require('./attemptWindow');
const { logEvent, alias } = require('./auditService');

const windowFor = (limit, ms = 60000) => createAttemptWindow(limit, ms);
const operations = {
  login: [windowFor(15), windowFor(120)],
  room: [windowFor(45), windowFor(450)],
  game: [windowFor(35, 10000), windowFor(500, 10000)],
  step: [windowFor(110, 10000), windowFor(1100, 10000)],
  nickname: [windowFor(6), windowFor(90)],
  create: [windowFor(10), windowFor(100)],
  invite: [windowFor(15), windowFor(200)],
  read: [windowFor(60), windowFor(900)],
  report: [windowFor(5), windowFor(80)],
  admin: [windowFor(90), windowFor(900)],
  send: [windowFor(45), windowFor(480)],
  chat: [windowFor(10, 30000), windowFor(150, 30000)],
  emoji: [windowFor(24), windowFor(400)],
  handshake: [windowFor(180), windowFor(180)],
};
const limitedLogs = windowFor(1);
const duplicate = windowFor(1, 30000);
const cooldown = new Map();
const chatMutes = windowFor(1, 600000);
let operationsBlocked = 0;

function quota(kind, device, address, now = Date.now()) {
  const [local, network] = operations[kind];
  const seconds = Math.max(local.remaining(device, now), network.remaining(address, now));
  if (!seconds) {
    local.record(device, now);
    network.record(address, now);
  }
  return seconds;
}

function allowConnection(socket) {
  const ip = clientAddress(socket, TRUSTED_PROXY_IP);
  if (!quota('handshake', ip, ip)) return true;
  operationsBlocked++;
  return false;
}

function recordLimit(kind, address, conn) {
  operationsBlocked++;
  if (!conn || limitedLogs.remaining(address)) return;
  limitedLogs.record(address);
  logEvent(alias(conn.userId), 'limit:' + kind, 'limited').catch(() => {});
}

function guardEvents(socket) {
  const address = clientAddress(socket, TRUSTED_PROXY_IP);
  socket.use(([event, data, ...rest], next) => {
    const conn = require('../socket/handlers/connection').getConnection(socket.id);
    const kind = event === 'user:login' ? 'login'
      : event === 'game:step' ? 'step'
      : event === 'game:act' || event === 'game:sync' ? 'game'
      : event === 'room:join' ? 'room'
      : event === 'user:updateNickname' ? 'nickname'
      : event === 'user:channel-create' ? 'create'
      : event === 'invite:create' || event === 'invite:revoke' ? 'invite'
      : event === 'chat:send' ? 'send'
      : event === 'chat:report' ? 'report'
      : event === 'emoji:send' ? 'emoji'
      : ['chat:history', 'chat:remove', 'invite:list', 'room:list', 'user:channel-config', 'online-users:get'].includes(event) ? 'read'
      : typeof event === 'string' && event.startsWith('admin:') ? 'admin' : null;
    if (!kind) return next();
    const wait = quota(kind, conn?.deviceId || socket.id, address);
    if (!wait) return next();
    recordLimit(kind, address, conn);
    const message = '操作频繁，请在 ' + wait + ' 秒后重试';
    const ack = rest.at(-1) ?? data;
    if (typeof ack === 'function') return ack({ success: false, error: message, message });
    if (event === 'admin:auth') socket.emit('admin:auth-result', { success: false, message });
    else if (kind === 'login') socket.emit('user:login-error', { message });
    else if (kind === 'create') socket.emit('user:channel-error', { message, event });
    else if (kind !== 'emoji') socket.emit('error', { message, event });
  });
}

function normalized(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]/gu, '');
}

function chatCheck(device, address, content, interval, now = Date.now()) {
  if (chatMutes.remaining(device, now)) return '文字聊天暂时受限，请稍后重试';
  const last = cooldown.get(device);
  if (last != null && now - last < interval * 1000) return '发送太快，请稍后再试';
  const fingerprint = createHash('sha256').update(device + '\0' + content).digest('hex');
  if (duplicate.remaining(fingerprint, now)) return '请勿重复发送相同内容';
  if (quota('chat', device, address, now)) return '发送过于频繁，请稍后重试';
  duplicate.record(fingerprint, now);
  cooldown.delete(device);
  if (cooldown.size >= 4096) cooldown.delete(cooldown.keys().next().value);
  cooldown.set(device, now);
  return null;
}

function muteChat(device) {
  chatMutes.clear(device);
  chatMutes.record(device);
}

module.exports = { recordLimit, guardEvents, allowConnection, chatCheck, normalized, muteChat, quota, blockedCount: () => operationsBlocked };
