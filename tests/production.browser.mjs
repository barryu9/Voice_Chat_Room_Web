import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const test = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const room = getRoom('lobby');
const errors = [];
const assets = new Set();
let fixture;

async function member(index) {
  const page = await fixture.browser.newPage({
    viewport: index ? { width: 1366, height: 900 } : { width: 390, height: 844 },
    ignoreHTTPSErrors: true, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('[Audio]') || msg.text().includes(' failed:')) errors.push(msg.text());
  });
  page.on('response', res => {
    const { pathname } = new URL(res.url());
    if (res.ok() && /\.wasm|worklet|\.webp$|table-\w+\.wav$|mystery-\w+\.mp3$/.test(pathname)) assets.add(pathname);
  });
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_denoise_enabled', 'true');
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const clone = MediaStreamTrack.prototype.clone;
    window.policyViolations = [];
    document.addEventListener('securitypolicyviolation', e => {
      window.policyViolations.push([e.effectiveDirective, e.blockedURI]);
    });
    window.mics = [];
    window.loadedWorklets = [];
    const register = Worklet.prototype.addModule;
    Worklet.prototype.addModule = async function (url, ...options) {
      await register.call(this, url, ...options);
      window.loadedWorklets.push(String(url));
    };
    MediaStreamTrack.prototype.clone = function () {
      const track = clone.call(this);
      window.mics.push(track);
      return track;
    };
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await open(...args);
      window.mics.push(...stream.getAudioTracks());
      if (window.delayPermission) await new Promise(resolve => { window.grant = resolve; });
      return stream;
    };
  });
  const response = await page.goto(fixture.origin + '/?channel=lobby');
  const headers = response.headers();
  assert.match(headers['content-security-policy'], /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(headers['permissions-policy'], /microphone=\(self\)/);
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['referrer-policy'], 'same-origin');
  await page.getByPlaceholder('输入你的昵称...').fill('生产测试' + index);
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: '加入语音', exact: true }).waitFor();
  return page;
}

