import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import {
  button, click, command, deadline, guest, snapshot, testSignal, verifyDecoded, waitStage, waitUntil,
} from './tabletop-helpers.mjs';

const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const room = getRoom('table-inn');
const table = room.table;
const errors = [];
const pages = [];
const all = fun => Promise.all(pages.map(fun));
const stage = phase => waitStage(pages, phase);
const map = (page, name) => page.locator('.dr-map[data-map="' + name + '"]').waitFor();
const mic = page => page.locator('.gt-audio [data-mic-toggle]');
let fixture;
let ghost;
const shots = fileURLToPath(new URL('../local-audio-review/table-shots/', import.meta.url));
async function snap(page, name, w, h) {
  await page.mouse.move(2, 2);
  if (w) await page.setViewportSize({ width: w, height: h });
  await delay(310);
  if (process.env.TABLE_SHOTS) await page.screenshot({ path: shots + 'inn-' + name + '.png' });
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll(
    '.dr-closeup,.dr-closeup>header,.dr-closeup>footer,.gt-main,.gt-arena,.dr-screen,.dr-lobby,.dr-explore,.dr-stage,.dr-room-head,.dr-hints,.dr-council,.dr-paper,.dr-inspector>.gt-actions'
  )).filter(el => el.scrollWidth > el.clientWidth + 2).map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, [], name + ' horizontal clipping ' + JSON.stringify(overflow));
}
async function next(phase) {
  await deadline(table);
  await stage(phase);
}
async function packets(page, pid) {
  return page.evaluate(async id => {
    const c = window.media().consumers.get(id);
    if (!c) throw Error('missing receiver');
    const stats = await c.getStats();
    return [...stats.values()].find(s => s.type === 'inbound-rtp' && s.kind === 'audio')?.packetsReceived || 0;
  }, pid);
}

async function checkRoute(page, who, hz, hear) {
  const pid = await who.evaluate(() => window.media().producer.id);
  await waitUntil(async () => {
    const consumerId = await page.evaluate(id => window.media().consumers.get(id)?.id, pid);
    return room.consumers.get(consumerId)?.instance.paused === !hear;
  }, 'subscription should be ' + (hear ? 'open' : 'paused'));
  await delay(450);
  const first = await packets(page, pid);
  await delay(550);
  const count = await packets(page, pid) - first;
  if (!hear) assert.equal(count, 0, 'audio crossed a closed route');
  else {
    assert.ok(count > 3);
    try {
      await verifyDecoded(page, pid, hz);
    } catch (error) {
      const sender = await who.evaluate(() => {
        const m = window.media();
        return { muted:m.isMicMuted, enabled:m.producer?.track?.enabled, context:window.testContext.state };
      });
      const receiver = await page.evaluate(async id => {
        const c = window.media().consumers.get(id);
        const inbound = [...(await c.getStats()).values()].find(s=>s.type==='inbound-rtp' && s.kind==='audio');
        return { enabled:c.track.enabled, muted:c.track.muted, context:window.testContext.state,
          level:inbound?.audioLevel, concealed:inbound?.concealedSamples, lost:inbound?.packetsLost };
      },pid);
      console.error('Audio sample failed',{count,sender,receiver,paused:room.getProducer(pid)?.instance.paused});
      throw error;
    }
  }
}
async function door(page, name, to) {
  await click(page, '前往' + name);
  await map(page, to);
}
async function investigate(page, at, clue) {
  await page.locator('[data-at="' + at + '"]').click();
  const panel = page.locator('.dr-closeup');
  await panel.waitFor();
  await panel.locator('img').evaluateAll(imgs => Promise.all(imgs.map(i => i.decode())));
  const before = await snapshot(page);
  assert.equal(before.me.drama.detail.at, at);
  assert.equal(before.me.drama.detail.open, false);
  await page.keyboard.press('w');
  await page.locator('.dr-hint-toggle').click();
  if (at === 'gong') {
    await snap(page, 'gong-before');
    await snap(page, 'gong-mobile', 667, 375);
    await page.setViewportSize({ width:1366, height:800 });
  }
  if (at === 'palm') await snap(page, 'box-before');
  await panel.locator('[data-detail-action="uncover"]').click();
  await panel.locator('[data-detail-action="take"]').waitFor();
  assert.equal((await snapshot(page)).me.drama.evidence.some(c => c.id === clue), false);
  assert.equal((await snapshot(page)).me.drama.detail.step, before.me.drama.detail.step);
  if (['gong','lamp','privy'].includes(at)) await snap(page, at + '-after');
  await panel.locator('[data-detail-action="take"]').click();
  if (!clue) return;
  await page.waitForFunction(id => window.game().view.me.drama.evidence.some(c => c.id === id), clue);
  await page.locator('.dr-discovery [data-clue="' + clue + '"]').waitFor();
  if (at === 'gong') await snap(page,'find');
  if (at === 'privy') await click(page,'保留痕迹');
  await click(page,'收进背包');
  await click(page, '返回地图');
  await page.locator('.dr-closeup').waitFor({state:'hidden'});
}
async function snapDrag(p) {
  if (process.env.TABLE_SHOTS) await p.screenshot({path:shots+'inn-drag.png'});
}
async function handOver(sender,recipient,id) {
  await door(sender,'客堂','lodge');
  await sender.locator('.dr-inspector nav button').nth(1).click();
  const no = (await snapshot(recipient)).me.no;
  const origin = await sender.locator('[data-slot="' + id + '"]').boundingBox();
  const target = await sender.locator('.dr-person[data-drop="' + no + '"]').boundingBox();
  assert.ok(Math.abs(target.x - origin.x) > 100);
  await sender.mouse.move(origin.x+origin.width/2,origin.y+origin.height/2);
  await sender.mouse.down();
  await sender.mouse.move(target.x + target.width/2,target.y+target.height/2,{steps:14});
  await sender.locator('.dr-drag').waitFor();
  await snapDrag(sender);
  await sender.mouse.up();
  await button(recipient,'接过').waitFor();
  assert.ok(!(await snapshot(recipient)).me.drama.evidence.some(e => e.id === id));
  await snap(recipient,'receive');
  await click(recipient,'接过');
  await click(recipient,'收进背包');
  await sender.locator('.dr-transfer').waitFor({state:'hidden'});
  assert.ok((await snapshot(sender)).me.drama.evidence.some(e => e.id === id));
}
async function music(page, playing) {
  await page.waitForFunction(on => document.querySelector('.gt audio[loop]')?.paused === !on, playing);
}
async function collect() {
  await next('explore');
  await ghost.getByText('即将集合').waitFor();
  await next('gather');
  await next('discuss');
}

