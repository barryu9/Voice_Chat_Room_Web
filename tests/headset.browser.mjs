import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';
import { button, click, login, testSignal, waitUntil } from './tabletop-helpers.mjs';

const server = await startTestServer();
const room = backend('./src/mediasoup/roomManager').getRoom('lobby');
let fixture;
const errors = [];
const toggle = (page,name) => page.getByRole('switch',{name,exact:true});
async function member(nickname, mobile) {
  const page = await fixture.browser.newPage({ignoreHTTPSErrors:true, serviceWorkers:'block',
    isMobile:mobile, hasTouch:mobile, viewport:mobile ? {width:390,height:844} : {width:1280,height:780}});
  page.setDefaultTimeout(14000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(phone=>{
    localStorage.setItem('vc_random_device_id','true');
    localStorage.setItem('vc_denoise_enabled',String(phone));
    localStorage.setItem('vc_muted','false');
  },mobile);
  await page.goto(fixture.origin+'/?channel=lobby');
  await login(page,nickname);
  await button(page,'加入语音').waitFor();
  return page;
}
async function join(page) {
  await click(page,'加入语音');
  await page.waitForFunction(()=>window.media().isVoiceConnected);
}

// Sample the decoded peer over time. A single good frame can hide pitch drift.
async function checkPitch(listener, producerId, expected) {
  const peaks = await listener.evaluate(async id => {
    const ctx = window.testContext;
    const track = window.media().consumers.get(id).track;
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const meter = ctx.createAnalyser();
    source.connect(meter);
    meter.fftSize = 8192;
    meter.smoothingTimeConstant = 0;
    const bins = new Float32Array(meter.frequencyBinCount);
    const result = [];
    try {
      await new Promise(resolve => setTimeout(resolve, 450));
      for (let i = 0; i < 16; i++) {
        await new Promise(resolve => setTimeout(resolve, 120));
        meter.getFloatFrequencyData(bins);
        const peak = Math.max(...bins);
        if (peak > -58) result.push(Math.round(bins.indexOf(peak) * ctx.sampleRate / meter.fftSize));
      }
      return result;
    } finally {
      source.disconnect();
      meter.disconnect();
    }
  }, producerId);
  assert.ok(peaks.length >= 14 && peaks.every(hz => Math.abs(hz - expected) < 12),
    'Expected ' + expected + ' Hz, got ' + peaks.join(', '));
  console.log('Decoded', peaks.length, 'samples at', Math.min(...peaks), 'to', Math.max(...peaks), 'Hz');
}

try {
  fixture = await openBrowser(server.origin);
  const phone = await member('测试耳机',true);
  const listener = await member('听众',false);
  await testSignal(listener,1);
  await phone.evaluate(async()=>{
    window.audio = await import('/src/services/audioService.ts');
    window.voice = (await import('/src/stores/voiceChangerStore.ts')).useVoiceChangerStore.getState;
    window.oldGet = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.tone = async (sampleRate,hz) => {
      const ctx = new AudioContext({sampleRate});
      const out = ctx.createMediaStreamDestination();
      out.channelCount = 1;
      const osc = ctx.createOscillator();
      osc.frequency.value = hz;
      const gain = ctx.createGain();
      gain.gain.value = .12;
      osc.connect(gain).connect(out);
      osc.start();
      await ctx.resume();
      return out.stream;
    };
    navigator.mediaDevices.getUserMedia = async constraints=>{
      window.request = constraints.audio;
      const stream = await window.tone(16000,285);
      window.first = stream.getAudioTracks()[0];
      return stream;
    };
  });
  const settings = phone.getByTitle('麦克风设置');
  await settings.tap();
  const compat = toggle(phone,'蓝牙耳机兼容');
  assert.equal(await compat.getAttribute('aria-checked'),'false');
  await compat.tap();
  assert.equal(await toggle(phone,'变声器').count(),0);
  if (process.env.TABLE_SHOTS) await phone.screenshot({path:fileURLToPath(new URL('../local-audio-review/table-shots/headset.png',import.meta.url))});
  assert.equal(await phone.getByLabel('麦克风增益').count(),0);
  assert.ok(await phone.evaluate(()=>window.media().isMicMuted && !window.first &&
    localStorage.getItem('vc_headset_compatibility')==='true'));
  await settings.tap();
  await join(listener);
  await join(phone);
  const pid = await phone.evaluate(()=>window.media().producer.id);
  await listener.waitForFunction(id=>window.media().consumers.has(id),pid);
  const pause = muted=>waitUntil(()=>room.producers.get(pid)?.instance.paused===muted,'server pause '+muted);
  await pause(true);
  assert.deepEqual(await phone.evaluate(()=>window.request),
    {deviceId:undefined,noiseSuppression:true,autoGainControl:true,echoCancellation:true});
  assert.ok(await phone.evaluate(()=>window.first===window.media().producer.track &&
    !window.first.enabled && !window.audio.getProcessedStream() && !window.audio.getAudioContext()));
  await settings.tap();
  assert.ok(await compat.isDisabled());
  await settings.tap();
  const clickMic = async name=>{
    const mic = phone.locator('.room-mobile-audio-bar [data-mic-toggle]');
    assert.equal(await mic.getAttribute('title'),name);
    await mic.tap();
    await phone.waitForFunction(muted=>window.media().isMicMuted===muted,name==='静音');
  };
  await clickMic('取消静音');
  await pause(false);
  await checkPitch(listener,pid,285);
  console.log('PASS: 16 kHz native track, no forced format, off until unmute ACK, decoded by a peer');
  await phone.getByRole('button',{name:/^通话质量诊断/}).tap();
  await phone.getByText(/蓝牙兼容 · 浏览器直发/).waitFor();
  await click(phone,'关闭诊断');
  // Replace a microphone while the user presses mute during negotiation.
  await phone.evaluate(async()=>{
    const producer = window.media().producer;
    const replace = producer.replaceTrack.bind(producer);
    const gate = new Promise(resolve=>{window.release=resolve;});
    producer.replaceTrack = async options=>{
      window.next = options.track;
      await gate;
      return replace(options);
    };
    const replacement = await window.tone(44100,420);
    window.pending = window.audio.replaceMicInput(replacement,window.first);
  });
  assert.ok(await phone.evaluate(()=>!window.next.enabled));
  await clickMic('静音');
  await pause(true);
  assert.ok(await phone.evaluate(async()=>{ window.release(); return window.pending; }));
  assert.ok(await phone.evaluate(()=>window.first.readyState==='ended' && !window.next.enabled &&
    window.media().producer.track===window.next && window.audio.getMicTrack()===window.next));
  await clickMic('取消静音');
  await pause(false);
  await checkPitch(listener,pid,420);
  await click(phone,'断开语音');
  await phone.waitForFunction(()=>window.next.readyState==='ended' && !window.audio.getMicTrack());
  console.log('PASS: replacement overlaps mute, 44.1 kHz recovery, same producer, track released');
  await phone.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.oldGet;});
  await join(phone);
  await settings.tap();
  await toggle(phone,'回声消除').tap();
  await phone.waitForFunction(()=>!window.media().echoCancellationEnabled &&
    !window.audio.getMicTrack().getSettings().echoCancellation);
  await settings.tap();
  await click(phone,'断开语音');
  await button(phone,'加入语音').waitFor();
  await settings.tap();
  await compat.tap();
  await toggle(phone,'变声器').tap();
  assert.ok(await compat.isDisabled());
  await settings.tap();
  await join(phone);
  assert.ok(await phone.evaluate(()=>window.voice().chainReady && !window.audio.usingDirectCapture() &&
    window.audio.getProcessedStream().getAudioTracks()[0]===window.media().producer.track));
  assert.deepEqual(errors,[]);
  console.log('PASS: native capture with AEC toggle, return to protected effect path, no automatic bypass');
} catch (error) {
  console.error(error.stack, errors);
  process.exitCode = 1;
} finally {
  for (const client of server.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await server.close();
}