try {
  fixture = await openBrowser(test.origin, { production: true });
  const pages = await Promise.all([member(0), member(1)]);
  const [first, second] = pages;
  await first.getByTitle('频道菜单').click();
  await first.getByRole('button', { name: '分享频道', exact: true }).click();
  await first.getByRole('button', { name: '生成限时邀请' }).click();
  await first.getByRole('button', { name: '撤销' }).waitFor();
  assert.match(await first.getByLabel('频道分享链接').inputValue(), /#invite=[\w-]{32}$/);
  await first.getByRole('button', { name: '撤销' }).click();
  await first.getByText('已撤销邀请').waitFor();
  await first.keyboard.press('Escape');
  await first.getByRole('button', { name: '文字聊天' }).click();
  await first.getByLabel('聊天消息').fill('联调消息');
  await first.getByRole('button', { name: '发送', exact: true }).click();
  await second.getByRole('button', { name: /文字聊天.*1/ }).click();
  await second.getByText('联调消息').waitFor();
  await Promise.all(pages.map(page => page.keyboard.press('Escape')));
  const openSettings = async () => {
    if (!await first.getByRole('switch', { name: '回声消除' }).isVisible()) await first.getByTitle('麦克风设置').click();
  };
  const preview = async () => {
    await openSettings();
    await first.getByRole('button', { name: '预览变声效果', exact: true }).click();
    await first.getByRole('button', { name: '开始录音 (5秒)' }).click();
  };
  // Closing while the permission prompt is pending must release a late grant.
  await first.evaluate(() => { window.delayPermission = true; });
  await preview();
  await first.waitForFunction(() => !!window.grant);
  await first.getByRole('dialog').getByText('✕').click();
  await first.evaluate(() => { window.delayPermission = false; window.grant(); });
  await first.waitForFunction(() => window.mics.every(t => t.readyState === 'ended'));

  await Promise.all(pages.map(p => p.getByRole('button', { name: '加入语音', exact: true }).click()));
  await Promise.all(pages.map(p => p.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return !!audio && !audio.paused && audio.currentTime > 0.5 && audio.srcObject.active;
  })));
  assert.equal(room.producers.size, 2);
  assert.equal(room.consumers.size, 2);
  await first.getByRole('button', { name: /^通话质量诊断/ }).click();
  await first.getByRole('button', { name: '关闭诊断' }).click();
  for (const page of pages) {
    const loaded = await page.evaluate(() => window.loadedWorklets);
    for (const url of loaded) assets.add(url);
  }
  console.log('Production assets', Array.from(assets));
  for (const pattern of [/rnnoise\.worklet/, /voiceDynamics\.worklet/, /rnnoise-.*\.wasm/]) {
    assert.ok(Array.from(assets).some(url => pattern.test(url)), pattern.source);
  }
  // Capture from a clone of the active mic. Playing the sample must keep the call alive.
  await preview();
  await first.getByRole('button', { name: '播放预览' }).click();
  // Let the whole sample run, including worklet setup and effect tails.
  await first.getByRole('button', { name: '不变声' }).click();
  await first.getByRole('button', { name: '停止', exact: true }).click();
  assert.equal(await first.getByRole('alert').count(), 0);
  await first.getByRole('button', { name: '应用并开启变声' }).click();
  assert.equal(await first.evaluate(() => window.mics.filter(t => t.readyState === 'live').length), 1);
  await openSettings();
  assert.equal(await first.getByLabel('变声预设').inputValue(), 'male-to-female');
  await first.getByLabel('变声预设').selectOption('female-to-male');
  await first.getByRole('switch', { name: '变声器' }).click();
  await first.getByTitle('麦克风设置').click();
  assert.equal(room.producers.size, 2);
  await Promise.all(pages.map(p => p.getByRole('button', { name: '断开语音', exact: true }).click()));
  await Promise.all(pages.map(p => p.waitForFunction(() => window.mics.every(t => t.readyState === 'ended'))));
  await first.setViewportSize({ width: 844, height: 390 });
  await Promise.all(pages.map(async (page, index) => {
    const click = name => page.getByRole('button', { name, exact: true }).click();
    const previous = await page.evaluate(() => window.mics.length);
    await page.getByTitle('离开频道').click();
    await click('入座 · ' + (index ? '雾港议会' : '月隐村'));
    await click('单人练习');
    await click('开始练习');
    await click('快进');
    await click('查看身份');
    await page.locator('.gt-objective').waitFor();
    await click('确认身份');
    await click('游戏手册');
    await click('图鉴');
    await page.locator('.gt-almanac .gt-goals').waitFor();
    await click('收起手册');
    assert.equal(await page.evaluate(() => window.mics.length), previous, 'practice requested a microphone');
    await click('离开游戏桌');
    await click('确认离桌');
  }));
  const enter = name => first.getByRole('button', { name, exact: true }).click();
  async function examine(at, mobile = false) {
    if (mobile) await enter('查看全图');
    await first.locator('[data-at="' + at + '"]').click();
    const frame = first.locator('.dr-frame');
    await frame.waitFor();
    await frame.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    assert.equal(await frame.locator('img').count(), 2);
    if (mobile) {
      await enter('放大插画');
      await enter('回到调查点');
    } else {
      await enter('开启放大镜');
      await frame.locator('.dr-loupe').waitFor();
    }
    await frame.locator('[data-detail-action="uncover"]').click();
    if (!mobile) await enter('收起放大镜');
    await frame.locator('[data-detail-action="take"]').click();
    await first.locator('.dr-discovery .dr-clue-card').waitFor();
    await enter('收进背包');
    await enter('返回地图');
    await frame.waitFor({state:'hidden'});
    await first.keyboard.press('e');
    await first.locator('.dr-voice h3').filter({ hasText:'重访' }).waitFor();
    await first.keyboard.press('Escape');
    await first.locator('.dr-frame').waitFor({state:'hidden'});
  }
  const previous = await first.evaluate(() => window.mics.length);
  await enter('入座 · 雨夜末场');
  await enter('单人练习');
  await enter('开始练习');
  await enter('快进');
  await first.locator('.dr-screen').waitFor();
  await enter('快进');
  await enter('拆开剧本');
  await enter('我已读完');
  await first.locator('.dr-screen[data-shot="booth"]').waitFor();
  await enter('快进');
  await enter('查看全图');
  await first.locator('.dr-door').click();
  await first.locator('[data-map="hall"]').waitFor();
  await examine('projector', true);
  await enter('游戏菜单');
  assert.equal(await first.evaluate(() => window.mics.length), previous);
  await enter('离开游戏桌');
  await enter('确认离桌');
  await first.setViewportSize({width:1280,height:780});
  await enter('入座 · 江湖客栈');
  await enter('游戏手册');
  await enter('图鉴');
  assert.equal(await first.locator('.dr-cast-member').count(), 4);
  await enter('收起手册');
  await enter('单人练习');
  await enter('开始练习');
  await enter('快进');
  await first.locator('.dr-screen').waitFor();
  await first.waitForFunction(() => document.querySelector('.gt audio[loop]')?.readyState >= 2);
  await enter('快进');
  await enter('拆开剧本');
  await enter('我已读完');
  await first.locator('.dr-screen[data-shot="booth"]').waitFor();
  await enter('快进');
  await examine('gong');
  await enter('前往东厢');
  await first.locator('[data-map="east"]').waitFor();
  assert.equal(await first.evaluate(() => window.mics.length), previous);
  await enter('离开游戏桌');
  await enter('确认离桌');
  for (const asset of ['villagers', 'crew', 'moon-roles', 'harbor-roles', 'table-phase.wav',
    'cinema-night', 'cinema-booth', 'cinema-cast', 'inn-night', 'inn-cast', 'mystery-inn.mp3',
    'inspect-lodge-open', 'inspect-hall-open']) {
    assert.ok([...assets].some(url => url.includes('/' + asset)), 'missing game asset ' + asset);
  }
  console.log('PASS: production game chunks, four games, phase audio, music, handbook and microphone-free practice');
  for (const page of pages) assert.deepEqual(await page.evaluate(() => window.policyViolations), []);
  assert.deepEqual(errors, []);
  console.log('PASS: production build, two-way audio, worklets, delayed permission, recording preview and effects');
} catch (error) {
  console.error(error.message.slice(0, 500), errors.slice(0, 5));
  throw error;
} finally {
  for (const client of test.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await test.close();
}
