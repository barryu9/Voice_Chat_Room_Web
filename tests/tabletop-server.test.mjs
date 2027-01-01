import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { backend, frontend, startTestServer } from './server.mjs';

const { io } = frontend('socket.io-client');

async function receive(socket, event, request, payload) {
  const message = once(socket, event, { signal: AbortSignal.timeout(5000) });
  if (request) socket.emit(request, payload);
  return (await message)[0];
}

test('table commands, membership, private snapshots and guest recovery', async t => {
  const server = await startTestServer();
  const { getRoom } = backend('./src/mediasoup/roomManager');
  const { Table } = backend('./src/games/table');
  const { speech, stage, finish } = backend('./src/games/rules');
  const { muteUsers, isUserMuted } = backend('./src/services/muteService');
  const Snapshot = backend('./src/models/GameSnapshot');
  const Channel = backend('./src/models/Channel');
  const peers = [];
  t.after(async () => {
    for (const p of peers) p.socket.disconnect();
    await server.close();
  });
  async function login(nickname, auth = {gameKinds:['moon','harbor','mystery','inn']}) {
    const socket = io(server.origin, { auth, transports: ['websocket'], reconnection: false, forceNew: true });
    const peer = { socket, views: [] };
    peers.push(peer);
    socket.on('game:state', view => {
      peer.current = view;
      peer.views.push(view);
    });
    socket.on('game:seat', data => { peer.key = data.key; });
    await once(socket, 'connect');
    peer.login = await receive(socket, 'user:login-success', 'user:login', { deviceId: randomUUID(), nickname });
    return peer;
  }
  const join = (peer, id, extra = {}) => receive(peer.socket, 'room:users', 'room:join',
    { roomId: id, tableVersion: 1, ...extra });
  function request(peer, action, extra = {}) {
    const { roomId, id, epoch } = peer.current;
    return { action, roomId, id, epoch, nonce: randomUUID(), ...extra };
  }
  const send = (peer, command) => peer.socket.timeout(5000).emitWithAck('game:act', command);
  async function act(peer, action, extra) {
    assert.deepEqual(await send(peer, request(peer, action, extra)), { success: true });
  }

  const owner = await login('水手');
  const member = await login('旅客');
  const outsider = await login('海鸥');
  const id = 'table-moon';
  const room = getRoom(id);
  await t.test('a cached lobby sees supported rooms only on login, refresh, broadcast and direct join', async () => {
    const legacy = await login('旧访客',{});
    const games = rooms => rooms.filter(r=>r.gameKind).map(r=>r.gameKind);
    assert.deepEqual(games(legacy.login.rooms),['moon','harbor']);
    assert.deepEqual(games((await receive(legacy.socket,'room:list','room:list',{})).rooms),['moon','harbor']);
    assert.match((await receive(legacy.socket,'error','room:join',{roomId:'table-inn',tableVersion:1})).message,/新版/);
    assert.deepEqual(games(owner.login.rooms),['moon','harbor','mystery','inn']);
    const oldList = receive(legacy.socket,'room:list');
    const newList = receive(owner.socket,'room:list');
    backend('./src/socket/handlers/connection').emitToGuests(room.io,'room:list',{rooms:owner.login.rooms});
    assert.deepEqual(games((await oldList).rooms),['moon','harbor']);
    assert.deepEqual(games((await newList).rooms),['moon','harbor','mystery','inn']);
    legacy.socket.disconnect();
  });

  await t.test('old clients cannot enter, room limits and ready checks apply', async () => {
    assert.match((await receive(owner.socket, 'error', 'room:join', { roomId: id })).message, /新版/);
    await join(owner, id);
    assert.equal(owner.current.owner, 1);
    assert.ok(owner.current.schema.skills.length > 0);
    assert.equal(owner.current.me.role, undefined);
    assert.equal(owner.current.audio.mode, 'public');
    assert.match(owner.key, /^[\w-]{43}$/);
    await join(member, id);
    assert.equal(member.current.me.no, 2);
    assert.notEqual(member.current.audio.grant, owner.current.audio.grant);
    assert.ok((await send(member, request(member, 'fill'))).error);
    assert.match((await send(member, request(member, 'ready', { ready: true }))).error, /加入语音/);
    assert.ok((await send(outsider, request(member, 'move', { target: 3 }))).error);
    assert.deepEqual(room.table.state.seats.map(s => s.no), [1, 2]);
    await join(member, 'lobby');
    await room.table.chain;
  });

  await t.test('commands are scoped, duplicate retries are idempotent and roles are private', async () => {
    const options = owner.current.schema.presets[0];
    const old = request(owner, 'fill');
    await act(owner, 'configure', { options });
    assert.equal(owner.current.options.size, 6);
    assert.ok((await send(owner, old)).error);
    const fill = request(owner, 'fill');
    const results = await Promise.all([send(owner, fill), send(owner, fill)]);
    assert.deepEqual(results, [{ success: true }, { success: true }]);
    assert.ok(owner.current.solo);
    assert.equal(owner.current.seats.length, 6);
    await act(owner, 'ready', { ready: true });
    assert.equal(owner.current.phase, 'countdown');
    assert.equal(owner.current.audio.mode, 'locked');
    await act(owner, 'fast');
    const view = owner.current;
    assert.equal(view.phase, 'reveal');
    assert.ok(view.me.role.skill);
    assert.ok(view.seats.every(s => !('role' in s) && !('ticket' in s)));
    assert.ok(!JSON.stringify(view).includes(owner.key));
    assert.ok(!view.result);
    assert.equal((await Snapshot.findById(room.table.key).lean()).state, undefined);
    const privateDoc = await Snapshot.findById(room.table.key).select('+state').lean();
    assert.deepEqual(privateDoc.state.choices, {});
    assert.ok(privateDoc.state.seats.every(s => s.role.skill));
    assert.ok(!JSON.stringify(privateDoc).includes(owner.key));
    assert.match((await receive(outsider.socket, 'error', 'room:join', {
      roomId: id, tableVersion: 1, seatKey: owner.key,
    })).message, /仍在线/);
    assert.equal(outsider.views.length, 0);
    const { rooms } = await receive(member.socket, 'room:list', 'room:list', {});
    const summary = rooms.find(ch => ch.roomId === id).table;
    assert.deepEqual(summary, { kind: 'moon', size: 6, taken: 6, practice: true, status: 'playing' });
    assert.ok(!JSON.stringify(rooms).includes('ticket'));
  });

  await t.test('restart keeps roles, ticket rotation, stale actions and cleanup', async () => {
    const previous = room.table;
    const key = owner.key;
    const role = owner.current.me.role;
    muteUsers(id, [owner.login.userId], true, 60000);
    // Simulate losing contact during a long turn. A service restart in the
    // middle of the reconnect window should preserve the unused time.
    previous.state.until = Date.now() + 45000;
    const disconnected = once(room.io.sockets.sockets.get(owner.socket.id), 'disconnect');
    // An interrupted transport (page refresh), not an explicit leave.
    owner.socket.io.engine.close();
    await disconnected;
    await previous.chain;
    assert.ok(previous.state.until - previous.state.pausedAt > 40000);
    await previous.dispose();
    room.table = new Table(room, await Channel.findById(previous.key).lean());
    await room.table.restore();
    assert.equal(room.table.state.phase, 'reveal');
    assert.equal(room.table.state.pausedAt, previous.state.pausedAt);
    room.table.state.pausedAt -= 30000;
    room.table.state.until -= 30000;
    assert.ok(room.table.idleUntil > Date.now());
    assert.equal(room.table.audio.routes.size, 0);
    const restored = await login('水手');
    assert.match((await receive(restored.socket, 'error', 'room:join', { roomId: id, tableVersion: 1 })).message, /原玩家/);
    await join(restored, id, { seatKey: key });
    assert.notEqual(restored.key, key);
    assert.equal(restored.current.me.no, 1);
    assert.ok(isUserMuted(id, restored.login.userId));
    assert.ok(restored.current.until - Date.now() > 40000);
    assert.equal(room.table.state.pausedAt, undefined);
    assert.deepEqual(restored.current.me.role, role);
    assert.equal(restored.current.owner, 1);
    assert.ok(restored.current.schema);
    assert.equal(room.table.idleUntil, 0);
    assert.match((await receive(outsider.socket, 'error', 'room:join', {
      roomId: id, tableVersion: 1, seatKey: key,
    })).message, /原玩家/);
    const stale = request(restored, 'seen');
    await act(restored, 'seen');
    assert.equal(restored.current.phase, 'night');
    assert.ok((await send(restored, stale)).error);
    await join(restored, 'lobby');
    await room.table.chain;
    assert.equal(room.table.state.phase, 'lobby');
    assert.equal(room.table.state.seats.length, 0);
    assert.equal(await Snapshot.countDocuments({ _id: room.table.key }), 0);
  });

  await t.test('an absent speaker can reclaim the original clock, and deadline wins over a late vote', async () => {
    const speaker = await login('灯芯');
    const listener = await login('石阶');
    await join(speaker, id);
    await join(listener, id);
    await act(speaker, 'fill');
    const { table } = room;
    // The isolated server supplies a known phase, without waiting through
    // real-time voice negotiation and the full introduction.
    const floor = receive(speaker.socket, 'game:state');
    await table.enqueue(async () => {
      const next = structuredClone(table.state);
      table.pack.deal(next);
      table.pack.start(next, Date.now());
      speech(next, 'speech', Date.now(), 1, 60);
      await table.commit(next);
    });
    assert.equal((await floor).speaker, 1);
    const original = table.state.until;
    const disconnected = once(room.io.sockets.sockets.get(speaker.socket.id), 'disconnect');
    speaker.socket.io.engine.close();
    await disconnected;
    await table.chain;
    assert.ok(table.state.until <= Date.now() + 10000);
    assert.equal(table.state.speakerUntil, original);
    assert.equal(table.idleUntil, 0);
    const back = await login('灯芯');
    await join(back, id, { seatKey: speaker.key });
    assert.equal(back.current.until, original);
    assert.equal(back.current.audio.mode, 'floor');
    const vote = receive(back.socket, 'game:state');
    await table.enqueue(async () => {
      const next = structuredClone(table.state);
      stage(next, 'vote', Date.now(), 30);
      next.choices[2] = 3;
      await table.commit(next);
    });
    assert.equal((await vote).phase, 'vote');
    const late = request(back, 'choose', { target: 2 });
    await table.enqueue(() => { table.state.until = Date.now() - 1; });
    assert.match((await send(back, late)).error, /阶段/);
    assert.ok(table.state.seats.find(s => s.no === 2).alive);
    assert.equal(table.state.seats.find(s => s.no === 3).alive, false);
    assert.equal(table.state.record.filter(line => line.includes('首轮投票')).length, 1);
    await Promise.all([join(listener, 'lobby'), join(back, 'lobby')]);
    await table.chain;
    assert.equal(table.state.phase, 'lobby');
  });

  await t.test('temporary protected tables require room credentials regardless of seat proof', async () => {
    const { roomId } = await receive(member.socket, 'user:channel-created', 'user:channel-create', {
      name: '小船', gameKind: 'harbor', password: 'dock-test', maxUsers: 5,
    });
    assert.equal(member.current.roomId, roomId);
    assert.equal(member.current.options.size, 5);
    assert.equal(member.current.me.no, 1);
    assert.match((await receive(outsider.socket, 'error', 'room:join', {
      roomId, seatKey: member.key, tableVersion: 1,
    })).message, /密码/);
    await join(outsider, roomId, { password: 'dock-test' });
    assert.equal(outsider.current.kind, 'harbor');
    assert.equal(outsider.current.me.no, 2);
    await join(member, 'lobby');
    await getRoom(roomId).table.chain;
    assert.equal(getRoom(roomId).table.state.owner, outsider.login.userId);
  });

  await t.test('a spectator cannot take a character or keep an empty game active', async () => {
    const host = await login('掌灯');
    const guest = await login('夜客');
    const roomId = 'table-inn';
    const table = getRoom(roomId).table;
    await join(guest, roomId, { watch: true });
    assert.ok(guest.current.me.ghost);
    assert.equal(guest.current.audio.grant, undefined);
    assert.equal(table.summary().taken, 0);
    assert.equal(table.summary().watching, 1);
    await join(host, roomId);
    assert.equal(host.current.owner, 1);
    await act(host, 'fill');
    await act(host, 'ready', { ready: true });
    await act(host, 'fast');
    await act(host, 'fast');
    await act(host, 'seen');
    await act(host, 'fast');
    const frame = await receive(guest.socket, 'game:state', 'game:sync', { roomId });
    assert.equal(frame.phase, 'explore');
    assert.ok(!frame.me.role && !frame.me.drama.profile && frame.me.ghost);
    assert.match((await receive(guest.socket, 'error', 'room:join', {
      roomId, watch: false, tableVersion: 1, seatKey: guest.key,
    })).message, /席位类型/);
    const original = table.state.id;
    await join(host, 'lobby');
    await table.chain;
    assert.notEqual(table.state.id, original);
    assert.equal(table.state.phase, 'lobby');
    assert.equal(table.summary().watching, 1);
    assert.equal(table.summary().taken, 0);
    assert.equal(await Snapshot.countDocuments({ _id: table.key }), 0);
    await join(guest, 'lobby');
    await table.chain;
    assert.equal(table.summary().watching, 0);
  });

  await t.test('administrator can open a fixed table without changing existing rooms', async () => {
    assert.ok((await receive(member.socket, 'admin:auth-result', 'admin:auth', server.credentials())).success);
    await receive(member.socket, 'admin:channel-created', 'admin:channel-create',
      { roomId: 'test-cinema', gameKind: 'mystery', maxUsers: 5, name: '旧影院' });
    await join(member, 'test-cinema');
    assert.equal(member.current.options.size, 5);
    assert.equal(member.current.kind, 'mystery');
    assert.equal(member.current.schema.script.title, '雨夜末场');
    assert.deepEqual(member.current.schema.presets.map(p => p.size), [4, 5]);
    assert.equal(member.current.me.drama, undefined);
    await receive(member.socket, 'admin:channel-deleted', 'admin:channel-delete', { roomId: 'test-cinema' });
    assert.equal(getRoom('test-cinema'), undefined);
    await receive(member.socket, 'admin:channel-created', 'admin:channel-create',
      { roomId: 'test-dock', gameKind: 'harbor', maxUsers: 7, name: '码头' });
    await join(member, 'test-dock');
    assert.equal(member.current.options.size, 7);
    assert.equal(member.current.kind, 'harbor');
    assert.ok(!getRoom('lobby').table);
  });

  await t.test('a fresh deal invalidates the old seat proof and channel deletion erases the snapshot', async () => {
    const table = getRoom('test-dock').table;
    const old = member.key;
    const oldMatch = member.current.id;
    await act(member, 'fill');
    await act(member, 'ready', { ready: true });
    await act(member, 'fast');
    const result = receive(member.socket, 'game:state');
    await table.enqueue(async () => {
      const finished = structuredClone(table.state);
      finish(finished, Date.now(), '港务局', '全部走私者已被查获');
      await table.commit(finished);
    });
    assert.equal((await result).phase, 'end');
    await act(member, 'again');
    assert.notEqual(member.current.id, oldMatch);
    assert.notEqual(member.key, old);
    assert.equal(member.current.phase, 'lobby');
    assert.equal(member.current.me.role, undefined);
    await act(member, 'ready', { ready: true });
    await act(member, 'fast');
    assert.equal(await Snapshot.countDocuments({ _id: table.key }), 1);
    assert.match((await receive(outsider.socket, 'error', 'room:join', {
      roomId: 'test-dock', tableVersion: 1, seatKey: old,
    })).message, /原玩家/);
    await receive(member.socket, 'admin:channel-deleted', 'admin:channel-delete', { roomId: 'test-dock' });
    assert.equal(await Snapshot.countDocuments({ _id: table.key }), 0);
    assert.equal(getRoom('test-dock'), undefined);
  });
});
