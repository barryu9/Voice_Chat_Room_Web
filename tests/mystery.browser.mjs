import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import {
  button, click, command, deadline, lineDeadline, guest, snapshot, testSignal, verifyDecoded, waitStage, waitUntil,
} from './tabletop-helpers.mjs';

const count = Number(process.argv[2] ?? 4);
assert.ok([4, 5, 6].includes(count));
const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const room = getRoom('table-mystery');
const table = room.table;
const errors = [];
const pages = [];
const all = fun => Promise.all(pages.map(fun));
const stage = phase => waitStage(pages, phase);
const map = (page, name) => page.locator('.dr-map[data-map="' + name + '"]').waitFor();
const position = page => page.evaluate(() => window.game().motion.figures.find(p => p.no === window.game().view.me.no));
const mic = page => page.locator('.gt-audio [data-mic-toggle]');
let fixture;
let hz;
const shots = fileURLToPath(new URL('../local-audio-review/table-shots/', import.meta.url));
async function snap(page, name, w, h) {
  await page.mouse.move(2, 2);
  if (w) await page.setViewportSize({ width: w, height: h });
  await delay(310);
  if (process.env.TABLE_SHOTS) await page.screenshot({ path: shots + 'dr-' + name + '.png' });
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll(
    '.dr-closeup,.dr-closeup>header,.dr-closeup>footer,.gt-main,.gt-arena,.dr-screen,.dr-lobby,.dr-explore,.dr-stage,.dr-room-head,.dr-hints,.dr-council,.dr-paper,.dr-inspector>.gt-actions'
  )).filter(el => el.scrollWidth > el.clientWidth + 2).map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, [], name + ' horizontal clipping ' + JSON.stringify(overflow));
}
async function next(phase) {
  await deadline(table);
  await stage(phase);
}
async function assemble() {
  if (!table.state.data.gather) await next('explore');
  await all(page => page.getByText('即将集合').waitFor());
  await next('gather');
  await readyMic(() => false);
  await next('discuss');
}
async function readyMic(allowed) {
  await waitUntil(async () => (await all(async (page, i) => {
    const state = await page.evaluate(() => {
      const m = window.media();
      return { muted: m.isMicMuted, enabled: m.producer?.track?.enabled, pid: m.producer?.id };
    });
    const p = room.getProducer(state.pid);
    return p && state.enabled === allowed(i) && p.instance.paused !== allowed(i) && state.muted !== allowed(i);
  })).every(Boolean), 'tracks in ' + table.state.phase, 14000);
}
async function packets(page, pid) {
  return page.evaluate(async id => {
    const c = window.media().consumers.get(id);
    if (!c) throw Error('missing receiver');
    const stats = await c.getStats();
    return [...stats.values()].find(s => s.type === 'inbound-rtp' && s.kind === 'audio')?.packetsReceived || 0;
  }, pid);
}
async function audioMatrix(allowed) {
  const pids = await all(p => p.evaluate(() => window.media().producer.id));
  const pairs = [];
  for (const [to, dest] of pages.entries()) {
    for (const [from, pid] of pids.entries()) {
      if (from === to) continue;
      const id = await dest.evaluate(pid => window.media().consumers.get(pid)?.id, pid);
      const recv = room.consumers.get(id);
      assert.equal(recv.instance.paused, !allowed(from, to), 'wrong route ' + from + ' to ' + to);
      pairs.push({ dest, from, to, pid });
    }
  }
  await delay(400);
  const start = await Promise.all(pairs.map(p => packets(p.dest, p.pid)));
  await delay(650);
  await Promise.all(pairs.map(async ({ dest, from, to, pid }, i) => {
    const got = await packets(dest, pid) - start[i];
    if (!allowed(from, to)) assert.equal(got, 0, 'blocked RTP from ' + from + ' to ' + to);
    else {
      assert.ok(got > 3, 'missing RTP from ' + from + ' to ' + to);
      await verifyDecoded(dest, pid, hz[from]);
    }
  }));
}
async function throughDoor(page, dest) {
  await page.locator('.dr-door').click();
  await map(page, dest);
}
async function inspect(page, at, clue) {
  await page.locator('[data-at="' + at + '"]').click();
  const panel = page.locator('.dr-closeup');
  await panel.locator('[data-detail-action="uncover"]').click();
  await panel.locator('[data-detail-action="take"]').waitFor();
  await panel.locator('.dr-hint-toggle').click();
  await snap(page, 'close-' + at);
  if (at === 'locker') {
    await panel.locator('[data-tool="key"]').dragTo(panel.locator('[data-detail-action="take"]'));
  } else {
    await panel.locator('[data-detail-action="take"]').click();
  }
  await page.waitForFunction(id => window.game().view.me.drama.evidence.some(c => c.id === id), clue);
  await click(page,'收进背包');
  if (at === 'locker') await snap(page, 'close-unlocked');
  await click(page,'返回地图');
}

