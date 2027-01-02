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

// Use real wheel + pointer events so a leaked click after dragging fails the test.
async function mouseCamera(page, panel, target, reset) {
  const camera = panel.locator('.dr-camera');
  const steady = () => panel.evaluate(async el=>{
    await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
    await Promise.all([el,el.querySelector('.dr-camera')].flatMap(e=>e.getAnimations().map(a=>a.finished)));
  });
  await steady();
  const initial = await camera.boundingBox();
  const frame = await panel.locator('.dr-frame').boundingBox();
  const x = frame.x + frame.width*.37, y = frame.y + frame.height*.42;
  await page.mouse.move(x,y);
  await page.mouse.wheel(0,-160);
  await page.waitForFunction(w=>document.querySelector('.dr-closeup:not([inert]) .dr-camera').offsetWidth > w, initial.width*1.1);
  const enlarged = await camera.boundingBox();
  assert.ok(Math.abs((x-initial.x)/initial.width-(x-enlarged.x)/enlarged.width)<.003,'zoom x anchor');
  assert.ok(Math.abs((y-initial.y)/initial.height-(y-enlarged.y)/enlarged.height)<.003,'zoom y anchor');
  await page.mouse.wheel(0,80);
  await page.waitForFunction(w=>document.querySelector('.dr-closeup:not([inert]) .dr-camera').offsetWidth < w, enlarged.width*.95);
  // Zoom around a clickable point and drag from its center.
  await click(page,reset);
  await steady();
  const hot = await target.boundingBox();
  const cx = hot.x + hot.width/2, cy = hot.y + hot.height/2;
  await page.mouse.move(cx,cy);
  await page.mouse.wheel(0,-160);
  await page.waitForFunction(w=>document.querySelector('.dr-closeup:not([inert]) .dr-camera').offsetWidth > w, initial.width*1.1);
  const from = await camera.boundingBox();
  const dx = from.x < frame.x-(from.width-frame.width)/2 ? 55 : -55;
  await page.mouse.down();
  await page.mouse.move(cx+dx,cy,{steps:6});
  await page.mouse.up();
  await steady();
  assert.ok(Math.abs((await camera.boundingBox()).x-from.x-dx)<2,'horizontal drag from marker');
  await click(page,reset);
  await steady();
  assert.deepEqual(await camera.boundingBox(),initial);
}

