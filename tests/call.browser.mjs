import { traceMicrophone } from './micTrace.mjs';
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { cpus, freemem } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const rounds = Number(process.env.CALL_MUTE_ROUNDS ?? 3);
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 24);
const groupRounds = Number(process.env.CALL_GROUP_ROUNDS ?? 1);
assert.ok(Number.isInteger(groupRounds) && groupRounds >= 0 && groupRounds <= 24);
const protocol = process.env.CALL_PROTOCOL;
if (protocol) assert.ok(['tcp', 'udp'].includes(protocol));
const test = await startTestServer();
const { getRoom } = backend('./src/mediasoup/roomManager');
const room = getRoom('lobby');
const pages = [];
const errors = [];
let fixture;
const trace = !!process.env.CALL_TRACE;
let dumpMic;
if (protocol) {
  const create = room.router.createWebRtcTransport.bind(room.router);
  room.router.createWebRtcTransport = options => create({
    ...options, enableUdp: protocol === 'udp', enableTcp: protocol === 'tcp',
    listenInfos: options.listenInfos.filter(info => info.protocol === protocol),
  });
}

function monitorCall() {
  const { getWorker } = backend('./src/mediasoup/mediasoupManager');
  const loop = monitorEventLoopDelay({ resolution: 40 });
  loop.enable();
  let busy = false;
  let cpu = 0;
  const usage = () => cpus().reduce((sum, { times }) => ({
    idle: sum.idle + times.idle,
    total: sum.total + Object.values(times).reduce((a, b) => a + b, 0),
  }), { idle: 0, total: 0 });
  let host = usage();
  let previous = performance.now();
  const timer = setInterval(async () => {
    if (busy) {
      console.log('Waiting on worker', Math.round(performance.now() - previous), 'ms');
      return;
    }
    busy = true;
    const start = performance.now();
    const elapsed = start - previous;
    previous = start;
    try {
      const worker = await getWorker().getResourceUsage();
      const responseMs = performance.now() - start;
      const next = usage();
      const hostCpuPct = Math.round(100 * (1 - (next.idle - host.idle) / (next.total - host.total)));
      host = next;
      const total = worker.ru_utime + worker.ru_stime;
      const transports = [...room.transports.values()];
      console.log('Call sample', {
        sec: Math.round(start / 1000), tracks: room.producers.size, receivers: room.consumers.size,
        udp: transports.filter(t => t.iceSelectedTuple?.protocol === 'udp').length,
        tcp: transports.filter(t => t.iceSelectedTuple?.protocol === 'tcp').length,
        nodeLagMs: Math.round(loop.max / 1e6), workerResponseMs: Math.round(responseMs),
        hostCpuPct, freeMB: Math.round(freemem() / 1048576),
        workerCpuPct: Math.round(100 * (total - cpu) / elapsed),
      });
      cpu = total;
      loop.reset();
    } catch (error) {
      console.log('Sampling stopped', error.message);
    } finally {
      busy = false;
    }
  }, 3000);
  return () => { clearInterval(timer); loop.disable(); };
}
const stopMonitor = trace ? monitorCall() : undefined;
if (trace) test.io.on('connection', socket => {
  socket.on('disconnect', reason => console.log('Signal closed', socket.id, reason, Math.round(performance.now())));
  socket.onAny(event => {
    if (['rtp:getCapabilities', 'room:join', 'user:login'].includes(event)) {
      console.log('Signal', socket.id, event, Math.round(performance.now()));
    }
  });
});

// Label transient transport failures separately from the two socket closures
// deliberately triggered below. Do not silently pass if a call restarted.
room.router.observer.on('newtransport', transport => {
  transport.on('icestatechange', state => {
    if (state === 'disconnected') console.log('SFU lost ICE', transport.appData.direction, transport.appData.socketId);
  });
});

