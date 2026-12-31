// Optional local listening check. Use a recording you can store on this device.
// Only the generated HTML contains audio. The page works from disk with no server.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

if (!process.argv[2]) throw new Error('Usage: node tests/listening.browser.mjs <local WAV> [seconds]');
const verifyOnly = process.argv[2] === '--check';
const wav = verifyOnly ? null : await readFile(process.argv[2]);
const seconds = Number(process.argv[3] || 5);
assert.ok(Number.isFinite(seconds) && seconds >= 2 && seconds <= 10);
const output = new URL('../local-audio-review/', import.meta.url);
const target = new URL('listen.html', output);
const template = new URL('./listening.html', import.meta.url);
const fixture = await openBrowser();
const errors = [];

async function captureSamples() {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('[VoiceChanger]')) errors.push(msg.text());
    if (msg.text().startsWith('Captured ')) console.log(msg.text());
  });
  await page.route('**/review-test', r => r.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.route('**/sample.wav', r => r.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto(fixture.origin + '/review-test');
  const samples = await page.evaluate(async seconds => {
    navigator.mediaDevices.getUserMedia = async () => { throw new Error('No microphone in this test'); };
    localStorage.setItem('vc_auto_gain_control_enabled', 'false');
    const { initAudioContext } = await import('/src/services/audioService.ts');
    const { playSample } = await import('/src/services/previewService.ts');
    const { VOICE_PRESETS } = await import('/src/utils/voicePresets.ts');
    const ctx = await initAudioContext();
    const hz = ctx.sampleRate;
    const decoded = await ctx.decodeAudioData(await (await fetch('/sample.wav')).arrayBuffer());
    const input = decoded.getChannelData(0).slice(0, Math.round(seconds * hz));
    const rms = data => Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length);
    if (rms(input) < 1e-6) throw new Error('No signal at the beginning of the recording');
    function makeSample(noisy) {
      const pad = noisy ? Math.round(0.6 * hz) : 0;
      const buffer = ctx.createBuffer(1, input.length + 2 * pad, hz);
      const data = buffer.getChannelData(0);
      const gain = 10 ** ((noisy ? -30 : -24) / 20) / rms(input);
      for (let i = 0; i < input.length; i++) data[i + pad] = input[i] * gain;
      if (noisy) {
        let seed = 111, z = 0;
        const noise = Float32Array.from(data, () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          z = 0.92 * z + seed / 2 ** 32 - 0.5;
          return z;
        });
        const level = 10 ** (-42 / 20) / rms(noise);
        for (let i = 0; i < data.length; i++) data[i] += noise[i] * level;
      }
      return { buffer, deviceNoise: false, echoCancellation: true };
    }
    const clean = makeSample(false);
    const noisy = makeSample(true);

    // Tap only the preview's safety limiter in this isolated test tab. Capture
    // mono PCM directly instead of passing the result through an extra codec.
    const tapSource = `
      class Capture extends AudioWorkletProcessor {
        constructor() {
          super();
          this.buffer = new Float32Array(sampleRate * 14);
          this.position = 0;
          this.port.onmessage = () => {
            const result = this.buffer.slice(0, this.position);
            this.port.postMessage(result, [result.buffer]);
            this.done = true;
          };
        }
        process(inputs) {
          if (this.done) return false;
          const input = inputs[0]?.[0];
          if (input?.length) {
            this.buffer.set(input, this.position);
            this.position += input.length;
          }
          return true;
        }
      }
      registerProcessor('review-capture', Capture);
    `;
    const url = URL.createObjectURL(new Blob([tapSource], { type: 'text/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    async function capture(label, group, options, reference = false) {
      const sample = group === 'voice' ? clean : noisy;
      const tap = new AudioWorkletNode(ctx, 'review-capture', { channelCount: 1, channelCountMode: 'explicit' });
      tap.connect(ctx.destination);
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (destination, ...args) {
        if (this instanceof WaveShaperNode && destination === ctx.destination) {
          connect.call(this, tap);
          return destination;
        }
        return connect.call(this, destination, ...args);
      };
      let pcm;
      try {
        await playSample(sample, options, new AbortController().signal);
        pcm = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Audio capture timeout')), 3000);
          tap.port.onmessage = ({ data }) => { clearTimeout(timeout); resolve(data); };
          tap.port.postMessage('finish');
        });
      } finally {
        AudioNode.prototype.connect = connect;
        tap.port.close();
        tap.disconnect();
      }
      if (pcm.length < sample.buffer.length - hz * 0.05 || !(rms(pcm) > 0.0003)) {
        throw new Error('Missing audio for ' + label);
      }
      const bytes = new Uint8Array(pcm.length * 2);
      const view = new DataView(bytes.buffer);
      const peaks = new Array(112).fill(0);
      for (let i = 0; i < pcm.length; i++) {
        const bin = Math.floor(i * peaks.length / pcm.length);
        const value = pcm[i];
        if (Math.abs(value) > 0.92) throw new Error('Exceeded limiter on ' + label);
        peaks[bin] = Math.max(peaks[bin], Math.abs(value));
        view.setInt16(2 * i, Math.round(value * 32767), true);
      }
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      console.log('Captured ' + label + ' ' + (pcm.length / hz).toFixed(2) + ' s');
      return { label, group, reference, hz, peaks: peaks.map(x => Math.round(100 * Math.sqrt(x))), pcm: btoa(binary) };
    }
    const list = [await capture('不变声', 'voice', { noise: 'off' }, true)];
    for (const [presetId, preset] of Object.entries(VOICE_PRESETS)) {
      list.push(await capture(preset.label, 'voice', { presetId, noise: 'off' }));
    }
    list.push(await capture('不降噪', 'noise', { noise: 'off' }, true));
    list.push(await capture('标准', 'noise', { noise: 'strong' }));
    list.push(await capture('轻柔', 'noise', { noise: 'gentle' }));
    return list;
  }, seconds);

  assert.deepEqual(errors, []);
  assert.equal(samples.length, 22);
  for (const sample of samples) {
    const pcm = Buffer.from(sample.pcm, 'base64');
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sample.hz, 24);
    header.writeUInt32LE(sample.hz * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    sample.url = 'data:audio/wav;base64,' + Buffer.concat([header, pcm]).toString('base64');
    sample.duration = pcm.length / (2 * sample.hz);
    delete sample.pcm;
  }
  const json = JSON.stringify(samples).replaceAll('<', '\\u003c');
  const html = (await readFile(template, 'utf8')).replace('/*AUDIO_SAMPLES*/[]', () => json);
  assert.ok(html.includes(samples[0].url));
  await mkdir(output, { recursive: true });
  await writeFile(target, html);
  console.log('Saved', fileURLToPath(target));
}

