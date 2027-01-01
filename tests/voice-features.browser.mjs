import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const server = await startTestServer();
const room = backend('./src/mediasoup/roomManager').getRoom('lobby');
let fixture;
const errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const toggle = (page, name) => page.getByRole('switch', { name, exact: true });

async function until(check, message) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(50);
  }
  assert.fail(message);
}

async function member(name, width) {
  const page = await fixture.browser.newPage({
    ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: { width, height: 760 },
  });
  page.setDefaultTimeout(18000);
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    const text = msg.text();
    if (msg.type() === 'error' || text.includes('[Audio]') ||
        (text.includes('[VoiceChanger]') && !text.includes('simulated failure'))) errors.push(text);
  });
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_denoise_enabled', 'true');
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.inputs = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await open(...args);
      window.inputs.push(...stream.getAudioTracks());
      return stream;
    };
  });
  await page.goto(fixture.origin + '/?channel=lobby');
  await page.getByPlaceholder('输入你的昵称...').fill(name);
  await page.locator('button[type=submit]').click();
  await button(page, '加入语音').waitFor();
  await page.evaluate(async () => {
    window.media = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState;
    window.voice = (await import('/src/stores/voiceChangerStore.ts')).useVoiceChangerStore.getState;
    window.rooms = (await import('/src/stores/roomStore.ts')).useRoomStore.getState;
    window.getSocket = (await import('/src/services/socketService.ts')).getSocket;
    window.audioService = await import('/src/services/audioService.ts');
    window.presets = (await import('/src/utils/voicePresets.ts')).VOICE_PRESETS;
    window.submit = (await import('/src/services/actionService.ts')).submitAction;
  });
  assert.equal(await page.evaluate(() => window.inputs.length), 0, 'login must not capture the microphone');
  return page;
}

async function openMic(page) {
  const trigger = page.getByTitle('麦克风设置');
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await toggle(page, '自动增益').waitFor();
}

