const { randomBytes, randomUUID } = require('node:crypto');
const config = require('../config/env');
const { clientAddress } = require('../config/requestPolicy');
const { createAttemptWindow } = require('./attemptWindow');
const { logEvent, listAudit, alias } = require('./auditService');
const { validPassword, hashPassword, matches, same, digest, unseal, newFactor, checkCode } = require('./adminCredentials');
const Admin = require('../models/AdminAccount');

const sessions = new Map();
const pending = new Map();
const failuresByGuest = createAttemptWindow(5, 5 * 60000);
const failuresByAddress = createAttemptWindow(30, 5 * 60000);
const failuresByAccount = createAttemptWindow(10, 5 * 60000);
const requests = createAttemptWindow(50, 60000);
const verifying = new Set();
const nameOf = value => typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{2,31}$/.test(value)
  ? value.toLowerCase() : '';
const fail = message => ({ success: false, message });
const denied = () => fail('账号、密码或动态码不正确');
const connection = sid => require('../socket/handlers/connection').getConnection(sid);
const live = (conn, socket) => socket.connected && connection(socket.id) === conn && !conn.disconnected;
const summary = session => session && ({ username: session.username, role: session.role, expiresAt: session.expiresAt });

function clearPending(userId) {
  clearTimeout(pending.get(userId)?.timer);
  pending.delete(userId);
}

function revoke(userId, notify = true) {
  clearPending(userId);
  const session = sessions.get(userId);
  if (!session) return;
  clearTimeout(session.timer);
  sessions.delete(userId);
  if (notify) {
    const { getConnections, broadcastOnlineUsers } = require('../socket/handlers/connection');
    const conn = [...getConnections().values()].find(c => c.userId === userId);
    if (conn) session.io.sockets.sockets.get(conn.socketId)?.emit('admin:session-ended');
    broadcastOnlineUsers(session.io);
  }
}

function revokeAccount(username, renewingUser) {
  for (const [id, session] of sessions) if (session.username === username) revoke(id, id !== renewingUser);
  for (const [id, entry] of pending) if (entry.username === username) clearPending(id);
}

function getSession(id) {
  const session = sessions.get(id);
  return session && session.expiresAt > Date.now() ? session : undefined;
}
const isUserIdAdmin = userId => !!getSession(userId);
const isAdmin = sid => isUserIdAdmin(connection(sid)?.userId);
const removeAdmin = sid => revoke(connection(sid)?.userId, false);
const adminProfile = userId => summary(getSession(userId));

function grant(conn, account, io) {
  revoke(conn.userId, false);
  const ttl = 4 * 3600000;
  const timer = setTimeout(() => revoke(conn.userId), ttl);
  timer.unref();
  const session = { username: account.username, role: account.role, revision: account.revision, io, timer, expiresAt: Date.now() + ttl };
  sessions.set(conn.userId, session);
  return { success: true, profile: summary(session) };
}

// Every password and OTP path shares limits. Bound expensive scrypt operations
// independently of client identities. Never grant to a replacement connection.
async function verifyRequest(socket, username, action, run) {
  const conn = connection(socket.id);
  if (!conn || !live(conn, socket)) return fail('请先进入聊天室');
  const address = clientAddress(socket, config.TRUSTED_PROXY_IP);
  const key = username || 'unknown';
  const wait = Math.max(failuresByGuest.remaining(conn.deviceId), failuresByAddress.remaining(address),
    failuresByAccount.remaining(key), requests.remaining(address));
  if (wait) {
    require('./abuseService').recordLimit('auth', address, conn);
    return fail('尝试过多，请在 ' + wait + ' 秒后再试');
  }
  if (verifying.size >= 2 || verifying.has(conn.userId)) return fail('正在验证，请稍后重试');
  requests.record(address);
  verifying.add(conn.userId);
  let record;
  try {
    // A pending record must exist before issuing credentials or consuming a factor.
    record = await logEvent(alias(conn.userId), action, 'pending', username);
    const result = live(conn, socket) ? await run(conn) : denied();
    if (!result.success) {
      failuresByGuest.record(conn.deviceId);
      failuresByAddress.record(address);
      failuresByAccount.record(key);
    } else if (action === 'admin:auth') {
      failuresByGuest.clear(conn.deviceId);
      failuresByAccount.clear(key);
    }
    await record.updateOne({ $set: {
      actor: result.success ? username : alias(conn.userId), outcome: result.success ? 'ok' : 'denied',
      target: result.success ? result.target || '' : username || '',
    } });
    if (!live(conn, socket)) return fail('连接已变更，请重试');
    return result;
  } catch (err) {
    if (record) await record.updateOne({ $set: { outcome: 'failed' } }).catch(() => {});
    throw err;
  } finally { verifying.delete(conn.userId); }
}