// Inspect the actual composited painting, leaving SVG controls outside it alone.
async function checkArtwork(panel, room) {
  const painting = panel.locator('.dr-camera .dr-paint');
  assert.equal(await painting.locator('svg').count(), 0, room + ' should use painted props');
  const selectors = {
    lodge:['.dr-offerings','.dr-duty-tag'],
    foyer:['.dr-locker-stub','.dr-clipboard','.dr-refund','.dr-lobby-dial'],
    hall:['.dr-film-strip','.dr-instant-print','.dr-tin-seal'],
  }[room];
  const textures = await painting.evaluate(async (el, selectors) => {
    const urls = selectors.map(selector => {
      const layer = el.querySelector(selector);
      if (!layer || !layer.offsetWidth || !layer.offsetHeight) throw Error('missing layer ' + selector);
      if (layer.classList.contains('dr-painted') && Math.abs(layer.offsetWidth-layer.offsetHeight)>1) {
        throw Error('the camera stretched an atlas cell ' + selector);
      }
      return getComputedStyle(layer).backgroundImage.slice(5,-2);
    });
    return Promise.all([...new Set(urls)].map(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth;
    }));
  }, selectors);
  assert.ok(textures.every(size => size >= 768), room);
}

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
  options.clocks.explore = 900;
  await command(host,'configure',{ options });
  pages.push(...await Promise.all(['晴岚','鹿鸣','仲夏','山茶','谷雨'].slice(0, book.max - 1)
    .map(n => guest(fixture,n,id,errors,viewport))));
  const next = async phase => { await deadline(table); await waitStage(pages,phase); };
  const button = (page, kind) => page.locator('[data-detail-action="' + kind + '"]');
  const checkedArt = new Set();
  async function visit(page, at, stayClosed=false) {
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
    if (['lodge','foyer','hall'].includes(dest.id) && at !== dest.body?.at && !checkedArt.has(dest.id)) {
      await checkArtwork(panel,dest.id);
      checkedArt.add(dest.id);
    }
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
    if (stayClosed) return;
    if (await button(page,'uncover').count()) {
      if (at === 'clock' && (await snapshot(page)).round === 1) {
        await panel.locator('.dr-camera .dr-wristwatch[data-face="back"]').waitFor({timeout:3000});
      }
      if (at === 'bed') {
        assert.equal(await panel.locator('.dr-camera .dr-bed-fold').count(),0);
        await snap(page,'bed-before');
      }
      if (mobile) await button(page,'uncover').tap();
      else await button(page,'uncover').click();
      await page.locator('.dr-closeup[data-open="true"]').waitFor();
      await checkTargets();
    }
  }
  try {
    await all(testSignal);
    await all(p => click(p,'加入语音'));
    // Exercise the recipient's confirmation after using another player's clay.
    if (book.id === 'inn' && !mobile) await command(host,'cast',{character:'fighter'});
    await all(p => click(p,'准备就绪'));
    await waitStage(pages, 'opening');
    await next('read');
    const roster = await all(snapshot);
    if (book.id === 'inn' && !mobile) assert.equal(roster[0].me.role.skill,'fighter');
    const players = Object.fromEntries(roster.map((v,i) => [v.me.role.skill, pages[i]]));
    await all(p => command(p,'seen'));
    await waitStage(pages,'scene');
    await next('explore');
    if (process.argv.includes('--panorama')) {
      const inn = book.id==='inn';
      const p = inn ? host : players.press;
      const hit = target => mobile ? target.tap() : target.click();
      const map = book.maps.find(m=>m.id===(inn?'west':'foyer'));
      const panel = p.locator('.dr-closeup:not([data-panorama])');
      for (const at of inn ? ['lamp'] : ['clock','desk','ticket']) {
        await visit(p,at,true);
        if (!mobile && (at==='lamp'||at==='clock')) {
          await mouseCamera(p,panel,button(p,'uncover'),'回到调查点');
          assert.equal((await snapshot(p)).me.drama.detail.open,false);
        }
        if (await button(p,'uncover').count()) await hit(button(p,'uncover'));
        await hit(button(p,'take'));
        await click(p,'收进背包');
        await click(p,'返回地图');
      }
      const overview = p.locator('.dr-closeup[data-panorama="true"]');
      const key = inn?'medicine':'locker';
      const point = overview.locator('[data-panorama-site="'+key+'"]');
      const getPosition = () => p.evaluate(()=>window.game().motion.figures.find(f=>f.no===window.game().view.me.no));
      const origin = await getPosition();
      await click(p,'查看插画全景');
      await point.waitFor();
      assert.equal(await overview.locator('[data-panorama-site]').count(),map.places.length);
      if (!mobile) await mouseCamera(p,overview,point,'还原全景');
      assert.equal((await snapshot(p)).me.drama.detail,undefined);
      await snap(p,book.id+'-pins'+(mobile?'-mobile':''));
      await click(p,'放大插画');
      await point.click({trial:true});
      const saved = await overview.locator('.dr-camera').boundingBox();
      await hit(point);
      await panel.waitFor();
      const detail = (await snapshot(p)).me.drama.detail;
      assert.equal(detail.at,key);
      assert.equal(detail.panorama,true);
      assert.deepEqual(await getPosition(),origin);
      if (!inn) {
        if (!detail.open) await hit(button(p,'uncover'));
        await hit(button(p,'personal'));
        await click(p,'收进背包');
        assert.ok((await snapshot(p)).me.drama.profile.tasks.find(t=>t.at===key).done);
      }
      await click(p,'返回全景');
      await point.waitFor();
      assert.deepEqual(await overview.locator('.dr-camera').boundingBox(),saved);
      assert.equal((await snapshot(p)).me.drama.detail,undefined);
      await click(p,'返回地图');
      await click(p,'全局地图');
      await click(p,'查看'+map.title+'平面图');
      await hit(p.locator('.dr-atlas .dr-panorama-button'));
      await hit(point);
      await panel.waitFor();
      await p.keyboard.press('Escape');
      await point.waitFor();
      await click(p,'返回地图');
      await click(p,'关闭地图');
      assert.deepEqual(errors,[]);
      console.log(book.id,mobile?'portrait':'desktop','panorama and close-up controls passed');
      return;
    }
    if (process.argv.includes('--bounds')) {
      const hit = target=>mobile ? target.tap() : target.click();
      if (book.id==='inn') {
        assert.match(roster.find(v=>v.me.role.skill==='hostess').me.drama.profile.timeline
          .find(([time])=>time==='23:03–09')[1],/好像又听见廊下有人轻步走过/);
        await visit(host,'well');
        await hit(button(host,'take'));
        await click(host,'收进背包');
        const mask=await host.locator('.dr-camera .dr-altered').evaluate(el=>el.style.maskImage);
        assert.match(mask,/6% 25% at 12% 25%/);
        assert.match(mask,/7% 32% at 17% 52%/);
        await snap(host,'pole-cleared');
      } else {
        const p=players.press;
        await visit(players.tickets,'locker');
        const clipboard=players.tickets.locator('.dr-camera .dr-clipboard');
        const board=await clipboard.boundingBox();
        const region=await button(players.tickets,'power').boundingBox();
        assert.ok(board && region && Math.abs(board.x+board.width/2-region.x-region.width/2)<region.width/2 &&
          Math.abs(board.y+board.height/2-region.y-region.height/2)<region.height/2,'clipboard outside its action');
        const marker=await button(players.tickets,'power').locator('span').boundingBox();
        const mx=board.x+board.width/2, my=board.y+board.height/2;
        assert.ok(marker && Math.abs(marker.x+marker.width/2-mx)<2 && Math.abs(marker.y+marker.height/2-my)<2,
          'the action marker misses the clipboard');
        // In portrait emulation the whole board is rotated, so use local offsets.
        assert.ok(await clipboard.evaluate(el=>{
          const frame=el.offsetParent;
          const top=el.offsetTop/frame.offsetHeight*100;
          const half=el.offsetHeight/frame.offsetHeight*50;
          return top-half>=34.4 && top+half<=45.3;
        }), 'clipboard overlaps the green lamp or the next locker');
        await snap(players.tickets,'clipboard-alignment');
        if (mobile) await players.tickets.touchscreen.tap(mx,my);
        else await players.tickets.mouse.click(mx,my);
        await click(players.tickets,'收进背包');
        await click(players.tickets,'返回地图');
        for (let round=1;round<=3;round++) {
          if (round===3) {
            await visit(p,'safelight');
            await hit(button(p,'take'));
            await click(p,'收进背包');
            await click(p,'返回地图');
          }
          await visit(p,'tray');
          const photo=button(p,'personal');
          assert.deepEqual(await photo.evaluate(el=>[el.style.left,el.style.top,el.style.width,el.style.height]),
            ['92%','76%','10%','13%']);
          if (round===3) {
            const develop=button(p,'take');
            assert.ok(await develop.evaluate(el=>parseFloat(el.style.left)+parseFloat(el.style.width)/2 < 87));
            await snap(p,'tray-targets');
            await hit(photo);
            await click(p,'收进背包');
            assert.ok((await snapshot(p)).me.drama.profile.tasks.find(t=>t.at==='tray').done);
            await hit(p.locator('[data-tool="lamp"]'));
            await hit(develop);
            await click(p,'收进背包');
          }
          await click(p,'返回地图');
          if (round<3) {
            await next('explore'); await next('gather'); await next('discuss');
            await next('scene'); await next('explore');
          }
        }
        await visit(p,'screen');
        await hit(button(p,'take'));
        const icon=p.locator('.dr-item [data-art="letter"]');
        await icon.waitFor();
        await icon.evaluate(async el=>{
          const img=new Image();
          img.src=getComputedStyle(el).backgroundImage.slice(5,-2);
          await img.decode();
        });
        assert.match(await icon.evaluate(el=>getComputedStyle(el).backgroundImage),/item-hospital-letter/);
        await snap(p,'hospital-letter');
        await click(p,'收进背包');
      }
      assert.deepEqual(errors,[]);
      console.log(book.id, mobile?'mobile':'desktop','illustration bounds passed');
      return;
    }
    if (process.argv.includes('--private')) {
      const inn=book.id==='inn';
      const p=players[inn?'fighter':'repair'], at=inn?'seal':'clock';
      await visit(p,at,true);
      const panel=p.locator('.dr-closeup');
      await panel.locator('.dr-independent').waitFor();
      await snap(p,at+'-separate');
      if (mobile) await panel.locator('.dr-independent').tap();
      else await panel.locator('.dr-independent').click();
      await click(p,'收进背包');
      const personal=(await snapshot(p)).me.drama;
      assert.equal(personal.detail.open,false);
      assert.ok(personal.profile.tasks.find(t=>t.at===at).done);
      if (!inn) await panel.locator('.dr-camera .dr-wristwatch[data-face="back"]').waitFor();
      assert.equal(personal.scenery.some(c=>c.at===at && !c.secondary),false);
      await click(p,'返回地图');
      if (!inn) {
        await visit(players.tickets,'locker');
        await snap(players.tickets,'locker-clipboard');
        await visit(players.projection,'tray');
        await snap(players.projection,'tray-film');
      }
      assert.deepEqual(errors,[]);
      console.log(book.id,'independent investigation left public object untouched');
      return;
    }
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
    await click(host,'全局地图');
    const plan = host.locator('.dr-atlas');
    await plan.waitFor();
    assert.equal(await plan.locator('.dr-mini').count(),book.maps.length);
    assert.equal(await plan.locator('.dr-mini[data-here="true"]').count(),1);
    assert.equal(await plan.locator('[data-lead]').count(),4);
    assert.equal(await plan.locator('.dr-entry').count(),book.acts[0].atlas.length);
    await snap(host,book.id+'-route');
    await plan.locator('[data-lead]').first().click();
    await plan.waitFor({state:'hidden'});
    assert.equal(await host.locator('.dr-hot[data-route="true"]').count(),1);
    await host.locator('.dr-path [aria-label="取消追踪"]').click();
    // Players share physical targets. Finish and release each lease before the next visit.
    for (const [i,p] of pages.entries()) {
      const profile = roster[i].me.drama.profile;
      for (const target of [...profile.tasks,...profile.powers]) {
        const kind = target.name ? 'power' : 'personal';
        await visit(p,target.at);
        const action = button(p,kind);
        assert.ok((await action.getAttribute('aria-label')).includes(target.name || target.label));
        if (target.at === 'clock') {
          const y = await action.evaluate(el=>parseFloat(el.style.top));
          assert.ok(kind === 'power' ? y < 24 : y > 60,'clock face and envelope must be distinct');
        }
        if (target.name) await snap(p,target.at + '-private');
        await action.click();
        await p.waitForFunction(place => {
          const me = window.game().view.me.drama.profile;
          return !![...me.powers,...me.tasks].find(t => t.at === place)?.reward;
        }, target.at);
        await click(p,'收进背包');
        await click(p,'返回地图');
        await p.locator('.dr-closeup').waitFor({state:'hidden'});
      }
    }
    console.log(book.id,'all character actions passed');
    let total = 0;
    for (const [index, act] of book.acts.entries()) {
      if (index) { await next('scene'); await next('explore'); }
      const unconfirmed = [];
      for (const c of act.clues) {
        total++;
        if (c.id === 'bells') continue;
        const p = ['print','heel'].includes(c.id) ? players.fighter :
          ['clay','tip','plum'].includes(c.id) ? players.brother :
          ['lamp','photo'].includes(c.id) ? players.press : host;
        if (p !== host) unconfirmed.push(c);
        await visit(p,c.at);
        const regionKey = c.at + ':' + (index+1);
        const object = p.locator('.dr-camera .dr-scene-object[data-region="' + regionKey + '"]');
        const loose = ['sword','pin','tip','plum','scabbard','pawn','portrait','service','lamp','call','shift','stub'].includes(c.id);
        if (loose || ['duty','labels'].includes(c.id)) {
          await object.waitFor({timeout:3000});
          await object.evaluate(async el => {
            if (Math.abs(el.offsetWidth-el.offsetHeight)>1) throw Error('stretched prop '+el.dataset.region);
            const sprite = new Image();
            sprite.src = getComputedStyle(el).backgroundImage.slice(5,-2);
            await sprite.decode();
          });
          await snap(p,regionKey.replace(':','-') + '-open');
        }
        if (c.id === 'sword') {
          await p.locator('.dr-camera .dr-bed-fold').waitFor();
          const mask = await p.locator('.dr-camera .dr-altered').evaluate(el=>el.style.maskImage);
          assert.doesNotMatch(mask,/at 15% 71%/,'lifting the curtain must not draw the blade');
        }
        if (c.id === 'plum') {
          // Slot 3 contains only the broken blade. The separate point is kept in the yard.
          assert.equal(await object.evaluate(el=>el.style.backgroundPosition), '100% 0%');
          assert.equal(await p.locator('.dr-camera [data-region="privy:3"]').count(),0);
        }
        if (c.id === 'letter') await p.locator('.dr-camera .dr-guarantee').waitFor({timeout:3000});
        if (c.id === 'rack') await p.locator('.dr-camera .dr-buckle-diagram').waitFor();
        if (c.id === 'watch') {
          const watch = p.locator('.dr-camera .dr-wristwatch[data-face="dial"]');
          await watch.waitFor({timeout:3000});
          assert.equal(await watch.evaluate(el=>getComputedStyle(el).clipPath), 'none');
          const rotations = dial => dial.locator('.dr-clock-hand').evaluateAll(hands=>hands.map(el=>el.style.transform));
          assert.deepEqual(await rotations(watch), ['rotate(275deg)','rotate(60deg)']);
          assert.deepEqual(await rotations(p.locator('.dr-camera .dr-lobby-dial')), ['rotate(280deg)','rotate(120deg)']);
          await snap(p,'watch-dial');
        }
        if (c.observation) {
          const shot = p.locator('.dr-camera .dr-paint[data-study="' + c.at + '"] img');
          await shot.evaluate(img => img.decode());
          assert.ok(await shot.evaluate(img => img.naturalWidth > 1000));
          await snap(p,c.id);
        }
        const detail = (await snapshot(p)).me.drama.detail;
        assert.equal(detail.needs,undefined,c.at);
        const tool = p.locator('[data-tool]');
        const required = [].concat(c.needs || []).find(id => act.clues.find(entry => entry.id === id).item);
        assert.equal(detail.tool, required, c.id);
        const expectedTools = required ? [required,...(c.alternatives || []).filter(id =>
          act.clues.find(v => v.id === id).forRole === (roster[pages.indexOf(p)]).me.role.skill)] : [];
        assert.equal(await tool.count(), expectedTools.length, c.id);
        if (await tool.count()) {
          const selected = expectedTools.at(-1);
          assert.deepEqual(detail.tools,expectedTools);
          const pick = p.locator('[data-tool="' + selected + '"]');
          await snap(p,c.id + '-tool');
          await pick.click();
        }
        if (mobile) await button(p,'take').tap();
        else await button(p,'take').click();
        if (c.puzzle) {
          await p.getByLabel('机关答案').fill(c.puzzle.answer);
          await click(p,'解锁');
        }
        await p.waitForFunction(id => window.game().view.me.drama.evidence.some(e => e.id === id),c.id);
        if (c.observation || c.irreversible || c.unique) assert.equal(await p.locator('.dr-arrange').count(),0);
        else assert.equal(await p.getByRole('button',{ name:'保留痕迹', exact:true }).getAttribute('aria-pressed'),'true');
        if (c.observation) {
          await p.locator('.dr-item [data-art="' + c.id + '"]').waitFor();
          if (index === 1) await snap(p,c.id+'-record');
        }
        if (c.id === 'watch') {
          await p.locator('.dr-item [data-art="watch"] .dr-wristwatch[data-face="dial"]').waitFor({timeout:3000});
          assert.equal(await p.locator('.dr-camera .dr-wristwatch').count(),0);
          await snap(p,'watch-bag');
        }
        if (c.id === 'letter') {
          assert.equal(await p.locator('.dr-camera .dr-guarantee').count(),0);
          await p.locator('.dr-item [data-art="letter"]').waitFor({timeout:3000});
        }
        if (c.id === 'rack' || c.id === 'duty') {
          const selector = c.id === 'duty' ? '.dr-roster' : '.dr-buckle-diagram';
          const texture = node => node.evaluate(el => {
            const style = getComputedStyle(el);
            return [style.backgroundImage,style.backgroundSize,style.backgroundPosition];
          });
          assert.deepEqual(await texture(p.locator('.dr-item [data-art="' + c.id + '"]')),
            await texture(p.locator('.dr-camera ' + selector)));
        }
        if (c.id === 'gem') {
          const sheet = await p.locator('.dr-item [data-art="gem"]').evaluate(el => getComputedStyle(el).backgroundSize);
          assert.equal(sheet,'400% 400%');
          await snap(p,'emerald');
        }
        await click(p,'收进背包');
        assert.ok((await snapshot(p)).me.drama.detail.revisit,c.id);
        if (loose) assert.equal(await object.count(),0,c.id + ' should leave the scene');
        if (c.id === 'sword') await p.locator('.dr-camera .dr-bed-fold').waitFor();
        if (c.id === 'labels') {
          await object.waitFor();
          await p.locator('.dr-camera .dr-cleared[data-region="laundry:2"]').waitFor();
        }
        assert.equal(await button(p,'take').count(),0);
        if (['timer','hook','scrap','gem','dispatch','sword','register','photo','letter','plum','watch'].includes(c.id)) {
          await snap(p,c.id);
        }
        if (['gem','dispatch','register','photo','letter','plum','print','watch','scrap'].includes(c.id)) {
          const region = p.locator('.dr-camera .dr-cleared[data-region="' + c.at + ':' + (index+1) + '"]');
          await region.waitFor();
          assert.match(await region.evaluate(el=>getComputedStyle(el).maskImage),/gradient/);
        }
        if (c !== act.clues.at(-1)) await click(p,'返回地图');
        if (c.id === 'timer') {
          const next = pages[1];
          await visit(next,c.at);
          const open = (await snapshot(next)).me.drama;
          assert.ok(open.detail.exposed && !open.detail.lock && !open.detail.needs);
          assert.equal(await button(next,'take').getAttribute('aria-label'),'直接查阅');
          assert.ok(open.locations.includes(c.at));
          await click(next,'返回地图');
        }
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
      const ofInterest = book.maps.find(m => m.places.some(p => p.id === act.clues.at(-1).at));
      const finder = pages.find((_,i)=>roster[i].me.no === table.state.data.evidence.at(-1).by);
      if (unconfirmed.length) {
        await click(finder,'返回地图');
        const bagBefore = (await snapshot(host)).me.drama.evidence;
        for (const c of unconfirmed) {
          assert.ok(c.unique);
          await visit(host,c.at);
          const before = (await snapshot(host)).me.drama;
          assert.ok(before.locations.includes(c.at));
          const receipt = bagBefore.find(e => e.id === c.id);
          if (receipt) {
            assert.equal(c.id,'clay');
            assert.ok(receipt.record && !receipt.item && !before.detail.spent);
          } else assert.ok(before.detail.spent);
          assert.equal(before.detail.action,'confirmSite');
          assert.ok(!before.detail.needs && !before.detail.lock);
          assert.equal(await button(host,'take').count(),0);
          await button(host,'confirmSite').click();
          await host.waitForFunction(at => window.game().view.me.drama.confirmed.includes(at), c.at);
          assert.deepEqual((await snapshot(host)).me.drama.evidence,bagBefore);
          await click(host,'返回地图');
        }
        await visit(finder,act.clues.at(-1).at);
      }
      const panorama = finder.locator('.dr-closeup[data-panorama="true"]');
      await click(finder,'退出调查并查看全景');
      await panorama.waitFor();
      assert.equal((await snapshot(finder)).me.drama.detail,undefined);
      assert.equal(await panorama.locator('[data-panorama-site]').count(),ofInterest.places.length);
      assert.equal(await panorama.locator('[data-detail-action]').count(),0);
      assert.equal(await panorama.locator('.dr-altered').evaluate(el=>el.style.visibility),'visible');
      assert.ok(await panorama.locator('.dr-frame').evaluate(el=>{
        const pic = el.querySelector('.dr-camera');
        return pic.offsetWidth <= el.clientWidth+1 && pic.offsetHeight <= el.clientHeight+1;
      }));
      await click(finder,'放大插画');
      assert.equal(await panorama.locator('.dr-camera').getAttribute('data-adjusted'),'true');
      await click(finder,'还原全景');
      assert.equal(await panorama.locator('.dr-camera').getAttribute('data-adjusted'),'false');
      if (!index) await snap(finder,book.id+'-panorama');
      await command(host,'summon');
      assert.match(table.state.data.gather,/号.*发起/);
      await all(async p=>{
        const banner = p.locator('.dr-summons');
        await banner.waitFor();
        assert.ok((await banner.innerText()).includes(table.state.data.gather));
      });
      if (!index) await snap(finder,book.id+'-countdown');
      await next('gather');
      await all(p => p.locator('.dr-closeup').waitFor({state:'hidden'}));
      await next('discuss');
      const before = await snapshot(host);
      assert.deepEqual(before.me.drama.panoramas,book.maps.map(m=>m.id));
      await click(host,'案情地图');
      const atlas = host.locator('.dr-atlas');
      await atlas.waitFor();
      assert.equal(await atlas.locator('.dr-mini').count(),book.maps.length);
      assert.equal(await atlas.locator('.dr-routes line').count(),book.id==='inn'?5:1);
      assert.equal(await atlas.locator('.dr-entry').count(),book.acts.slice(0,index+1).flatMap(a=>a.atlas).length);
      if (!index) await snap(host,book.id+'-atlas');
      for (const map of book.maps) {
        await click(host,'查看'+map.title+'平面图');
        assert.equal(await atlas.locator('.dr-site-list button').count(),map.places.length);
        assert.equal(await atlas.locator('.dr-map-links button').count(),1+(map.exits?.length??0));
        await click(host,'标记'+map.places[0].name);
        assert.equal(await atlas.locator('.dr-pin b').innerText(),map.places[0].name);
        if (map===ofInterest) {
          if (!index) await snap(host,book.id+'-plan');
          await click(host,'查看插画全景');
          await host.locator('.dr-closeup[data-panorama="true"]').waitFor();
          await click(host,'返回地图');
          assert.equal(await atlas.locator('.dr-pin b').innerText(),map.places[0].name);
        }
        await click(host,'总览');
      }
      assert.deepEqual((await snapshot(host)).audio,before.audio);
      if (index!==2) await click(host,'关闭地图');
      console.log(book.id,'act',index+1,total,'investigated sites, countdown, atlas and panoramas');
    }
    await next('ballot');
    assert.equal(await host.locator('.dr-atlas,.dr-summons').count(),0);
    await all(p => command(p,'choose',{target:0}));
    await waitStage(pages,'end');
    assert.equal(table.state.result.winner,'凶手');
    for (const p of pages) assert.deepEqual((await snapshot(p)).me.drama.panoramas,book.maps.map(m=>m.id));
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
    if (!process.argv[2] || process.argv[2].startsWith('--') || process.argv[2] === name) await play(backend('./src/games/mystery/' + name));
  }
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
