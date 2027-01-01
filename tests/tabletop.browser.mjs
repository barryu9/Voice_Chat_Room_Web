import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import { button, click, command, deadline, guest, login, snapshot, waitStage, waitUntil } from './tabletop-helpers.mjs';

const server = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const errors = [];
const findings = [];
let fixture;
let page;
const press = key => page.keyboard.press(key);
const tap = label => click(page, label);
const see = label => button(page, label).waitFor();
const stage = phase => waitStage([page], phase);
const sizes = [[568, 320], [667, 375], [844, 390], [932, 430], [1024, 600], [1080, 650],
  [1280, 720], [1600, 900], [1280, 800]];

async function checkLayout(name, sizes) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, height - 2);
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    // The tracking view intentionally clips distant tiles. Check every map
    // marker in the full-map view that can actually route to all of them.
    const overview = button(page,'查看全图');
    if (await overview.isVisible()) await overview.tap();
    const results = await page.evaluate(() => {
      const failures = [];
      for (const el of document.querySelectorAll('.gt-target,.gt-pin,.gt-turn button,.gt-tool,.gt-footer button,.dr-hot,.dr-inspector button.gt-btn')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.x < -1 || r.y < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
          failures.push(['outside', el.title || el.textContent.trim()]);
        } else if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) {
          failures.push(['covered', el.title || el.textContent.trim()]);
        }
      }
      const seats = [...document.querySelectorAll('.gt-seat')].map(el => el.getBoundingClientRect());
      for (let i = 0; i < seats.length; ++i) for (let j = 0; j < i; ++j) {
        const a = seats[i];
        const b = seats[j];
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 3 && h > 3) failures.push(['overlap', i + 1, j + 1, Math.round(w), Math.round(h)]);
      }
      return failures;
    });
    const follow = button(page,'跟随角色');
    if (await follow.isVisible()) await follow.tap();
    if (results.length) {
      const note = name + ' ' + width + 'x' + height + ' ' + JSON.stringify(results);
      console.error(note);
      findings.push(note);
    }
  }
}

async function scan(name) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ path: axe });
  const issues = await page.evaluate(async () => {
    const results = await window.axe.run('.gt', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
    return results.violations.map(v => [v.id, v.nodes.length, v.nodes[0].target, v.nodes[0].failureSummary?.slice(0, 220)]);
  });
  if (issues.length) {
    const note = name + ' ' + JSON.stringify(issues);
    console.error(note);
    findings.push(note);
  }
}

async function checkSkins(kind) {
  const themes = await page.evaluate(async () => (await import('/src/hooks/useTheme.ts')).APPEARANCES.map(t => t.id));
  let baseline;
  for (const id of [...themes, 'night']) {
    await page.evaluate(appearance => {
      const key = 'vc_theme_appearance';
      localStorage.setItem(key, appearance);
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: appearance }));
    }, id);
    await page.waitForFunction(appearance => document.documentElement.dataset.theme === appearance, id);
    const colors = await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().filter(a => a.effect.getTiming().iterations === 1)
        .map(a => a.finished));
      const controls = ['.gt-brand strong', '.gt-manual', '.gt-manual svg', '.gt-turn .gt-primary', '.gt-turn .gt-light',
        '.gt-nameplate', '.gt-turn h1', '.gt-audio [data-mic-toggle]', '.gt-audio [data-mic-toggle] svg'];
      return Object.fromEntries(controls.map(selector => {
        const css = getComputedStyle(document.querySelector(selector));
        return [selector, [css.color, css.backgroundColor, css.backgroundImage]];
      }));
    });
    baseline ??= colors;
    assert.deepEqual(colors, baseline, kind + ' inherited an incompatible palette from ' + id);
  }
}

