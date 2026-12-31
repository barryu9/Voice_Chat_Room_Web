import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

// The offline context lives only in this isolated test page. Both modes run
// concurrently to cover local monitoring during an existing call.
const wav = process.argv[2] && await readFile(process.argv[2]);
const fixture = await openBrowser();
const errors = [];
try {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') console.log('error:', msg.text()); });
  await page.route('**/test-noise', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  if (wav) await page.route('**/speech.wav', route => route.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto(fixture.origin + '/test-noise');
  const results = await page.evaluate(async useWav => {
    const { createNoiseSuppressor, NOISE_LATENCY_SAMPLES: lag } = await import('/src/services/rnnoiseService.ts');
    const hz = 48000;
    const duration = useWav ? 9 : 4;
    const begin = hz * 2;
    const end = begin + hz * duration;
    const n = end + 2 * hz;
    const db = (data, from = 0, to = n) => {
      let energy = 0;
      for (let i = from; i < to; i++) energy += data[i] ** 2;
      return 10 * Math.log10(1e-14 + energy / (to - from));
    };
    const speech = new Float32Array(n);
    const noise = new Float32Array(n);
    let z = 0;
    let seed = 111;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noise[i] = z = 0.92 * z + (seed / 2 ** 32 - 0.5);
      if (useWav || i < begin || i >= end) continue;
      const t = (i - begin) / hz;
      phase += 2 * Math.PI * (150 + 28 * Math.sin(6.2 * t)) / hz;
      const envelope = Math.max(0, Math.sin(24 * t) + 0.6);
      speech[i] = envelope * (Math.sin(phase) + 0.46 * Math.sin(phase * 2) +
        0.3 * Math.sin(phase * 5) + 0.22 * Math.sin(phase * 9) + 0.18 * Math.sin(phase * 12));
    }
    const report = [];
    const failures = [];
    for (const [voiceDb, backgroundDb] of [[-30, -42], [-40, -42], [-42, -48], [-18, -32]]) {
      const ctx = new OfflineAudioContext(2, n, hz);
      if (useWav && !report.length) {
        const decoded = await ctx.decodeAudioData(await (await fetch('/speech.wav')).arrayBuffer());
        speech.set(decoded.getChannelData(0).subarray(0, end - begin), begin);
      }
      const input = ctx.createBuffer(1, n, hz);
      const mic = input.getChannelData(0);
      const a = 10 ** ((voiceDb - db(speech, begin, end)) / 20);
      const b = 10 ** ((backgroundDb - db(noise)) / 20);
      for (let i = 0; i < n; i++) mic[i] = speech[i] * a + noise[i] * b;
      const source = ctx.createBufferSource();
      source.buffer = input;
      const merger = ctx.createChannelMerger(2);
      const stages = await Promise.all(['strong', 'gentle'].map(mode => createNoiseSuppressor(ctx, mode)));
      stages.forEach((stage, i) => {
        stage.node.onprocessorerror = event => failures.push([i, event.type, event.message, event.filename, event.lineno]);
        source.connect(stage.input);
        stage.output.connect(merger, 0, i);
      });
      merger.connect(ctx.destination);
      source.start();
      const out = await ctx.startRendering();
      stages.forEach(stage => stage.dispose());
      if (failures.length) break;
      const strong = out.getChannelData(0);
      const gentle = out.getChannelData(1);
      const residual = new Float32Array(n);
      for (let i = lag; i < n; i++) residual[i] = gentle[i] - strong[i] * 0.78 - mic[i - lag] * 0.22;
      let bestLag = 0;
      let best = -Infinity;
      for (let delay = 0; delay < 2048; delay++) {
        let similarity = 0;
        for (let i = begin; i < end; i += 32) similarity += strong[i + delay] * speech[i];
        if (similarity > best) { best = similarity; bestLag = delay; }
      }
      const fmt = x => Number(x.toFixed(2));
      const measure = data => ({
        speech: fmt(db(data, begin + lag, end + lag)),
        tail: fmt(db(data, end + hz, n)),
      });
      report.push({ voiceDb, backgroundDb, bestLag, mixError: fmt(db(residual)), strong: measure(strong), gentle: measure(gentle) });
    }
    return { report, lag, failures };
  }, !!wav);
  for (const row of results.report) console.log(JSON.stringify(row));
  assert.deepEqual(errors, []);
  assert.deepEqual(results.failures, []);
  for (const row of results.report) {
    assert.ok(row.strong.tail < row.backgroundDb - 18, 'strong mode should attenuate steady noise');
    assert.ok(row.gentle.tail < row.backgroundDb - 10 && row.gentle.tail > row.strong.tail, 'gentle blend');
    assert.ok(row.mixError < -85, 'dry contribution must be aligned to the sample');
    if (wav) assert.ok(Math.abs(row.strong.speech - row.voiceDb) < 4, 'preserve speech energy');
  }
  assert.ok(Math.abs(results.report[0].bestLag - results.lag) <= 4, 'unexpected RNNoise latency');
  console.log('PASS: strong and gentle RNNoise, delay alignment and simultaneous processing');
} finally {
  await fixture.close();
}
