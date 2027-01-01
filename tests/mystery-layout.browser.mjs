import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import { button, click, command, deadline, guest, lineDeadline, snapshot, testSignal,
  verifyDecoded, waitStage, waitUntil } from './tabletop-helpers.mjs';

const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const room = getRoom('table-mystery');
const { table } = room;
const errors = [];
const shots = fileURLToPath(new URL('../local-audio-review/table-shots/',import.meta.url));
const mobile = { viewport:{ width:390, height:844 }, hasTouch:true, isMobile:true };
let fixture, host;

async function screen(label) {
  const invalid = await host.evaluate(() => Array.from(document.querySelectorAll(
    '.gt,.gt-header,.gt-main,.gt-footer,.dr-closeup,.dr-closeup>header,.dr-closeup>footer,.dr-lobby,.dr-explore,.dr-rules'
  )).filter(el => el.scrollWidth > el.clientWidth+2).map(el => el.className));
  assert.deepEqual(invalid,[],label);
  const box = await host.locator('main.gt').boundingBox();
  assert.deepEqual(box,{x:0,y:0,width:390,height:844});
  for (const modal of await host.locator('.gt-box:visible').all()) {
    const rect = await modal.boundingBox();
    assert.ok(rect.x >= -1 && rect.x+rect.width<=391,label+' modal clipped');
  }
  if (process.env.TABLE_SHOTS) await host.screenshot({path:shots+'portrait-'+label+'.png'});
}

async function tapTile() {
  const { x, y, destination } = await host.evaluate(() => {
    const { view, motion } = window.game();
    const p = motion.figures.find(f => f.no === view.me.no);
    const el = document.querySelector('.dr-floor');
    const r = el.getBoundingClientRect();
    const map = view.schema.script.maps.find(m => m.id === el.parentElement.dataset.map);
    for (const [dx,dy] of [[1,0],[0,-1],[-1,0],[0,1],[2,0]]) {
      const destination = { x:p.x+dx, y:p.y+dy };
      if (map.tiles[destination.y]?.[destination.x] !== '.') continue;
      const x = r.right-r.width*(destination.y+.5)/map.tiles.length;
      const y = r.top+r.height*(destination.x+.5)/map.tiles[0].length;
      if (document.elementFromPoint(x,y) === el) return { x,y,destination };
    }
    throw Error('No visible tile near spawn');
  });
  await host.touchscreen.tap(x,y);
  await host.waitForFunction(target => window.game().motion.figures.some(
    f => f.no === window.game().view.me.no && f.x === target.x && f.y === target.y),destination);
}

async function inspectGestures(frame) {
  const shot = () => frame.evaluate(el => {
    const c = el.querySelector('.dr-camera');
    return [c.offsetWidth,c.offsetLeft,c.offsetTop];
  });
  const steady = () => frame.locator('.dr-camera').evaluate(async el => {
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    await Promise.all(el.getAnimations().map(a=>a.finished));
  });
  await steady();
  const initial = await shot();
  const box = await frame.boundingBox();
  // A real two-finger gesture followed by a drag starting on the active object.
  const touch = await host.context().newCDPSession(host);
  const send = (type,...touchPoints) => touch.send('Input.dispatchTouchEvent',{type,touchPoints});
  const fingers = distance => [0,1].map(id=>({id,x:box.x+box.width*.5,y:box.y+box.height*.5+(id ? 1:-1)*distance}));
  await send('touchStart',...fingers(40));
  await send('touchMove',...fingers(60));
  await send('touchEnd');
  await waitUntil(async ()=>(await shot())[0]>initial[0]*1.2,'pinch zoom');
  await button(host,'回到调查点').tap();
  await steady();
  assert.deepEqual(await shot(),initial);
  const target = await frame.locator('[data-detail-action="uncover"]').boundingBox();
  const x = target.x+target.width/2, y = target.y+target.height/2;
  await send('touchStart',{x,y});
  await send('touchMove',{x,y:y+64});
  await send('touchEnd');
  await waitUntil(async ()=>(await shot())[1]!==initial[1],'pan map');
  assert.equal((await snapshot(host)).me.drama.detail.open,false);
  await button(host,'放大插画').tap();
  await waitUntil(async ()=>(await shot())[0]>initial[0],'button zoom from '+initial+' after drag '+await shot(),2000);
  await button(host,'缩小插画').tap();
  await button(host,'回到调查点').tap();
  await steady();
  assert.deepEqual(await shot(),initial);
  await touch.detach();
}