async function handbook(kind) {
  await press('h');
  await see('收起手册');
  await tap('故事');
  assert.ok(await page.locator('.gt-story section').count() >= 6);
  await tap('图鉴');
  const objectives = (await snapshot(page)).objectives;
  for (const { side, text } of objectives) {
    assert.ok((await page.locator('.gt-almanac .gt-goals').innerText()).includes(side));
    assert.ok((await page.locator('.gt-almanac .gt-goals').innerText()).includes(text));
  }
  const cards = page.locator('.gt-almanac summary');
  assert.equal(await cards.count(), kind === 'moon' ? 5 : 4);
  await cards.first().click();
  await page.locator('.gt-almanac details[open]').getByText(/胜利条件/).waitFor();
  await page.locator('.gt-almanac details[open]').getByText('上手建议').waitFor();
  await scan(kind + '-almanac');
  await tap('Wiki');
  await page.getByLabel('搜索 Wiki').fill(kind === 'moon' ? '巡夜' : '邻座');
  await page.locator('.gt-wiki summary').first().click();
  assert.ok((await page.locator('.gt-wiki details[open] p').innerText()).length > 15);
  await tap('玩法');
  await scan(kind + '-manual');
  await tap('收起手册');
}

async function practice(kind, title) {
  const room = getRoom('table-' + kind);
  const table = room.table;
  await tap('入座 · ' + title);
  await see('单人练习');
  assert.equal((await snapshot(page)).kind, kind);
  await checkSkins(kind);
  await scan(kind + '-lobby');
  await button(page, '本桌房规').focus();
  await press('3');
  await see('确认换座');
  await press('Enter');
  await page.waitForFunction(() => window.game().view.me.no === 3);
  await press('1');
  await press('Enter');
  await page.waitForFunction(() => window.game().view.me.no === 1);
  await handbook(kind);
  const presets = (await snapshot(page)).schema.presets;
  for (const options of presets) {
    await command(page, 'configure', { options });
    await page.waitForFunction(n => document.querySelectorAll('.gt-seat').length === n, options.size);
    await checkLayout(kind + '-' + options.size, sizes);
  }
  await tap('本桌房规');
  await scan(kind + '-rules');
  await page.getByLabel('游戏人数').selectOption('12');
  const custom = kind === 'moon' ? '寻星人' : '观潮者';
  const victorySetting = kind === 'moon' ? '平局所需轮数' : '额外航次';
  await page.getByLabel(victorySetting).selectOption(kind === 'moon' ? '2' : '3');
  await page.getByLabel('职业名 2').fill(await page.getByLabel('职业名 1').inputValue());
  assert.equal(await button(page, '应用房规').isDisabled(), true);
  assert.match(await page.locator('.gt-rule-save [role=status]').innerText(), /重名/);
  await page.getByLabel('职业名 2').fill(custom);
  const duration = page.locator('.gt-clocks input').first();
  const seconds = await duration.inputValue();
  await duration.fill('1');
  assert.equal(await button(page, '应用房规').isDisabled(), true);
  await duration.fill(seconds);
  await page.getByLabel(custom + '次数').selectOption('2');
  // Every possible role now has a night action, even in the randomized deal.
  await page.getByLabel('能力 4').selectOption(kind === 'moon' ? 'track' : 'customs');
  if (kind === 'harbor') await page.getByLabel('职业名 4').fill('引航员');
  await page.locator('.gt-template summary').click();
  await page.getByLabel('模板名').fill('十二席');
  await tap('保存模板');
  await tap('推荐配置');
  await tap('载入 十二席 · 12 人');
  assert.equal(await page.getByLabel('职业名 2').inputValue(), custom);
  assert.equal(await page.getByLabel(victorySetting).inputValue(), kind === 'moon' ? '2' : '3');
  await tap('应用房规');
  await page.waitForFunction(() => window.game().view.options.size === 12);
  assert.equal(table.state.options.roles[1].limit, 2);
  assert.equal(kind === 'moon' ? table.state.options.drawAfter : table.state.options.voyages, kind === 'moon' ? 2 : 6);
  await tap('单人练习');
  await see('开始练习');
  await checkLayout(kind + '-ready', sizes);
  await tap('开始练习');
  await stage('countdown');
  await tap('快进');
  await stage('reveal');
  await tap('查看身份');
  await see('确认身份');
  await scan(kind + '-identity');
  assert.ok((await page.locator('.gt-objective').innerText()).includes('胜利条件'));
  await tap('确认身份');
  const first = kind === 'moon' ? 'night' : 'watch';
  await stage(first);
  await press('h');
  await tap('图鉴');
  const goals = await page.locator('.gt-almanac .gt-goals').innerText();
  assert.match(goals, kind === 'moon' ? /连续 2 个完整昼夜/ : /第 6 航次/);
  assert.match(goals, kind === 'moon' ? /0 \/ 2 轮/ : /1 \/ 6/);
  await tap('收起手册');
  await tap('标注 2 号身份');
  await scan(kind + '-mark');
  await tap('标为' + custom);
  await page.getByPlaceholder('记下发言或线索').fill('只给自己看 77');
  await press('2');
  await tap('保存标注');
  const mark = '标注 2 号身份 · ' + custom;
  await see(mark);
  assert.equal(JSON.stringify(table.state).includes('只给自己看'), false);
  const targets = (await snapshot(page)).me.targets.filter(n => n > 0);
  await press('ArrowLeft');
  assert.equal(await page.locator('.gt-seat[data-selected=true]').getAttribute('data-seat'), String(targets.at(-1)));
  await press('Escape');
  await press('ArrowRight');
  assert.equal(await page.locator('.gt-seat[data-selected=true]').getAttribute('data-seat'), String(targets[0]));
  await checkLayout(kind + '-actions', sizes);
  await press('Enter');
  await page.waitForFunction(target => window.game().view.me.choice === target, targets[0]);
  await scan(kind + '-night');
  const before = await snapshot(page);
  assert.ok(!before.solo || !before.seats.some(s => s.voice));
  assert.ok(!before.seats.some(s => s.role || s.ticket));
  const ticket = 'vc_game_seat_' + before.roomId;
  const proof = await page.evaluate(key => sessionStorage.getItem(key), ticket);
  assert.ok(proof);
  await page.reload();
  await login(page, '老水手');
  await stage(first);
  await see(mark);
  assert.notEqual(await page.evaluate(key => sessionStorage.getItem(key), ticket), proof);
  assert.deepEqual((await snapshot(page)).me.role, before.me.role);
  await tap(mark);
  assert.equal(await page.getByPlaceholder('记下发言或线索').inputValue(), '只给自己看 772');
  await tap('清除标注');
  await see('标注 2 号身份');
  await page.locator('[data-seat="2"] .gt-target').click({ button: 'right' });
  await tap('标为存疑');
  await tap('保存标注');
  await see('标注 2 号身份 · 存疑');
  const id = before.id;
  const renewed = await page.evaluate(key => sessionStorage.getItem(key), ticket);
  for (let pass = 0; pass < 230 && table.state.phase !== 'end'; ++pass) await deadline(table);
  await stage('end');
  await checkLayout(kind + '-end', sizes);
  await tap('复盘');
  await scan(kind + '-recap');
  assert.match(await page.locator('.gt-record h3').last().innerText(), /我方获胜|我方落败|本局平局/);
  assert.equal(await page.locator('.gt-roll > div').count(), 12);
  assert.ok((await page.locator('.gt-roll').innerText()).includes('曾标注为存疑'));
  await press('Escape');
  await tap('再来一局');
  await stage('lobby');
  assert.notEqual((await snapshot(page)).id, id);
  assert.notEqual(await page.evaluate(key => sessionStorage.getItem(key), ticket), renewed);
  await page.waitForFunction(() => !Object.keys(sessionStorage).some(key => key.startsWith('vc_table_marks_')));
  await tap('离开游戏桌');
  await see('入座 · ' + title);
  await waitUntil(() => !room.users.size && !table.state.seats.length, 'practice seats not released');
  console.log('PASS', title, 'keyboard, all manuals, custom setup,', presets.length, 'table sizes ×',
    sizes.length, 'screens, annotations, refresh, recap, rematch');
}

