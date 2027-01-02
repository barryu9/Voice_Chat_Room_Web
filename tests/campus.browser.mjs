import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { checkCampusArt } from './campus-art.mjs';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import { button, click, command, deadline, guest, snapshot, testSignal, waitStage } from './tabletop-helpers.mjs';

const server = await startTestServer();
const table = backend('./src/mediasoup/roomManager').getRoom('table-campus').table;
const shots=fileURLToPath(new URL('../local-audio-review/table-shots/campus-',import.meta.url));
const errors=[], pages=[];
const all=fn=>Promise.all(pages.map(fn));
const stage=phase=>waitStage(pages,phase);
let fixture;
async function snap(page,name) {
  await page.mouse.move(2,2);
  await delay(480);
  if(process.env.TABLE_SHOTS) await page.screenshot({path:shots+name+'.png'});
  const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll(
    '.dr-closeup,.dr-closeup>header,.dr-closeup>footer,.dr-screen,.dr-lobby,.dr-paper,.dr-council,.dr-explore'
  )).filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className));
  assert.deepEqual(clipped,[],name+' overflow '+clipped.join(','));
  if (['entry','upper','grounds','entry-final','upper-final'].includes(name)) {
    const blocked=await page.locator('.dr-map .dr-hot').evaluateAll(buttons=>buttons.filter(b=>{
      const r=b.getBoundingClientRect();
      return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).map(b=>b.title));
    assert.deepEqual(blocked,[],name+' has obstructed points');
  }
}
async function next(phase) {
  await deadline(table);
  await stage(phase);
}
async function discuss() {
  await next('explore');
  await next('gather');
  await next('discuss');
}
async function go(page,id) {
  const map=(await snapshot(page)).schema.script.maps.find(m=>m.id===id);
  await click(page,'前往'+map.title);
  await page.locator('.dr-map[data-map="'+id+'"]').waitFor();
}
async function search(page,at,id,answer,tool) {
  await page.locator('.dr-hot[data-at="'+at+'"]').click();
  const panel=page.locator('.dr-closeup');
  await panel.waitFor();
  await panel.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
  const state=await snapshot(page);
  assert.equal(state.me.drama.detail.at,at);
  if(!state.me.drama.detail.open) await panel.locator('[data-detail-action="uncover"]').click();
  if(tool) await panel.locator('[data-tool="'+tool+'"]').click();
  await panel.locator('[data-detail-action="take"]').waitFor();
  await snap(page,at+(at==='cpGrass'||at==='cpLocker'?'-'+state.round:''));
  const plate=await panel.locator('.dr-camera').evaluate(el=>({
    room:el.parentElement.dataset.plate, ratio:el.clientWidth/el.clientHeight,
  }));
  const expected=['campusUpper','campusGround'].includes(plate.room)?1.5:1672/941;
  assert.ok(Math.abs(plate.ratio-expected)<.01,'scene aspect ratio at '+at);
  await panel.locator('[data-detail-action="take"]').click();
  if(answer) {
    await page.getByLabel('机关答案').fill(answer);
    await snap(page,at+'-lock');
    await click(page,'解锁');
  }
  await page.locator('.dr-discovery [data-clue="'+id+'"]').waitFor();
  assert.ok((await snapshot(page)).me.drama.evidence.some(c=>c.id===id));
  await snap(page,id);
  await click(page,'收进背包');
  await click(page,'返回地图');
  await panel.waitFor({state:'hidden'});
  console.log('Collected',id);
}
try {
  fixture=await openBrowser(server.origin);
  await checkCampusArt(fixture,shots);
  const a=await guest(fixture,'松针','',errors);
  pages.push(a);
  await click(a,'入座 · 校园七大不可思议');
  await a.locator('.gt-campus .dr-lobby').waitFor();
  assert.equal((await snapshot(a)).options.interim,false);
  await snap(a,'lobby');
  await click(a,'选角 · 当前随机');
  await a.locator('[data-cast="liChuan"]').click();
  pages.push(...await Promise.all(['落叶','月亮','星光','南风'].map((n,i)=>guest(fixture,n,'table-campus',errors,{hasTouch:i===0}))));
  const mobile=pages[1];
  await mobile.setViewportSize({width:390,height:844});
  await snap(mobile,'lobby-mobile');
  await all(testSignal);
  await all(p=>click(p,'加入语音'));
  await all(p=>button(p,'断开语音').waitFor());
  await all(p=>click(p,'准备就绪'));
  await stage('opening');
  await snap(a,'opening');
  await next('read');
  await all(p=>click(p,'拆开剧本'));
  await all(async p=>assert.equal(await p.locator('.dr-impression').count(),4));
  await snap(mobile,'read-mobile');
  await all(p=>click(p,'我已读完'));
  await stage('scene');
  await next('explore');
  await snap(a,'entry');
  await snap(mobile,'entry-mobile');
  assert.equal((await snapshot(a)).me.role.skill,'liChuan');
  await search(a,'cpBoard','campusMap');
  assert.equal((await snapshot(mobile)).me.drama.evidence.length,0);
  await button(mobile,'查看全图').tap();
  await mobile.locator('.dr-hot[data-at="cpBoard"]').tap();
  await mobile.locator('[data-detail-action="take"]').waitFor();
  await snap(mobile,'board-mobile');
  await mobile.locator('[data-detail-action="take"]').tap();
  await mobile.locator('.dr-discovery [data-clue="campusMap"]').waitFor();
  await button(mobile,'收进背包').tap();
  await button(mobile,'返回地图').tap();
  await go(a,'campusGround');
  await snap(a,'grounds');
  await search(a,'cpBody','bodySmile');
  await search(a,'cpGrass','campusWatch');
  await search(a,'cpWell','wellStone');
  await discuss();
  await snap(a,'discussion');
  await next('scene');
  await next('explore');
  await go(a,'campusUpper');
  await snap(a,'upper');
  await search(a,'cpBeethoven','beethovenNote');
  await go(a,'campusEntry');
  await search(a,'cpLocker','lockerList','423');
  await discuss();
  await next('scene');
  await next('explore');
  // Intentionally skip both previous-act washroom notes. Recheck them now.
  await snap(a,'entry-final');
  await search(a,'cpStall','toiletLid');
  await search(a,'cpTank','noteTorn');
  await search(a,'cpLocker','marriageContract');
  await go(a,'campusGround');
  await search(a,'cpGrass','wellPowder');
  await search(a,'cpGuard','cottonSwab');
  await go(a,'campusEntry');
  await go(a,'campusUpper');
  await snap(a,'upper-final');
  await search(a,'cpKit','testKit');
  await search(a,'cpDesk','powderMatch','2110','cottonSwab');
  await discuss();
  await next('ballot');
  await all(p=>command(p,'choose',{target:0}));
  await stage('end');
  assert.equal((await snapshot(a)).result.winner,'凶手');
  await snap(a,'ending');
  assert.deepEqual(errors,[]);
  console.log('Campus · five separate clients, mobile reading, three maps, both locks, rechecks, fallback supplies and final ballot passed.');
} catch(error) {
  console.error(error,table.state.phase,errors);
  if(process.env.TABLE_SHOTS && pages.length) await pages[0].screenshot({path:shots+'failure.png'}).catch(()=>{});
  process.exitCode=1;
} finally {
  for(const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