async function member(index, speech) {
  const page = await fixture.browser.newPage({
    viewport: index === 0 ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    ignoreHTTPSErrors: true, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (['error', 'warning'].includes(msg.type())) console.log(index, msg.text().slice(0, 280));
    if (msg.text().includes('[Audio]') || msg.text().includes('Voice connect failed')) errors.push(msg.text());
  });
  const sampleDb = speech ? [-42, -30, -18][index - 3] : undefined;
  if (sampleDb != null) {
    await page.route('**/test-speech.wav', route => route.fulfill({ contentType: 'audio/wav', body: speech }));
  }
  await page.addInitScript(({ i, sampleDb }) => {
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_denoise_enabled', String(i === 0 || sampleDb != null));
    window.openedMics = [];
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      if ((i >= 1 && i <= 4) || sampleDb != null) {
        const ctx = new AudioContext({ sampleRate: 48000 });
        const gain = ctx.createGain();
        const mic = ctx.createMediaStreamDestination();
        gain.connect(mic);
        if (sampleDb != null) {
          // Three copies of the same utterance enter RNNoise and AGC at
          // calibrated levels. The listener measures decoded RTP below.
          const speech = ctx.createBufferSource();
          speech.buffer = await ctx.decodeAudioData(await (await fetch('/test-speech.wav')).arrayBuffer());
          window.testSpeechSeconds = speech.buffer.duration;
          const samples = speech.buffer.getChannelData(0);
          const rms = Math.sqrt(samples.reduce((sum, x) => sum + x*x, 0) / samples.length);
          gain.gain.value = 10 ** (sampleDb / 20) / rms;
          speech.loop = true;
          speech.connect(gain);
          speech.start();
        } else {
          // Keep four sources active together. The first two have AGC off.
          const tone = ctx.createOscillator();
          tone.frequency.value = [390, 620, 280, 480][i - 1];
          gain.gain.value = Math.SQRT2 * 10 ** ([-34, -12, -28, -18][i - 1] / 20);
          tone.connect(gain);
          tone.start();
        }
        window.testSource = ctx;
        window.openedMics.push(...mic.stream.getAudioTracks());
        return mic.stream;
      }
      const stream = await capture(constraints);
      window.openedMics.push(...stream.getAudioTracks());
      return stream;
    };
    if (i === 1 || i === 2) localStorage.setItem('vc_auto_gain_control_enabled', 'false');
  }, { i: index, sampleDb });
  await page.goto(fixture.origin + '/?channel=lobby');
  await page.getByPlaceholder('输入你的昵称...').fill('测试' + index);
  if (index === 1 || index === 2) {
    await page.evaluate(async () => {
      const { useUserStore } = await import('/src/stores/userStore.ts');
      useUserStore.getState().setLoginDeviceId('shared-device');
    });
  }
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: '加入语音', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.openedMics.length), 0, 'no capture before joining');
  await page.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const { useRoomStore } = await import('/src/stores/roomStore.ts');
    window.peakSpeakers = 0;
    useRoomStore.subscribe(state => {
      window.peakSpeakers = Math.max(window.peakSpeakers, state.activeSpeakers.size);
    });
    useMediaStore.subscribe((state, previous) => {
      for (const key of ['producerTransport', 'consumerTransport']) {
        const transport = state[key];
        if (transport && transport !== previous[key]) {
          transport.on('connectionstatechange', status => {
            if (status === 'failed' || status === 'disconnected') console.warn('WebRTC', key, status, Math.round(performance.now()));
          });
        }
      }
    });
  });
  return page;
}

async function checkCall(count) {
  const expected = count * Math.max(0, count - 1);
  for (let attempt = 0; attempt < 100 && (room.consumers.size !== expected || room.producers.size !== count ||
    [...room.consumers.values()].some(info => info.instance.paused)); attempt++) await delay(100);
  assert.equal(room.producers.size, count);
  assert.equal(room.consumers.size, expected);
  assert.equal(room.transports.size, 2 * count);
  if (protocol) {
    for (const t of room.transports.values()) assert.equal(t.iceSelectedTuple?.protocol, protocol);
  }
  for (const { instance } of room.consumers.values()) assert.ok(!instance.paused && !instance.closed);
  console.log('Active call', { members: count, transports: room.transports.size, consumers: room.consumers.size });
}