async function beginEnrollment(socket, data) {
  const session = getSession(connection(socket.id)?.userId);
  const rotate = data.action === 'rotate';
  const username = rotate ? session?.username : nameOf(data.username);
  return verifyRequest(socket, username, rotate ? 'admin:rotate-start' : 'admin:enroll-start', async conn => {
    if (!username) return fail('账号需为 3 至 32 位，以英文字母开头');
    const entry = { username, id: randomUUID(), expiresAt: Date.now() + 300000 };
    if (rotate) {
      // Require a fresh proof from an existing factor before replacing it.
      const account = await login(username, data.currentPassword, data.code);
      if (!account || account.revision !== session.revision || getSession(conn.userId) !== session) return denied();
      Object.assign(entry, { mode: 'rotate', revision: session.revision, session });
    } else {
      if (session) return fail('请先退出管理身份');
      if (!validPassword(data.password)) return fail('新密码需要 15 至 256 个字符');
      if (typeof data.activation !== 'string' || !data.activation || data.activation.length > 1024 || data.activation === data.password) {
        return fail('请填写激活码，并设置独立密码');
      }
      if (!await Admin.exists({ _id: 'owner' })) {
        if (!config.ADMIN_PASSWORD || [...config.ADMIN_PASSWORD.trim()].length < 15) {
          return fail('请在服务端配置至少 15 个字符的 ADMIN_PASSWORD 并重启');
        }
        if (!same(data.activation, config.ADMIN_PASSWORD)) return fail('初始化凭据或激活码无效');
        entry.mode = 'owner';
      } else {
        const account = await Admin.findOne({ username, role: 'admin', disabled: false, activationHash: digest(data.activation),
          activationExpires: { $gt: new Date() } }).lean();
        if (!account) return fail('初始化凭据或激活码无效');
        Object.assign(entry, { mode: 'activate', activationHash: account.activationHash, revision: account.revision });
      }
      entry.passwordHash = await hashPassword(data.password);
    }
    if (!live(conn, socket)) return denied();
    const factor = newFactor(username);
    clearPending(conn.userId);
    const timer = setTimeout(() => clearPending(conn.userId), 300000);
    timer.unref();
    pending.set(conn.userId, { ...entry, factor: factor.factor, backups: factor.backups, timer });
    return { success: true, enrollment: entry.id, ...factor.display };
  });
}

async function confirm(conn, enrollment, code) {
  const entry = pending.get(conn.userId);
  if (!entry || entry.id !== enrollment || entry.expiresAt <= Date.now()) return null;
  const { username, mode, factor, backups, passwordHash } = entry;
  const lastStep = checkCode(username, unseal(username, factor), code);
  if (lastStep === null) return null;
  clearPending(conn.userId);
  const fields = { factor, backups, lastStep, lastLogin: new Date() };
  if (mode === 'owner') {
    // A fixed primary key admits only one first owner even with concurrent confirmations.
    try { return await Admin.create({ _id: 'owner', role: 'owner', username, passwordHash, ...fields }); }
    catch (e) { if (e.code === 11000) return null; throw e; }
  }
  const query = { username, disabled: false, revision: entry.revision };
  if (mode === 'rotate') {
    if (entry.session !== getSession(conn.userId)) return null;
  } else {
    query.activationHash = entry.activationHash;
    query.activationExpires = { $gt: new Date() };
    fields.passwordHash = passwordHash;
  }
  const account = await Admin.findOneAndUpdate(query, {
    $set: fields, $inc: { revision: 1 }, $unset: { activationHash: 1, activationExpires: 1 },
  }, { returnDocument: 'after' }).lean();
  if (account) revokeAccount(username, mode === 'rotate' ? conn.userId : undefined);
  return account;
}

async function login(username, password, code) {
  const account = username && await Admin.findOne({ username, disabled: false, factor: { $exists: true } }).lean();
  if (!await matches(password, account?.passwordHash) || !account || typeof code !== 'string') return null;
  const query = { username, revision: account.revision, disabled: false };
  const update = { $set: { lastLogin: new Date() } };
  if (/^[0-9a-f]{24}$/i.test(code)) {
    query.backups = digest(code.toUpperCase());
    update.$pull = { backups: query.backups };
  } else {
    const step = checkCode(username, unseal(username, account.factor), code);
    if (step === null) return null;
    query.lastStep = { $lt: step };
    update.$set.lastStep = step;
  }
  // Atomic consumption prevents two successful logins with one code.
  return Admin.findOneAndUpdate(query, update, { returnDocument: 'after' }).lean();
}