async function share(recipient) {
  await button(host,'游戏菜单').tap();
  await button(host,'背包').tap();
  await screen('backpack');
  const entry = host.locator('[data-slot="impact"]');
  await entry.scrollIntoViewIfNeeded();
  const center = async element => {
    const b = await element.boundingBox();
    return { x:b.x+b.width/2, y:b.y+b.height/2 };
  };
  const start = await center(entry);
  const touch = await host.context().newCDPSession(host);
  const send = (type,...touchPoints) => touch.send('Input.dispatchTouchEvent',{type,touchPoints});
  await send('touchStart',start);
  await send('touchMove',{x:start.x+14,y:start.y-15});
  const target = host.locator('.dr-portraits [data-drop="'+(await snapshot(recipient)).me.no+'"]');
  await target.waitFor();
  const end = await center(target);
  await send('touchMove',end);
  await host.locator('.dr-drag').filter({hasText:'分享给'}).waitFor();
  const cursor = await host.locator('.dr-drag').evaluate(el => ({left:parseFloat(el.style.left),top:parseFloat(el.style.top)}));
  assert.ok(Math.abs(cursor.left-end.y)<2 && Math.abs(cursor.top-(390-end.x))<2);
  await send('touchEnd');
  await touch.detach();
  await click(recipient,'接过');
  await click(recipient,'收进背包');
  for (const p of [host,recipient]) assert.ok((await snapshot(p)).me.drama.evidence.some(e=>e.id==='impact'));
}

