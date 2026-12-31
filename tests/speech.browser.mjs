// Optional. Pass a local speech WAV as the first argument. The browser only receives
// it through Playwright's in-memory route, never through a remote site or microphone.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openBrowser } from './browser.mjs';

if (!process.argv[2]) throw new Error('Usage: node tests/speech.browser.mjs <speech.wav>');
const wav = await readFile(process.argv[2]);
const fixture = await openBrowser();
try {
  const measure = async (inputDb, denoise) => {
    const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true });
    await page.route('**/test-speech', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.route('**/sample.wav', route => route.fulfill({ contentType: 'audio/wav', body: wav }));
    await page.goto(fixture.origin + '/test-speech');
    return page.evaluate(async ({ inputDb, denoise }) => {
      localStorage.setItem('vc_denoise_enabled', String(denoise));
      const audio = await import('/src/services/audioService.ts');
      const ctx = await audio.initAudioContext();
      const sample = await ctx.decodeAudioData(await (await fetch('/sample.wav')).arrayBuffer());
      const rms = data => 10 * Math.log10(Math.max(1e-12, data.reduce((s, x) => s + x * x, 0) / data.length));
      const source = ctx.createBufferSource();
      source.buffer = sample;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 10 ** ((inputDb - rms(sample.getChannelData(0))) / 20);
      const mic = ctx.createMediaStreamDestination();
      source.connect(gain).connect(mic);
      await audio.setupLocalAudioGraph(mic.stream);
      const sink = ctx.createAnalyser();
      sink.fftSize = 2048;
      ctx.createMediaStreamSource(audio.getProcessedStream()).connect(sink);
      const frame = new Float32Array(sink.fftSize);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      source.start();
      const until = Math.min(12, Math.max(5, sample.duration));
      await wait(1000 * until);
      const results = [];
      const start = ctx.currentTime;
      while (ctx.currentTime - start < until) {
        await wait(40);
        sink.getFloatTimeDomainData(frame);
        results.push(rms(frame));
      }
      source.stop();
      audio.destroyAudioGraph();
      results.sort((a, b) => a - b);
      const p = q => Number(results[Math.floor(q * results.length)].toFixed(2));
      return { inputDb, denoise, p50: p(0.5), p75: p(0.75), p95: p(0.95),
        audiblePct: Math.round(100 * results.filter(x => x > -55).length / results.length) };
    }, { inputDb, denoise });
  };
  const results = await Promise.all([false, true].flatMap(on => [-42, -30, -18].map(db => measure(db, on))));
  console.table(results);
  for (const denoise of [false, true]) {
    const levels = results.filter(r => r.denoise === denoise).map(r => r.p75);
    assert.ok(levels.every(Number.isFinite) && Math.min(...levels) > -48, 'speech stays audible');
    assert.ok(Math.max(...levels) - Math.min(...levels) < 9, '24 dB speech variation should narrow');
  }
} finally {
  await fixture.close();
}
