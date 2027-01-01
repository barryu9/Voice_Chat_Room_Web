import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import {
  button, click, command, deadline, guest, snapshot, testSignal, verifyDecoded, waitStage, waitUntil,
} from './tabletop-helpers.mjs';

const count = Number(process.argv[2] ?? 6);
assert.ok(Number.isInteger(count) && count >= 6 && count <= 12);
const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const errors = [];
const frequencies = new Map();
let fixture;
let pages = [];
let room;
let table;
let bySeat;
const mic = page => page.locator('.gt-audio [data-mic-toggle]');
const all = fun => Promise.all(pages.map(fun));

async function connect(kind) {
  const name = kind === 'moon' ? '月隐村' : '雾港议会';
  const roomId = 'table-' + kind;
  room = getRoom(roomId);
  table = room.table;
  await click(pages[0], '入座 · ' + name);
  await button(pages[0], '本桌房规').waitFor();
  const options = (await snapshot(pages[0])).schema.presets.find(p => p.size === count);
  await command(pages[0], 'configure', { options });
  await Promise.all(pages.slice(1).map(page => click(page, '入座 · ' + name)));
  await waitStage(pages, 'lobby');
  await all(page => click(page, '加入语音'));
  await all(page => button(page, '断开语音').waitFor());
  await waitUntil(() => room.producers.size === count && room.consumers.size === count * (count - 1) &&
    [...room.consumers.values()].every(c => !c.instance.paused), 'SFU did not connect all participant pairs', 35000);
  bySeat = new Map(await all(async page => [(await snapshot(page)).me.no, page]));
  assert.equal(bySeat.size, count);
  await all(page => page.evaluate(() => {
    window.observed = [];
    for (const event of ['active-speaker', 'self:muted', 'game:state', 'emoji:received']) {
      window.signal.on(event, data => window.observed.push([event, data]));
    }
  }));
  await verifyMic([]);
  assert.equal(table.state.phase, 'lobby');
  console.log(kind, count, 'users,', room.consumers.size, 'live subscriptions, all initially muted');
}

async function verifyMic(numbers) {
  await waitUntil(async () => {
    const states = await all(page => page.evaluate(() => {
      const m = window.media();
      return { no: window.game().view.me.no, muted: m.isMicMuted, enabled: m.producer?.track?.enabled, pid: m.producer?.id };
    }));
    return states.every(s => {
      const enabled = numbers.includes(s.no);
      const p = room.getProducer(s.pid);
      return p && p.selfMuted === !enabled && p.instance.paused === !enabled && s.muted === !enabled && s.enabled === enabled;
    });
  }, 'local tracks and SFU disagree on open microphones ' + JSON.stringify(numbers), 16000);
}

async function packets(page, id) {
  return page.evaluate(async pid => {
    const c = window.media().consumers.get(pid);
    if (!c) return -1;
    const stat = [...(await c.getStats()).values()].find(s => s.type === 'inbound-rtp' && s.kind === 'audio');
    return stat?.packetsReceived ?? 0;
  }, id);
}

async function checkRoute(source, good, excluded) {
  const pid = await bySeat.get(source).evaluate(() => window.media().producer.id);
  const dest = bySeat.get(good);
  const blocked = bySeat.get(excluded);
  if (blocked) {
    const ack = await blocked.evaluate(id => {
      const c = window.media().consumers.get(id);
      return window.signal.timeout(4000).emitWithAck('consumer:resume', { consumerId: c.id });
    }, pid);
    assert.equal(ack.producerId, pid);
  }
  await delay(270);
  const first = await packets(dest, pid);
  assert.notEqual(first, -1);
  const muted = blocked && await packets(blocked, pid);
  assert.notEqual(muted, -1);
  await waitUntil(async () => (await packets(dest, pid)) >= first + 6, 'allowed receiver got no audio');
  await verifyDecoded(dest, pid, frequencies.get(bySeat.get(source)));
  if (blocked) {
    await delay(240);
    assert.equal(await packets(blocked, pid), muted, 'restricted listener received RTP');
  }
}