async function cinema() {
  const { table } = getRoom('table-mystery');
  await tap('入座 · 雨夜末场');
  await see('单人练习');
  await checkLayout('cinema-lobby', sizes);
  await scan('cinema-lobby');
  await tap('游戏手册');
  await tap('图鉴');
  assert.equal(await page.locator('.dr-cast-member').count(), 6);
  await scan('cinema-cast');
  await tap('收起手册');
  await tap('单人练习');
  await tap('开始练习');
  await tap('快进');
  await stage('opening');
  await tap('快进');
  await tap('拆开剧本');
  await tap('任务');
  await scan('cinema-script');
  await tap('我已读完');
  await stage('scene');
  await tap('快进');
  await stage('explore');
  await checkLayout('cinema-investigation', sizes);
  await scan('cinema-investigation');
  await tap('在场');
  await page.getByTitle('标注 2 号', { exact: true }).click();
  await tap('标为存疑');
  await tap('保存标注');
  await page.locator('.dr-roster').getByText('存疑').waitFor();
  await page.locator('.dr-door').tap();
  await page.locator('[data-map="hall"]').waitFor();
  const before = await snapshot(page);
  await page.reload();
  await login(page, '老水手');
  await stage('explore');
  await page.locator('[data-map="hall"]').waitFor();
  assert.deepEqual((await snapshot(page)).me.role, before.me.role);
  await tap('在场');
  await page.locator('.dr-roster').getByText('存疑').waitFor();
  await tap('快进');
  await page.getByText('即将集合').waitFor();
  await tap('快进');
  await stage('gather');
  await tap('快进');
  await stage('discuss');
  await scan('cinema-discussion');
  await tap('结束讨论');
  await stage('ballot');
  await checkLayout('cinema-vote', sizes);
  await tap('弃票');
  await stage('verdict');
  for (let pass = 0; pass < 16 && table.state.phase !== 'end'; pass++) await deadline(table);
  await stage('end');
  await tap('复盘');
  await page.getByText('查看完整真相').click();
  await scan('cinema-verdict');
  await press('Escape');
  await tap('再来一局');
  await stage('lobby');
  await tap('离开游戏桌');
  await see('入座 · 雨夜末场');
  console.log('PASS 雨夜末场, 6 participants, touch, recovery, handbook, marks, ballot, reveal');
}

