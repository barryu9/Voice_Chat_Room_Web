import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVoice, defaultVoice, readVoices } from '../frontend/src/utils/customVoice.ts';

test('personal voices tolerate broken storage and clamp all DSP inputs', () => {
  assert.deepEqual(readVoices('{'), []);
  assert.deepEqual(cleanVoice(null), defaultVoice);
  assert.deepEqual(cleanVoice({ pitch: 20, formant: -50, bass: {}, brightness: 5.1, reverb: Infinity }),
    { pitch: 10, formant: -30, bass: -2, brightness: 5, reverb: 5 });
  const presets = Array.from({ length: 12 }, (_, i) => ({ name: '效果' + i, settings: defaultVoice }));
  const list = readVoices(JSON.stringify([null, presets[0], ...presets]));
  assert.equal(list.length, 8);
  assert.equal(list[1].name, '效果1');
});
