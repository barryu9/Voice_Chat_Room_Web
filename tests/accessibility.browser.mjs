import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { startTestServer } from './server.mjs';

const require = createRequire(import.meta.url);
const axe = require.resolve('axe-core/axe.min.js');
const output = fileURLToPath(new URL('../node_modules/.cache/voice-qa/', import.meta.url));
const reportOnly = !!process.env.A11Y_REPORT_ONLY;
const snapshots = !!process.env.A11Y_SCREENSHOTS;
const prefix = process.env.A11Y_LABEL || 'current';
const states = {};
const pageErrors = [];
const button = (p, name) => p.getByRole('button', { name, exact: true });
let fixture, page;

async function expectFocus(locator) {
  await locator.waitFor();
  assert.ok(await locator.evaluate(el => el === document.activeElement), 'Expected focus on ' + locator);
}

async function checkPopup() {
  const popup = page.locator('.audio-popover');
  await popup.waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const r = await popup.boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height, JSON.stringify({ r, width, height }));
}

async function checkThemeColors() {
  // axe can only mark CSS gradients for manual review. Check the actual color
  // stops of the primary action against its label at each palette setting.
  const contrast = await page.evaluate(() => {
    const button = document.querySelector('button[type=submit]');
    const style = getComputedStyle(button);
    const brightness = color => {
      const [r, g, b] = color.match(/[\d.]+/g).map(Number).map(n => n / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    };
    const fg = brightness(style.color);
    const stops = style.backgroundImage.match(/rgb\([^)]+\)/g) || [style.backgroundColor];
    return Math.min(...stops.map(color => {
      const bg = brightness(color);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    }));
  });
  return contrast;
}
await mkdir(output, { recursive: true });
const server = await startTestServer();

async function scan(name, width, height = width === 320 ? 640 : 832) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().filter(a => a.effect.getTiming().iterations === 1)
      .map(a => a.finished));
  });
  const sample = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations', 'incomplete'],
    });
    const summarize = list => Object.fromEntries(list.map(rule => [rule.id, rule.nodes.map(n => [
      n.target.join(' '), n.failureSummary?.split('\n').at(-1).trim(), n.html.slice(0, 145),
    ])]));
    const small = Array.from(document.querySelectorAll('button,select,[type=range],input:not([type=hidden])'))
      .filter(node => node.offsetWidth && !node.disabled && !node.closest('[inert]')).flatMap(node => {
        const r = node.getBoundingClientRect();
        if (r.height >= 24 && r.width >= 24) return [];
        return [[node.getAttribute('aria-label') || node.title || node.innerText.trim().slice(0, 20) || node.type, Math.round(r.width), Math.round(r.height)]];
      });
    const outside = [...document.querySelectorAll('button,input,select,[role=dialog],[role=alertdialog],.audio-popover')]
      .filter(n => n.offsetWidth && !n.closest('[inert]')).flatMap(n => {
        const r = n.getBoundingClientRect();
        if (r.left >= -1 && r.right <= innerWidth + 1) return [];
        return [[n.getAttribute('aria-label') || n.title || n.innerText.trim().slice(0, 20) || n.type, Math.round(r.left), Math.round(r.right)]];
      });
    return { violations: summarize(result.violations), review: result.incomplete.map(x => x.id),
      small, outside, width: [innerWidth, document.body.scrollWidth, document.documentElement.scrollWidth] };
  });
  states[name] = sample;
  console.log(name, JSON.stringify(Object.fromEntries(Object.entries(sample.violations).map(([rule, nodes]) => [rule, nodes.length]))),
    'outside', sample.outside.length, 'small', sample.small.length);
  if (snapshots) await page.screenshot({ path: output + prefix + '-' + name + '.png' });
}

