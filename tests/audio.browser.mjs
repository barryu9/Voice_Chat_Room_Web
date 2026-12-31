import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

const fixture = await openBrowser();
const errors = [];
try {
  const measure = async (inputDb, fallback = false) => {
    const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => {
      if (!fallback && (msg.type() === 'error' || msg.text().includes('[Audio]'))) errors.push(msg.text());
    });
    await page.route('**/test-audio', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto(fixture.origin + '/test-audio');
    return page.evaluate(async ({ db, fallback }) => {
      // Measure the application's full microphone graph without hardware or a network.
      // Suppressors intentionally reject pure tones, so test those separately.
      if (fallback) {
        Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', { get: () => undefined });
      }
      localStorage.setItem('vc_denoise_enabled', String(fallback));
      const audio = await import('/src/services/audioService.ts');
      const ctx = await audio.initAudioContext();
      const tone = ctx.createOscillator();
      tone.frequency.value = 440;
      const gain = ctx.createGain();
      gain.gain.value = Math.SQRT2 * 10 ** (db / 20);
      const source = ctx.createMediaStreamDestination();
      tone.connect(gain).connect(source);
      tone.start();
      await audio.setupLocalAudioGraph(source.stream);
      const sink = ctx.createAnalyser();
      sink.fftSize = 4096;
      ctx.createMediaStreamSource(audio.getProcessedStream()).connect(sink);
      const samples = new Float32Array(sink.fftSize);
      const readDb = () => {
        sink.getFloatTimeDomainData(samples);
        return 10 * Math.log10(Math.max(1e-12, samples.reduce((s, x) => s + x*x, 0) / samples.length));
      };
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      await wait(7000);
      const levels = [];
      for (let i = 0; i < 15; i++) {
        levels.push(readDb());
        await wait(100);
      }
      // AEC-like short dip, then a sudden loud onset after AGC converged.
      gain.gain.value *= 0.01;
      await wait(650);
      const dipDb = readDb();
      gain.gain.value = 0.95;
      let peak = 0;
      for (let i = 0; i < 20; i++) {
        await wait(25);
        sink.getFloatTimeDomainData(samples);
        for (const x of samples) peak = Math.max(peak, Math.abs(x));
      }
      audio.setMicMute(true);
      await wait(400);
      const mutedDb = readDb();
      const { useMediaStore } = await import('/src/stores/mediaStore.ts');
      if (fallback && (useMediaStore.getState().noiseSuppressionEnabled ||
          useMediaStore.getState().noiseStatus !== 'unavailable')) throw new Error('no worklet fallback');
      tone.stop();
      audio.destroyAudioGraph();
      return { inputDb: db, fallback, outputDb: Number(levels.sort((a, b) => a - b)[7].toFixed(2)),
        dipDb: Number(dipDb.toFixed(2)), peak: Number(peak.toFixed(3)), mutedDb };
    }, { db: inputDb, fallback });
  };
  const results = await Promise.all([...[-42, -32, -22, -12].map(level => measure(level)), measure(-34, true)]);
  console.table(results);
  const levels = results.map(result => result.outputDb);
  assert.deepEqual(errors, []);
  assert.ok(results.every(r => Math.abs(r.dipDb - r.outputDb + 40) < 1.5), 'no extra gating during a 650 ms dip');
  assert.ok(results.every(r => r.peak < 0.92 && r.peak > 0.05), 'sudden loud speech is bounded');
  assert.ok(results.every(result => result.mutedDb < -90), 'mute must silence the graph');
  assert.ok(levels.every(level => level > -28 && level < -18), 'expected conversational level');
  assert.ok(Math.max(...levels) - Math.min(...levels) < 4, 'speaker level spread');
} finally {
  await fixture.close();
}