// Test the generated file directly; the local server is not needed for playback.
async function checkListeningPage(browser, target, snapshots) {
  const page = await browser.newPage({ viewport: { width: 1240, height: 858 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!/^(file:|data:)/.test(request.url())) errors.push('Unexpected network request');
  });
  await page.goto(target.href);
  await page.addScriptTag({ content: await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') });
  async function layout(name, width, height) {
    await page.setViewportSize({ width, height });
    const audit = await page.evaluate(async () => {
      const result = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] },
      });
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        violations: result.violations.map(rule => [rule.id, rule.nodes.map(n => n.target)]),
      };
    });
    if (snapshots) await page.screenshot({ path: fileURLToPath(new URL('review-' + name + '.png', snapshots)), fullPage: true });
    assert.deepEqual(audit, { overflow: false, violations: [] });
  }
  try {
    await page.waitForFunction(() => document.querySelector('audio').readyState >= 1);
    assert.equal(await page.locator('#choices button').count(), 18);
    await layout('desktop', 1240, 858);
    await layout('phone', 320, 640);
    const testClip = async button => {
      await button.click();
      await page.waitForFunction(() => {
        const a = document.querySelector('audio');
        return !a.paused && a.currentTime > 0.05 && Number.isFinite(a.duration);
      });
    };
    for (const button of await page.locator('#choices button').all()) await testClip(button);
    await testClip(page.locator('#original'));
    await page.locator('#play').click();
    assert.ok(await page.locator('audio').evaluate(a => a.paused));
    await page.locator('#seek').press('End');
    await page.locator('#noise').click();
    assert.equal(await page.locator('#choices button').count(), 2);
    await layout('noise', 390, 748);
    for (const button of await page.locator('#choices button').all()) await testClip(button);
    await testClip(page.locator('#compare'));
    assert.equal(await page.locator('#original').getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => document.querySelector('#effect').getAttribute('aria-pressed') === 'true' &&
      document.querySelector('audio').currentTime > 0.05);
    await page.locator('#voice').click();
    assert.ok(await page.locator('audio').evaluate(a => a.paused));
    assert.deepEqual(errors, []);
    console.log('PASS: offline desktop and mobile layouts, every clip, pause, seeking and sequential comparison');
  } finally {
    await page.close();
  }
}

try {
  if (!verifyOnly) await captureSamples();
  await checkListeningPage(fixture.browser, target, process.env.REVIEW_SCREENSHOTS ? output : undefined);
} finally {
  await fixture.close();
}
