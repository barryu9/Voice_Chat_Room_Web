import jsQR from 'jsqr';
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const server = await startTestServer();
let fixture;
const errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const toggle = (page, name) => page.getByRole('switch', { name, exact: true });
const escape = page => page.keyboard.press('Escape');

async function guest(name, url, mobile = false) {
  const page = await fixture.browser.newPage({
    ignoreHTTPSErrors: true, serviceWorkers: 'block', hasTouch: mobile,
    viewport: { width: mobile ? 360 : 1280, height: 760 },
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_playback_balance', 'false');
  });
  await page.goto(url);
  await page.getByPlaceholder('输入你的昵称...').fill(name);
  assert.equal(new URL(page.url()).hash, '');
  await page.locator('button[type=submit]').click();
  await button(page, '加入语音').waitFor();
  await page.evaluate(async () => {
    window.media = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState;
    window.voice = (await import('/src/stores/voiceChangerStore.ts')).useVoiceChangerStore.getState;
    window.rooms = (await import('/src/stores/roomStore.ts')).useRoomStore.getState;
    window.user = (await import('/src/stores/userStore.ts')).useUserStore.getState;
    window.submit = (await import('/src/services/actionService.ts')).submitAction;
    window.audioService = await import('/src/services/audioService.ts');
  });
  return page;
}

async function mic(page) {
  const trigger = page.getByTitle('麦克风设置');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await toggle(page, '自动增益').waitFor();
}

async function verifyMute(page, expected) {
  await page.waitForFunction(muted => window.media().isMicMuted === muted &&
    window.media().producer.track.enabled === !muted, expected, { timeout: 4000 });
}

async function sceneAndCalibration(page) {
  await mic(page);
  for (const [id, echo, noise, gate] of [['headset', false, false, -55], ['game', false, true, -44],
    ['busy', true, true, -40], ['standard', true, true, -45], ['speaker', true, true, -52]]) {
    await page.getByLabel('音频场景').selectOption(id);
    await page.waitForFunction(args => {
      const state = window.media();
      return state.echoCancellationEnabled === args.echo && state.noiseSuppressionEnabled === args.noise &&
        state.noiseGateThreshold === args.gate;
    }, { echo, noise, gate });
  }
  assert.equal(await page.evaluate(() => window.media().noiseStrength), 'gentle');
  await button(page, '智能校准').click();
  // A deterministic quiet lead-in and a sustained test tone pass through
  // the browser MediaRecorder, decoder and preview graph. No real microphone.
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = original;
      const ctx = window.inputContext = new AudioContext();
      const oscillator = ctx.createOscillator();
      const dest = ctx.createMediaStreamDestination();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + 1.3);
      oscillator.connect(gain).connect(dest);
      oscillator.start();
      window.calibrationTrack = dest.stream.getAudioTracks()[0];
      return dest.stream;
    };
  });
  await button(page, '开始录音 (5秒)').click();
  await button(page, '试听建议').waitFor();
  assert.equal(await page.evaluate(() => window.calibrationTrack.readyState), 'ended');
  await page.evaluate(() => window.inputContext.close());
  assert.equal(await page.evaluate(() => window.media().noiseGateThreshold), -52);
  await button(page, '试听建议').click();
  await button(page, '停止').click();
  await button(page, '应用校准建议').click();
  await page.waitForFunction(() => window.media().noiseGateThreshold === -60 && !window.media().noiseSuppressionEnabled);
  assert.equal(await page.evaluate(() => window.media().producer), null);
  console.log('PASS: five scenes, local mic calibration, preview before apply, capture released');
}

