import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { backend, frontend, startTestServer } from './server.mjs';

test('moderation, activation, second factors, audit and anti-harassment in an isolated database', async t => {
  const mfaKey = randomBytes(32).toString('hex');
  const fixture = await startTestServer({ emptyAdmins: true, mfaKey });
  const clients = [];
  t.after(async () => {
    for (const socket of clients) socket.disconnect();
    await fixture.close();
  });
  const { io } = frontend('socket.io-client');
  const { URI } = backend('otpauth');
  const Accounts = backend('./src/models/AdminAccount');
  const Audit = backend('./src/models/AdminAudit');
  const { getRoom } = backend('./src/mediasoup/roomManager');
  const { isAdmin } = backend('./src/services/adminService');
  const send = (socket, name, data = {}) => socket.timeout(5000).emitWithAck(name, data);
  const request = (socket, action, data = {}) => send(socket, 'admin:security', { action, ...data });
  const enter = async (socket, event, data, response) => {
    const pending = once(socket, response, { signal: AbortSignal.timeout(6000) });
    socket.emit(event, data);
    return (await pending)[0];
  };
  const join = async (name, deviceId = name) => {
    const socket = io(fixture.origin, { transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(socket);
    await once(socket, 'connect');
    await enter(socket, 'user:login', { nickname: name, deviceId }, 'user:login-success');
    await enter(socket, 'room:join', { roomId: 'lobby' }, 'room:users');
    return socket;
  };
  const auth = (s, data) => enter(s, 'admin:auth', data, 'admin:auth-result');
  const owner = await join('owner');
  const member = await join('staff');
  const visitor = await join('guest');
  const other = await join('other');
  const password = randomUUID();
  const phrase = randomUUID();
  const change = (key, value) => enter(owner, 'admin:settings-update', { key, value }, 'admin:settings-updated');
  const chat = (socket, event, data = {}) => send(socket, 'chat:' + event, { roomId: 'lobby', ...data });
  let setup, staff, activation;

  await t.test('bootstrap never grants rights by itself, stores no plaintext and cannot enroll twice', async () => {
    assert.equal((await auth(owner, { password: fixture.bootstrap })).success, false);
    setup = await request(owner, 'start', { username: 'rootuser', activation: fixture.bootstrap, password });
    assert.ok(setup.success);
    assert.ok(!isAdmin(owner.id));
    assert.equal((await auth(visitor, { enrollment: setup.enrollment, code: URI.parse(setup.uri).generate() })).success, false);
    const result = await auth(owner, { enrollment: setup.enrollment, code: URI.parse(setup.uri).generate() });
    assert.equal(result.profile.role, 'owner');
    assert.ok(!JSON.stringify(result).includes(setup.secret));
    const row = JSON.stringify(await Accounts.find().lean());
    for (const value of [setup.secret, password, ...setup.codes]) assert.ok(!row.includes(value));
    assert.equal((await request(other, 'start', { username: 'another', activation: fixture.bootstrap, password })).success, false);
    assert.equal((await auth(other, { password: fixture.bootstrap })).success, false);
    assert.equal((await request(visitor, 'logs')).success, false);
  });
  await t.test('encrypted authenticator data requires the original key on restart', async () => {
    const { initCredentials, unseal } = backend('./src/services/adminCredentials');
    const stored = await Accounts.findById('owner').lean();
    process.env.ADMIN_MFA_KEY = randomBytes(32).toString('hex');
    try { await assert.rejects(initCredentials()); }
    finally {
      process.env.ADMIN_MFA_KEY = mfaKey;
      await initCredentials();
    }
    assert.ok(unseal('rootuser', stored.factor) === setup.secret);
    assert.throws(() => unseal('someoneelse', stored.factor));
  });

  await t.test('individual activation, owner-only account management, encrypted factors and one-use codes', async () => {
    const issue = await request(owner, 'invite', { username: 'helper', currentPassword: password });
    activation = issue.activation;
    assert.ok(activation);
    staff = await request(member, 'start', { username: 'helper', activation, password: phrase });
    const code = URI.parse(staff.uri).generate();
    assert.equal((await auth(member, { enrollment: staff.enrollment, code })).profile.role, 'admin');
    assert.equal((await request(member, 'invite', { username: 'third', currentPassword: phrase })).success, false);
    assert.equal((await request(member, 'logs')).success, false);
    assert.equal((await request(visitor, 'start', { username: 'helper', password: phrase, activation })).success, false);
    assert.ok((await request(member, 'logout')).success);
    const login = token => auth(member, { username: 'helper', password: phrase, code: token });
    assert.ok(!(await login(code)).success);
    assert.ok(!(await login('not-a-code')).success);
    assert.ok((await login(staff.codes[0])).success);
    await request(member, 'logout');
    assert.ok(!(await login(staff.codes[0])).success);
    assert.ok((await login(staff.codes[1])).success);
    const end = once(member, 'admin:session-ended');
    assert.ok((await request(owner, 'disable', { username: 'helper', currentPassword: password })).success);
    await end;
    assert.ok(!isAdmin(member.id));
    assert.ok(!(await login(staff.codes[2])).success);
    const renewal = await request(owner, 'reset', { username: 'helper', currentPassword: password });
    assert.ok(renewal.activation !== activation && renewal.activation);
    assert.ok(!(await login(staff.codes[2])).success);
    assert.equal((await request(owner, 'disable', { username: 'rootuser', currentPassword: password })).success, false);
  });

  await t.test('report, protected review, moderation and text restrictions survive another guest identity', async () => {
    const { id } = await chat(visitor, 'send', { text: '待复核消息' });
    assert.ok(id);
    assert.ok((await chat(other, 'report', { id })).id);
    assert.ok((await chat(other, 'report', { id })).error);
    assert.ok((await send(visitor, 'admin:reports')).error);
    const reports = (await send(owner, 'admin:reports')).reports;
    assert.equal(reports[0].text, '待复核消息');
    assert.ok(!('deviceId' in reports[0]));
    const resolve = action => send(owner, 'admin:report-resolve', { roomId: 'lobby', id, action });
    assert.ok((await resolve('dismiss')).success);
    assert.equal((await send(owner, 'admin:reports')).reports.length, 0);
    assert.match((await chat(other, 'report', { id })).error, /已经举报/);
    assert.ok((await resolve('remove')).error);
    assert.ok((await chat(member, 'report', { id })).id);
    assert.equal((await send(owner, 'admin:reports')).reports[0].count, 1);
    assert.ok((await resolve('silence')).success);
    const another = await join('another', 'guest');
    assert.match((await chat(another, 'send', { text: 'retry' })).error, /受限/);
    assert.equal((await send(owner, 'admin:reports')).reports.length, 0);
  });

  await t.test('global disable clears memory and blocks every client including admins', async () => {
    await change('config:chat_links', false);
    assert.match((await chat(other, 'send', { text: 'https://example.org' })).error, /链接/);
    assert.ok((await chat(other, 'send', { text: '安全消息' })).id);
    const interval = once(other, 'config:chat-updated');
    await change('config:chat_interval', 10);
    assert.equal((await interval)[0].chatInterval, 10);
    const update = once(other, 'config:chat-updated');
    await change('config:chat_enabled', false);
    assert.equal((await update)[0].chatEnabled, false);
    assert.equal(getRoom('lobby').messages.length, 0);
    for (const event of ['history', 'send', 'remove', 'report']) {
      assert.match((await chat(owner, event, { text: '测试' })).error, /关闭/);
    }
    await change('config:chat_enabled', true);
    assert.equal((await chat(member, 'history')).messages.length, 0);
  });

  await t.test('changing factors requires fresh proof, retires old codes, and password changes end all sessions', async () => {
    const alternate = await join('alternate');
    const login = (socket, code, secret = password) => auth(socket, { username: 'rootuser', password: secret, code });
    assert.ok((await login(alternate, setup.codes[0])).success);
    assert.equal((await request(owner, 'rotate', { currentPassword: password })).success, false);
    const rotate = await request(owner, 'rotate', { currentPassword: password, code: setup.codes[1] });
    assert.ok(rotate.uri);
    const revoked = once(alternate, 'admin:session-ended');
    assert.ok((await auth(owner, { enrollment: rotate.enrollment, code: URI.parse(rotate.uri).generate() })).success);
    await revoked;
    assert.equal((await login(alternate, setup.codes[2])).success, false);
    assert.ok((await login(alternate, rotate.codes[0])).success);
    const next = randomUUID();
    const ended = [alternate, owner].map(s => once(s, 'admin:session-ended'));
    assert.ok((await request(owner, 'password', { currentPassword: password, password: next })).success);
    await Promise.all(ended);
    assert.equal((await login(owner, rotate.codes[2])).success, false);
    assert.ok((await login(owner, rotate.codes[2], next)).success);
  });

  await t.test('chat settings reload from storage and admin listings exclude credentials', async () => {
    const chatModule = backend('./src/socket/handlers/chat');
    chatModule.updateChatPolicy('config:chat_enabled', false);
    await chatModule.loadChatPolicy();
    assert.deepEqual(chatModule.chatPolicy(), { chatEnabled: true, chatInterval: 10, chatLinks: false });
    const list = await request(owner, 'list');
    assert.equal(list.accounts.length, 2);
    assert.ok(list.accounts.every(row => !row.factor && !row.passwordHash && !row.backups && !row.activationHash));
  });

  await t.test('report flooding returns an explicit limit to the sending client', async () => {
    const fresh = await join('reporter');
    for (let n = 0; n < 5; n++) assert.match((await chat(fresh, 'report', { id: randomUUID() })).error, /已失效/);
    assert.match((await chat(fresh, 'report', { id: randomUUID() })).error, /频繁/);
    const visitorLimit = await request(fresh, 'logs');
    assert.equal(visitorLimit.success, false);
  });

  await t.test('administrative actions have attributable results without secrets, tokens or chat content', async () => {
    const { rows } = await request(owner, 'logs');
    assert.ok(rows.some(row => row.action === 'admin:account-disable' && row.target === 'helper' && row.actor === 'rootuser'));
    assert.ok(rows.some(row => row.action === 'admin:settings-update' && row.outcome === 'ok'));
    assert.ok(rows.some(row => row.action === 'admin:report-resolve' && row.outcome === 'ok'));
    assert.ok(rows.some(row => row.action === 'admin:auth' && row.outcome === 'denied'));
    const denied = await request(owner, 'logs', { outcome: 'denied' });
    assert.ok(denied.rows.length && denied.rows.every(row => row.outcome === 'denied'));
    const older = await request(owner, 'logs', { before: rows[0]._id });
    assert.ok(older.rows.length && older.rows.every(row => row._id < rows[0]._id));
    const data = JSON.stringify(await Audit.find().lean());
    for (const value of [activation, password, phrase, fixture.bootstrap, staff.secret, ...staff.codes, '待复核消息']) {
      assert.ok(!data.includes(value));
    }
  });
});

test('rate windows and normalized duplicate checks are device and network scoped', () => {
  const { chatCheck, normalized, quota } = backend('./src/services/abuseService');
  const body = normalized('Hello World');
  assert.equal(chatCheck('a', 'net', body, 2, 10000), null);
  assert.match(chatCheck('a', 'net', 'again', 2, 10001), /太快/);
  assert.match(chatCheck('a', 'net', normalized('Ｈello\u200b world'), 2, 13000), /重复/);
  assert.equal(chatCheck('a', 'net', body, 2, 42000), null);
  for (let i = 0; i < 6; i++) assert.equal(quota('nickname', 'a', 'net', 100), 0);
  assert.ok(quota('nickname', 'a', 'changed', 200) > 0);
  assert.equal(quota('nickname', 'a', 'net', 60100), 0);
  for (let i = 0; i < 80; i++) quota('report', 'x'+i, 'net', 200);
  assert.ok(quota('report', 'new', 'net', 210) > 0);
});