function assertForwarding(allowed) {
  const ids = new Map(table.state.seats.map(s => [s.userId, s.no]));
  for (const consumer of room.consumers.values()) {
    const from = ids.get(room.getProducer(consumer.producerId).userId);
    const to = ids.get(room.getUser(consumer.socketId).userId);
    assert.equal(consumer.instance.paused, !allowed(from, to), 'unexpected route ' + from + ' -> ' + to);
  }
}

async function scopedUnmute(page, grant) {
  return page.evaluate(value => window.signal.timeout(5000).emitWithAck('user:mute-self', {
    producerId: window.media().producer.id, muted: false, sequence: 1000000, grant: value,
  }), grant);
}

async function start() {
  const page = pages[0];
  const first = await snapshot(page);
  await mic(page).click();
  await verifyMic([first.me.no]);
  await checkRoute(first.me.no, 2);
  await mic(page).click();
  await verifyMic([]);
  await all(p => p.locator('.gt-auto').click());
  await all(p => click(p, '准备就绪'));
  await waitStage(pages, 'countdown');
  assertForwarding(() => false);
  assert.equal((await scopedUnmute(page, first.audio.grant)).restricted, true);
  await waitStage(pages, 'reveal');
  await verifyMic([]);
  await all(p => command(p, 'seen'));
}

async function moonRound() {
  await connect('moon');
  await start();
  await waitStage(pages, 'night');
  const wolves = table.state.seats.filter(s => s.role.skill === 'hunt').map(s => s.no);
  const others = table.state.seats.filter(s => s.role.skill !== 'hunt').map(s => s.no);
  const [a, b] = wolves;
  const [x] = others;
  const wolf = bySeat.get(a);
  const viewer = bySeat.get(x);
  const oldGrant = (await snapshot(wolf)).audio.grant;
  await verifyMic(wolves);
  assertForwarding((from, to) => wolves.includes(from) && wolves.includes(to));
  await viewer.evaluate(() => { window.observed = []; });
  await mic(wolf).click();
  await wolf.locator('.gt-auto').click();
  await verifyMic(wolves);
  await command(wolf, 'choose', { target: x });
  await checkRoute(a, b, x);
  assert.ok(!(await viewer.evaluate(() => window.observed.some(([event]) =>
    ['active-speaker', 'self:muted', 'game:state'].includes(event)))), 'night action leaked through a public event');
  assert.equal((await snapshot(bySeat.get(b))).me.proposals[a], x);
  assert.deepEqual((await snapshot(viewer)).me.allies, []);
  assert.equal((await scopedUnmute(viewer, oldGrant)).restricted, true);
  await deadline(table);
  await waitStage(pages, 'dawn');
  await verifyMic([]);
  assert.equal((await scopedUnmute(wolf, oldGrant)).restricted, true);
  assertForwarding(() => false);
  await deadline(table);
  await waitStage(pages, 'speech');
  const speakers = table.state.seats.filter(s => s.alive).map(s => s.no);
  for (const n of speakers) {
    assert.equal(table.state.speaker, n);
    await verifyMic([n]);
    assertForwarding(from => from === n);
    const speaker = bySeat.get(n);
    await checkRoute(n, x);
    if (n === speakers[0]) {
      await mic(speaker).click();
      await verifyMic([]);
      assert.equal(await speaker.evaluate(() => window.game().automatic), false);
    }
    await command(speaker, 'pass');
  }
  await waitStage(pages, 'vote');
  await verifyMic([]);
  assertForwarding(() => false);
  console.log('Moon: private night, stale grants rejected, speaker identity verified on', speakers.length, 'decoded turns');
  await leaveTable();
}