try {
  fixture = await openBrowser(server.origin);
  const a = await guest(fixture, '砚台', '', errors);
  pages.push(a);
  await click(a, '入座 · 江湖客栈');
  await snap(a, 'lobby');
  await snap(a, 'lobby-mobile', 844, 390);
  await a.setViewportSize({ width: 1366, height: 800 });
  await click(a, '本桌房规');
  await a.getByLabel('集合缓冲').fill('37');
  await click(a, '应用房规');
  await a.waitForFunction(() => window.game().view.options.clocks.grace === 37);
  pages.push(...await Promise.all(['红叶', '弯月', '竹影'].map(n => guest(fixture, n, 'table-inn', errors))));
  const [, b, c] = pages;
  await click(a,'选角 · 当前随机');
  await snap(a,'choose');
  await a.locator('[data-cast="brother"]').click();
  await click(b,'选角 · 当前随机');
  await b.locator('[data-cast="fighter"]').click();
  await click(a,'张金银 · 换角');
  await a.locator('[data-cast="fighter"]').click();
  await button(b,'同意换角').waitFor();
  await snap(b,'swap');
  await click(b,'同意换角');
  await button(a,'蔡思娘 · 换角').waitFor();
  const tones = await all(testSignal);
  await all(p => click(p, '加入语音'));
  await all(p => button(p, '断开语音').waitFor());
  await all(p => p.locator('.gt-auto').click());
  await all(p => click(p, '准备就绪'));
  await stage('opening');
  await music(a, true);
  await click(a, '关闭背景音乐');
  await music(a, false);
  await click(a, '开启背景音乐');
  await music(a, true);
  await snap(a, 'opening');
  await next('read');
  await all(p => click(p, '拆开剧本'));
  await a.locator('.dr-term').first().click();
  await a.locator('.dr-definition p').waitFor();
  await snap(a,'definition');
  await a.keyboard.press('Escape');
  await a.locator('.dr-definition').waitFor({state:'hidden'});
  assert.equal(await a.locator('.dr-impression').count(),3);
  await a.locator('.dr-impression').last().scrollIntoViewIfNeeded();
  await snap(a,'relationships');
  await all(p => click(p, '我已读完'));
  await stage('scene');
  await snap(a, 'scene');
  await next('explore');
  await all(p => map(p, 'lodge'));
  await snap(a, 'map', 1440, 900);
  await snap(a, 'mobile-map', 844, 390);
  await snap(a, 'small-map', 667, 375);
  await a.setViewportSize({ width: 1366, height: 800 });
  ghost = await guest(fixture, '过客', '', errors);
  await click(ghost, '观战 · 江湖客栈');
  await map(ghost, 'lodge');
  await a.locator('.dr-spirit').waitFor();
  await a.getByTitle('隐藏观战幽灵').click();
  await a.locator('.dr-spirit').waitFor({state:'hidden'});
  await b.locator('.dr-spirit').waitFor();
  await a.getByTitle('显示观战幽灵').click();
  await a.locator('.dr-spirit').waitFor();
  const spectator = await snapshot(ghost);
  assert.equal(spectator.watching, 1);
  assert.equal(spectator.seats.length, 4);
  assert.ok(spectator.me.ghost && !spectator.me.role && !spectator.me.drama.profile);
  assert.ok(!spectator.audio.grant);
  assert.equal(await ghost.locator('[data-at]').count(), 0);
  for (const verb of ['inspect', 'uncover', 'take', 'personal', 'fast', 'summon', 'power', 'choose', 'offer', 'exchange', 'exhibit']) {
    await assert.rejects(command(ghost, verb, {step:0}), /观战席/);
  }
  await ghost.evaluate(async () => {
    window.testContext = new AudioContext({ sampleRate: 48000 });
    await window.testContext.resume();
    window.micRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.micRequests++;
      throw new DOMException('blocked', 'NotAllowedError');
    };
  });
  await click(ghost, '接入语音');
  await button(ghost, '断开语音').waitFor();
  await waitUntil(() => room.producers.size === 4 && room.consumers.size === 16, 'four senders and a listener', 25000);
  assert.equal(await ghost.evaluate(() => window.micRequests), 0);
  assert.equal(await ghost.locator('.gt-auto').isDisabled(), true);
  await checkRoute(ghost, a, tones[0], true);
  assert.ok(await ghost.evaluate(() => !window.media().producerTransport && !window.media().producer));
  await snap(ghost, 'ghost');
  await snap(ghost, 'mobile-ghost', 844, 390);
  await ghost.setViewportSize({ width: 1366, height: 800 });
  await door(ghost, '后庭', 'yard');
  await a.locator('.dr-spirit').waitFor({state:'hidden'});
  await checkRoute(ghost, a, tones[0], false);
  await door(c, '后庭', 'yard');
  await checkRoute(ghost, c, tones[2], true);
  await ghost.locator('.dr-map .dr-body').waitFor();
  await snap(ghost, 'yard');
  // The drawn figure is a shortcut to the adjacent, walkable inspection point.
  const floor = ghost.locator('.dr-map canvas.dr-floor');
  const box = await floor.boundingBox();
  await floor.click({position:{x:box.width*18.5/29,y:box.height*5.5/17}});
  await ghost.locator('.dr-spectate [data-study="mengBody"] img').waitFor();
  assert.equal(await ghost.locator('.dr-spectate [data-detail-action]').count(),0);
  await click(ghost,'返回地图');
  await ghost.locator('.dr-spectate').waitFor({state:'hidden'});
  await click(ghost,'查看场景插画');
  const overview = ghost.locator('.dr-spectate[data-panorama="true"]');
  await overview.locator('[data-panorama-site="mengBody"]').click();
  await ghost.locator('.dr-spectate[data-panorama="false"] [data-study="mengBody"]').waitFor();
  assert.equal((await snapshot(ghost)).me.drama.detail,undefined);
  assert.equal(await ghost.locator('[data-detail-action]').count(),0);
  await click(ghost,'返回全景');
  await click(ghost,'返回地图');
  await checkRoute(ghost, a, tones[0], false);
  console.log('Full room accepts spectator. Private scripts, read-only controls, two-way isolation, local display and music passed.');
  await ghost.locator('[data-watch="privy"]').click();
  await ghost.locator('.dr-spectate').waitFor();
  assert.deepEqual(await ghost.locator('.dr-spectate button').evaluateAll(items=>items.map(el=>el.getAttribute('aria-label'))),
    ['返回地图','缩小插画','回到调查点','放大插画']);
  await click(ghost,'放大插画');
  assert.equal(await ghost.locator('.dr-spectate .dr-camera').getAttribute('data-adjusted'),'true');
  await click(ghost,'回到调查点');
  const before = await ghost.locator('.dr-altered').evaluate(i => i.style.maskImage);
  // Reproduce a buffered pair of packets. The second arrives during the
  // movement cooldown. A single marker click must still reach the close-up.
  const step = table.step;
  const walker = (await snapshot(a)).me.no;
  let compressed = false;
  let cooled = false;
  table.step = async function(socket, conn, data) {
    if (!compressed && data.step === 1 && conn.userId === this.state.seats.find(s => s.no === walker).userId) {
      compressed = true;
      this.state.data.positions[walker].last = Date.now();
      try { return await step.call(this,socket,conn,data); }
      catch (err) { cooled = err.retryAfterMs > 0; throw err; }
    }
    return step.call(this,socket,conn,data);
  };
  await Promise.all([
    investigate(a, 'gong', 'bells'),
    door(b, '西厢', 'west').then(() => investigate(b, 'lamp', 'lamps')),
    investigate(c, 'privy', 'threshold'),
  ]);
  table.step = step;
  assert.ok(cooled, 'movement cooldown did not run');
  await ghost.waitForFunction(m => document.querySelector('.dr-altered').style.maskImage !== m,before);
  assert.deepEqual((await snapshot(ghost)).me.drama.evidence,[]);
  await snap(ghost,'ghost-plate');
  await click(ghost,'返回地图');
  assert.deepEqual((await snapshot(a)).me.drama.evidence.map(e => e.id),['bells']);
  await handOver(b,a,'lamps');
  await handOver(c,a,'threshold');
  await a.locator('[data-at="gong"]').click();
  await a.locator('.dr-closeup').waitFor();
  await b.locator('.dr-doing[data-actor="1"]').filter({hasText:'客堂 · 报更架'}).waitFor();
  await snap(b,'actions');
  await b.locator('[data-at="gong"]').click();
  await b.getByText(/1 号.*正在调查报更架.*请稍等/).first().waitFor();
  assert.equal(await b.locator('.dr-closeup').count(),0);
  await b.locator('[data-at="seal"]').click();
  await b.locator('.dr-closeup').waitFor();
  const feedActor = '.dr-line[data-actor="' + (await snapshot(b)).me.no + '"]';
  await a.locator(feedActor).waitFor();
  await b.getByTitle('开启放大镜').click();
  await a.locator(feedActor).filter({hasText:'举起放大镜'}).waitFor();
  await a.locator(feedActor).filter({hasText:'客堂 · 前门封纸'}).first().waitFor();
  await snap(a,'feed');
  // Both close-ups combine masks from the same physical room, even
  // though each investigator is focusing on a different object.
  const mask = p => p.locator('.dr-camera .dr-altered').evaluate(i=>i.style.maskImage);
  const previous = await mask(a);
  const stableLayer = await b.locator('.dr-camera .dr-altered').elementHandle();
  assert.equal(await mask(b),previous);
  await a.locator('[data-detail-action="confirmSite"]').click();
  await click(a,'恢复原样');
  await click(a,'完成复查');
  // The two clients render the same update on independent animation frames.
  const bothMasks = (restored) => Promise.all([a,b].map(p=>p.waitForFunction(
    ({before,restored}) => (document.querySelector('.dr-camera .dr-altered').style.maskImage !== before) === restored,
    {before:previous,restored}, {timeout:5000})));
  await bothMasks(true);
  assert.equal(await mask(a),await mask(b));
  await a.locator('[data-detail-action="uncover"]').click();
  await a.locator('[data-detail-action="confirmSite"]').click();
  await click(a,'完成复查');
  await bothMasks(false);
  assert.equal(await mask(b),previous);
  assert.equal(await mask(a),previous);
  assert.ok(await stableLayer.evaluate(el => el.isConnected), 'other regions must not remount');
  assert.equal((await snapshot(a)).me.drama.evidence.filter(e=>e.id==='bells').length,1);
  const explorationEnd = table.state.until;
  await click(b,'申请加时');
  await button(a,'同意加时').waitFor();
  await snap(a,'extension');
  await snap(a,'extension-mobile',667,375);
  await a.setViewportSize({width:1366,height:800});
  await click(a,'同意加时');
  assert.equal(table.state.until,explorationEnd);
  assert.equal(await button(ghost,'同意加时').count(),0);
  await button(c,'同意加时').waitFor();
  await snap(c,'vote-map');
  await snap(c,'vote-small',667,375);
  assert.ok(await c.locator('.dr-map').evaluate(map => {
    const fence=map.getBoundingClientRect();
    const bubbles=Array.from(map.querySelectorAll('.dr-doing'));
    return bubbles.length===2 && bubbles.every(el => {
      const box=el.getBoundingClientRect();
      return box.top>=fence.top && box.bottom<=fence.bottom && box.left>=fence.left && box.right<=fence.right;
    });
  }),'both activity bubbles should remain inside the compact map');
  await c.setViewportSize({width:1280,height:780});
  await click(c,'同意加时');
  await a.getByText('加时通过，已增加 3 分钟').first().waitFor();
  assert.equal(table.state.until,explorationEnd+180000);
  assert.ok(await button(c,'加时申请冷却中').isDisabled());
  await click(b,'返回地图');
  await click(a,'返回地图');
  await b.locator('.dr-doing').waitFor({state:'hidden'});
  await investigate(b,'seal','shut');
  await investigate(a, 'palm');
  await a.getByLabel('机关答案').waitFor();
  await a.keyboard.press('Escape');
  await a.getByLabel('机关答案').waitFor({state:'hidden'});
  await a.keyboard.press('Escape');
  await a.locator('.dr-closeup').waitFor({state:'hidden'});
  await a.keyboard.press('e');
  for (let i = 0; i < 2; i++) await a.getByTitle('第 1 位加一').click();
  for (let i = 0; i < 4; i++) await a.getByTitle('第 2 位减一').click();
  await a.getByTitle('第 3 位减一').click();
  assert.equal(await a.getByLabel('机关答案').inputValue(), '269');
  await snap(a, 'puzzle');
  await click(a, '解锁');
  await a.locator('.dr-discovery [data-clue="timer"]').waitFor();
  await click(a,'收进背包');
  assert.ok(!JSON.stringify(await snapshot(ghost)).includes('漏壶记事匣'));
  await a.locator('.dr-hint-toggle').click();
  await snap(a, 'box-after');
  await click(a, '返回地图');
  await a.locator('.dr-closeup').waitFor({state:'hidden'});
  await b.locator('[data-at="palm"]').click();
  await click(b,'直接查阅');
  await b.locator('.dr-discovery [data-clue="timer"]').waitFor();
  assert.equal(await b.getByLabel('机关答案').count(),0);
  await click(b,'收进背包');
  await click(b,'返回地图');
  await next('explore');
  await a.getByText('即将集合').waitFor();
  assert.ok(table.state.until - Date.now() > 30000);
  await door(a,'后庭','yard');
  await investigate(a, 'stele', 'wound');
  await checkRoute(ghost, a, tones[0], true);
  await next('gather');
  await delay(950);
  await snap(a, 'gather');
  assert.equal((await snapshot(ghost)).audio.mode, 'locked');
  await next('discuss');
  await Promise.all([[a,'bells'],[b,'shut']].map(async ([page,id]) => {
    await page.locator('[data-slot="' + id + '"]').click();
    await click(page,'向全桌出示');
  }));
  await ghost.waitForFunction(() => document.querySelectorAll('.dr-bubble').length === 2);
  await snap(a,'bubbles');
  await snap(ghost,'bubbles-wide',844,390);
  await click(ghost,'案情地图');
  await ghost.locator('.dr-atlas .dr-mini').first().waitFor();
  assert.equal(await ghost.locator('.dr-atlas .dr-mini').count(),4);
  await click(ghost,'查看后庭平面图');
  assert.equal(await ghost.locator('.dr-pin').count(),9);
  await ghost.getByRole('img',{name:/孟三春的遗体/}).waitFor();
  await click(ghost,'标记茅房门槛');
  await snap(ghost,'yard-plan');
  assert.ok(await ghost.locator('.dr-blueprint').evaluate(plan=>{
    const name = plan.querySelector('.dr-body').getBoundingClientRect();
    const marker = plan.querySelector('.dr-pin[aria-pressed="true"]');
    const tile = plan.clientWidth/29;
    const rightEdge = name.left + name.width/2 + tile*20/24;
    return name.bottom < marker.querySelector('b').getBoundingClientRect().top &&
      rightEdge < marker.getBoundingClientRect().left;
  }),'the threshold label must leave the victim visible');
  assert.equal(await ghost.locator('.dr-atlas [data-detail-action]').count(),0);
  await click(ghost,'关闭地图');
  await ghost.locator('[data-display="1"]').click();
  await ghost.locator('.dr-item [data-clue="bells"]').waitFor();
  await a.locator('[data-slot="bells"]').click();
  await click(a,'收起出示');
  await ghost.locator('.dr-item').waitFor({state:'hidden'});
  assert.equal(await ghost.locator('.dr-bubble').count(),1);
  await click(b,'结束讨论');
  await ghost.getByText('已确认 1/4',{exact:true}).waitFor();
  await snap(ghost,'confirmed');
  await click(b,'撤销结束');
  await ghost.getByText('已确认 0/4',{exact:true}).waitFor();
  await ghost.setViewportSize({width:1366,height:800});
  await music(a, false);
  assert.equal((await snapshot(ghost)).audio.mode, 'listen');
  await checkRoute(ghost, a, tones[0], true);
  assert.ok(await ghost.evaluate(() => !window.media().producerTransport && !window.media().producer));
  console.log('Puzzle, host-set grace, final investigation, closed transition and public discussion passed.');
  for (let i = 0; i < 2; ++i) {
    await all(p => command(p, 'conclude'));
    await stage('scene');
    await next('explore');
    await collect();
  }
  await next('ballot');
  await assert.rejects(command(ghost, 'choose', {target: 2}), /观战席/);
  await all(p => command(p, 'choose', {target: 0}));
  await stage('end');
  await waitStage([ghost], 'end');
  assert.ok((await snapshot(ghost)).audio.grant);
  // Anyone, including a player who did not investigate the last act,
  // can inspect the finished rooms without exposing another player's bag.
  await click(b,'案情地图');
  await click(b,'查看客堂平面图');
  await click(b,'查看插画全景');
  await b.locator('.dr-closeup[data-panorama="true"]').waitFor();
  assert.equal(await b.locator('[data-detail-action]').count(),0);
  await click(b,'返回地图');
  await click(b,'关闭地图');
  assert.equal(await ghost.evaluate(() => window.micRequests), 0);
  await mic(ghost).click();
  await click(ghost, '取消');
  assert.equal(await ghost.evaluate(() => window.micRequests), 1);
  assert.ok(await ghost.evaluate(() => window.media().isVoiceConnected && !window.media().producer));
  await mic(a).click();
  await checkRoute(ghost, a, tones[0], true);
  const ghostHz = await testSignal(ghost, 4);
  await mic(ghost).click();
  await ghost.waitForFunction(() => window.media().producer && !window.media().isMicMuted);
  await checkRoute(a, ghost, ghostHz, true);
  console.log('Verified decoded audio in both directions after microphone denial and retry.');
  await click(ghost, '复盘');
  await ghost.getByText('查看完整真相').waitFor();
  await all(p => command(p, 'again'));
  await waitStage([...pages, ghost], 'lobby');
  await ghost.waitForFunction(() => !window.media().producer && !window.media().producerTransport &&
    window.media().isVoiceConnected && !!window.media().consumerTransport);
  await waitUntil(() => room.producers.size === 4 && room.consumers.size === 16, 'back to receive-only');
  assert.ok(!(await snapshot(ghost)).audio.grant);
  assert.deepEqual(errors, []);
  console.log('Final ballot. No microphone prompt while watching, continued listening after denial, review opt-in and capture released on rematch.');
} catch (error) {
  console.error(error, 'phase', table.state.phase, 'errors', errors);
  if (process.env.TABLE_SHOTS) {
    await pages[0]?.screenshot({path:shots + 'inn-failure.png'}).catch(() => {});
    await ghost?.screenshot({path:shots + 'inn-ghost-failure.png'}).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