try {
  fixture = await openBrowser(server.origin);
  host = await guest(fixture,'木棉','',errors,mobile);
  const tap = name => button(host,name).tap();
  await tap('入座 · 雨夜末场');
  await tap('游戏菜单');
  await tap('本桌房规');
  await host.getByLabel('游戏人数').selectOption('4');
  for (const label of ['剧情演出与集合过场自由开麦','读本期间自由开麦']) await host.getByLabel(label).check();
  await host.getByLabel('每幕探索').fill('900');
  await screen('rules');
  await tap('应用房规');
  await host.waitForFunction(() => window.game().view.options.stageTalk);
  await tap('离开游戏桌');
  await tap('入座 · 江湖客栈');
  await host.locator('.gt-inn').waitFor();
  assert.equal((await snapshot(host)).options.stageTalk,false);
  await tap('游戏菜单');
  await tap('本桌房规');
  await host.getByLabel('隐藏调查完成标记').check();
  await tap('应用房规');
  await host.waitForFunction(() => window.game().view.options.hideChecked);
  await tap('离开游戏桌');
  await tap('入座 · 雨夜末场');
  await host.locator('.gt-mystery').waitFor();
  const saved = (await snapshot(host)).options;
  assert.ok(saved.stageTalk && saved.readTalk && !saved.hideChecked && saved.clocks.explore === 900);
  assert.ok(!await host.evaluate(() => window.game().automatic));
  await screen('lobby');
  await tap('游戏菜单');
  await tap('分享游戏桌');
  await host.locator('.game-viewport #share-channel-title').waitFor();
  await tap('关闭分享');
  console.log('PASS separate remembered host settings and portrait lobby');
  const peers = await Promise.all(['照月','云杉','夏至'].map(n=>guest(fixture,n,'table-mystery',errors)));
  const pages = [host,...peers];
  const all = fn => Promise.all(pages.map(fn));
  const tones = await all(testSignal);
  await all(p=>click(p,'加入语音'));
  await waitUntil(()=>room.producers.size===4 && room.consumers.size===12,'audio consumers',15000);
  const audioMenu = host.locator('.gt-audio [title="麦克风设置"]');
  await audioMenu.tap();
  const panel = host.locator('#mic-settings');
  await panel.waitFor();
  const rect = await panel.boundingBox();
  assert.ok(rect.x>=0 && rect.y>=0 && rect.x+rect.width<=390 && rect.y+rect.height<=844);
  await audioMenu.tap();
  await command(host,'cast',{character:'press'});
  await all(p=>click(p,'准备就绪'));
  await waitStage(pages,'opening');
  await screen('opening');
  assert.ok(await host.locator('.dr-caption p').evaluate(el=>el.clientWidth>=document.querySelector('main.gt').clientWidth*.88));
  const opening = await snapshot(host);
  assert.equal(opening.audio.mode,'public');
  await host.locator('.gt-audio [data-mic-toggle]').tap();
  await host.waitForFunction(()=>window.media().producer?.track?.enabled);
  const id = await host.evaluate(()=>window.media().producer.id);
  await lineDeadline(table);
  await host.waitForFunction(epoch=>window.game().view.epoch>epoch,opening.epoch);
  assert.equal((await snapshot(host)).audio.grant,opening.audio.grant);
  assert.ok(await host.evaluate(()=>window.media().producer.track.enabled));
  await verifyDecoded(peers[0],id,tones[0]);
  await deadline(table);
  await waitStage(pages,'read');
  for (const v of await all(snapshot)) assert.equal(v.audio.mode,'public');
  await tap('拆开剧本');
  await screen('reading');
  for (const size of [{width:320,height:568},{width:667,height:375},mobile.viewport]) {
    await host.setViewportSize(size);
    await host.waitForFunction(w=>document.querySelector('main.gt').clientWidth===w,Math.max(size.width,size.height));
    const reading = await host.locator('.dr-reader .dr-pages').evaluate(el=>({
      width:el.clientWidth, height:el.clientHeight, content:el.scrollHeight,
      font:parseFloat(getComputedStyle(el.querySelector(':scope > p')).fontSize),
      overflow:el.scrollWidth-el.clientWidth,
    }));
    assert.ok(reading.width>=Math.max(size.width,size.height)*.9 && reading.height>=Math.min(size.width,size.height)*.63
      && reading.content>reading.height && reading.font>=16 && reading.overflow<=1,JSON.stringify(reading));
    await button(host,'我已读完').tap({trial:true});
    await button(host,'游戏菜单').tap({trial:true});
    assert.ok(await host.locator('.gt-footer').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.TABLE_SHOTS) await host.screenshot({path:shots+'read-'+size.width+'.png'});
  }
  await tap('游戏菜单');
  await tap('关闭');
  await host.locator('.dr-reader .dr-relations').first().tap();
  await host.locator('.dr-reader .dr-impression').first().waitFor();
  await tap('时间线');
  await host.locator('.dr-reader .dr-when').first().waitFor();
  await tap('经历');
  const page = host.locator('.dr-reader .dr-pages');
  assert.ok(await page.evaluate(el => el.scrollTop > 0),'return to the same place in the booklet');
  await page.getByRole('button',{name:/回到经历开头/}).tap();
  await host.waitForFunction(() => document.querySelector('.dr-reader .dr-pages').scrollTop === 0);
  await tap('我已读完');
  await Promise.all(peers.map(p=>command(p,'seen')));
  await waitStage(pages,'scene');
  await deadline(table);
  await waitStage(pages,'explore');
  console.log('PASS live stage audio across lines and reading permissions');
  await host.locator('.dr-floor').waitFor();
  await tap('游戏菜单');
  await screen('menu');
  await tap('图鉴');
  await host.locator('.dr-cast-member').first().waitFor();
  await tap('收起手册');
  await tap('游戏菜单');
  await tap('Wiki');
  await host.locator('.gt-book input').waitFor();
  await tap('收起手册');
  await tap('游戏菜单');
  await tap('我的剧本');
  await host.locator('.dr-book').waitFor();
  await tap('关闭');
  await tap('游戏菜单');
  await tap('公开记录');
  await tap('关闭');
  await screen('map');
  for (const size of [{width:320,height:568},{width:667,height:375},mobile.viewport]) {
    await host.setViewportSize(size);
    await host.waitForFunction(w=>document.querySelector('main.gt').clientWidth===w, Math.max(size.width,size.height));
    assert.ok(await host.locator('.dr-room-head').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'map controls '+size.width);
    await tap('全局地图');
    assert.equal(await host.locator('.dr-mini').count(),2);
    assert.equal(await host.locator('.dr-atlas [data-lead]').count(),4);
    await tap('关闭地图');
  }
  await tap('全局地图');
  await host.locator('.dr-atlas [data-lead="tray"]').tap();
  await screen('route');
  await host.locator('.dr-path button').first().tap();
  await host.locator('[data-map="hall"]').waitFor();
  await host.locator('.dr-path button').first().tap();
  const closeup = host.locator('.dr-closeup');
  await closeup.locator('[data-detail-action="uncover"]').tap();
  await closeup.locator('[data-detail-action="personal"]').tap();
  await host.locator('.dr-item').waitFor();
  const secret = (await snapshot(host)).me.drama.profile.tasks.find(t => t.at==='tray').reward;
  assert.ok(secret);
  await tap('收进背包');
  assert.equal(await closeup.locator('.dr-altered').evaluate(el=>el.style.visibility),'hidden');
  await tap('返回地图');
  await closeup.waitFor({state:'hidden'});
  assert.equal(await host.locator('.dr-path').count(),0);
  await tap('查看全图');
  await tap('前往影院前厅');
  await host.locator('[data-map="foyer"]').waitFor();
  console.log('PASS global route across doors, optional task and no early darkroom reveal');
  assert.equal(await host.locator('.dr-inspector').count(),0);
  assert.ok(await host.locator('.dr-port').evaluate(el=>el.clientWidth>=800 && el.clientHeight>275 &&
    el.querySelector('.dr-map').clientHeight > el.clientHeight));
  const before = await host.locator('.dr-map').boundingBox();
  await tapTile();
  await waitUntil(async()=> {
    const after = await host.locator('.dr-map').boundingBox();
    return Math.abs(after.x-before.x)+Math.abs(after.y-before.y)>5;
  },'camera follows walk');
  await tap('查看全图');
  await screen('overview');
  await tap('查看插画全景');
  assert.equal(await host.locator('.dr-closeup').count(),0);
  const monitoring = host.locator('[data-at="desk"]');
  await monitoring.tap();
  const frame = host.locator('.dr-closeup .dr-frame');
  await frame.waitFor();
  assert.equal(await frame.locator('.dr-prop').count(),0);
  await inspectGestures(frame);
  await screen('focused');
  for (const size of [{width:320,height:568},{width:667,height:375},mobile.viewport]) {
    await host.setViewportSize(size);
    await host.waitForFunction(w=>document.querySelector('.dr-frame').clientWidth===w,Math.max(size.width,size.height));
    assert.ok(await host.locator('.dr-closeup > header').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const hot = frame.locator('[data-detail-action="uncover"]');
    await hot.tap({trial:true});
  }
  await tap('随身资料');
  await host.locator('.dr-book .dr-bag').waitFor();
  await tap('关闭');
  await frame.locator('[data-detail-action="uncover"]').tap();
  await frame.locator('[data-detail-action="take"]').tap();
  await button(host,'保留痕迹').waitFor();
  await screen('receipt');
  assert.equal(await button(host,'保留痕迹').getAttribute('aria-pressed'),'true');
  await tap('恢复原样');
  await tap('收进背包');
  const cue = peers[0].locator('.dr-doing[data-emphasis="true"]');
  await cue.waitFor();
  assert.match(await cue.textContent(),/✦/);
  if (await frame.locator('[data-detail-action="personal"]').count()) {
    await frame.locator('[data-detail-action="personal"]').tap();
    await tap('收进背包');
  }
  await tap('返回地图');
  await tap('查看全图');
  await monitoring.tap();
  const state = async () => (await snapshot(host)).me.drama;
  const alterations = async () => frame.locator('.dr-altered').evaluate(img => img.style.maskImage);
  await frame.locator('[data-detail-action="uncover"]').waitFor();
  const beforeReview = await state();
  assert.ok(!beforeReview.detail.open && beforeReview.confirmed.includes('desk'));
  const beforeOpening = await alterations();
  await frame.locator('[data-detail-action="uncover"]').tap();
  await frame.locator('[data-detail-action="confirmSite"]').tap();
  await button(host,'完成复查').waitFor();
  assert.notEqual(await alterations(),beforeOpening);
  assert.equal((await state()).receipt.serial,beforeReview.receipt.serial);
  assert.deepEqual((await state()).evidence,beforeReview.evidence);
  await screen('reconfirm');
  await tap('完成复查');
  await frame.locator('.dr-recheck').waitFor();
  const memory = (await snapshot(host)).me.drama.detail.revisit;
  assert.ok(memory);
  await frame.evaluate(el=>Promise.all(el.parentElement.parentElement.getAnimations().map(a=>a.finished)));
  await screen('revisit');
  await tap('再次检视');
  assert.ok((await host.locator('.dr-voice p').textContent()).includes(memory));
  await tap('返回地图');
  await share(peers[0]);
  await tap('收起调查面板');
  for (const at of ['clock','ticket']) {
    await tap('查看全图');
    await host.locator('[data-at="'+at+'"]').tap();
    await frame.locator('[data-detail-action="uncover"]').tap();
    await frame.locator('[data-detail-action="take"]').tap();
    await host.getByText(/唯一物件/).waitFor();
    await tap('收进背包');
    await tap('返回地图');
    await frame.waitFor({state:'hidden'});
  }
  const transfer = async (from,to) => command(from,'offer',{clue:'watch',target:(await snapshot(to)).me.no});
  const hasWatch = async p=>(await snapshot(p)).me.drama.evidence.some(e=>e.id==='watch');
  await transfer(host,peers[0]);
  await click(peers[0],'接过');
  await click(peers[0],'收进背包');
  assert.ok(!await hasWatch(host) && await hasWatch(peers[0]));
  await tap('查看插画全景');
  const panorama = host.locator('.dr-closeup[data-panorama="true"]');
  await panorama.waitFor();
  await panorama.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  await screen('panorama');
  await transfer(peers[0],host);
  await tap('接过');
  await tap('收进背包');
  assert.ok(await hasWatch(host) && !await hasWatch(peers[0]));
  await tap('放大插画');
  assert.equal(await panorama.locator('.dr-camera').getAttribute('data-adjusted'),'true');
  await tap('还原全景');
  await tap('返回地图');
  await tap('召集讨论');
  await host.getByText('即将集合').waitFor({state:'attached'});
  const banner = host.locator('.dr-summons');
  assert.match(await banner.innerText(),/1 号.*陆遥.*发起了讨论/);
  const timer = banner.locator('time');
  const initial = await timer.innerText();
  await tap('游戏菜单');
  await tap('背包');
  await screen('countdown');
  await waitUntil(async()=>await timer.innerText()!==initial,'summons ticks across menus',2300);
  await tap('收起调查面板');
  await deadline(table);
  await waitStage(pages,'gather');
  for (const v of await all(snapshot)) assert.equal(v.audio.mode,'public');
  await deadline(table);
  await waitStage(pages,'discuss');
  assert.equal(await banner.count(),0);
  await tap('案情地图');
  await screen('atlas');
  await tap('查看影院前厅平面图');
  await tap('标记售票窗');
  await screen('plan');
  for (const size of [{width:320,height:568},{width:667,height:375},{width:1280,height:780},mobile.viewport]) {
    await host.setViewportSize(size);
    await host.waitForFunction(w=>document.querySelector('main.gt').clientWidth===w,Math.max(size.width,size.height));
    assert.ok(await host.locator('.dr-atlas').evaluate(el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1));
    await button(host,'标记售票窗').tap({trial:true});
  }
  await tap('查看插画全景');
  await panorama.waitFor();
  await tap('返回地图');
  assert.equal(await host.locator('.dr-pin b').textContent(),'售票窗');
  await host.locator('.dr-share-point').tap();
  await peers[0].locator('.dr-atlas-trigger small').waitFor();
  await click(peers[0],'案情地图');
  await peers[0].locator('.dr-point-list button').click();
  assert.equal(await peers[0].locator('.dr-pin b').textContent(),'售票窗');
  await host.locator('.dr-share-point[aria-pressed="true"]').tap();
  await peers[0].locator('.dr-pin[data-pointed="true"]').waitFor({state:'detached'});
  await click(peers[0],'关闭地图');
  await tap('放映厅');
  assert.equal(await host.locator('.dr-pin').count(),6);
  await host.getByRole('img',{name:/宋延的遗体/}).waitFor();
  await screen('victim');
  await tap('查看插画全景');
  assert.equal(await panorama.count(),0);
  await tap('总览');
  await host.locator('.dr-entry button').first().tap();
  assert.equal(await host.locator('.dr-pin b').textContent(),'前厅钟');
  await tap('关闭地图');
  await tap('游戏菜单');
  await tap('背包');
  await host.locator('.gt-box [data-slot="press-task"]').tap();
  await tap('向全桌出示');
  await peers[0].locator('.dr-bubble[data-display="1"]').waitFor();
  assert.ok(!JSON.stringify((await snapshot(peers[0])).me.drama.shown).includes(secret));
  await host.locator('.gt-box [data-slot="impact"]').tap();
  await tap('替换出示');
  await peers[0].locator('.dr-bubble[data-display="1"]').waitFor();
  await host.locator('.dr-item').waitFor({state:'hidden'});
  await host.getByRole('dialog',{name:'随身记录'}).getByRole('button',{name:'关闭'}).tap();
  await tap('结束讨论');
  const confirmed = '.dr-witness [data-seat="1"] [data-concluded="true"]';
  await peers[0].locator(confirmed).waitFor();
  await screen('confirmed');
  await tap('撤销结束');
  await peers[0].locator(confirmed).waitFor({state:'detached'});
  await Promise.all(peers.map(p=>click(p,'结束讨论')));
  await host.getByText('已确认 3/4',{exact:true}).waitFor();
  await host.locator('.dr-bubble[data-display="1"]').waitFor();
  await tap('结束讨论');
  await waitStage(pages,saved.interim?'ballot':'scene');
  assert.equal(await host.locator(confirmed).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS portrait navigation, touch pan and pinch, trace sharing, unique transfers, summons, atlas and panoramas');
} catch (error) {
  console.error(error.stack,errors);
  if (host && process.env.TABLE_SHOTS) await host.screenshot({path:shots+'portrait-failure.png'});
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