try {
  fixture = await openBrowser(server.origin);
  const a = await guest(fixture, '海盐', '', errors);
  pages.push(a);
  await click(a, '入座 · 雨夜末场');
  await snap(a, 'lobby');
  await snap(a, 'mobile-lobby', 844, 390);
  await a.setViewportSize({ width: 1366, height: 800 });
  await click(a, '本桌房规');
  await a.getByLabel('游戏人数').selectOption(String(count));
  await a.getByLabel('每幕探索').fill('3600');
  await a.getByLabel('集中讨论').fill('1800');
  await click(a, '应用房规');
  await a.locator('.dr-seats[data-size="' + count + '"]').waitFor();
  pages.push(...await Promise.all(['清禾', '柏木', '夏至', '桃枝', '月光'].slice(0, count - 1)
    .map(n => guest(fixture, n, 'table-mystery', errors))));
  const [, b, c, d] = pages;
  hz = await all(testSignal);
  await all(page => click(page, '加入语音'));
  await all(page => button(page, '断开语音').waitFor());
  await waitUntil(() => room.producers.size === count && room.consumers.size === count * (count - 1),
    'missing voice routes', 30000);
  await all(p => p.locator('.gt-auto').click());
  await all(p => click(p, '准备就绪'));
  await stage('opening');
  await readyMic(() => false);
  assert.ok((await all(snapshot)).every(v => !v.me.role && !v.me.drama.profile));
  await snap(a, 'opening');
  while (!table.state.speaker && table.state.phase === 'opening') await lineDeadline(table);
  const reader = async () => {
    const views = await all(snapshot);
    const i = views.findIndex(v => v.me.no === table.state.speaker);
    assert.ok(i >= 0);
    await readyMic(n => n === i);
    await button(pages[i], '结束朗读').waitFor();
    await audioMatrix(n => n === i);
    return pages[i];
  };
  const firstReader = await reader();
  await snap(firstReader,'read-aloud');
  await snap(firstReader,'line-mobile',667,375);
  await firstReader.setViewportSize({width:1366,height:800});
  const listener = pages.find(p => p !== firstReader);
  assert.equal(await button(listener,'跳过').count(),0);
  await assert.rejects(command(listener,'skipLine'));
  await click(firstReader,'结束朗读');
  await waitUntil(() => table.state.data.line===5, 'next scripted line');
  const secondReader = await reader();
  assert.notEqual(firstReader,secondReader);
  await click(secondReader,'跳过');
  await readyMic(() => false);
  await next('read');
  console.log('Role dialogue: only the current speaker reached every receiver, hands-off after finish and skip.');
  const views = await all(snapshot);
  assert.equal(new Set(views.map(v => v.me.role.skill)).size, count);
  const culprit = views.findIndex(v => v.me.role.side === '凶手');
  const innocent = views.findIndex(v => v.me.role.side === '平民');
  const player = pages[innocent];
  await all(p => click(p, '拆开剧本'));
  await snap(player, 'script');
  await click(player, '时间线');
  await snap(player, 'timeline', 844, 390);
  await player.setViewportSize({ width: 1280, height: 780 });
  await all(p => click(p, '我已读完'));
  await stage('scene');
  await snap(a, 'scene');
  // The old grant can expire while its automatic unmute is in flight.
  // Hold just that request, then reach the real fence before the new snapshot.
  while (!table.state.speaker && table.state.phase === 'scene') await lineDeadline(table);
  const actor = (await all(snapshot)).findIndex(v => v.me.no === table.state.speaker);
  await readyMic(i=>i===actor);
  const speaker = pages[actor];
  await speaker.evaluate(async () => {
    const mic = await import('/src/services/microphoneService.ts');
    await mic.requestMicrophone(true,true);
    const send = window.signal.emitWithAck.bind(window.signal);
    window.signal.emitWithAck = (...args) => {
      if (args[0] !== 'user:mute-self' || args[1].muted) return send(...args);
      window.signal.emitWithAck = send;
      return new Promise(resolve => { window.releaseResume = () => resolve(send(...args)); });
    };
    window.resume = mic.requestMicrophone(false,true);
  });
  await table.enqueue(() => table.audio.fence(new Map()));
  const afterFence = await speaker.evaluate(async () => {
    window.releaseResume();
    const resumed = await window.resume;
    return {resumed, automatic:window.game().automatic, muted:window.media().isMicMuted};
  });
  assert.deepEqual(afterFence,{resumed:false,automatic:true,muted:true});
  console.log('Late reader resume refused without cancelling the next automatic turn.');
  await next('explore');
  await readyMic(() => true);
  await audioMatrix(() => true);
  console.log(count, 'private scripts, full-duplex decoded speech across the foyer.');
  await snap(player, 'map', 1440, 900);
  await snap(player, 'mobile-map', 844, 390);
  await snap(player, 'small-map', 667, 375);
  await player.setViewportSize({ width: 1280, height: 780 });
  await a.setViewportSize({ width: 1440, height: 900 });
  await a.keyboard.press('w');
  await a.waitForFunction(() => window.game().motion.figures.find(f => f.no === 1).y === 6);
  await b.waitForFunction(() => window.game().motion.figures.find(f => f.no === 1).y === 6);
  await click(a, '我的剧本');
  await a.keyboard.press('d');
  await delay(240);
  assert.equal((await position(a)).x, 10);
  await a.keyboard.press('Escape');
  await a.locator('.dr-book').waitFor({ state: 'hidden' });
  for (let i = 5; i >= 2; i--) {
    await a.keyboard.press('w');
    await a.waitForFunction(y => window.game().motion.figures.find(f => f.no === 1).y === y, i);
  }
  const oldGrant = (await snapshot(a)).audio.grant;
  await a.keyboard.press('e');
  await map(a, 'hall');
  assert.notEqual((await snapshot(a)).audio.grant, oldGrant);
  await throughDoor(b, 'hall');
  await readyMic(() => true);
  await snap(pages[culprit] === a ? b : a, 'hall');
  await all((p, i) => p.waitForFunction(n => window.game().motion.figures.length === n, i < 2 ? 2 : count - 2));
  const split = (from, to) => (from < 2) === (to < 2);
  await audioMatrix(split);
  console.log('2+' + (count - 2), 'split,', count * (count - 1) - 4 * (count - 2), 'decoded links,',
    4 * (count - 2), 'silent directions.');
  await Promise.all([throughDoor(a, 'foyer'), throughDoor(c, 'hall')]);
  await readyMic(() => true);
  const switched = (from, to) => [1, 2].includes(from) === [1, 2].includes(to);
  await audioMatrix(switched);
  await mic(a).click();
  await readyMic(i => i !== 0);
  await throughDoor(a, 'hall');
  await readyMic(i => i !== 0);
  await a.keyboard.down('v');
  await readyMic(() => true);
  await throughDoor(a, 'foyer');
  await a.keyboard.up('v');
  await readyMic(i => i !== 0);
  await mic(a).click();
  await readyMic(() => true);
  await throughDoor(a, 'hall');
  await readyMic(() => true);
  await throughDoor(a, 'foyer');
  await readyMic(() => true);
  await audioMatrix(switched);
  console.log('Simultaneous crossings, explicit mute, held V and hands-free mic state passed.');
  await inspect(b, 'projector', 'track');
  assert.equal(await button(b, '召集讨论').count(), 0);
  await inspect(d, 'clock', 'watch');
  await throughDoor(b, 'foyer');
  await inspect(b, 'desk', 'impact');
  await button(b, '召集讨论').waitFor();
  assert.equal(table.state.data.gather, undefined);
  await click(b, '召集讨论');
  await waitUntil(() => table.state.data.gather?.includes('号'), 'named discussion request');
  await assemble();
  await readyMic(i => i !== 0);
  await mic(a).click();
  await readyMic(() => true);
  await audioMatrix(() => true);
  assert.equal(table.state.options.clocks.explore,3600);
  assert.equal(table.state.options.clocks.discuss,1800);
  const discussionEnd = table.state.until;
  await click(b,'申请加时');
  await button(a,'同意加时').waitFor();
  await snap(a,'time-vote');
  await snap(a,'time-small',667,375);
  await snap(a,'time-min',568,320);
  assert.ok(await a.locator('.dr-debate').evaluate(box=>box.scrollHeight<=box.clientHeight+1),
    'extension vote, seat badges and discussion controls must all fit');
  await a.setViewportSize({width:1366,height:800});
  await Promise.all(pages.filter(p => p!==b).slice(0,Math.floor(count/2)).map(p => click(p,'同意加时')));
  await waitUntil(() => table.state.until===discussionEnd+180000,'extend discussion once');
  await readyMic(() => true);
  await snap(a, 'discuss');
  await click(b,'结束讨论');
  await a.getByText('已确认 1/'+count,{exact:true}).waitFor();
  await snap(a, 'mobile-discuss', 844, 390);
  await snap(a, 'small-discuss', 568, 320);
  assert.ok(await a.locator('.dr-debate').evaluate(box=>{
    const seats = box.querySelector('.dr-seats').getBoundingClientRect();
    const alert = box.querySelector('.dr-time-result')?.getBoundingClientRect();
    return (!alert || seats.bottom<=alert.top) && box.scrollWidth<=box.clientWidth+1;
  }),'time result must not cover discussion confirmations');
  await click(b,'撤销结束');
  await a.getByText('已确认 0/'+count,{exact:true}).waitFor();
  await a.setViewportSize({ width: 1366, height: 800 });
  await all(p => click(p, '结束讨论'));
  await stage('ballot');
  await readyMic(() => false);
  const target = views[innocent].me.no;
  const killer = views[culprit].me.no;
  await pages[culprit].keyboard.press(String(target));
  await click(pages[culprit], '确认指认');
  await Promise.all(pages.filter(p => p !== pages[culprit]).map(p => click(p, '弃票')));
  await stage('verdict');
  await next('scene');
  await next('explore');
  await readyMic(i => i !== 0 && i !== innocent);
  assert.equal((await snapshot(player)).audio.mode, 'listen');
  await player.keyboard.press('w');
  await delay(220);
  assert.equal((await position(player)).step, 0);
  const others = pages.filter(p => p !== player);
  await inspect(others[1], 'ticket', 'key');
  await inspect(others[1], 'locker', 'ledger');
  await click(others[1], '召集讨论');
  await assemble();
  await Promise.all(others.map(p => command(p, 'conclude')));
  if (count > 4) {
    await stage('ballot');
    await Promise.all(others.map(p => command(p, 'choose', { target: 0 })));
    await stage('verdict');
    await next('scene');
  }
  await stage('scene');
  await next('explore');
  await assemble();
  await next('ballot');
  await Promise.all(others.map(p => command(p, 'choose', { target: p === pages[culprit] ? 0 : killer })));
  await stage('end');
  assert.equal(table.state.result.winner, '平民');
  await click(a, '复盘');
  await a.getByText('查看完整真相').waitFor();
  await snap(a, 'end');
  assert.deepEqual(errors, []);
  console.log('Automatic and manual discussion, elimination, item exchange, fallback, final vote and reveal passed.');
} catch (error) {
  console.error(error, 'phase', table.state.phase, 'errors', errors);
  if (pages[0] && process.env.TABLE_SHOTS) await pages[0].screenshot({ path: shots + 'dr-failure.png' }).catch(() => {});
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
