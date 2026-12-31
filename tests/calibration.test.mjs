import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureMic } from '../frontend/src/utils/micCalibration.ts';

function sample(background, speech, autoGain = false) {
  const rate = 16000;
  const audio = Float32Array.from({ length: rate * 5 }, (_, i) =>
    (i < rate ? background : speech) * Math.sin(i * 0.1));
  return measureMic(audio, rate, autoGain);
}

test('mic calibration ignores silence, stationary noise, short clips and a stray click', () => {
  assert.equal(sample(0, 0), null);
  assert.equal(sample(0.1, 0.1), null);
  assert.equal(measureMic(new Float32Array(100), 48000, true), null);
  const click = new Float32Array(48000);
  click[20000] = 1;
  assert.equal(measureMic(click, 16000, true), null);
});

test('mic calibration bounds gain, avoids double AGC, detects noise and clipping', () => {
  assert.deepEqual(sample(0, 0.01).advice, { gain: 2.5, threshold: -60, noise: 'off' });
  assert.equal(sample(0.003, 0.04, true).advice.gain, 1);
  assert.equal(sample(0.003, 0.04).advice.noise, 'gentle');
  assert.equal(sample(0.02, 0.08).advice.noise, 'strong');
  assert.equal(sample(0.1, 1).clipping, true);
  assert.ok(sample(0.1, 1).advice.gain < 1);
  assert.equal(sample(0.1, 1).advice.threshold, -30);
});
