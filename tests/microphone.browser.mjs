import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { backend, startTestServer } from './server.mjs';

const test = await startTestServer();
const room = backend('./src/mediasoup/roomManager').getRoom('lobby');
let fixture;
const errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const clickMic = page => page.locator('.room-mobile-audio-bar [data-mic-toggle]').click();
const waitFor = async (condition, message, timeout = 5000) => {
  const start = performance.now();
  do {
    if (await condition()) return;
    await sleep(35);
  } while (performance.now() - start < timeout);
  throw new Error(message);
};

async function participant(name) {
  const page = await fixture.browser.newPage({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(headset => {
    if (headset) localStorage.setItem('vc_headset_compatibility', 'true');
    localStorage.setItem('vc_random_device_id', 'true');
    localStorage.setItem('vc_denoise_enabled', 'false');
  }, process.argv.includes('--headset'));
  await page.goto(fixture.origin + '/?channel=lobby');
  await page.getByPlaceholder('输入你的昵称...').fill(name);
  await button(page, '进入聊天室').click();
  await button(page, '加入语音').click();
  await button(page, '断开语音').waitFor();
  await page.evaluate(async () => {
    window.media = (await import('/src/stores/mediaStore.ts')).useMediaStore.getState;
    window.rooms = (await import('/src/stores/roomStore.ts')).useRoomStore.getState;
    window.signal = (await import('/src/services/socketService.ts')).getSocket();
  });
  return page;
}

// Delay the operation itself, not just delivery of its acknowledgement.
function holdResume(instance) {
  const gate = Promise.withResolvers();
  const resume = instance.resume.bind(instance);
  let entered = false;
  let finished = false;
  instance.resume = async () => {
    instance.resume = resume;
    entered = true;
    await gate.promise;
    await resume();
    finished = true;
  };
  return {
    entered: () => waitFor(() => entered, 'worker never received resume'),
    finished: () => waitFor(() => finished, 'worker never completed resume'),
    release: gate.resolve,
  };
}

try {
  fixture = await openBrowser(test.origin);
  const speaker = await participant('说话者');
  const listener = await participant('听众');
  assert.equal(await speaker.evaluate(async () =>
    (await import('/src/services/audioService.ts')).usingDirectCapture()), process.argv.includes('--headset'));
  const producerId = await speaker.evaluate(() => window.media().producer.id);
  const info = room.getProducer(producerId);
  const socket = test.io.sockets.sockets.get(info.socketId);
  const packets = () => listener.evaluate(async id => {
    const consumer = window.media().consumers.get(id);
    if (!consumer) return 0;
    const report = [...(await consumer.getStats()).values()].find(s => s.type === 'inbound-rtp' && s.kind === 'audio');
    return report?.packetsReceived ?? 0;
  }, producerId);
  const freshAudio = async () => {
    const before = await packets();
    await waitFor(async () => (await packets()) >= before + 4, 'listener received no new RTP');
  };
  const state = async () => ({
    ...await speaker.evaluate(() => {
      const s = window.media();
      return { track: s.producer.track.enabled, uiMuted: s.isMicMuted, pending: !!s.micOpening, restricted: s.amIServerMuted };
    }),
    paused: info.instance.paused, advertisedMuted: info.selfMuted,
    peerMuted: await listener.evaluate(id => window.rooms().roomUsers.get(id)?.micMuted, info.userId),
  });
  const synced = async muted => waitFor(async () => {
    const s = await state();
    return s.track === !muted && s.uiMuted === muted && !s.pending && s.paused === muted &&
      s.advertisedMuted === muted && s.peerMuted === muted;
  }, 'microphone and forwarded state disagree, expected muted=' + muted);

  await freshAudio();
  await listener.evaluate(async credentials => {
    const { submitAction } = await import('/src/services/actionService.ts');
    const result = await submitAction('admin:auth', credentials, 'admin:auth-result');
    if (!result.success) throw new Error('moderator login failed');
  }, test.credentials());
  const moderate = event => listener.evaluate(([event, id]) => window.signal.emit(event, { targetUserId: id }) && true, [event, info.userId]);
  await moderate('admin:mute-target');
  await speaker.waitForFunction(() => window.media().amIServerMuted);
  await synced(true);
  await moderate('admin:unmute-target');
  await speaker.waitForFunction(() => !window.media().amIServerMuted);
  await synced(true);
  const commands = [];
  let dropAcks = 0;
  let holdAck = false;
  let sendHeldAck;
  socket.use((args, next) => {
    const [event, data, ack] = args;
    if (event === 'user:mute-self') {
      commands.push(data);
      if (!data.muted && dropAcks) {
        dropAcks--;
        args[2] = () => {};
      } else if (!data.muted && holdAck) {
        args[2] = response => { sendHeldAck = () => ack(response); };
      }
    }
    next();
  });

  const paused = { track: false, uiMuted: true, pending: false, restricted: false,
    paused: true, advertisedMuted: true, peerMuted: true };
  const lag = holdResume(info.instance);
  await clickMic(speaker);
  await lag.entered();
  await sleep(300);
  const start = await packets();
  await sleep(1850);
  assert.deepEqual(await state(), { ...paused, pending: true });
  assert.equal(await packets(), start, 'unexpected RTP before the SFU applied resume');
  assert.equal(commands.length, 2, 'timeout should retry the same command once');
  assert.deepEqual(commands[0], commands[1]);
  lag.release();
  await synced(false);
  await freshAudio();
  await clickMic(speaker);
  await synced(true);
  console.log('PASS: 2.15s delayed worker, no early open, idempotent retry, fresh peer RTP');

  const realResume = info.instance.resume.bind(info.instance);
  let calls = 0;
  info.instance.resume = async () => {
    if (++calls === 1) throw new Error('test transient worker error');
    return realResume();
  };
  await clickMic(speaker);
  await synced(false);
  await freshAudio();
  assert.equal(calls, 2);
  await clickMic(speaker);
  await synced(true);

  dropAcks = 1;
  calls = 0;
  info.instance.resume = () => {
    calls++;
    return realResume();
  };
  await clickMic(speaker);
  await waitFor(() => dropAcks === 0 && !info.instance.paused, 'ACK was not withheld');
  assert.equal((await state()).track, false);
  await synced(false);
  await freshAudio();
  assert.equal(calls, 1, 'retry must not resume twice');
  await clickMic(speaker);
  await synced(true);

  info.instance.resume = realResume;
  dropAcks = 2;
  await clickMic(speaker);
  await waitFor(() => dropAcks === 0, 'missing ACK retry');
  await synced(true);
  assert.equal(commands.at(-1).muted, true, 'after two lost ACKs, compensate with pause');
  console.log('PASS: transient failure, one lost ACK, two lost ACKs with compensating pause');

  // Capture announcements to prove no revoked resume was broadcast, even briefly.
  await listener.evaluate(id => {
    window.openEvents = 0;
    window.signal.on('self:muted', data => {
      if (data.userId === id && !data.muted) window.openEvents++;
    });
  }, info.userId);
  const reversal = holdResume(info.instance);
  await clickMic(speaker);
  await reversal.entered();
  await clickMic(speaker);
  await waitFor(() => commands.at(-1).muted, 'cancellation was not delivered');
  assert.deepEqual(await state(), paused);
  reversal.release();
  await reversal.finished();
  await synced(true);

  const forced = holdResume(info.instance);
  await clickMic(speaker);
  await forced.entered();
  const revoked = commands.at(-1);
  await moderate('admin:mute-target');
  await speaker.waitForFunction(() => window.media().amIServerMuted && !window.media().micOpening);
  await moderate('admin:unmute-target');
  await speaker.waitForFunction(() => !window.media().amIServerMuted);
  forced.release();
  await forced.finished();
  await synced(true);
  const send = payload => speaker.evaluate(data =>
    window.signal.timeout(1500).emitWithAck('user:mute-self', data), payload);
  const duplicate = await send(revoked);
  assert.ok(duplicate.error || duplicate.muted, 'late duplicate cannot open after forced mute');
  await synced(true);

  await speaker.getByTitle('麦克风设置').click();
  await speaker.getByRole('switch', { name: '按住说话', exact: true }).click();
  await speaker.keyboard.press('Escape');
  const talk = holdResume(info.instance);
  await speaker.keyboard.down('v');
  await talk.entered();
  await speaker.keyboard.up('v');
  await waitFor(() => commands.at(-1).muted, 'PTT release was not delivered');
  talk.release();
  await talk.finished();
  await synced(true);
  assert.equal(await speaker.evaluate(() => localStorage.getItem('vc_muted')), 'true');
  assert.equal(await listener.evaluate(() => window.openEvents), 0);
  await speaker.getByTitle('麦克风设置').click();
  await speaker.getByRole('switch', { name: '按住说话', exact: true }).click();
  await speaker.keyboard.press('Escape');
  console.log('PASS: button reversal, moderator override and PTT release cancel in-flight resume');

  info.instance.resume = async () => { throw new Error('test persistent resume failure'); };
  const commandCount = commands.length;
  await clickMic(speaker);
  await waitFor(() => commands.length >= commandCount + 2 && commands.at(-1).muted, 'no corrective mute');
  await synced(true);
  info.instance.resume = realResume;
  holdAck = true;
  await clickMic(speaker);
  await waitFor(() => !!sendHeldAck, 'no late ACK captured');
  assert.equal((await state()).track, false);
  const oldRequest = commands.at(-1);
  await button(speaker, '断开语音').click();
  await button(speaker, '加入语音').click();
  await button(speaker, '断开语音').waitFor();
  holdAck = false;
  sendHeldAck();
  const nextId = await speaker.evaluate(() => window.media().producer.id);
  assert.notEqual(nextId, producerId);
  assert.ok((await send(oldRequest)).error, 'replaced producer must be rejected');
  assert.ok(room.getProducer(nextId).instance.paused);
  assert.equal(await speaker.evaluate(() => window.media().producer.track.enabled), false);
  await clickMic(speaker);
  await speaker.waitForFunction(() => window.media().producer.track.enabled);
  assert.ok(!room.getProducer(nextId).instance.paused);
  console.log('PASS: failed resume stays muted, stale ACK and old request cannot affect rejoined voice');
  // A genuinely unresponsive producer must not leave controls stuck or
  // destroy other members' transports. Keep the channel socket alive.
  await clickMic(speaker);
  const nextInfo = room.getProducer(nextId);
  await waitFor(() => nextInfo.instance.paused, 'new producer did not pause');
  const stuck = holdResume(nextInfo.instance);
  await clickMic(speaker);
  await stuck.entered();
  await speaker.waitForFunction(() => !window.media().micOpening && window.media().isMicMuted);
  assert.equal(await speaker.evaluate(() => window.media().producer.track.enabled), false);
  await waitFor(() => !room.getProducer(nextId), 'worker watchdog did not close stalled producer', 5000);
  stuck.release();
  await speaker.waitForFunction(() => !window.media().producer && !window.media().isVoiceConnected);
  assert.equal(await speaker.evaluate(() => window.signal.connected), true);
  assert.equal(room.producers.size, 1);
  assert.equal(room.transports.size, 2);
  assert.equal(room.consumers.size, 0);
  assert.equal(room.users.size, 2);
  await button(speaker, '加入语音').click();
  await button(speaker, '断开语音').waitFor();
  assert.equal(await speaker.evaluate(() => window.media().producer.track.enabled), false);
  console.log('PASS: stuck worker closes only the affected voice session, rejoin stays muted');
  await button(speaker, '断开语音').click();
  let dropped = false;
  socket.use(([event], next) => {
    if (event !== 'rtp:getCapabilities') return next();
    dropped = true;
    socket.conn.close();
  });
  await button(speaker, '加入语音').click();
  await waitFor(() => dropped, 'no room capabilities request to interrupt');
  await speaker.waitForFunction(id => window.signal.id && window.signal.id !== id, socket.id);
  await speaker.waitForFunction(() => window.media().isVoiceConnected && window.media().producer, undefined, { timeout: 7000 });
  assert.equal(await speaker.evaluate(() => window.media().producer.track.enabled), false);
  assert.equal(room.producers.size, 2);
  await waitFor(() => room.consumers.size === 2, 'both directions must recover after preflight disconnect');
  console.log('PASS: socket interruption during join resumes only after channel membership is restored');
  assert.deepEqual(errors, []);
} finally {
  for (const client of test.io.sockets.sockets.values()) client.disconnect(true);
  await fixture?.close();
  await test.close();
}