async function harborRound() {
  await connect('harbor');
  await start();
  await waitStage(pages, 'watch');
  await deadline(table);
  await waitStage(pages, 'port');
  const numbers = [...bySeat.keys()];
  await verifyMic(numbers);
  const [a, b, c, d] = [1, 2, 3, 4].map(n => bySeat.get(n));
  const oldGrant = (await snapshot(a)).audio.grant;
  await command(a, 'invite', { target: 2 });
  await b.waitForFunction(() => window.game().view.me.request?.from === 1);
  assert.equal((await snapshot(c)).me.request, undefined);
  assert.equal((await snapshot(a)).audio.mode, 'public');
  // Fail precisely the public path from seat 1 to seat 5 as the former
  // enters a cabin. It must be replaced while still denied any audio.
  const listener = bySeat.get(5);
  const publisher = await a.evaluate(() => window.media().producer.id);
  const prior = await listener.evaluate(id => window.media().consumers.get(id).id, publisher);
  const old = room.getConsumer(prior).instance;
  old.pause = async () => { throw new Error('Simulated forwarding change failure'); };
  await click(b, '接受密谈');
  await a.waitForFunction(() => window.game().view.me.partner === 2);
  await verifyMic(numbers);
  assert.equal(old.closed, true);
  await listener.waitForFunction(([pid, previous]) => {
    const media = window.media();
    return media.isConsumed(pid) && media.consumers.get(pid)?.id !== previous;
  }, [publisher, prior]);
  const replaced = await listener.evaluate(id => window.media().consumers.get(id).id, publisher);
  assert.ok(room.getConsumer(replaced).instance.paused);
  assert.equal(room.consumers.size, count * (count - 1));
  // A delayed close cannot tear down the newly-established replacement.
  room.io.sockets.sockets.get(room.getConsumer(replaced).socketId).emit('consumer:closed', {
    consumerId: prior, producerId: publisher, reason: 'table-route',
  });
  assertForwarding((from, to) => (from <= 2) === (to <= 2));
  await checkRoute(1, 2, 5);
  await checkRoute(1, 2, 3);
  await checkRoute(3, 4, 2);
  assert.equal((await scopedUnmute(a, oldGrant)).restricted, true);
  await command(c, 'invite', { target: 4 });
  await d.waitForFunction(() => window.game().view.me.request?.from === 3);
  await command(d, 'accept', { target: 3 });
  await verifyMic(numbers);
  const cabin = n => n <= 2 ? 1 : n <= 4 ? 2 : 3;
  assertForwarding((from, to) => cabin(from) === cabin(to));
  await checkRoute(3, 4, 1);
  const privateGrant = (await snapshot(a)).audio.grant;
  await click(a, '返回甲板');
  await verifyMic(numbers.filter(n => n > 2));
  assert.equal((await snapshot(b)).me.partner, undefined);
  assert.equal(await b.evaluate(() => window.game().automatic), false);
  assert.equal((await scopedUnmute(a, privateGrant)).restricted, true);
  await a.keyboard.down('v');
  await verifyMic(numbers.filter(n => n !== 2));
  await checkRoute(1, 5, 3);
  assert.equal(await listener.evaluate(id => window.media().consumers.get(id).id, publisher), replaced);
  await a.keyboard.up('v');
  await verifyMic(numbers.filter(n => n > 2));
  const previousProducer = await d.evaluate(() => window.media().producer.id);
  // A suspended tab can wake up after the heartbeat expired but before
  // Socket.IO's disconnect callback. This request belongs to the old seat.
  await d.evaluate(async () => {
    const { getRtpCapabilities } = await import('/src/services/mediasoupService.ts');
    const sent = window.afterHeartbeat = [];
    window.signal.onAnyOutgoing(event => sent.push(event));
    const now = Date.now;
    try {
      Date.now = () => now() + 60000;
      window.staleRequest = getRtpCapabilities().then(() => 'sent', e => e.message);
      window.signal.emit('game:sync', { roomId: window.identity().currentRoom });
    } finally {
      Date.now = now;
    }
  });
  await d.waitForFunction(pid => {
    const m = window.media();
    return !!m.producer && m.producer.id !== pid && m.isVoiceConnected && m.isMicMuted && window.game().view.me.no === 4;
  }, previousProducer, { timeout: 25000 });
  const recovery = await d.evaluate(async () => ({ sent: window.afterHeartbeat, stale: await window.staleRequest }));
  const order = recovery.sent.filter(event => ['rtp:getCapabilities', 'user:login', 'room:join', 'game:sync'].includes(event));
  assert.deepEqual(order, ['user:login', 'room:join', 'rtp:getCapabilities'], 'stale commands replayed on new socket');
  assert.match(recovery.stale, /disconnected/i);
  assert.equal((await snapshot(c)).me.partner, undefined);
  await waitUntil(() => room.consumers.size === count * (count - 1), 'incomplete reconnection', 18000);
  await verifyMic(numbers.filter(n => n > 4));
  // Timed moderation ends a cabin for both members. Lifting the restriction
  // must not reopen either side on the public deck.
  const [e, f] = [5, 6].map(n => bySeat.get(n));
  const targetUserId = await f.evaluate(() => window.identity().userId);
  const authorized = await a.evaluate(credentials => new Promise(resolve => {
    window.signal.once('admin:auth-result', reply => resolve(reply.success));
    window.signal.emit('admin:auth', credentials);
  }), server.credentials());
  assert.ok(authorized);
  await command(e, 'invite', { target: 6 });
  await f.waitForFunction(() => window.game().view.me.request?.from === 5);
  await command(f, 'accept', { target: 5 });
  await verifyMic(numbers.filter(n => n > 4));
  await checkRoute(6, 5, 1);
  await a.evaluate(id => { window.signal.emit('admin:mute-target', { targetUserId: id }); }, targetUserId);
  await f.waitForFunction(() => window.media().amIServerMuted && !window.game().view.me.partner);
  await verifyMic(numbers.filter(n => n > 6));
  assert.equal((await snapshot(e)).me.partner, undefined);
  assert.equal((await scopedUnmute(f, (await snapshot(f)).audio.grant)).restricted, true);
  await a.evaluate(id => { window.signal.emit('admin:unmute-target', { targetUserId: id }); }, targetUserId);
  await f.waitForFunction(() => !window.media().amIServerMuted);
  await verifyMic(numbers.filter(n => n > 6));
  await deadline(table);
  await waitStage(pages, 'nominate');
  await verifyMic([]);
  assertForwarding(() => false);
  await all(async p => command(p, 'choose', { target: (await snapshot(p)).me.no === 1 ? 0 : 1 }));
  await waitStage(pages, 'case');
  assert.equal(table.state.speaker, 2);
  await command(b, 'pass');
  await waitStage(pages, 'defend');
  await command(a, 'pass');
  await waitStage(pages, 'verdict');
  await all(p => command(p, 'choose', { target: 0 }));
  await waitStage(pages, 'bulletin');
  console.log('Harbor: closed failed route, restored audio safely, isolated cabins, muted return, PTT, recovery and verdict');
  await leaveTable();
}

