import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import { click, command, deadline, guest, snapshot, testSignal, waitStage } from './tabletop-helpers.mjs';

const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const { getPack } = backend('./src/games/catalog');
const shots = fileURLToPath(new URL('../local-audio-review/table-shots/', import.meta.url));
const errors = [];
let fixture;
const mobile = process.argv.includes('--mobile');
const viewport = mobile ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {};

async function snap(page, name) {
  if (!process.env.TABLE_SHOTS) return;
  await page.mouse.move(1, 1);
  await delay(650);
  await page.screenshot({ path:shots + 'art-' + name + '.png' });
}
async function play(book) {
  const id = 'table-' + book.id;
  const table = getRoom(id).table;
  const host = await guest(fixture,'冬青',id,errors,viewport);
  const pages = [host];
  const all = callback => Promise.all(pages.map(callback));
  const options = getPack(book.id).defaults(book.max);
  options.interim = false;
  options.clocks.grace = 120;
  await command(host,'configure',{ options });
  pages.push(...await Promise.all(['晴岚','鹿鸣','仲夏','山茶','谷雨'].slice(0, book.max - 1)
    .map(n => guest(fixture,n,id,errors,viewport))));
  const next = async phase => { await deadline(table); await waitStage(pages,phase); };
  const button = (page, kind) => page.locator('[data-detail-action="' + kind + '"]');
  async function visit(page, at) {
    await page.locator('.dr-closeup').waitFor({state:'hidden'});
    const overview = async () => {
      if (mobile) await page.getByRole('button',{name:'查看全图'}).tap();
    };
    await overview();
    const dest = book.maps.find(m => m.places.some(p => p.id === at));
    if (!await page.locator('[data-map="' + dest.id + '"]').count()) {
      if (!await page.getByRole('button',{name:'前往' + dest.title,exact:true}).count()) {
        await click(page,'前往客堂');
        await page.locator('[data-map="lodge"]').waitFor();
        await overview();
      }
      await click(page, '前往' + dest.title);
      await page.locator('[data-map="' + dest.id + '"]').waitFor();
      await overview();
    }
    await page.locator('[data-at="' + at + '"]').click();
    const panel = page.locator('.dr-closeup');
    await panel.waitFor();
    await panel.locator('img').evaluateAll(imgs => Promise.all(imgs.map(i => i.decode())));
    const checkTargets = async () => {
      const issues = await panel.evaluate(async el => {
        const camera = el.querySelector('.dr-camera');
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await Promise.all(camera.getAnimations().map(a=>a.finished));

        const frame = el.querySelector('.dr-frame').getBoundingClientRect();
        const invalid = [];
        if (el.getBoundingClientRect().height !== innerHeight || el.scrollWidth > el.clientWidth + 1) invalid.push('size');
        if (el.querySelector('.dr-prop')) invalid.push('unrelated action');
        for (const hot of el.querySelectorAll('[data-detail-action]')) {
          const b = hot.getBoundingClientRect();
          const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
          if (cx < frame.left || cx > frame.right || cy < frame.top || cy > frame.bottom ||
              !hot.contains(document.elementFromPoint(cx,cy))) invalid.push(hot.title);
        }
        return invalid;
      });
      assert.deepEqual(issues,[],at);
    };
    await checkTargets();
    assert.equal((await snapshot(page)).me.drama.detail.at, at);
    if (await button(page,'uncover').count()) {
      if (mobile) await button(page,'uncover').tap();
      else await button(page,'uncover').click();
      await page.locator('.dr-closeup[data-open="true"]').waitFor();
      await checkTargets();
    }
  }
  try {
    await all(testSignal);
    await all(p => click(p,'加入语音'));
    await all(p => click(p,'准备就绪'));
    await waitStage(pages, 'opening');
    await next('read');
    const roster = await all(snapshot);
    const players = Object.fromEntries(roster.map((v,i) => [v.me.role.skill, pages[i]]));
    await all(p => command(p,'seen'));
    await waitStage(pages,'scene');
    await next('explore');
    if (book.id === 'inn') {
      const traces = new Set();
      for (const [role,p] of Object.entries(players)) {
        await visit(p,'gong');
        traces.add(await p.locator('.dr-trace path').getAttribute('d'));
        await p.locator('.dr-hint-toggle').click();
        await snap(p,role);
        if (p === host) {
          await button(host,'take').click();
          await click(host,'收进背包');
        }
        await click(p,'返回地图');
        await p.locator('.dr-closeup').waitFor({state:'hidden'});
      }
      assert.equal(traces.size,4);
      for (const p of pages) assert.equal((await snapshot(p)).me.drama.evidence.length, p === host ? 1 : 0);
      await visit(host,'palm');
      assert.ok((await snapshot(host)).me.drama.detail.needs);
      assert.equal(await button(host,'take').count(),0);
      await snap(host,'thought');
      await click(host,'返回地图');
    }
    await all(async (p,i) => {
      const profile = roster[i].me.drama.profile;
      for (const target of [...profile.tasks, ...(profile.power ? [profile.power] : [])]) {
        const kind = target.name ? 'power' : 'personal';
        await visit(p,target.at);
        const action = button(p,kind);
        assert.ok((await action.getAttribute('aria-label')).includes(target.name || target.label));
        if (target.name || target.mandatory) await snap(p,target.at + '-private');
        await action.click();
        await p.waitForFunction(place => {
          const me = window.game().view.me.drama.profile;
          return !!(me.power?.at === place ? me.power.reward : me.tasks.find(t => t.at === place)?.reward);
        }, target.at);
        await click(p,'收进背包');
        await click(p,'返回地图');
        await p.locator('.dr-closeup').waitFor({state:'hidden'});
      }
    });
    console.log(book.id,'all character actions passed');
    let total = 0;
    for (const [index, act] of book.acts.entries()) {
      if (index) { await next('scene'); await next('explore'); }
      for (const c of act.clues) {
        total++;
        if (c.id === 'bells') continue;
        const p = ['print','heel'].includes(c.id) ? players.fighter :
          ['clay','tip','plum'].includes(c.id) ? players.brother :
          ['lamp','photo'].includes(c.id) ? players.press : host;
        await visit(p,c.at);
        const detail = (await snapshot(p)).me.drama.detail;
        assert.equal(detail.needs,undefined,c.at);
        const tool = p.locator('[data-tool]');
        if (await tool.count()) {
          await snap(p,c.id + '-tool');
          await tool.click();
        }
        if (mobile) await button(p,'take').tap();
        else await button(p,'take').click();
        if (c.puzzle) {
          await p.getByLabel('机关答案').fill(c.puzzle.answer);
          await click(p,'解锁');
        }
        await p.waitForFunction(id => window.game().view.me.drama.evidence.some(e => e.id === id),c.id);
        if (c.irreversible || c.unique) assert.equal(await p.locator('.dr-arrange').count(),0);
        else assert.equal(await p.getByRole('button',{ name:'保留痕迹', exact:true }).getAttribute('aria-pressed'),'true');
        await click(p,'收进背包');
        assert.ok((await snapshot(p)).me.drama.detail.revisit,c.id);
        assert.equal(await button(p,'take').count(),0);
        if (['timer','hook','scrap','gem','dispatch','sword','register','photo','letter','plum','watch'].includes(c.id)) {
          await snap(p,c.id);
        }
        if (c !== act.clues.at(-1)) await click(p,'返回地图');
        if (c.id === 'clay') {
          const target = players.fighter;
          await visit(target,c.at);
          await click(target,'返回地图');
          await command(p,'offer',{ target:(await snapshot(target)).me.no, clue:c.id });
          await click(target,'接过');
          await click(target,'收进背包');
          assert.ok(!(await snapshot(p)).me.drama.evidence.some(e => e.id === c.id));
        }
      }
      assert.equal(table.state.data.evidence.length,total);
      assert.equal(table.state.data.gather,undefined);
      assert.ok((await snapshot(host)).me.drama.call);
      await command(host,'summon');
      assert.match(table.state.data.gather,/号.*发起/);
      await next('gather');
      await all(p => p.locator('.dr-closeup').waitFor({state:'hidden'}));
      await next('discuss');
      console.log(book.id,'act',index+1,total,'investigated sites');
    }
    await next('ballot');
    await all(p => command(p,'choose',{target:0}));
    await waitStage(pages,'end');
    assert.equal(table.state.result.winner,'凶手');
    assert.deepEqual(errors,[]);
  } catch (error) {
    console.error(book.id,table.state.phase,table.state.round,errors);
    if (process.env.TABLE_SHOTS) await all((p,i) => snap(p,'failed-' + i).catch(() => {}));
    throw error;
  } finally {
    for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
    await all(p => p.close());
  }
}

try {
  fixture = await openBrowser(server.origin);
  for (const name of ['inn','rain']) {
    if (!process.argv[2] || process.argv[2] === '--mobile' || process.argv[2] === name) await play(backend('./src/games/mystery/' + name));
  }
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
