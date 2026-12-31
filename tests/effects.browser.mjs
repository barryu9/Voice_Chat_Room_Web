import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

// Real Tone and Web Audio effects, single context and one unchanged output track.
// A supplied local speech recording stays in memory. CI uses a steady voiced
// test signal so frame drops at transitions are unambiguous.
const wav = process.argv[2] && await readFile(process.argv[2]);
const inputDb = Number(process.env.EFFECTS_INPUT_DB || -24);
assert.ok(Number.isFinite(inputDb) && inputDb >= -36 && inputDb <= -12);
const fixture = await openBrowser();
const errors = [];
try {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('[VoiceChanger]')) errors.push(msg.text());
    if (msg.text().startsWith('preset ')) console.log(msg.text());
  });
  await page.route('**/test-effects', r => r.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  if (wav) await page.route('**/sample.wav', r => r.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto(fixture.origin + '/test-effects');
  const results = await page.evaluate(async ({ speech, inputDb }) => {
    localStorage.setItem('vc_auto_gain_control_enabled', 'false');
    localStorage.setItem('vc_denoise_enabled', 'false');
    const audio = await import('/src/services/audioService.ts');
    const effects = await import('/src/services/voiceChangerService.ts');
    const { useVoiceChangerStore: voice } = await import('/src/stores/voiceChangerStore.ts');
    const { VOICE_PRESETS } = await import('/src/utils/voicePresets.ts');
    const ctx = await audio.initAudioContext();
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const source = ctx.createBufferSource();
    const length = speech ? 3.6 : 1.2;
    const sample = ctx.createBuffer(1, Math.floor(length * ctx.sampleRate), ctx.sampleRate);
    const samples = sample.getChannelData(0);
    if (speech) {
      const decoded = await ctx.decodeAudioData(await (await fetch('/sample.wav')).arrayBuffer());
      samples.set(decoded.getChannelData(0).subarray(0, samples.length));
    } else {
      for (let i = 0; i < samples.length; i++) {
        const phase = (i / ctx.sampleRate) * Math.PI * 2 * 150;
        samples[i] = Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.5 * Math.sin(4 * phase) +
          0.32 * Math.sin(6 * phase) + 0.2 * Math.sin(10 * phase) + 0.12 * Math.sin(18 * phase);
      }
    }
    const db = data => 10 * Math.log10(Math.max(1e-12, data.reduce((s, x) => s + x*x, 0) / data.length));
    source.buffer = sample;
    source.loop = true;
    const input = ctx.createGain();
    input.gain.value = 10 ** ((inputDb - db(samples)) / 20);
    const mic = ctx.createMediaStreamDestination();
    source.connect(input).connect(mic);
    source.start();
    await audio.setupLocalAudioGraph(mic.stream);
    const stream = audio.getProcessedStream();
    const outputTrack = stream.getAudioTracks()[0];
    const meter = ctx.createAnalyser();
    meter.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(meter);
    const data = new Float32Array(meter.fftSize);
    const report = [];
    await wait(350);
    for (const id of ['original', ...Object.keys(VOICE_PRESETS), 'off']) {
      if (id === 'off') {
        voice.getState().setEnabled(false);
        audio.reconnectAudioGraph();
      } else if (id !== 'original') {
        if (voice.getState().enabled) {
          if (!effects.switchPreset(id)) throw new Error('Failed to switch to ' + id);
        }
        else {
          voice.getState().setEnabled(true);
          voice.getState().applyPreset(id);
          audio.reconnectAudioGraph();
        }
      }
      const values = [];
      let peak = 0;
      let gap = 0;
      let longest = 0;
      const start = ctx.currentTime;
      for (let elapsed = 0; elapsed < length + 0.36; elapsed = ctx.currentTime - start) {
        await wait(10);
        meter.getFloatTimeDomainData(data);
        const level = db(data);
        if (elapsed > 0.34) values.push(level);
        for (const x of data) peak = Math.max(peak, Math.abs(x));
        if (level < -65) {
          gap++;
          longest = Math.max(longest, gap);
        } else gap = 0;
      }
      if (audio.getProcessedStream()?.getAudioTracks()[0] !== outputTrack || outputTrack.readyState !== 'live') {
        throw new Error('Lost the output track during preset ' + id);
      }
      values.sort((a, b) => a - b);
      const p = fraction => Number(values[Math.floor(fraction * values.length)].toFixed(2));
      const row = { id, p50: p(0.5), p75: p(0.75), p95: p(0.95), peak: Number(peak.toFixed(3)), silentSamples: longest };
      console.log('preset ' + JSON.stringify(row));
      report.push(row);
    }
    audio.setMicMute(true);
    await wait(300);
    meter.getFloatTimeDomainData(data);
    const muted = db(data);
    source.stop();
    audio.destroyAudioGraph();
    return { report, muted };
  }, { speech: !!wav, inputDb });
  const levels = results.report.map(x => x.p75);
  const spread = Math.max(...levels) - Math.min(...levels);
  console.log('Input dBFS', inputDb, 'P75 range (dB)', spread, 'muted dB', results.muted, 'errors', errors.slice(0, 3));
  assert.equal(results.report.length, 20);
  assert.deepEqual(errors, []);
  assert.ok(results.report.every(x => x.p75 > -45 && x.peak < 0.92), 'bounded, audible signal in every preset');
  assert.ok(spread < (inputDb === -24 ? 4 : 7), 'effect levels should follow their input');
  assert.ok(results.muted < -90);
  assert.ok(Math.abs(levels[0] - levels.at(-1)) < 2, 'disabling restores original gain');
  if (!wav) assert.ok(results.report.every(x => x.silentSamples < 4), 'continuous speech through preset changes');
  console.log('PASS: all presets, peak bounds, switching, mute and original voice');
} finally {
  await fixture.close();
}