try {
  fixture = await openBrowser(server.origin);
  const [guest, admin, observer] = await Promise.all([
    member('体验者', 375), member('管理员测试', 1280), member('大厅访客', 1280),
  ]);
  await observer.getByTitle('离开频道').click();
  await observer.getByTitle('加入', { exact: true }).first().waitFor();
  assert.equal(await admin.evaluate(async credentials =>
    (await window.submit('admin:auth', credentials, 'admin:auth-result')).success, server.credentials()), true);
  const globalEffects = enabled => admin.evaluate(value => window.submit('admin:settings-update', {
    key: 'config:voice_changer_enabled', value,
  }, 'admin:settings-updated'), enabled);
  const roomEffects = enabled => admin.evaluate(value => window.submit('admin:channel-update', {
    roomId: 'lobby', name: '大厅', voiceChangerEnabled: value,
  }, 'admin:channel-updated'), enabled);
  const joined = async page => {
    await button(page, '加入语音').click();
    await button(page, '断开语音').waitFor();
    await page.waitForFunction(() => window.media().isVoiceConnected && window.media().noiseStatus === 'running');
  };

  await openMic(guest);
  await guest.getByRole('button', { name: '麦克风测试', exact: true }).click();
  await guest.getByLabel('试听降噪强度').selectOption('gentle');
  await button(guest, '开始录音 (5秒)').click();
  await button(guest, '播放预览').click();
  await button(guest, '不降噪').click();
  await button(guest, '停止').click();
  await button(guest, '应用降噪设置').click();
  await guest.waitForFunction(() => window.media().noiseStrength === 'gentle' &&
    localStorage.getItem('vc_noise_strength') === 'gentle' && window.inputs.every(t => t.readyState === 'ended'));
  assert.equal(room.producers.size, 0);
  await openMic(guest);
  await guest.getByRole('button', { name: '预览变声效果', exact: true }).click();
  await guest.getByLabel('选择预设').selectOption('robot');
  await button(guest, '应用并开启变声').click();
  assert.equal(await guest.evaluate(() => window.voice().enabled && !window.voice().chainReady), true);
  assert.equal(room.vcStates.size, 0);
  console.log('PASS: local A/B recording before joining, tracks released and no producer');

  await joined(admin);
  await joined(guest);
  await admin.getByText('变声：机器人', { exact: true }).waitFor();
  const userId = await guest.evaluate(async () => (await import('/src/stores/userStore.ts')).useUserStore.getState().userId);
  const producer = () => Array.from(room.producers.values()).find(info => info.userId === userId);
  assert.equal(room.getVcStates()[userId].presetLabel, '机器人');
  const protectRoom = password => admin.evaluate(value => window.submit('admin:channel-update', {
    roomId: 'lobby', name: '大厅', password: value,
  }, 'admin:channel-updated'), password);
  const presence = (page, visible) => page.waitForFunction(([id, expected]) => {
    const user = window.rooms().onlineUsers.find(item => item.userId === id);
    return user && user.roomId === (expected ? 'lobby' : null) && user.inVoice === expected;
  }, [userId, visible]);
  await presence(observer, true);
  await protectRoom('test-only-room');
  await presence(observer, false);
  await presence(guest, true);
  await presence(admin, true);
  await protectRoom('');
  await presence(observer, true);
  console.log('PASS: switching room privacy hides activity from outsiders and restores public presence');
  const track = await guest.evaluate(() => window.media().producer.track.id);
  await openMic(guest);
  const selector = guest.getByLabel('变声预设');
  await selector.selectOption('ghost');
  await selector.selectOption('shota');
  await selector.selectOption('deep-male');
  await admin.getByText('变声：磁性男声', { exact: true }).waitFor();
  await guest.evaluate(() => {
    window.saved = window.presets.robot.factory;
    window.presets.robot.factory = () => { throw new Error('simulated failure'); };
  });
  await selector.selectOption('robot');
  await guest.getByText('切换失败，已保留原有预设').waitFor();
  assert.equal(await selector.inputValue(), 'deep-male');
  assert.equal(room.getVcStates()[userId].presetLabel, '磁性男声');
  await guest.evaluate(() => { window.presets.robot.factory = window.saved; });
  await guest.getByLabel('降噪强度', { exact: true }).selectOption('strong');
  await toggle(guest, '降噪').click();
  await toggle(guest, '降噪').click();
  await guest.waitForFunction(() => window.media().noiseStatus === 'running');
  await guest.evaluate(() => {
    const input = window.audioService.getMicTrack();
    const read = input.getSettings.bind(input);
    window.captured = input;
    window.captureCount = window.inputs.length;
    input.getSettings = () => ({ ...read(), sampleRate: 16000, noiseSuppression: true });
    for (let n = 0; n < 3; n++) navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
  });
  await guest.getByText('设备已启用降噪', { exact: false }).waitFor({ timeout: 4500 });
  // Some mobile browsers do not notify the page when the headset is removed.
  await guest.evaluate(() => {
    delete window.audioService.getMicTrack().getSettings;
  });
  await guest.waitForFunction(() => window.media().noiseStatus === 'running', null, { timeout: 7500 });
  assert.ok(await guest.evaluate(() => window.audioService.getMicTrack() === window.captured &&
    window.captureCount === window.inputs.length && window.voice().enabled && window.voice().chainReady));
  assert.equal(await guest.evaluate(() => window.media().producer.track.id), track);
  await guest.keyboard.press('Escape');
  console.log('PASS: rapid changes, failed preset rollback, native suppression and stable track');

  await guest.evaluate(() => window.getSocket().io.engine.close());
  await guest.waitForFunction(old => window.media().isVoiceConnected &&
    window.media().producer?.track.id !== old && window.voice().enabled && window.voice().chainReady &&
    window.voice().presetId === 'deep-male', track, { timeout: 30000 });
  await until(() => room.getVcStates()[userId]?.presetLabel === '磁性男声', 'missing restored effect');
  await admin.getByText('变声：磁性男声', { exact: true }).waitFor();
  console.log('PASS: automatic reconnection restores preset and peer indicator');

  async function verifyMuted() {
    await guest.waitForFunction(() => !window.voice().enabled && !window.voice().chainReady &&
      window.media().isMicMuted && !window.audioService.getProcessedStream().getAudioTracks()[0].enabled);
    await until(() => producer()?.instance.paused && producer().selfMuted && room.vcStates.size === 0,
      'expected server pause and empty indicators');
    await admin.waitForFunction(() => window.rooms().vcStates.size === 0);
  }
  await openMic(guest);
  await guest.getByRole('button', { name: '预览变声效果', exact: true }).click();
  assert.equal(await guest.getByLabel('选择预设').inputValue(), 'deep-male');
  await roomEffects(false);
  await verifyMuted();
  await guest.getByRole('dialog').waitFor({ state: 'hidden' });
  await roomEffects(true);
  await openMic(guest);
  await toggle(guest, '变声器').click();
  await guest.keyboard.press('Escape');
  await guest.getByTitle('取消静音', { exact: true }).last().click();
  await until(() => producer()?.instance.paused === false && room.vcStates.size === 1, 'expected unmute');
  await globalEffects(false);
  await verifyMuted();
  await globalEffects(true);
  console.log('PASS: disabling effects at channel or site level protects mic and clears state');

  await openMic(guest);
  await toggle(guest, '变声器').waitFor();
  await guest.keyboard.press('Escape');
  await guest.getByTitle('取消静音', { exact: true }).last().click();
  await until(() => producer()?.instance.paused === false, 'expected unmute after explicit confirmation');
  await openMic(guest);
  await guest.evaluate(() => {
    window.presets['deep-male'].factory = () => { throw new Error('simulated failure'); };
  });
  await toggle(guest, '变声器').click();
  await verifyMuted();
  await guest.keyboard.press('Escape');
  await button(guest, '断开语音').click();
  await guest.waitForFunction(() => !window.media().isVoiceConnected && !window.voice().enabled &&
    window.voice().presetId === 'male-to-female' && window.inputs.every(t => t.readyState === 'ended'));
  assert.equal(room.vcStates.size, 0);
  assert.deepEqual(errors, []);
  console.log('PASS: initialization failure does not send the original voice, explicit exit clears effects');
} catch (error) {
  console.error(error.message.slice(0, 650), errors.slice(0, 5));
  throw error;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
