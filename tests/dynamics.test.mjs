import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDynamicsState, rmsDb, updateDynamics } from '../frontend/src/services/voiceDynamics.ts';
import { createPlaybackState, playbackVolume, updatePlaybackBalance } from '../frontend/src/services/playbackBalance.ts';
import { lossPercent, voiceQuality } from '../frontend/src/services/voiceQuality.ts';
import { boundedNumber } from '../frontend/src/utils/audioPreferences.ts';

const defaults = { autoGain: true, echoCancellation: true, threshold: -45, manualGain: 1, muted: false };
function feed(state, db, frames, settings = defaults) {
  let gain;
  for (let i = 0; i < frames; i++) gain = updateDynamics(state, db, 0.01, settings);
  return gain;
}

test('float RMS meter resolves signals below the old 8-bit meter resolution', () => {
  assert.ok(Math.abs(rmsDb(new Float32Array(1024).fill(0.001)) + 60) < 0.001);
  assert.equal(rmsDb(new Float32Array(1024)), -100);
});

test('30 dB of microphone variation converges to the same active RMS target', () => {
  for (const db of [-42, -34, -26, -18, -12]) {
    const level = db + 20 * Math.log10(feed(createDynamicsState(), db, 400));
    assert.ok(Math.abs(level + 24) < 0.5, 'level ' + level);
  }
});

test('soft speech starts below the gate, silence does not increase gain, steady noise closes the gate', () => {
  const state = createDynamicsState();
  feed(state, -100, 150);
  assert.equal(state.gainDb, 0);
  for (let i = 0; i < 8; i++) {
    feed(state, -47, 30);
    feed(state, -70, 10);
  }
  assert.ok(state.gainDb > 12);
  const before = state.gainDb;
  const noiseGain = feed(state, -64, 350);
  assert.equal(state.gainDb, before);
  assert.ok(noiseGain < 0.4, 'steady noise should not be boosted');
});

test('short AEC dips do not close the gate, and a new utterance opens promptly', () => {
  const state = createDynamicsState();
  feed(state, -25, 200);
  feed(state, -80, 90);
  assert.equal(state.gate, 1);
  feed(state, -80, 220);
  assert.ok(state.gate < 0.36);
  feed(state, -25, 2);
  assert.ok(state.gate > 0.99);
});

test('a loud onset after sustained soft speech immediately retracts makeup gain', () => {
  const state = createDynamicsState();
  feed(state, -42, 400);
  const first = feed(state, -10, 1);
  assert.ok(-10 + 20 * Math.log10(first) <= -13.9);
  assert.ok(state.gainDb > -16);
  assert.equal(feed(state, -10, 100, { ...defaults, autoGain: false }), 1);
  assert.equal(feed(state, -10, 1, { ...defaults, muted: true }), 0);
  assert.equal(feed(state, -10, 1, { ...defaults, manualGain: 0 }), 0);
});

test('receive level uses deltas, keeps speakers independent and ignores pauses and stale counters', () => {
  const loud = createPlaybackState();
  const quiet = createPlaybackState();
  for (let i = 0; i < 12; i++) {
    const duration = i * 0.4;
    for (const [state, db] of [[loud, -11], [quiet, -34]]) {
      updatePlaybackBalance(state, {
        totalAudioEnergy: duration * 10 ** (db / 10), totalSamplesDuration: duration,
      });
    }
  }
  assert.ok(Math.abs(loud.attenuationDb + 12) < 0.1);
  assert.equal(quiet.attenuationDb, 0);
  const prior = loud.attenuationDb;
  for (const report of [{}, { audioLevel: 0 },
    { audioLevel: 1, totalSamplesDuration: loud.duration, totalAudioEnergy: loud.energy },
    { audioLevel: 1, totalSamplesDuration: 0, totalAudioEnergy: 0 },
    { audioLevel: 1, totalSamplesDuration: 3, totalAudioEnergy: NaN },
    { totalSamplesDuration: 30, totalAudioEnergy: 3 }]) updatePlaybackBalance(loud, report);
  assert.equal(loud.attenuationDb, prior);
  assert.ok(playbackVolume(0.5, 0.4, prior) < 0.06);
  assert.equal(playbackVolume(0.5, 0.4, 0), 0.2);
  assert.equal(playbackVolume(1, 0, prior), 0);
});

test('persisted volume, gain and threshold values cannot propagate NaN or infinity', () => {
  for (const bad of [null, undefined, 'NaN', Infinity, '  ', false, [], {}]) assert.equal(boundedNumber(bad, 1, 0, 4), 1);
  assert.equal(boundedNumber('0', 1, 0, 4), 0);
  assert.equal(boundedNumber('-300', -45, -60, -30), -60);
  assert.equal(boundedNumber(999, 1, 0, 1), 1);
});

test('quality follows the latest interval and never raises a channel bitrate ceiling', () => {
  const prev = { packetsSent: 10000, packetsReceived: 9999, packetsLost: 1 };
  assert.equal(lossPercent({ packetsSent: 10100, packetsReceived: 10089, packetsLost: 11 }, prev), 10);
  assert.equal(lossPercent({ packetsSent: 10100, packetsLost: 11 }, prev), 10);
  assert.equal(lossPercent({ packetsSent: 10100, fractionLost: 0.05 }, prev), 5);
  assert.equal(lossPercent({ packetsSent: 100, packetsLost: 10 }, prev), 0);
  assert.equal(lossPercent({ ...prev, packetsLost: -1 }, prev), 0);
  assert.deepEqual(voiceQuality(48, 0, 50), { quality: '良好', target: 48000 });
  assert.deepEqual(voiceQuality(24, 5, 20), { quality: '一般', target: 24000 });
  assert.deepEqual(voiceQuality(48, 0, 480), { quality: '较差', target: 24000 });
  assert.deepEqual(voiceQuality(96, 0, 12), { quality: '良好', target: 96000 });
});

test('a single stressed syllable cannot duck a whole sentence but sustained loud speech is controlled', () => {
  const state = createPlaybackState();
  const update = db => updatePlaybackBalance(state, { audioLevel: 10 ** (db / 20) });
  for (let i = 0; i < 4; i++) update(-25);
  update(-7);
  assert.ok(state.attenuationDb >= -1.5);
  for (let i = 0; i < 5; i++) update(-25);
  assert.ok(state.attenuationDb > -0.8);
  for (let i = 0; i < 8; i++) update(-9);
  assert.ok(state.attenuationDb < -13 && state.attenuationDb > -14);
  const held = state.attenuationDb;
  for (let i = 0; i < 10; i++) update(-75);
  assert.equal(state.attenuationDb, held);
  update(-29);
  assert.ok(state.attenuationDb - held <= 1.21);
});