async function customVoice(page) {
  await mic(page);
  await page.getByRole('button', { name: '预览变声效果', exact: true }).click();
  await page.getByLabel('选择预设').selectOption('custom');
  for (const label of ['音高', '共振峰模拟', '低音', '明亮度', '混响']) {
    await page.getByRole('slider', { name: label, exact: true }).press('ArrowRight');
  }
  await page.getByLabel('本机预设名称').fill('本地声音A');
  await button(page, '保存').click();
  await button(page, '重置参数').click();
  await page.getByLabel('载入个人预设').selectOption('本地声音A');
  assert.equal(await page.getByRole('slider', { name: '音高', exact: true }).inputValue(), '4');
  assert.equal(await page.evaluate(() => window.voice().enabled), false);
  await button(page, '开始录音 (5秒)').click();
  await button(page, '播放预览').click();
  await button(page, '停止').click();
  await button(page, '应用并开启变声').click();
  await page.waitForFunction(() => window.voice().chainReady && window.voice().presetId === 'custom');
  assert.deepEqual(await page.evaluate(() => window.voice().custom),
    { pitch: 4, formant: 11, bass: -1, brightness: 3, reverb: 6 });
  await mic(page);
  await page.getByRole('button', { name: '预览变声效果', exact: true }).click();
  await page.getByLabel('载入个人预设').selectOption('本地声音A');
  await button(page, '删除').click();
  await page.getByRole('slider', { name: '音高', exact: true }).press('ArrowLeft');
  await button(page, '应用预设').click();
  await page.waitForFunction(() => window.voice().custom.pitch === 3);
  console.log('PASS: local preset save/load/delete, A/B preview, active custom-to-custom switch');
}