// waitForFunction evaluates the predicate's truthiness synchronously. A Promise
// is truthy even when it resolves to false. Await and retry async checks here.
async function waitForValue(page, predicate, arg, timeout = 20000) {
  const deadline = Date.now() + timeout;
  do {
    if (await page.evaluate(predicate, arg) === true) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('Async condition not met: ' + predicate.toString().slice(-220));
}

async function verifyGroupToggle(muted) {
  const start = performance.now();
  await Promise.all(pages.map(page => page.evaluate(() => {
    document.querySelector('[data-mic-toggle]').click();
  })));
  await Promise.all(pages.map(page => waitForValue(page, async ({ muted, count }) => {
    const state = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
    const peers = (await import('/src/stores/roomStore.ts')).useRoomStore.getState().roomUsers;
    if (state.micOpening || state.isMicMuted !== muted || state.producer?.track?.enabled !== !muted ||
        peers.size !== count || [...peers.values()].some(user => user.micMuted !== muted)) return false;
    if (muted) return true;
    const read = async () => [...(await state.consumerTransport.getStats()).values()]
      .filter(report => report.type === 'inbound-rtp' && report.kind === 'audio');
    const before = new Map((await read()).map(report => [report.ssrc, report.packetsReceived]));
    await new Promise(resolve => setTimeout(resolve, 150));
    const after = await read();
    return after.length === count - 1 && after.every(report => report.packetsReceived > before.get(report.ssrc));
  }, { muted, count: pages.length }, 2000)));
  assert.equal(room.producers.size, pages.length);
  for (const p of room.producers.values()) {
    assert.equal(p.instance.paused, muted);
    assert.equal(p.selfMuted, muted);
  }
  return Math.ceil(performance.now() - start);
}

async function waitForStreams(page, count) {
  await page.waitForFunction(expected => {
    const elements = Array.from(document.querySelectorAll('audio'));
    return elements.length === expected && elements.every(a => !a.paused && a.currentTime > 0 &&
      a.srcObject?.getAudioTracks()[0]?.readyState === 'live');
  }, count);
  const deadline = Date.now() + 20000;
  let last = {};
  do {
    last = await page.evaluate(async expected => {
      const { useMediaStore } = await import('/src/stores/mediaStore.ts');
      const { useUserStore } = await import('/src/stores/userStore.ts');
      const state = useMediaStore.getState();
      const member = useUserStore.getState().nickname;
      const transport = state.consumerTransport;
      if (!state.isVoiceConnected || !transport || state.consumers.size !== expected) {
        return { member, voice: state.isVoiceConnected, consumers: state.consumers.size };
      }
      // Historic inbound reports can linger after replacing a track on the
      // same receive connection. Require new packets for every live consumer.
      const read = async () => [...(await transport.getStats()).values()].filter(item =>
        item.type === 'inbound-rtp' && item.kind === 'audio');
      const before = new Map((await read()).map(item => [item.ssrc, item.packetsReceived]));
      await new Promise(resolve => setTimeout(resolve, 350));
      const reports = await read();
      const active = new Set(reports.filter(item =>
        item.packetsReceived > (before.get(item.ssrc) ?? 0)).map(item => item.ssrc));
      const sources = [...state.consumers.values()].map(consumer => consumer.rtpParameters.encodings[0].ssrc);
      const missing = sources.filter(ssrc => !active.has(ssrc));
      return { member, sources, reports: reports.length, active: active.size, missing, ok: !missing.length };
    }, count);
    if (last.ok) return;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('No fresh inbound packets for live subscriptions: ' + JSON.stringify(last));
}

try {
  const speechFile = process.env.CALL_SPEECH_WAV && await realpath(process.env.CALL_SPEECH_WAV);
  fixture = await openBrowser(test.origin, { speechFile });
  const participants = Number(process.env.CALL_PARTICIPANTS || 4);
  assert.ok(Number.isInteger(participants) && participants >= 3 && participants <= 50);
  const speech = speechFile && participants >= 6 ? await readFile(speechFile) : undefined;
  for (let i = 0; i < participants; i++) pages.push(await member(i, speech));

  // A refused permission must not leave any pending transport, and a retry works.
  await pages[0].evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = () => {
      navigator.mediaDevices.getUserMedia = original;
      return Promise.reject(new DOMException('test permission denied', 'NotAllowedError'));
    };
  });
  await pages[0].getByRole('button', { name: '加入语音', exact: true }).click();
  await pages[0].getByText(/麦克风权限被拒绝/).waitFor();
  await pages[0].getByRole('dialog').getByText('取消').click();
  assert.equal(room.transports.size, 0);

  // Fail one local consumer after the server has allocated it. The retry must
  // release that paused subscription without affecting the other speakers.
  await pages[1].evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const unsubscribe = useMediaStore.subscribe(state => {
      const transport = state.consumerTransport;
      if (!transport) return;
      unsubscribe();
      const original = transport.consume.bind(transport);
      transport.consume = async () => {
        transport.consume = original;
        window.failedOnce = true;
        throw new Error('test decoder failure');
      };
    });
  });
  await Promise.all(pages.map(page => page.getByRole('button', { name: '加入语音', exact: true }).click()));
  await Promise.all(pages.map(page => page.getByRole('button', { name: '断开语音', exact: true }).waitFor({ timeout: 30000 })));
  await Promise.all(pages.map(page => waitForStreams(page, participants - 1)));
  await checkCall(participants);
  const [phone, desktop] = pages;
  assert.equal(await desktop.evaluate(() => window.failedOnce), true);
  assert.deepEqual(await Promise.all(pages.map(p => p.evaluate(() => window.openedMics.length))), pages.map(() => 1));
  const volumes = async () => phone.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const { useRoomStore } = await import('/src/stores/roomStore.ts');
    const media = useMediaStore.getState();
    const result = {};
    for (const [id, consumer] of media.consumers) {
      const peer = media.remoteProducers.get(id);
      const name = useRoomStore.getState().roomUsers.get(peer.userId).nickname;
      const element = [...document.querySelectorAll('audio')].find(a => a.srcObject?.getTracks()[0] === consumer.track);
      result[name] = element?.volume;
    }
    return result;
  });
  await delay(3000);
  const balanced = await volumes();
  await phone.getByRole('img', { name: '正在说话' }).first().waitFor();
  console.log('Listener volume factors', balanced);
  assert.ok(balanced['测试2'] < 0.6 && balanced['测试1'] > 0.95, 'attenuate the loud speaker only');
  if (participants >= 5) {
    await waitForValue(phone, () => window.peakSpeakers >= 4);
    console.log('Simultaneous active speaker indicators', await phone.evaluate(() => window.peakSpeakers));
  }
  await Promise.all([desktop, pages[2]].map((page, i) => page.evaluate(async emoji => {
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    socket.emit('emoji:send', { emoji });
  }, i ? '👋' : '👍')));
  await waitForValue(phone, async () => {
    const state = (await import('/src/stores/roomStore.ts')).useRoomStore.getState();
    const peers = [...state.roomUsers.values()].filter(user => ['测试1', '测试2'].includes(user.nickname));
    return peers.length === 2 && peers[0].deviceId === peers[1].deviceId && peers[0].deviceId !== 'shared-device' && peers.every(user => state.activeSpeakers.has(user.userId) &&
      state.emojis.get(user.userId)?.value === (user.nickname === '测试1' ? '👍' : '👋'));
  });

  const micId = () => phone.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    return useMediaStore.getState().producer.track.id;
  });
  const original = await micId();
  if (process.env.CALL_HOLD_MS) {
    const hold = Number(process.env.CALL_HOLD_MS);
    console.log('Checking sustained call in ms', hold);
    // Observe every receiver. A healthy packet count at one browser cannot
    // exclude stalls or late packets affecting a different member.
    const windows = await Promise.all(pages.map(page => page.evaluate(async hold => {
      const { useMediaStore } = await import('/src/stores/mediaStore.ts');
      const transport = useMediaStore.getState().consumerTransport;
      const reports = async () => new Map([...(await transport.getStats()).values()]
        .filter(s => s.type === 'inbound-rtp' && s.kind === 'audio')
        .map(s => [s.ssrc, s]));
      const first = await reports();
      let previous = first;
      const start = performance.now();
      let lastCheck = start;
      const changed = new Map([...first.keys()].map(ssrc => [ssrc, start]));
      let maxGap = 0;
      let maxCheck = 0;
      let stalls = 0;
      let checks = 0;
      let peakJitterMs = 0;
      while (performance.now() - start < hold) {
        await new Promise(resolve => setTimeout(resolve, 500));
        const current = await reports();
        const now = performance.now();
        maxCheck = Math.max(maxCheck, now - lastCheck);
        lastCheck = now;
        for (const [ssrc, last] of previous) {
          const report = current.get(ssrc);
          if (!report) throw new Error('Missing remote audio statistics during sustained call');
          checks++;
          peakJitterMs = Math.max(peakJitterMs, (report.jitter ?? 0) * 1000);
          maxGap = Math.max(maxGap, now - changed.get(ssrc));
          if (report.packetsReceived > last.packetsReceived) changed.set(ssrc, now);
          else stalls++;
        }
        previous = current;
      }
      let received = 0, lost = 0, totalSamples = 0, concealed = 0, measured = 0, worstPct = 0;
      for (const [ssrc, before] of first) {
        const last = previous.get(ssrc);
        received += last.packetsReceived - before.packetsReceived;
        lost += Math.max(0, last.packetsLost - before.packetsLost);
        const count = last.totalSamplesReceived - before.totalSamplesReceived;
        const gap = last.concealedSamples - before.concealedSamples;
        if (count > 0 && Number.isFinite(gap)) {
          totalSamples += count;
          concealed += gap;
          measured++;
          worstPct = Math.max(worstPct, 100 * gap / count);
        }
      }
      return { maxGap, maxCheck, stalls, checks, sources: first.size, received, lost, peakJitterMs,
        totalSamples, concealed, measured, worstPct };
    }, hold)));
    const sum = key => windows.reduce((total, w) => total + w[key], 0);
    const max = key => Math.round(Math.max(...windows.map(w => w[key])));
    console.log('RTP progress', JSON.stringify({
      receivers: windows.length, sources: sum('sources'), checks: sum('checks'), stalls: sum('stalls'),
      maxGapMs: max('maxGap'), maxCheckMs: max('maxCheck'), peakJitterMs: max('peakJitterMs'),
      received: sum('received'), lost: sum('lost'), streamsWithSampleStats: sum('measured'),
      concealedPct: sum('measured') ? Number((100 * sum('concealed') / sum('totalSamples')).toFixed(4)) : null,
      worstConcealedPct: sum('measured') ? Number(Math.max(...windows.map(w => w.worstPct)).toFixed(4)) : null,
    }));
    for (const window of windows) {
      assert.equal(window.sources, participants - 1);
      assert.ok(window.maxGap <= window.maxCheck + 1500, 'no extended stalls in received packets');
    }
    assert.deepEqual(await Promise.all(pages.map(p => p.evaluate(() => window.openedMics.length))), pages.map(() => 1));
    await Promise.all(pages.map(page => waitForStreams(page, participants - 1)));
    await checkCall(participants);
  }
  const levels = [];
  async function measureReceiver(index, seconds = 10) {
    const result = await desktop.evaluate(async ({ index, seconds }) => {
      const { useMediaStore } = await import('/src/stores/mediaStore.ts');
      const { useRoomStore } = await import('/src/stores/roomStore.ts');
      const media = useMediaStore.getState();
      const peer = [...media.remoteProducers.values()].find(p =>
        useRoomStore.getState().roomUsers.get(p.userId)?.nickname === '测试' + index);
      const consumer = media.consumers.get(peer.producerId);
      const audio = [...document.querySelectorAll('audio')].find(el => el.srcObject?.getTracks()[0] === consumer.track);
      const read = async () => [...(await consumer.getStats()).values()]
        .find(item => item.type === 'inbound-rtp' && item.kind === 'audio');
      const first = await read();
      let previous = first;
      const db = [];
      const playback = [];
      let largestStep = 0;
      let lastVolume;
      // Stop on decoded time, so a busy event loop does not change the
      // amount of speech being compared between senders.
      for (let i = 0; i < seconds * 15 && previous.totalSamplesDuration - first.totalSamplesDuration < seconds; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        const current = await read();
        const duration = current.totalSamplesDuration - previous.totalSamplesDuration;
        if (duration > 0) {
          const level = 10 * Math.log10(Math.max(1e-10, (current.totalAudioEnergy - previous.totalAudioEnergy) / duration));
          db.push(level);
          const volumeDb = 20 * Math.log10(audio.muted ? 0 : audio.volume);
          if (lastVolume != null) largestStep = Math.max(largestStep, Math.abs(volumeDb - lastVolume));
          lastVolume = volumeDb;
          playback.push(level + volumeDb);
        }
        previous = current;
      }
      db.sort((a, b) => a - b);
      playback.sort((a, b) => a - b);
      return {
        seconds: Number((previous.totalSamplesDuration - first.totalSamplesDuration).toFixed(2)),
        maxStepDb: Number(largestStep.toFixed(2)),
        received: previous.packetsReceived - first.packetsReceived,
        lost: previous.packetsLost - first.packetsLost, samples: db.length,
        p75: Number(db[Math.floor(db.length * 0.75)]?.toFixed(2)),
        adjustedP75: Number(playback[Math.floor(playback.length * 0.75)]?.toFixed(2)),
        audiblePct: Math.round(100 * db.filter(x => x > -55).length / db.length),
      };
    }, { index, seconds });
    assert.ok(result.seconds >= seconds - 0.01, 'decoded speech duration');
    assert.ok(result.maxStepDb <= 4.51, 'playback changes should stay bounded during speech');
    assert.ok(result.samples > 80 && result.received > 200 && result.p75 > -45 && result.audiblePct > 35 &&
      result.adjustedP75 > -50);
    return result;
  }
  async function observeSpeech(aec) {
    const actual = await phone.evaluate(async () =>
      (await import('/src/services/audioService.ts')).getMicTrack().getSettings().echoCancellation);
    assert.equal(actual, aec);
    levels.push({ aec, ...await measureReceiver(0) });
  }
  if (speech) {
    // Capture complete utterances so different start phases cannot favor
    // a louder or quieter part. Keep long or short local clips bounded.
    const clip = await pages[3].evaluate(() => window.testSpeechSeconds);
    const seconds = Math.min(45, Math.max(2, Math.ceil(10 / clip)) * clip);
    await delay(Math.min(15000, Math.max(7000, clip * 1000)));
    const samples = await Promise.all([-42, -30, -18].map(async (inputDb, i) => ({
      inputDb, ...await measureReceiver(i + 3, seconds),
    })));
    console.log('Same speech across three concurrent senders, decoded and volume-adjusted estimates');
    console.table(samples);
    for (const key of ['p75', 'adjustedP75']) {
      const values = samples.map(sample => sample[key]);
      assert.ok(Math.max(...values) - Math.min(...values) < 7, 'speech level variation after RTP');
    }
    // Use the two most divergent original presets and the nonlinear robot
    // effect, all concurrently over the same live producers and receivers.
    const presets = ['radio-girl', 'uncle', 'robot'];
    const senders = pages.slice(3, 6);
    const before = await Promise.all(senders.map(p => p.evaluate(async () =>
      (await import('/src/stores/mediaStore.ts')).useMediaStore.getState().producer.id)));
    await Promise.all(senders.map(async (page, i) => {
      await page.getByTitle('麦克风设置').click();
      if (i === 1) await page.getByLabel('降噪强度', { exact: true }).selectOption('gentle');
      await page.getByRole('switch', { name: '变声器' }).click();
      await page.getByLabel('变声预设').selectOption(presets[i]);
      await page.keyboard.press('Escape');
    }));
    await delay(4500);
    assert.equal(room.vcStates.size, 3);
    const changed = await Promise.all(presets.map(async (preset, i) => ({
      preset, inputDb: [-42, -30, -18][i], ...await measureReceiver(i + 3, seconds),
    })));
    console.log('Three simultaneous speech effects with RNNoise, automatic gain and Opus');
    console.table(changed);
    for (const key of ['p75', 'adjustedP75']) {
      const values = changed.map(sample => sample[key]);
      assert.ok(Math.max(...values) - Math.min(...values) < 7, 'effect level variation after RTP');
    }
    await Promise.all(senders.map(async (page, i) => {
      await page.getByTitle('麦克风设置').click();
      await page.getByRole('switch', { name: '变声器' }).click();
      if (i === 1) await page.getByLabel('降噪强度', { exact: true }).selectOption('strong');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(async () =>
        (await import('/src/stores/mediaStore.ts')).useMediaStore.getState().producer.id), before[i]);
    }));
  }
  if (speechFile) await observeSpeech(true);
  for (const width of [320, 390]) {
    await phone.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await phone.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await waitForValue(phone, () => {
      const bar = document.querySelector('.room-mobile-audio-bar');
      const actions = document.querySelector('[aria-label="发送表情"]');
      const quality = bar.querySelector('[title*="WebRTC"]');
      return document.documentElement.scrollWidth <= innerWidth &&
        actions.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top &&
        quality.getBoundingClientRect().top >= bar.getBoundingClientRect().top;
    });
    await phone.getByTitle('发送 🔥').click({ trial: true });
    const geometry = await phone.evaluate(() => ({
      x: window.scrollX,
      body: document.body.scrollLeft,
      controlsFit: [...document.querySelectorAll('.remote-volume-range')].filter(input => input.offsetWidth).every(input => {
        const card = input.closest('.glass-card').getBoundingClientRect();
        const container = input.parentElement.parentElement;
        return input.offsetWidth >= 40 && Array.from(container.querySelectorAll('button, span')).every(element => {
          const bounds = element.getBoundingClientRect();
          return bounds.left >= card.left && bounds.right <= card.right;
        });
      }),
    }));
    assert.deepEqual(geometry, { x: 0, body: 0, controlsFit: true });
    if (process.env.CALL_SCREENSHOTS) await phone.screenshot({ path: 'node_modules/.cache/mobile-' + width + '.png' });
    await phone.evaluate(() => window.scrollTo(0, 0));
  }
  await phone.getByTitle('麦克风设置').click();
  for (const name of ['回声消除', '降噪', '自动增益', '人声清晰']) {
    const toggle = phone.getByRole('switch', { name, exact: true });
    const initial = (await toggle.getAttribute('aria-checked')) === 'true';
    for (const expected of [!initial, initial]) {
      await toggle.click();
      await phone.locator('[role="switch"][aria-label="' + name + '"][aria-checked="' + expected + '"]').waitFor();
      assert.equal(await micId(), original);
      if (speechFile && name === '回声消除') await observeSpeech(expected);
    }
  }
  await phone.getByTitle('麦克风设置').click();
  if (speechFile) console.table(levels);
  assert.equal(await phone.evaluate(() => window.openedMics.filter(t => t.readyState === 'live').length), 1);
  await phone.getByTitle('扬声器设置').click();
  const balance = phone.getByRole('switch', { name: '自动均衡人声' });
  await balance.click();
  assert.equal(await balance.getAttribute('aria-checked'), 'false');
  assert.ok(Object.values(await volumes()).every(volume => volume === 1));
  // Two users can share a device ID but must have independent local controls.
  const quietId = await phone.evaluate(async () => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const { useRoomStore } = await import('/src/stores/roomStore.ts');
    const peers = [...useRoomStore.getState().roomUsers.values()].filter(peer => ['测试1', '测试2'].includes(peer.nickname));
    if (peers.length !== 2 || peers[0].deviceId !== peers[1].deviceId) throw new Error('Expected two members on the same device');
    const quiet = peers.find(peer => peer.nickname === '测试1');
    const state = useMediaStore.getState();
    state.setRemoteAudioGain(quiet.deviceId, quiet.userId, 0.4);
    return quiet.userId;
  });
  assert.equal((await volumes())['测试1'], 0.4);
  assert.equal((await volumes())['测试2'], 1);
  const toggleQuiet = () => phone.evaluate(async id => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    useMediaStore.getState().toggleMuteUser(id);
  }, quietId);
  await toggleQuiet();
  assert.equal((await volumes())['测试1'], 0);
  assert.equal((await volumes())['测试2'], 1);
  await toggleQuiet();
  await balance.click();
  await phone.getByTitle('扬声器设置').click();

  await desktop.getByTitle('全部静音', { exact: true }).click();
  await desktop.locator('input[aria-label$="的成员音量"]').first().evaluate(el => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '0.45');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.ok(await desktop.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.muted && !a.volume)));
  await desktop.getByTitle('取消全部静音').click();
  assert.ok(await desktop.evaluate(() => [...document.querySelectorAll('audio')].some(a => !a.muted && a.volume <= 0.45)));

  // Check the actual forwarding state as well as the mic button. Removing a
  // restriction must never transmit audio on behalf of the muted participant.
  assert.equal(await desktop.evaluate(async credentials => {
    const { submitAction } = await import('/src/services/actionService.ts');
    return (await submitAction('admin:auth', credentials, 'admin:auth-result')).success;
  }, test.credentials()), true);
  const target = await phone.evaluate(async () => {
    const { userId, deviceId } = (await import('/src/stores/userStore.ts')).useUserStore.getState();
    return { targetUserId: userId, targetDeviceId: deviceId };
  });
  const moderated = [...room.producers.values()].find(p => p.userId === target.targetUserId);
  assert.ok(moderated && !moderated.instance.paused, 'target mic must be active before moderation');
  assert.equal(await micId(), original, 'uninterrupted call before moderation');
  if (trace) dumpMic = await traceMicrophone(phone, test.io.sockets.sockets.get(moderated.socketId), moderated);
  const moderate = event => desktop.evaluate(async ([event, data]) => {
    (await import('/src/services/socketService.ts')).getSocket().emit(event, data);
  }, [event, target]);
  const verifyMute = async (restricted, muted) => {
    await waitForValue(phone, async ([restricted, muted]) => {
      const state = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
      return !state.micOpening && state.amIServerMuted === restricted && state.isMicMuted === muted &&
        state.producer?.track?.enabled === !muted;
    }, [restricted, muted], 2000);
    for (let i = 0; i < 40 && moderated.instance.paused !== muted; i++) await delay(50);
    assert.equal(moderated.instance.paused, muted, 'SFU pause state ' + JSON.stringify({
      restricted, muted, closed: moderated.instance.closed, forwardingPaused: moderated.instance.paused,
      serverMuted: moderated.muted, selfMuted: moderated.selfMuted,
    }));
    assert.equal(moderated.muted, restricted);
    assert.equal(moderated.selfMuted, muted);
  };
  // Exercise the same producer through repeated moderator and user actions.
  const recoveries = [];
  const reopen = async () => {
    await phone.getByTitle('取消静音', { exact: true }).first().click();
    const start = performance.now();
    await verifyMute(false, false);
    // Use the exact remote consumer. Packets from another speaker or cached
    // pre-mute counters must not count as recovery.
    await desktop.evaluate(async id => {
      const { useMediaStore } = await import('/src/stores/mediaStore.ts');
      const receiver = useMediaStore.getState().consumers.get(id);
      const read = async () => [...(await receiver.getStats()).values()]
        .find(item => item.type === 'inbound-rtp' && item.kind === 'audio')?.packetsReceived ?? 0;
      const before = await read();
      const end = performance.now() + 2000;
      while (performance.now() < end) {
        await new Promise(resolve => setTimeout(resolve, 40));
        if (await read() >= before + 4) return;
      }
      throw new Error('No new peer RTP after unmute');
    }, moderated.instance.id);
    recoveries.push(Math.ceil(performance.now() - start));
  };
  for (let round = 0; round < rounds; round++) {
    if (trace) console.log('mute round', round + 1);
    await moderate('admin:mute-target');
    await verifyMute(true, true);
    await moderate('admin:unmute-target');
    await verifyMute(false, true);
    await reopen();
    await moderate('admin:temp-mute');
    await verifyMute(false, true);
    await reopen();
  }
  console.log('RTP resumed', JSON.stringify({ count: recoveries.length, maxCheckMs: Math.max(...recoveries) }));
  await dumpMic?.();
  dumpMic = undefined;
  const groups = [];
  for (let i = 0; i < groupRounds; i++) {
    await verifyGroupToggle(true);
    groups.push(await verifyGroupToggle(false));
  }
  if (groups.length) console.log('Group RTP resumed', JSON.stringify({
    count: groupRounds * participants, streams: participants * (participants - 1), maxCheckMs: Math.max(...groups),
  }));
  const diagnostics = await desktop.evaluate(async () => {
    const { submitAction } = await import('/src/services/actionService.ts');
    return submitAction('admin:diagnostics-get', {}, 'admin:diagnostics');
  });
  assert.equal(diagnostics.protocols.udp + diagnostics.protocols.tcp, participants * 2);
  assert.equal(diagnostics.protocols.pending, 0);
  assert.ok(Number.isFinite(diagnostics.workerResponseMs));
  console.log('Verified SFU mute, manual restart and media diagnostics', diagnostics.protocols);

  // Inject a client failure signal only. Exercise real server ICE renewal,
  // SDP updates and fresh RTP counters without interrupting the microphone.
  const recvId = await phone.evaluate(async () => {
    const { consumerTransport } = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
    return consumerTransport.id;
  });
  const receiver = room.getTransport(recvId);
  const previousIce = receiver.iceParameters.usernameFragment;
  console.log('Injecting receiver failure for ICE recovery check');
  await phone.evaluate(async () => {
    const { consumerTransport } = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
    const restart = consumerTransport.restartIce.bind(consumerTransport);
    consumerTransport.restartIce = async params => {
      await restart(params);
      window.iceRenewed = params.iceParameters.usernameFragment;
    };
    consumerTransport.emit('connectionstatechange', 'failed');
  });
  await phone.waitForFunction(() => !!window.iceRenewed);
  assert.notEqual(receiver.iceParameters.usernameFragment, previousIce);
  assert.equal(await phone.evaluate(() => window.iceRenewed), receiver.iceParameters.usernameFragment);
  await waitForValue(phone, async ({ id, count }) => {
    const state = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
    const transport = state.consumerTransport;
    if (transport?.id !== id || transport.connectionState !== 'connected') return false;
    const counters = async () => [...(await transport.getStats()).values()]
      .filter(report => report.type === 'inbound-rtp' && report.kind === 'audio');
    const before = new Map((await counters()).map(report => [report.ssrc, report.packetsReceived]));
    await new Promise(resolve => setTimeout(resolve, 350));
    const after = await counters();
    return after.length === count && after.every(report => report.packetsReceived > before.get(report.ssrc));
  }, { id: recvId, count: participants - 1 });
  assert.equal(await micId(), original);
  console.log('Verified in-place ICE restart and fresh inbound RTP on every source');

  await phone.getByRole('button', { name: '断开语音', exact: true }).click();
  await checkCall(participants - 1);
  assert.ok(await phone.evaluate(() => !document.querySelector('audio') && window.openedMics.every(t => t.readyState === 'ended')));
  await phone.getByRole('button', { name: '加入语音', exact: true }).click();
  await Promise.all(pages.map(page => waitForStreams(page, participants - 1)));
  await checkCall(participants);

  // Simulate a network interruption without accessing any external service.
  const id = await micId();
  const previousSocket = await phone.evaluate(async () => {
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    const id = socket.id;
    socket.io.engine.close();
    return id;
  });
  await waitForValue(phone, async ([oldSocket, oldTrack]) => {
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    const state = useMediaStore.getState();
    return socket.connected && socket.id !== oldSocket && state.isVoiceConnected &&
      !!state.producer && state.producer.track.id !== oldTrack;
  }, [previousSocket, id]);
  console.log('Reconnected with a new Socket.IO ID and producer track');
  await Promise.all(pages.map(page => waitForStreams(page, participants - 1)));
  await checkCall(participants);

  // Cancel while offline. A restored server seat must not reactivate capture.
  await phone.evaluate(async () => {
    const socket = (await import('/src/services/socketService.ts')).getSocket();
    socket.io.reconnectionDelay(2400);
    socket.io.reconnectionDelayMax(2400);
    socket.io.engine.close();
  });
  await phone.getByRole('button', { name: '取消语音重连', exact: true }).click();
  const opened = await phone.evaluate(() => window.openedMics.length);
  await waitForValue(phone, async () => (await import('/src/services/socketService.ts')).getSocket().connected);
  await checkCall(participants - 1);
  await waitForValue(phone, async count => {
    const { useRoomStore } = await import('/src/stores/roomStore.ts');
    const { useMediaStore } = await import('/src/stores/mediaStore.ts');
    return !useMediaStore.getState().voiceReconnectPending && useRoomStore.getState().roomUsers.size === count;
  }, participants - 1);
  await phone.getByRole('button', { name: '加入语音', exact: true }).waitFor();
  assert.ok(await phone.evaluate(count => window.openedMics.length === count &&
    window.openedMics.every(t => t.readyState === 'ended'), opened));
  console.log('Offline cancellation preserved room membership without re-opening the mic');
  await Promise.all(pages.slice(1).map(page => page.getByRole('button', { name: '断开语音', exact: true }).click()));
  await checkCall(0);
  await Promise.all(pages.map(page => waitForValue(page, async () => {
    const { useRoomStore } = await import('/src/stores/roomStore.ts');
    return !useRoomStore.getState().roomUsers.size && !document.querySelector('audio')
      && window.openedMics.every(track => track.readyState === 'ended');
  })));
  assert.deepEqual(errors, []);
  console.log('PASS: concurrent joins, RTP, switches, volume, mute, rejoin, network recovery and cleanup');
} catch (error) {
  console.error(error.message.slice(0, 460));
  await dumpMic?.().catch(() => {});
  for (const page of pages.slice(0, 1)) {
    console.error((await page.locator('body').innerText()).slice(-390));
    console.error(await page.evaluate(async () => {
      const socket = (await import('/src/services/socketService.ts')).getSocket();
      const media = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState();
      return { socketId: socket?.id, connected: socket?.connected, active: socket?.active,
        voice: media.isVoiceConnected, reconnect: media.voiceReconnectPending,
        tracks: window.openedMics.map(t => t.readyState) };
    }));
    await page.screenshot({ path: 'node_modules/.cache/call-error.png' });
  }
  throw error;
} finally {
  stopMonitor?.();
  await Promise.all(pages.map(page => page.evaluate(async () => {
    (await import('/src/services/socketService.ts')).disconnectSocket();
  }).catch(() => {})));
  await fixture?.close();
  await test.close();
}
