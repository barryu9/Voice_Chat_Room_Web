import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

// Real Tone and Web Audio effects, single context and one unchanged output track.
// A supplied local speech recording stays in memory. CI uses a steady voiced
// test signal so frame drops at transitions are unambiguous.
const pure = process.argv[2] === '--pitch';
const wav = !pure && process.argv[2] ? await readFile(process.argv[2]) : null;
const inputDb = Number(process.env.EFFECTS_INPUT_DB || -24);
assert.ok(Number.isFinite(inputDb) && inputDb >= -36 && inputDb <= -12);
const fixture = await openBrowser();
const errors = [];
try {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || (msg.text().includes('[VoiceChanger]') &&
        !msg.text().includes('Using calibrated gain after level matching stopped'))) errors.push(msg.text());
    if (msg.text().startsWith('preset ')) console.log(msg.text());
  });
  await page.route('**/test-effects', r => r.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  if (wav) await page.route('**/sample.wav', r => r.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto(fixture.origin + '/test-effects');
  const results = await page.evaluate(async ({ speech, inputDb, pure }) => {
    localStorage.setItem('vc_auto_gain_control_enabled', 'false');
    localStorage.setItem('vc_denoise_enabled', 'false');
    let matcher;
    window.AudioWorkletNode = class extends AudioWorkletNode {
      constructor(ctx, name, options) {
        super(ctx, name, options);
        if (name === 'effect-level') matcher = this;
      }
    };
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
        if (pure) {
          samples[i] = Math.sin(i / ctx.sampleRate * 2 * Math.PI * 240);
          continue;
        }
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
    const fromTrack = ctx.createMediaStreamSource(stream);
    fromTrack.connect(meter);
    const spectrum = ctx.createAnalyser();
    spectrum.fftSize = 16384;
    spectrum.smoothingTimeConstant = 0;
    if (pure) fromTrack.connect(spectrum);
    const bins = new Float32Array(spectrum.frequencyBinCount);
    const data = new Float32Array(meter.fftSize);
    const report = [];
    let mutedEffect;
    let restored;
    await wait(350);
    for (const id of ['original', ...Object.keys(VOICE_PRESETS), 'custom', 'off']) {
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
      if (pure) {
        spectrum.getFloatFrequencyData(bins);
        const peak = Math.max(...bins);
        row.peakHz = Number((bins.indexOf(peak) * ctx.sampleRate / spectrum.fftSize).toFixed(1));
        row.originalRelativeDb = Number((bins[Math.round(240 * spectrum.fftSize / ctx.sampleRate)] - peak).toFixed(1));
      }
      console.log('preset ' + JSON.stringify(row));
      report.push(row);
      if (id === 'ghost') {
        audio.setMicMute(true);
        await wait(250);
        meter.getFloatTimeDomainData(data);
        mutedEffect = db(data);
        if (outputTrack.enabled) throw new Error('Muted reverb should disable the track');
        audio.setMicMute(false);
        await wait(150);
      }
      if (id === 'male-to-female' && pure) {
        if (!matcher?.onprocessorerror) throw new Error('Missing calibrated fallback');
        matcher.dispatchEvent(new Event('processorerror'));
        await wait(600);
        spectrum.getFloatFrequencyData(bins);
        restored = bins.indexOf(Math.max(...bins)) * ctx.sampleRate / spectrum.fftSize;
      }
    }
    audio.setMicMute(true);
    await wait(300);
    meter.getFloatTimeDomainData(data);
    const muted = db(data);
    source.stop();
    audio.destroyAudioGraph();
    return { report, muted, mutedEffect, restored };
  }, { speech: !!wav, inputDb, pure });
  const levels = results.report.map(x => x.p75);
  const spread = Math.max(...levels) - Math.min(...levels);
  console.log('Input dBFS', inputDb, 'P75 range (dB)', spread, 'muted dB', results.muted, 'errors', errors.slice(0, 3));
  assert.equal(results.report.length, 21);
  assert.deepEqual(errors, []);
  assert.ok(results.report.every(x => x.p75 > -45 && x.peak < 0.92), 'bounded, audible signal in every preset');
  if (!pure) assert.ok(spread < (inputDb === -24 ? 4 : 7), 'effect levels should follow their input');
  assert.ok(results.muted < -90 && results.mutedEffect < -90, 'mute blocks both original and effect tails');
  if (pure) {
    const hz = id => results.report.find(row => row.id === id).peakHz;
    assert.ok(Math.abs(hz('original') - 240) <= 4 && Math.abs(hz('off') - 240) <= 4);
    for (const id of ['male-to-female', 'loli', 'shota', 'mature-lady', 'radio-girl', 'chipmunk']) {
      assert.ok(hz(id) > 250, id + ' should shift pitch higher');
    }
    for (const id of ['female-to-male', 'uncle', 'deep-male', 'old-man', 'demon']) {
      assert.ok(hz(id) < 225, id + ' should shift pitch lower');
    }
    assert.ok(Math.abs(hz('custom') - 240 * 2 ** (3 / 12)) < 16, 'custom pitch should follow its slider');
    assert.ok(Math.abs(hz('chipmunk') - 480) <= 14);
    assert.ok(Math.abs(results.restored - hz('male-to-female')) < 12, 'matcher failure must keep the pitch shift');
  }
  assert.ok(Math.abs(levels[0] - levels.at(-1)) < 2, 'disabling restores original gain');
  if (!wav) assert.ok(results.report.every(x => x.silentSamples < 4), 'continuous speech through preset changes');
  console.log('PASS: all presets, peak bounds, switching, mute and original voice');
} finally {
  await fixture.close();
}