try {
  fixture = await openBrowser(server.origin);
  page = await fixture.browser.newPage({
    viewport: { width: 1280, height: 832 }, reducedMotion: 'reduce', ignoreHTTPSErrors: true, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(8500);
  page.on('pageerror', e => pageErrors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id','true');
    localStorage.setItem('vc_theme_appearance','night');
  });
  await page.goto(fixture.origin + '/?admin');
  await page.addScriptTag({ path: axe });
  await page.getByText('服务器已连接').waitFor();
  await page.getByPlaceholder('输入你的昵称...').fill('设计测试');
  await scan('login', 320);
  await button(page, '偏好设置').click();
  await scan('preferences', 320);
  const colors = {};
  for (const theme of ['日光', '涂鸦', '极黑', '霓虹', '纸张', '海盐', '漫画', '暗夜']) {
    await button(page, theme).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === localStorage.getItem('vc_theme_appearance'));
    if (theme !== '暗夜') await scan('preferences-' + theme, 320);
    for (const color of ['红', '黄', '蓝', '绿', '青', '粉', '橙', '紫']) {
      await button(page, color).click();
      await page.waitForFunction(() => document.documentElement.dataset.themeColor === localStorage.getItem('vc_theme_color'));
      colors[theme + color] = await checkThemeColors();
    }
  }
  console.log('Theme combinations', Object.keys(colors).length, 'minimum button label contrast', Math.min(...Object.values(colors)));
  const dim = Object.entries(colors).filter(([,ratio]) => !(ratio >= 4.5));
  if (dim.length) console.log('Low contrast', dim);
  if (!reportOnly) assert.deepEqual(dim, []);
  await page.keyboard.press('Escape');
  await expectFocus(button(page, '偏好设置'));
  await page.locator('button[type=submit]').click();
  await page.getByTitle('退出登录').waitFor();
  await scan('lobby', 1280);
  await scan('lobby-mobile', 320);
  assert.ok((await page.locator('header .identity-row').boundingBox()).height <= 40, 'nickname should fit on one line');
  const members = page.getByTitle('在线成员', { exact: true });
  await members.click();
  await scan('members', 320);
  await page.keyboard.press('Tab');
  await expectFocus(button(page, '关闭在线成员'));
  await page.keyboard.press('Escape');
  await expectFocus(members);
  await button(page, '编辑').click();
  await scan('nickname', 320);
  await page.keyboard.press('Escape');
  await expectFocus(button(page, '编辑'));
  await button(page, '+ 创建频道').click();
  await scan('new-room', 320);
  const capacity = page.getByRole('spinbutton', { name: '人数上限' });
  const original = Number(await capacity.inputValue());
  await button(page, '减少人数上限').press('Enter');
  assert.equal(Number(await capacity.inputValue()), original - 1);
  await capacity.press('ArrowUp');
  assert.equal(Number(await capacity.inputValue()), original);
  await button(page.getByRole('dialog'), '取消').click();
  await page.getByTitle('加入', { exact: true }).first().click();
  await button(page, '加入语音').waitFor();
  await scan('room-mobile', 320);
  await page.getByTitle('频道菜单').click();
  await scan('room-actions', 320);
  await button(page, '分享频道').click();
  await button(page, '生成限时邀请').click();
  await button(page, '撤销').waitFor();
  await scan('invite-mobile', 320);
  await button(page, '撤销').click();
  await button(page, '撤销').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await button(page, '文字聊天').click();
  await page.getByLabel('聊天消息').fill('12345 https://example.org/demo');
  await button(page, '发送').click();
  await button(page, '撤回').waitFor();
  await scan('chat-mobile', 320);
  await page.keyboard.press('Escape');
  await page.getByTitle('频道菜单').click();
  await page.keyboard.press('Escape');
  await expectFocus(page.getByTitle('频道菜单'));
  await page.getByTitle('麦克风设置').click();
  await page.getByRole('switch', { name: '回声消除' }).waitFor();
  await scan('mic', 320);
  await button(page, '智能校准').click();
  await scan('calibration-mobile', 320);
  await page.keyboard.press('Escape');
  await page.getByTitle('麦克风设置').click();
  await page.getByLabel('降噪强度', { exact: true }).selectOption('gentle');
  await page.getByRole('button', { name: '麦克风测试', exact: true }).click();
  const strength = page.getByLabel('试听降噪强度');
  await expectFocus(strength);
  assert.equal(await strength.inputValue(), 'gentle');
  await strength.selectOption('strong');
  await scan('mic-preview', 320);
  await page.keyboard.press('Escape');
  await expectFocus(page.getByTitle('麦克风设置'));
  await page.getByTitle('麦克风设置').click();
  await page.getByRole('switch', { name: '变声器' }).click();
  await page.getByLabel('变声预设').selectOption('robot');
  await scan('mic-expanded', 320);
  await page.getByRole('button', { name: '预览变声效果', exact: true }).click();
  const preset = page.getByLabel('选择预设');
  await expectFocus(preset);
  assert.equal(await preset.inputValue(), 'robot');
  await preset.selectOption('custom');
  await scan('custom-voice', 320);
  await preset.selectOption('deep-male');
  await scan('voice-preview', 320);
  await button(page, '开始录音 (5秒)').click();
  await button(page, '播放预览').waitFor();
  await scan('voice-recorded', 320);
  await page.keyboard.press('Escape');
  await expectFocus(page.getByTitle('麦克风设置'));
  await page.getByTitle('扬声器设置').click();
  await page.getByRole('switch', { name: '自动均衡人声' }).waitFor();
  await scan('speaker', 320);
  await page.getByTitle('扬声器设置').click();
  await scan('room', 1280);
  await page.mouse.move(500, 400);
  for (const name of ['麦克风', '扬声器']) {
    const trigger = page.getByTitle(name + '设置', { exact: true });
    await trigger.press('Enter');
    await expectFocus(page.getByRole('combobox', { name, exact: true }));
    await checkPopup();
    await page.keyboard.press('Escape');
    await expectFocus(trigger);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  }
  await page.getByTitle('麦克风设置').click();
  await scan('mic-landscape', 690, 320);
  await checkPopup();
  await page.setViewportSize({ width: 320, height: 480 });
  await checkPopup();
  await page.keyboard.press('Escape');
  await scan('room-tablet', 768, 740);
  await page.getByTitle('离开频道').click();
  await page.getByTitle('管理员', { exact: true }).click();
  await scan('admin-login', 1280);
  const credentials = server.credentials();
  await page.getByLabel('管理账号', { exact: true }).fill(credentials.username);
  await page.getByPlaceholder('输入管理员密码').fill(credentials.password);
  await page.getByLabel('动态码或恢复码').fill(credentials.code);
  await button(page, '确认').click();
  await page.getByTitle('管理面板').click();
  await button(page, '系统设置').waitFor();
  await scan('admin', 1280);
  for (const [tab, name] of [['系统设置','settings'],['公告设置','announcements'],['临时频道','user-channels'],['频道管理','channels']]) {
    await button(page, tab).click();
    await scan(name, 320);
  }
  for (const rect of await page.getByRole('group', { name: '管理栏目' }).getByRole('button').evaluateAll(
    tabs => tabs.map(tab => tab.getBoundingClientRect().height))) assert.ok(rect <= 46, 'admin labels should fit on one line');
  const create = button(page, '+ 新建频道');
  await create.click();
  await scan('admin-create', 320, 465);
  await expectFocus(page.getByPlaceholder('如：大厅'));
  await page.keyboard.press('Shift+Tab');
  await expectFocus(button(page, '取消'));
  await page.keyboard.press('Tab');
  await expectFocus(page.getByPlaceholder('如：大厅'));
  await page.keyboard.press('Escape');
  await expectFocus(create);
  const panel = page.getByRole('dialog', { name: '管理面板' });
  await button(panel, '编辑').first().click();
  await scan('admin-edit', 320);
  await button(panel, '取消').click();
  await button(panel, '删除').first().click();
  await scan('delete-confirm', 320);
  await page.keyboard.press('Escape');
  await expectFocus(button(panel, '删除').first());
  await button(page, '封禁列表').click();
  await scan('bans', 320);
  await button(page, '举报处理').click();
  await page.getByText('暂无待处理举报').waitFor();
  await scan('reports', 320);
  await button(page, '账号安全').click();
  await scan('security', 320);
  await button(page, '添加管理员').click();
  await scan('security-invite', 320);
  await button(page, '操作审计').click();
  await page.getByText(/testowner · 登录验证/).waitFor();
  await scan('audit-log', 320);
  await button(page, '诊断').click();
  await page.getByText(/Mediasoup Worker/).waitFor();
  await scan('diagnostics', 320);
  await page.keyboard.press('Escape');
  await expectFocus(page.getByTitle('管理面板'));
  // A live call exposes controls absent from the empty-room and settings views.
  const peer = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  peer.on('pageerror', err => pageErrors.push(err.message));
  await peer.addInitScript(() => localStorage.setItem('vc_random_device_id', 'true'));
  await peer.goto(fixture.origin + '/?channel=lobby');
  await peer.getByPlaceholder('输入你的昵称...').fill('检查成员');
  await peer.locator('button[type=submit]').click();
  await button(peer, '加入语音').click();
  await button(peer, '断开语音').waitFor();
  await peer.getByTitle('静音', { exact: true }).click();
  await page.getByTitle('加入', { exact: true }).first().click();
  const card = page.getByRole('group', { name: '检查成员', exact: true });
  await card.getByRole('img', { name: '已关麦', exact: true }).waitFor();
  await button(page, '加入语音').click();
  await button(page, '断开语音').waitFor();
  await scan('voice-mobile', 320, 568);
  await page.getByRole('button', { name: /^通话质量诊断/ }).click();
  await button(page, '关闭诊断').waitFor();
  await scan('quality-mobile', 320, 568);
  await page.keyboard.press('Escape');
  await button(card, '重点收听 检查成员').click();
  await scan('priority-mobile', 320, 568);
  const menu = button(card, '管理 检查成员');
  await menu.press('Enter');
  await page.keyboard.press('Tab');
  await expectFocus(button(card, '禁言'));
  await scan('moderation-mobile', 320, 568);
  await button(card, '踢出').click();
  const kickDialog = page.getByRole('alertdialog', { name: '踢出频道' });
  await kickDialog.getByText(/检查成员.*冷却/).waitFor();
  await expectFocus(button(kickDialog, '取消'));
  assert.equal(await page.getByText('已加入语音', { exact: true }).count(), 0, 'previous success must not cover the dialog');
  await scan('kick-confirm', 320, 465);
  await page.keyboard.press('Escape');
  await expectFocus(menu);
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await button(card, '静音 检查成员').click();
  await card.getByText('已被你静音').waitFor();
  await scan('local-mute', 320, 568);
  await button(card, '取消静音 检查成员').click();
  await page.setViewportSize({ width: 1280, height: 832 });
  const volume = page.getByRole('slider', { name: '检查成员的成员音量' });
  await volume.press('ArrowLeft');
  await expectFocus(volume);
  assert.equal(await volume.getAttribute('aria-valuetext'), '95%');
  const nameRect = await card.getByText('检查成员', { exact: true }).boundingBox();
  assert.ok((await volume.boundingBox()).y >= nameRect.y + nameRect.height, 'volume must not cover the nickname');
  await scan('voice-desktop', 1280);
  await menu.press('Enter');
  await scan('moderation-desktop', 1280);
  await page.keyboard.press('Escape');
  await peer.evaluate(async () => {
    const { submitAction } = await import('/src/services/actionService.ts');
    await submitAction('user:updateNickname', { nickname: '设计测试' }, 'user:nickname-updated');
  });
  await page.getByText(/^同名 · #/).nth(1).waitFor();
  await scan('duplicate-names', 320);
  await page.getByTitle('在线成员', { exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '在线成员', exact: true });
  const selectedBan = drawer.getByRole('button', { name: /^封禁 设计测试 #[a-f0-9]+/ });
  await selectedBan.waitFor();
  const code = (await selectedBan.getAttribute('aria-label')).split('#').at(-1);
  await scan('duplicate-list', 320, 568);
  await selectedBan.click();
  const confirmBan = page.getByRole('alertdialog', { name: '封禁用户' });
  assert.ok((await confirmBan.innerText()).includes('#' + code));
  await scan('duplicate-ban-confirm', 320, 465);
  await page.keyboard.press('Escape');
  await expectFocus(selectedBan);
  await page.keyboard.press('Escape');
  const longName = '这是一个用于区分同名前缀的长昵称';
  assert.equal(longName.length, 16);
  await peer.evaluate(async nickname => {
    const { submitAction } = await import('/src/services/actionService.ts');
    await submitAction('user:updateNickname', { nickname }, 'user:nickname-updated');
  }, longName);
  const longLabel = page.getByRole('group', { name: longName, exact: true }).getByText(longName, { exact: true });
  await longLabel.waitFor();
  await scan('long-member-name', 320, 568);
  assert.ok(await longLabel.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
    getComputedStyle(el).textOverflow !== 'ellipsis'), 'a touch user should see the full nickname');
  await Promise.all([page, peer].map(p => button(p, '断开语音').click()));
  assert.deepEqual(pageErrors, []);
  if (!reportOnly) {
    const failures = Object.entries(states).filter(([, s]) => Object.keys(s.violations).length || s.outside.length);
    assert.deepEqual(failures.map(([name]) => name), []);
    console.log('PASS: accessibility, keyboard, responsive layout, user and admin views');
  }
} finally {
  await writeFile(output + prefix + '-audit.json', JSON.stringify(states, null, 2));
  if (page) await page.evaluate(async () => (await import('/src/services/socketService.ts')).disconnectSocket()).catch(() => {});
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
