import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { backend, frontend, startTestServer } from './server.mjs';

const { io } = frontend('socket.io-client');

function receive(socket, event, match = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error('Timed out waiting for ' + event));
    }, 5000);
    const handler = data => {
      if (!match(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

function send(socket, request, payload, response, match) {
  const done = receive(socket, response, match);
  socket.emit(request, payload);
  return done;
}

test('isolated MongoDB, Socket.IO and real mediasoup worker', async t => {
  const fixture = await startTestServer();
  const clients = [];
  t.after(async () => {
    for (const socket of clients) socket.disconnect();
    await fixture.close();
  });
  const { getRoom } = backend('./src/mediasoup/roomManager');
  const { getConnection } = backend('./src/socket/handlers/connection');
  const Channel = backend('./src/models/Channel');
  const gameKinds = backend('./src/games/catalog').games.map(pack => pack.id);
  const { getConfig, setConfig } = backend('./src/services/configService');

  async function client() {
    const socket = io(fixture.origin, { auth:{gameKinds}, transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(socket);
    await once(socket, 'connect');
    return socket;
  }
  const login = (socket, name, extra = {}) => send(socket, 'user:login', {
    nickname: name, deviceId: 'device-' + name, ...extra,
  }, 'user:login-success');
  const join = (socket, roomId, password) => send(socket, 'room:join', { roomId, password }, 'room:users');
  const admin = await client();
  const owner = await client();
  const member = await client();
  let adminLogin;
  let ownerLogin;
  let memberLogin;

  await t.test('health and login, with the admin role bound to the logged-in session', async () => {
    assert.equal((await (await fetch(fixture.origin + '/health')).json()).status, 'ok');
    const credentials = fixture.credentials();
    assert.equal((await send(admin, 'admin:auth', credentials, 'admin:auth-result')).success, false);
    adminLogin = await login(admin, 'admin');
    assert.ok(!adminLogin.isAdmin);
    assert.equal((await send(admin, 'admin:auth', credentials, 'admin:auth-result')).success, true);
    ownerLogin = await login(owner, 'owner');
    memberLogin = await login(member, 'member');
    const online = await send(admin, 'online-users:get', {}, 'online-users', result => result.users.length === 3);
    assert.ok(online.users.every(user => !('recoveryToken' in user) && !('legacyDeviceId' in user)));
    for (const user of online.users) assert.ok(!('deviceId' in user) && !('socketId' in user));
    assert.match(memberLogin.deviceId, /^guest-[A-Za-z0-9_-]{43}$/);
    assert.ok(!JSON.stringify(online).includes('device-member'));
    assert.equal(online.users.find(user => user.userId === memberLogin.userId).nickname, 'member');
    const { initGuestIdentity, deviceAlias } = backend('./src/services/guestIdentity');
    await initGuestIdentity();
    assert.equal(deviceAlias('device-member'), memberLogin.deviceId);
    const config = await send(admin, 'admin:config-getall', {}, 'admin:config-list');
    assert.ok(!Object.keys(config.config).some(key => key.includes('private:')));
    const diagnostics = await send(admin, 'admin:diagnostics-get', {}, 'admin:diagnostics');
    assert.deepEqual(memberLogin.rooms.filter(r => !r.gameKind).map(r => r.roomId), ['lobby', 'music', 'gaming']);
    assert.deepEqual(memberLogin.rooms.filter(r => r.gameKind).map(r => r.gameKind), gameKinds);
    assert.ok(memberLogin.rooms.some(r => r.roomId==='table-campus' && r.gameKind==='campus'));
    assert.equal(diagnostics.totals.rooms, memberLogin.rooms.length);
    assert.ok(Number.isFinite(diagnostics.workerResponseMs));
    assert.deepEqual(diagnostics.protocols, { udp: 0, tcp: 0, pending: 0 });
  });

  await t.test('invalid input and repeated joins do not disrupt other users or orphan transports', async () => {
    await join(owner, 'lobby');
    const room = getRoom('lobby');
    const params = await owner.timeout(3000).emitWithAck('transport:create', { roomId: 'lobby', direction: 'producer' });
    assert.ok(params.transportId);
    assert.deepEqual(params.iceCandidates.map(candidate => candidate.protocol).sort(), ['tcp', 'udp']);
    for (const candidate of params.iceCandidates) {
      assert.equal(candidate.address ?? candidate.ip, '127.0.0.1');
      assert.ok(candidate.port >= 40000 && candidate.port <= 49999);
    }
    await join(owner, 'lobby');
    assert.equal(room.transports.size, 1);
    assert.equal(room.users.size, 1);
    await join(member, 'lobby');
    assert.equal(room.ownedTransport(member.id, params.transportId), null);
    assert.equal(room.ownedTransport(owner.id, params.transportId, 'consumer'), null);
    const restart = socket => socket.timeout(3000).emitWithAck('transport:restart-ice', { transportId: params.transportId });
    assert.ok((await restart(member)).error);
    assert.deepEqual(room.getTransport(params.transportId).iceParameters, params.iceParameters);
    const restarted = await restart(owner);
    assert.ok(restarted.iceParameters.usernameFragment);
    assert.notEqual(restarted.iceParameters.usernameFragment, params.iceParameters.usernameFragment);
    assert.ok((await member.timeout(3000).emitWithAck('transport:create', { roomId: 'gaming', direction: 'producer' })).error);
    assert.ok((await owner.timeout(3000).emitWithAck('consumer:create', {})).error);
    assert.equal(getRoom('gaming').transports.size, 0);
    const failed = await send(admin, 'admin:channel-delete', { roomId: 'lobby' }, 'error');
    assert.equal(failed.event, 'admin:channel-delete');
    assert.equal(room.users.size, 2);
    assert.equal(room.transports.size, 1);
    owner.emit('producer:close', { transportId: params.transportId });
    await owner.timeout(3000).emitWithAck('rtp:getCapabilities', {});
    assert.equal(room.transports.size, 0);
  });

  let roomId;
  await t.test('temporary password room, private serialization, correct live counts and owner-only editing', async () => {
    const publicRoster = receive(member, 'online-users', data =>
      data.users.some(u => u.userId === ownerLogin.userId && !u.roomId));
    const created = await send(owner, 'user:channel-create', {
      name: '临时', maxUsers: 2, password: 'room-test', audioBitrate: 48,
    }, 'user:channel-created');
    roomId = created.roomId;
    const { rooms } = await send(member, 'room:list', {}, 'room:list', result => result.rooms.some(ch => ch.roomId === roomId));
    const channel = rooms.find(ch => ch.roomId === roomId);
    assert.equal(channel.creatorUserId, ownerLogin.userId);
    assert.equal(channel.onlineCount, 1);
    assert.equal(channel.hasPassword, true);
    const ownerStatus = data => data.users.find(user => user.userId === ownerLogin.userId);
    const readOwner = async client => ownerStatus(await send(client, 'online-users:get', {}, 'online-users'));
    assert.equal(ownerStatus(await publicRoster).roomId, null);
    assert.equal((await readOwner(member)).roomId, null);
    assert.equal((await readOwner(admin)).roomId, roomId);
    assert.equal((await readOwner(owner)).roomId, roomId);
    for (const field of ['password', 'passwordText', 'creatorDeviceId']) assert.ok(!(field in channel));
    assert.ok((await Channel.findOne({ roomId })).password.startsWith('scrypt-v1$'));
    await send(member, 'user:channel-update', { roomId, name: '修改' }, 'user:channel-error');
    await send(owner, 'user:channel-update', { roomId, name: '修改', voiceChangerEnabled: false }, 'user:channel-updated');
    assert.equal(getRoom(roomId).name, '修改');
    const required = await send(member, 'room:join', { roomId }, 'error');
    assert.match(required.message, /密码/);
    assert.equal(getRoom(roomId).passwordAttempts.size, 0);
    assert.equal((await send(member, 'room:join', { roomId, password: 'invalid' }, 'error')).event, 'room:join');
    assert.equal(getConnection(member.id).currentRoom, 'lobby');
    await join(member, roomId, 'room-test');
    assert.equal((await readOwner(member)).roomId, roomId);
    assert.equal(getRoom(roomId).users.size, 2);
    assert.equal((await send(admin, 'room:join', { roomId }, 'error')).event, 'room:join');
  });

  const action = (socket, event, data = {}) => socket.timeout(3000).emitWithAck(event, { roomId, ...data });
  await t.test('private invitations respect membership, ownership, expiry, kicks and capacity', async () => {
    const params = { minutes: 5, uses: 2 };
    assert.ok((await action(admin, 'invite:list')).error);
    assert.ok((await action(member, 'invite:create', params)).error);
    assert.ok((await action(owner, 'invite:create', { ...params, uses: -1 })).error);
    const created = await action(owner, 'invite:create', params);
    const { token, id } = created.invites[0];
    assert.match(token, /^[\w-]{32}$/);
    assert.equal((await action(member, 'invite:list')).invites.length, 0);
    assert.ok((await action(member, 'invite:revoke', { id })).error);
    assert.ok((await action(owner, 'invite:list', { roomId: 'lobby' })).error);
    const outsider = await client();
    const outsiderLogin = await login(outsider, 'outsider');
    const attempt = () => send(outsider, 'room:join', { roomId, invite: token }, 'error');
    assert.match((await attempt()).message, /已满/);
    const room = getRoom(roomId);
    const { kickUser, unkickUser } = backend('./src/services/kickService');
    kickUser(room, outsiderLogin.deviceId, 'outsider', 30000);
    assert.match((await attempt()).message, /后可重新加入/);
    unkickUser(roomId, outsiderLogin.deviceId);
    assert.equal(room.invites.get(token).remaining, 2);
    await send(owner, 'user:channel-update', { roomId, maxUsers: 5 }, 'user:channel-updated');
    room.invites.get(token).expiresAt = Date.now() - 1;
    assert.match((await attempt()).message, /邀请/);
    assert.ok(!room.invites.size);
    const revoked = (await action(owner, 'invite:create', params)).invites[0];
    assert.deepEqual((await action(owner, 'invite:revoke', { id: revoked.id })).invites, []);
    assert.match((await send(outsider, 'room:join', { roomId, invite: revoked.token }, 'error')).message, /邀请/);
    assert.equal(getConnection(outsider.id).currentRoom, null);
    outsider.disconnect();
  });

  await t.test('a one-use invite admits exactly one simultaneous guest, admins may revoke and password resets invalidate', async () => {
    const params = { minutes: 30, uses: 1 };
    const invite = (await action(owner, 'invite:create', params)).invites[0].token;
    const visitors = [await client(), await client()];
    await Promise.all(visitors.map((socket, i) => login(socket, 'invited' + i)));
    const results = await Promise.all(visitors.map(socket => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('missing join result')), 4000);
      const finish = value => { clearTimeout(timer); resolve(value); };
      socket.once('error', error => finish(error.message));
      socket.once('room:users', data => finish(data.roomId));
      socket.emit('room:join', { roomId, invite });
    })));
    assert.equal(results.filter(item => item === roomId).length, 1);
    assert.ok(results.some(item => item.includes('邀请')));
    assert.equal(getRoom(roomId).invites.size, 0);
    await Promise.all(visitors.map(socket => join(socket, 'gaming')));
    visitors.forEach(socket => socket.disconnect());
    await join(admin, roomId);
    const adminInvite = (await action(admin, 'invite:create', params)).invites[0];
    assert.ok(adminInvite.token);
    assert.ok(!('token' in (await action(owner, 'invite:list')).invites[0]));
    assert.ok(!(await action(owner, 'invite:revoke', { id: adminInvite.id })).error);
    await action(admin, 'invite:create', params);
    await join(admin, 'lobby');
    await send(owner, 'user:channel-update', { roomId, maxUsers: 2, password: 'room-test' }, 'user:channel-updated');
    assert.equal(getRoom(roomId).invites.size, 0);
  });

  await t.test('temporary chat uses the real sender, honors room isolation, rate limits, deletion and mute', async () => {
    const room = getRoom(roomId);
    const outside = [];
    const observe = data => outside.push(data);
    admin.on('chat:update', observe);
    assert.ok((await action(admin, 'chat:history')).error);
    assert.ok((await action(admin, 'chat:send', { text: 'hi' })).error);
    for (const text of [' ', 'A'.repeat(301), '\u0000', 42]) {
      assert.ok((await action(owner, 'chat:send', { text })).error);
    }
    const incoming = receive(member, 'chat:update');
    const text = '游戏号 1234 https://example.org/ <b>hello</b>';
    const sent = await action(owner, 'chat:send', { text, nickname: 'fake', userId: 'fake' });
    const { message } = await incoming;
    assert.equal(message.id, sent.id);
    assert.equal(message.nickname, 'owner');
    assert.equal(message.userId, ownerLogin.userId);
    assert.equal(message.text, text);
    assert.ok(!('deviceId' in message));
    assert.equal(message.expiresAt - message.sentAt, 1800000);
    assert.match((await action(owner, 'chat:send', { text })).error, /太快/);
    assert.deepEqual((await action(member, 'chat:history')).messages, [message]);
    assert.ok((await action(member, 'chat:remove', { id: sent.id })).error);
    const removed = receive(member, 'chat:update', data => data.removed === sent.id);
    await action(owner, 'chat:remove', { id: sent.id });
    await removed;
    const { muteUsers, unmuteUsers } = backend('./src/services/muteService');
    muteUsers(roomId, [memberLogin.userId], true, 10000);
    assert.match((await action(member, 'chat:send', { text })).error, /禁言/);
    unmuteUsers(roomId, [memberLogin.userId]);
    const sentByGuest = await action(member, 'chat:send', { text: 'hello' });
    assert.equal((await action(owner, 'chat:remove', { id: sentByGuest.id })).id, sentByGuest.id);
    assert.equal(room.messages.length, 0);
    assert.deepEqual(outside, []);
    admin.off('chat:update', observe);
  });

  await t.test('history is capped, pruned at expiration and cleared after the last user leaves', async () => {
    const alone = await client();
    await login(alone, 'reader');
    const id = 'music';
    await join(alone, id);
    const room = getRoom(id);
    // Seed older rows without sending a burst through the live slow-mode limit.
    const first = await action(alone, 'chat:send', { roomId: id, text: '50' });
    assert.ok(first.id);
    const latest = room.messages[0];
    room.messages = Array.from({ length: 50 }, (_, i) => ({ ...latest, id: 'row' + i, text: String(i) }));
    const extra = await client();
    await login(extra, 'reader2');
    await join(extra, id);
    assert.ok((await action(extra, 'chat:send', { roomId: id, text: '51' })).id);
    await join(extra, 'lobby');
    extra.disconnect();
    assert.equal(room.messages.length, 50);
    assert.equal(room.messages[0].text, '1');
    room.messages[0].expiresAt = Date.now() - 1;
    assert.equal((await action(alone, 'chat:history', { roomId: id })).messages.length, 49);
    await join(alone, 'lobby');
    assert.equal(room.messages.length, 0);
    assert.equal(room.messageTimer, null);
    assert.ok((await action(alone, 'chat:history', { roomId: id })).error);
    alone.disconnect();
  });

  let restored;
  await t.test('a full password room preserves a reserved seat and identity during recovery', async () => {
    const token = memberLogin.recoveryToken;
    const disconnected = once(member, 'disconnect');
    fixture.io.sockets.sockets.get(member.id).conn.close();
    await disconnected;
    restored = await client();
    const result = await login(restored, 'member', { recoverSession: true, recoveryToken: token });
    assert.equal(result.userId, memberLogin.userId);
    assert.equal(result.recoveredRoom, roomId);
    await join(restored, roomId);
    assert.equal(getRoom(roomId).users.size, 2);
    assert.ok(getRoom(roomId).users.has(restored.id));
  });

  await t.test('only the original session can restore admin privileges', async () => {
    const second = await client();
    const result = await login(second, 'admin', { recoverSession: true });
    assert.notEqual(result.userId, adminLogin.userId);
    assert.equal(result.isAdmin, false);
    assert.equal(admin.connected, true);
    second.disconnect();
  });

  await t.test('admin changes to an occupied channel preserve membership and update its runtime ID', async () => {
    await send(admin, 'admin:channel-create', { roomId: 'demo', name: '测试频道', maxUsers: 2 }, 'admin:channel-created');
    await join(admin, 'demo');
    const change = receive(admin, 'room:info-updated', data => data.roomId === 'demo');
    await send(admin, 'admin:channel-update', {
      roomId: 'demo', newRoomId: 'renamed', name: '新频道', maxUsers: 3, audioBitrate: 64,
    }, 'admin:channel-updated');
    assert.equal((await change).newRoomId, 'renamed');
    assert.equal(getConnection(admin.id).currentRoom, 'renamed');
    assert.equal(getRoom('demo'), undefined);
    assert.equal(getRoom('renamed').users.size, 1);
    await send(admin, 'admin:channel-delete', { roomId: 'renamed' }, 'admin:channel-deleted');
    assert.equal(getConnection(admin.id).currentRoom, null);
    assert.equal(getRoom('renamed'), undefined);
  });

  await t.test('server mute, unmute and deletion clear membership and release the router', async () => {
    const room = getRoom(roomId);
    const target = { targetDeviceId: memberLogin.deviceId };
    const muted = receive(restored, 'user:server-muted');
    owner.emit('admin:mute-target', target);
    assert.equal((await muted).userId, memberLogin.userId);
    assert.equal(room.mutes.get(memberLogin.userId).byAdmin, false);
    const unmuted = receive(restored, 'user:server-unmuted');
    owner.emit('admin:unmute-target', target);
    assert.equal((await unmuted).userId, memberLogin.userId);
    assert.equal(room.mutes.size, 0);
    const closed = receive(restored, 'room:closed');
    await send(owner, 'user:channel-delete', { roomId }, 'user:channel-deleted');
    assert.equal((await closed).roomId, roomId);
    assert.equal(room.router.closed, true);
    assert.equal(getRoom(roomId), undefined);
    assert.equal(getConnection(restored.id).currentRoom, null);
  });
  await t.test('live configuration, settings validation and concurrent channel quota', async () => {
    const key = 'config:user_channel_max_per_device';
    const broadcast = receive(restored, 'user:channel-config', result => result.maxPerDevice === 1);
    await send(admin, 'admin:settings-update', { key, value: 1 }, 'admin:settings-updated');
    await broadcast;
    const invalid = await send(admin, 'admin:settings-update', { key, value: -8 }, 'error');
    assert.equal(invalid.event, 'admin:settings-update');
    assert.equal(await getConfig(key), 1);
    const created = receive(owner, 'user:channel-created');
    const refused = receive(owner, 'user:channel-error');
    owner.emit('user:channel-create', { name: '甲' });
    owner.emit('user:channel-create', { name: '乙' });
    const [{ roomId: id }] = await Promise.all([created, refused]);
    assert.equal(await Channel.countDocuments({ type: 'user' }), 1);
    await send(owner, 'user:channel-create', { name: '丙' }, 'user:channel-error');
    assert.equal(await Channel.countDocuments({ type: 'user' }), 1);
    await send(owner, 'user:channel-delete', { roomId: id }, 'user:channel-deleted');
  });

  await t.test('timed moderation follows a rename, notifies every peer and blocks immediate re-entry', async () => {
    const original = 'timeout';
    const next = 'renamed-timeout';
    const target = { targetDeviceId: memberLogin.deviceId };
    await send(admin, 'admin:channel-create', { roomId: original, name: '限时' }, 'admin:channel-created');
    await join(admin, original);
    await join(restored, original);
    await setConfig('config:mute_duration', 0.01);
    const expiry = receive(restored, 'user:server-unmuted');
    const muted = receive(restored, 'user:server-muted');
    admin.emit('admin:mute-target', target);
    assert.equal((await muted).byAdmin, true);
    await send(admin, 'admin:channel-update', { roomId: original, newRoomId: next }, 'admin:channel-updated');
    assert.ok(getRoom(next).mutes.has(memberLogin.userId));
    const cleared = receive(admin, 'user:server-muted-list', list => list.muted.length === 0);
    assert.equal((await expiry).userId, memberLogin.userId);
    await cleared;
    assert.equal(getRoom(next).mutes.size, 0);
    const kicked = receive(restored, 'user:kicked');
    admin.emit('admin:kick', target);
    await kicked;
    assert.match((await send(restored, 'room:join', { roomId: next }, 'error')).message, /踢出/);
    await send(admin, 'admin:channel-delete', { roomId: next }, 'admin:channel-deleted');
    await setConfig('config:mute_duration', 1);
  });

  await t.test('room moderation selects a single session when visitors share a name and device', async () => {
    const first = await client();
    const second = await client();
    const other = await client();
    const a = await login(first, '同名访客');
    const b = await login(second, '同名访客');
    const c = await login(other, '同名访客');
    assert.equal(a.deviceId, b.deviceId);
    assert.equal(b.deviceId, c.deviceId);
    assert.notEqual(a.userId, b.userId);
    const id = 'session-actions';
    await send(admin, 'admin:channel-create', { roomId: id, name: '多人管理' }, 'admin:channel-created');
    await join(admin, id);
    await join(first, id);
    await join(second, id);
    await join(other, 'lobby');
    const room = getRoom(id);
    const ambiguous = await send(admin, 'admin:mute-target', { targetDeviceId: a.deviceId }, 'error');
    assert.match(ambiguous.message, /多位成员/);
    assert.equal(room.mutes.size, 0);
    const selected = { targetUserId: b.userId };
    const muted = receive(second, 'user:server-muted');
    admin.emit('admin:mute-target', selected);
    assert.equal((await muted).userId, b.userId);
    assert.deepEqual([...room.mutes.keys()], [b.userId]);
    const restored = receive(second, 'user:server-unmuted');
    admin.emit('admin:unmute-target', selected);
    assert.equal((await restored).userId, b.userId);
    assert.equal(room.mutes.size, 0);
    const wrongRoom = await send(admin, 'admin:kick', { targetUserId: c.userId }, 'error');
    assert.match(wrongRoom.message, /离开频道/);
    const kicked = receive(second, 'user:kicked');
    admin.emit('admin:kick', selected);
    await kicked;
    assert.equal(getConnection(second.id).currentRoom, null);
    assert.equal(getConnection(first.id).currentRoom, id);
    assert.equal(getConnection(other.id).currentRoom, 'lobby');
    assert.ok(room.users.has(first.id));
    assert.match((await send(second, 'room:join', { roomId: id }, 'error')).message, /踢出/);
    await send(admin, 'admin:channel-delete', { roomId: id }, 'admin:channel-deleted');
    for (const visitor of [first, second, other]) visitor.disconnect();
  });

  await t.test('announcements are acknowledged, readable and removable', async () => {
    const updated = receive(owner, 'announcements:updated', data => data.announcements.length === 1);
    const result = await send(admin, 'admin:announcement-create', { message: '测试消息' }, 'admin:announcement-created');
    assert.equal((await updated).announcements[0].message, '测试消息');
    await send(admin, 'admin:announcement-delete', { id: result.id }, 'admin:announcement-deleted');
    assert.equal((await backend('./src/services/channelService').getAnnouncements()).length, 0);
  });

  await t.test('logout and a new nickname on the same socket create a new identity', async () => {
    const guest = await client();
    const first = await login(guest, 'before');
    const owned = await send(guest, 'user:channel-create', { name: '归属' }, 'user:channel-created');
    guest.emit('user:logout');
    const second = await login(guest, 'after');
    assert.notEqual(first.userId, second.userId);
    await send(guest, 'user:channel-update', { roomId: owned.roomId, name: '越权' }, 'user:channel-error');
    assert.equal(getRoom(owned.roomId).name, '归属');
    await send(admin, 'admin:channel-delete', { roomId: owned.roomId }, 'admin:channel-deleted');
    guest.disconnect();
  });

  await t.test('legacy device bans still apply and can be removed without sending the original ID', async () => {
    const Ban = backend('./src/models/Ban');
    await Ban.create({ deviceId: 'device-legacy', nickname: 'legacy' });
    const guest = await client();
    const failed = await send(guest, 'user:login', { nickname: 'legacy', deviceId: 'device-legacy' }, 'user:login-error');
    assert.match(failed.message, /封禁/);
    const { bans } = await send(admin, 'admin:banlist', {}, 'admin:banlist');
    assert.equal(bans.length, 1);
    assert.ok(!JSON.stringify(bans).includes('device-legacy'));
    await send(admin, 'admin:unban', { deviceId: bans[0].deviceId }, 'admin:unbanned');
    const who = await login(guest, 'legacy');
    assert.notEqual(who.deviceId, 'device-legacy');
    guest.disconnect();
  });

  await t.test('ban persistence precedes disconnection and unban has its own ACK', async t => {
    const guest = await client();
    const who = await login(guest, 'moderated');
    const payload = { targetDeviceId: who.deviceId };
    await join(guest, 'lobby');
    const Ban = backend('./src/models/Ban');
    t.mock.method(Ban, 'findOneAndUpdate', async () => { throw new Error('test write failure'); }, { times: 1 });
    assert.equal((await send(admin, 'admin:ban', payload, 'error')).event, 'admin:ban');
    assert.ok(guest.connected && getRoom('lobby').users.has(guest.id));
    const disconnected = once(guest, 'disconnect');
    await send(admin, 'admin:ban', payload, 'admin:banned');
    await disconnected;
    const { bans } = await send(admin, 'admin:banlist', {}, 'admin:banlist');
    assert.ok(bans.some(ban => ban.deviceId === who.deviceId));
    const result = await send(admin, 'admin:unban', { deviceId: who.deviceId }, 'admin:unbanned');
    assert.equal(result.deviceId, who.deviceId);
    assert.equal((await send(admin, 'admin:banlist', {}, 'admin:banlist')).bans.length, 0);
  });
});