async function leaveTable() {
  await all(p => click(p, '离开游戏桌'));
  await all(p => click(p, '确认离桌'));
  await all(p => p.locator('.table-tiles').waitFor());
  await waitUntil(() => !room.producers.size && !room.consumers.size && !room.users.size && !room.transports.size, 'resource leak');
  await table.chain;
  assert.equal(table.state.phase, 'lobby');
  assert.ok((await all(p => p.evaluate(() => !window.game().view && !window.media().isMicMuted &&
    localStorage.getItem('vc_muted') === 'false'))).every(Boolean), 'permanent mute preference changed');
}

async function parallelTables() {
  const moon = getRoom('table-moon');
  const harbor = getRoom('table-harbor');
  const groups = [pages.slice(0, 6), pages.slice(6)];
  await Promise.all([moon, harbor].map(async (current, i) => {
    const group = groups[i];
    const entry = i ? '入座 · 雾港议会' : '入座 · 月隐村';
    await click(group[0], entry);
    await button(group[0], '本桌房规').waitFor();
    const options = (await snapshot(group[0])).schema.presets.find(p => p.size === group.length);
    await command(group[0], 'configure', { options });
    await Promise.all(group.slice(1).map(p => click(p, entry)));
    await waitStage(group, 'lobby');
    await Promise.all(group.map(p => click(p, '加入语音')));
    await waitUntil(() => current.producers.size === 6 && current.consumers.size === 30 &&
      [...current.consumers.values()].every(c => !c.instance.paused), 'concurrent table not connected', 35000);
  }));
  await all(page => page.evaluate(() => { window.observed = []; }));
  await all(page => page.locator('.gt-auto').click());
  await all(page => click(page, '准备就绪'));
  await waitStage(pages, 'reveal');
  await all(page => command(page, 'seen'));
  await Promise.all([waitStage(groups[0], 'night'), waitStage(groups[1], 'watch')]);
  await deadline(harbor.table);
  await waitStage(groups[1], 'port');
  const actors = new Map(await all(async page => [await page.evaluate(() => window.identity().userId), page]));
  const wolves = moon.table.state.seats.filter(s => s.role.skill === 'hunt').map(s => actors.get(s.userId));
  const senders = [...wolves, ...groups[1]];
  await waitUntil(async () => (await all(async page => await page.evaluate(() => window.media().isMicMuted) !==
    senders.includes(page))).every(Boolean), 'table mic grants conflicted', 18000);
  // Both paths have actual sound at the same moment. Every subscription
  // and every private state event must be local to its own table.
  await Promise.all([wolves, groups[1]].map(async ([source, receiver]) => {
    const pid = await source.evaluate(() => window.media().producer.id);
    await verifyDecoded(receiver, pid, frequencies.get(source));
  }));
  for (const [i, current] of [moon, harbor].entries()) {
    const valid = new Set(current.producers.keys());
    const userIds = new Set(current.table.state.seats.map(s => s.userId));
    for (const page of groups[i]) {
      const report = await page.evaluate(() => ({
        peers: [...window.media().consumers.keys()],
        rooms: window.observed.filter(([type]) => type === 'game:state').map(([, v]) => v.roomId),
        speakers: window.observed.filter(([type]) => type === 'active-speaker').flatMap(([, v]) =>
          v.speakers.map(s => s.userId)),
      }));
      assert.equal(report.peers.length, 5);
      assert.ok(report.peers.every(pid => valid.has(pid)));
      assert.ok(report.rooms.length && report.rooms.every(id => id === current.roomId));
      assert.ok(report.speakers.every(id => userIds.has(id)));
    }
  }
  await leaveTable();
  await moon.table.chain;
  assert.equal(moon.table.state.phase, 'lobby');
  assert.equal(moon.consumers.size + moon.producers.size + moon.transports.size + moon.users.size, 0);
  console.log('PASS simultaneous 6 + 6 tables, decoded concurrent private/public speech and isolated events');
}

try {
  fixture = await openBrowser(server.origin);
  pages = await Promise.all(Array.from({ length: count }, (_, i) => guest(fixture, '船员' + (i + 1), '', errors)));
  await all(async (page, index) => frequencies.set(page, await testSignal(page, index)));
  await moonRound();
  await harborRound();
  if (count === 12) await parallelTables();
  assert.deepEqual(errors, []);
  console.log('PASS', count, 'browser peers on two game tables');
} catch (error) {
  console.error('FAILED ' + error.stack, 'phase=' + table?.state.phase, 'errors=', errors.slice(0, 3));
  if (pages.length) console.error('table', await all(async p => {
    const view = await snapshot(p);
    return [view?.me.no, view?.audio.mode, await p.evaluate(() => [window.media().isMicMuted, window.game().automatic])];
  }));
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