try {
  fixture = await openBrowser(server.origin);
  const owner = await guest('房主', fixture.origin + '/?channel=lobby');
  await sceneAndCalibration(owner);
  const roomId = await owner.evaluate(async () => (await window.submit('user:channel-create', {
    name: '联调间', maxUsers: 5, password: 'room-test', audioBitrate: 48,
  }, 'user:channel-created')).roomId);
  await owner.getByTitle('分享频道').click();
  await owner.getByRole('img', { name: '频道邀请二维码' }).waitFor();
  await owner.getByLabel('使用次数', { exact: true }).fill('2');
  await button(owner, '生成限时邀请').click();
  await button(owner, '撤销').waitFor();
  const url = await owner.getByLabel('频道分享链接').inputValue();
  assert.equal(new URL(url).searchParams.get('channel'), roomId);
  assert.match(new URL(url).hash, /^#invite=[\w-]{32}$/);
  assert.ok(!url.includes('room-test'));
  const rgba = await owner.getByRole('img', { name: '频道邀请二维码' }).evaluate(async svg => {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 320, 320);
    const pixels = ctx.getImageData(0, 0, 320, 320).data;
    let bytes = '';
    for (let i = 0; i < pixels.length; i += 8192) bytes += String.fromCharCode(...pixels.subarray(i, i + 8192));
    return btoa(bytes);
  });
  const decoded = jsQR(new Uint8ClampedArray(Buffer.from(rgba, 'base64')), 320, 320);
  assert.equal(decoded?.data, url);
  await escape(owner);
  const phone = await guest('手机访客', decoded.data, true);
  const peer = await guest('电脑访客', url);
  assert.equal(backend('./src/mediasoup/roomManager').getRoom(roomId).invites.size, 0);
  await phone.getByTitle('频道菜单').click();
  await button(phone, '分享频道').click();
  await phone.getByText(/仍需频道密码/).waitFor();
  assert.equal(await button(phone, '生成限时邀请').count(), 0);
  await escape(phone);
  console.log('PASS: owner QR and private link, two nickname-only joins, fragment removed, no member reissue');

  await button(owner, '文字聊天').click();
  const content = '游戏号 7788 <b>测试</b> https://example.org/id';
  await owner.getByLabel('聊天消息').fill(content);
  await button(owner, '发送').click();
  await phone.getByRole('button', { name: /文字聊天.*1/ }).click();
  await phone.getByText(/<b>测试<\/b>/).waitFor();
  assert.equal(await phone.getByRole('log').locator('b').count(), 0);
  assert.equal(await phone.getByRole('log').getByRole('link').getAttribute('href'), 'https://example.org/id');
  await button(owner, '撤回').click();
  await phone.getByText('还没有消息').waitFor();
  await escape(phone);
  await escape(owner);
  console.log('PASS: unread count, plain text rendering, HTTP link and live removal');

  await mic(phone);
  await toggle(phone, '按住说话').click();
  await escape(phone);
  await Promise.all([owner, peer, phone].map(async p => {
    await button(p, '加入语音').click();
    await button(p, '断开语音').waitFor();
    await p.waitForFunction(() => window.media().consumers.size === 2);
  }));
  await verifyMute(phone, true);
  await phone.keyboard.down('v');
  await verifyMute(phone, false);
  assert.equal(await phone.evaluate(() => localStorage.getItem('vc_muted')), 'true');
  await phone.keyboard.up('v');
  await verifyMute(phone, true);
  await phone.keyboard.down('v');
  await verifyMute(phone, false);
  await phone.evaluate(() => window.dispatchEvent(new Event('blur')));
  await verifyMute(phone, true);
  await phone.keyboard.up('v');
  const ptt = button(phone, '按住说话 (V)');
  const rect = await ptt.boundingBox();
  await phone.mouse.move(rect.x + 10, rect.y + 10);
  await phone.mouse.down();
  await verifyMute(phone, false);
  await phone.mouse.move(5, 25);
  await phone.mouse.up();
  await verifyMute(phone, true);
  const touch = await phone.context().newCDPSession(phone);
  try {
    for (const type of ['touchEnd', 'touchCancel']) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart',
        touchPoints: [{ x: rect.x + 10, y: rect.y + 10 }] });
      await verifyMute(phone, false);
      await touch.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
      await verifyMute(phone, true);
    }
  } finally {
    await touch.detach();
  }
  await button(phone, '文字聊天').click();
  await phone.getByLabel('聊天消息').press('v');
  assert.equal(await phone.getByLabel('聊天消息').inputValue(), 'v');
  await verifyMute(phone, true);
  await escape(phone);
  console.log('PASS: press/release, pointer capture, blur, muted join, writing in chat without opening mic');

  await button(phone, '重点收听 房主').click();
  await phone.evaluate(() => {
    const all = [...window.rooms().roomUsers.values()];
    const owner = all.find(item => item.nickname === '房主');
    const other = all.find(item => item.nickname === '电脑访客');
    window.media().setRemoteAudioGain(other.deviceId, other.userId, 0.8);
    window.setSpeaker = value => window.rooms().setActiveSpeakers([{ userId: owner.userId, isSpeaking: value, level: -20 }]);
    window.talk = setInterval(() => window.setSpeaker(true), 40);
    window.volumes = () => Array.from(document.querySelectorAll('audio'), el => el.volume).sort((a, b) => a - b);
  });
  await phone.waitForFunction(() => window.volumes()[0] === 0.4 && window.volumes()[1] === 1);
  await button(phone, '静音 房主').click();
  await phone.waitForFunction(() => window.volumes()[0] === 0 && window.volumes()[1] === 0.8);
  await button(phone, '取消静音 房主').click();
  await phone.waitForFunction(() => window.volumes()[0] === 0.4);
  await phone.evaluate(() => { clearInterval(window.talk); window.setSpeaker(false); });
  await button(phone, '重点收听 房主').click();
  await phone.waitForFunction(() => window.volumes()[0] === 0.8 && window.volumes()[1] === 1);
  console.log('PASS: starred member fades other playback to 50%, muted priority ignored, manual volume restored');

  await phone.getByRole('button', { name: /^通话质量诊断/ }).click();
  await phone.getByText(/本机接收 · 2 路/).waitFor();
  await phone.getByText(/房主 · [0-9.]+ kbps/).waitFor();
  await phone.getByText(/电脑访客 · [0-9.]+ kbps/).waitFor();
  await escape(phone);
  console.log('PASS: per-member statistics from two active WebRTC receive streams');

  const track = await owner.evaluate(() => window.media().producer.track.id);
  await customVoice(owner);
  assert.equal(await owner.evaluate(() => window.media().producer.track.id), track);
  await peer.getByText('变声：自定义', { exact: true }).waitFor();
  await mic(owner);
  await owner.getByLabel('音频场景').selectOption('speaker');
  await owner.waitForFunction(() => window.media().noiseStatus === 'running' && window.media().noiseStrength === 'gentle');
  await escape(owner);
  assert.equal(await owner.evaluate(() => window.media().producer.track.id), track);
  await button(owner, '管理 手机访客').click();
  await button(owner, '禁言').click();
  await phone.waitForFunction(() => window.media().amIServerMuted);
  await phone.keyboard.down('v');
  await verifyMute(phone, true);
  await phone.keyboard.up('v');
  await button(owner, '管理 手机访客').click();
  await button(owner, '解禁').click();
  await phone.waitForFunction(() => !window.media().amIServerMuted);
  await verifyMute(phone, true);
  await button(phone, '断开语音').click();
  await button(phone, '加入语音').click();
  await button(phone, '断开语音').waitFor();
  await verifyMute(phone, true);
  assert.deepEqual(errors, []);
  console.log('PASS: live scene and effect keep the track, server mute wins, PTT rejoins muted');
} catch (e) {
  console.error(errors.slice(0, 5));
  throw e;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
