import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const click = (page, name) => button(page, name).click();

export async function waitUntil(predicate, label, timeout = 9000) {
  const started = Date.now();
  do {
    if (await predicate()) return;
    await delay(40);
  } while (Date.now() - started < timeout);
  throw new Error('Timeout: ' + label);
}

// Move the isolated server clock to a deadline, without putting a
// skip-stage test hook or debug role in the shipped server or client.
export async function deadline(table) {
  const phase = table.state.phase;
  await lineDeadline(table);
  if (['opening','scene'].includes(phase)) {
    for (let n=0; table.state.phase===phase; n++) {
      assert.ok(n<30,'performance failed to advance');
      await lineDeadline(table);
    }
  }
}
export async function lineDeadline(table) {
  await table.enqueue(() => {
    assert.ok(table.state.until > 0, 'phase never expires: ' + table.state.phase);
    table.state.until = Date.now() - 1;
  });
  await table.enqueue();
}

export async function guest(fixture, name, roomId, errors, options = {}) {
  const page = await fixture.browser.newPage({
    ignoreHTTPSErrors: true, serviceWorkers: 'block',
    viewport: { width: 1280, height: 780 }, ...options,
  });
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_denoise_enabled', 'false');
    localStorage.setItem('vc_muted', 'false');
  });
  await page.goto(fixture.origin + (roomId ? '/?channel=' + roomId : '/'));
  await login(page, name);
  await page.locator(roomId ? '.gt' : '.table-tiles').waitFor();
  return page;
}

export async function login(page, name) {
  await page.getByPlaceholder('输入你的昵称...').fill(name);
  await click(page, '进入聊天室');
  await page.evaluate(async () => {
    window.media = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState;
    window.rooms = (await import('/src/stores/roomStore.ts')).useRoomStore.getState;
    window.identity = (await import('/src/stores/userStore.ts')).useUserStore.getState;
    window.game = (await import('/src/stores/gameStore.ts')).useGameStore.getState;
    window.signal = (await import('/src/services/socketService.ts')).getSocket();
    window.sendAction = (await import('/src/services/gameService.ts')).sendGameAction;
  });
}

export function snapshot(page) {
  return page.evaluate(() => window.game().view);
}

export async function waitStage(pages, phase) {
  await Promise.all(pages.map(page => page.waitForFunction(p => window.game().view?.phase === p, phase)));
}

export async function command(page, action, fields = {}) {
  return page.evaluate(data => window.sendAction(window.game().view, data), { action, ...fields });
}

// Unique tones let us identify the decoded track of each participant
// independently of seat labels, producer ids and UI indicators.
export async function testSignal(page, index) {
  const frequency = 305 + index * 61;
  await page.evaluate(({ frequency, db }) => {
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.testContext) await window.testContext.close();
      const ctx = window.testContext = new AudioContext({ sampleRate: 48000 });
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      const sink = ctx.createMediaStreamDestination();
      tone.frequency.value = frequency;
      gain.gain.value = Math.SQRT2 * 10 ** (db / 20);
      tone.connect(gain).connect(sink);
      tone.start();
      await ctx.resume();
      return sink.stream;
    };
  }, { frequency, db: [-30, -20, -14][index % 3] });
  return frequency;
}

export async function verifyDecoded(page, producerId, hz) {
  const decoded = await page.evaluate(async id => {
    const ctx = window.testContext;
    const track = window.media().consumers.get(id)?.track;
    if (!track) return 0;
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const meter = ctx.createAnalyser();
    source.connect(meter);
    meter.fftSize = 4096;
    meter.smoothingTimeConstant = 0;
    const bins = new Float32Array(meter.frequencyBinCount);
    try {
      for (let i = 0; i < 12; ++i) {
        await new Promise(resolve => setTimeout(resolve, 140));
        meter.getFloatFrequencyData(bins);
        const peak = Math.max(...bins);
        if (peak > -58) return Math.round(bins.indexOf(peak) * ctx.sampleRate / meter.fftSize);
      }
      return 0;
    } finally {
      source.disconnect();
      meter.disconnect();
    }
  }, producerId);
  assert.ok(Math.abs(decoded - hz) < 20, 'Expected ' + hz + ' Hz from sender, received ' + decoded + ' Hz');
}