try {
  fixture = await openBrowser(server.origin);
  page = await guest(fixture, '老水手', '', errors, { hasTouch: true });
  await practice('moon', '月隐村');
  await practice('harbor', '雾港议会');
  await cinema();
  await page.setViewportSize({ width: 667, height: 375 });
  await tap('+ 创建频道');
  await page.getByLabel('房间类型').selectOption('harbor');
  await page.getByRole('spinbutton', { name: '人数上限' }).fill('6');
  await page.getByPlaceholder('输入频道名').fill('私人船舱');
  await tap('创建');
  await see('单人练习');
  assert.equal((await snapshot(page)).kind, 'harbor');
  await tap('本桌房规');
  await page.locator('.gt-template summary').click();
  assert.equal(await button(page, '载入 十二席 · 12 人').isDisabled(), true);
  await page.getByLabel('模板名').fill('小桌');
  await tap('保存模板');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('vc_table_templates_v1_harbor'))
    .map(t => t.options.size)), [12, 6]);
  await press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const table = document.querySelector('main.gt');
    return table.clientWidth === 844 && table.clientHeight === 390;
  });
  await tap('本桌房规');
  await page.getByLabel('游戏人数').waitFor();
  await press('Escape');
  await page.setViewportSize({ width: 844, height: 390 });
  await tap('离开游戏桌');
  await see('入座 · 私人船舱');
  assert.deepEqual(errors, []);
  assert.equal(findings.length, 0, 'Review layout or accessibility findings');
  console.log('PASS temporary game table, landscape orientation, no page errors');
} catch (error) {
  console.error('FAILED', error.stack, errors.slice(0, 2));
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