async function authenticate(data, socket, io) {
  const user = connection(socket.id);
  const enrollment = data.enrollment && pending.get(user?.userId);
  const username = data.enrollment ? enrollment?.username : nameOf(data.username);
  let account;
  const result = await verifyRequest(socket, username, 'admin:auth', async conn => {
    if (!username || (!data.enrollment && getSession(conn.userId))) return denied();
    account = data.enrollment ? await confirm(conn, data.enrollment, data.code) : await login(username, data.password, data.code);
    if (!account) return denied();
    return { success: true, target: data.enrollment ? enrollment.mode : data.code.length === 24 ? 'recovery' : 'totp' };
  });
  if (!result.success) return result;
  if (!await Admin.exists({ username, disabled: false, revision: account.revision }) || !live(user, socket)) return denied();
  return grant(user, account, io);
}

async function securityAction(socket, data) {
  const conn = connection(socket.id);
  if (!conn || !live(conn, socket)) return fail('请先进入聊天室');
  const { action } = data;
  if (action === 'start' || action === 'rotate') return beginEnrollment(socket, data);
  const session = getSession(conn.userId);
  if (!session) return fail('请先验证管理身份');
  const { username, role, revision } = session;
  if (action === 'logout') {
    revoke(conn.userId);
    await logEvent(username, 'admin:logout', 'ok');
    return { success: true };
  }
  const owner = role === 'owner';
  if (!owner && !['list', 'password'].includes(action)) {
    await logEvent(username, 'admin:owner-access', 'denied',
      ['logs', 'invite', 'reset', 'disable', 'enable'].includes(action) ? action : 'unknown');
    return fail('仅站长可管理账号和查看审计');
  }
  if (action === 'list' || action === 'logs') {
    const result = action === 'logs' ? await listAudit(data.before, data.outcome) : {
      accounts: await Admin.find(owner ? {} : { username }).select('username role disabled lastLogin activationExpires -_id').sort({ createdAt: 1 }).lean(),
    };
    return getSession(conn.userId) === session ? { success: true, ...result } : denied();
  }
  if (!['password', 'invite', 'reset', 'disable', 'enable'].includes(action)) return fail('操作无效');
  const target = nameOf(data.username);
  if (action !== 'password' && (!target || target === username)) return fail('请填写其他管理员的有效账号');
  return verifyRequest(socket, username, 'admin:account-' + action, async () => {
    const self = await Admin.findOne({ username, disabled: false, revision }).lean();
    if (!self || !await matches(data.currentPassword, self.passwordHash) || getSession(conn.userId) !== session ||
        !live(conn, socket)) return denied();
    if (action === 'password') {
      if (!validPassword(data.password) || data.password === data.currentPassword) return fail('请设置不同的 15 至 256 位新密码');
      const passwordHash = await hashPassword(data.password);
      if (getSession(conn.userId) !== session) return denied();
      const result = await Admin.updateOne({ username, revision, disabled: false }, { $set: { passwordHash }, $inc: { revision: 1 } });
      if (!result.modifiedCount) return denied();
      revokeAccount(username);
      return { success: true, target: username };
    }
    if (action === 'invite' || action === 'reset') {
      const activation = randomBytes(24).toString('base64url');
      const fields = { activationHash: digest(activation), activationExpires: new Date(Date.now() + 900000), disabled: false };
      if (action === 'invite') {
        try { await Admin.create({ _id: randomUUID(), username: target, role: 'admin', ...fields }); }
        catch (e) { if (e.code === 11000) return fail('账号已存在'); throw e; }
      } else {
        const result = await Admin.updateOne({ username: target, role: 'admin' }, { $set: fields, $inc: { revision: 1 },
          $unset: { passwordHash: 1, factor: 1, lastStep: 1, backups: 1 } });
        if (!result.modifiedCount) return fail('账号不存在');
        revokeAccount(target);
      }
      return { success: true, target, activation };
    }
    const change = await Admin.updateOne({ username: target, role: 'admin' },
      { $set: { disabled: action === 'disable' }, $inc: { revision: 1 } });
    if (!change.modifiedCount) return fail('账号不存在');
    revokeAccount(target);
    return { success: true, target };
  });
}

module.exports = { isAdmin, authenticate, removeAdmin, isUserIdAdmin, getSession, adminProfile, securityAction };
