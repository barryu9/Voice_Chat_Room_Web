import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, createStatsReader } from '../frontend/src/services/callStats.ts';

test('interval media metrics distinguish absent, reset and idle counters from real loss', () => {
  const old = { timestamp: 500, bytesReceived: 8000, packetsReceived: 50, packetsLost: 9, totalSamplesReceived: 100, concealedSamples: 10 };
  const now = { timestamp: 2500, bytesReceived: 16000, packetsReceived: 149, packetsLost: 10, totalSamplesReceived: 200, concealedSamples: 14, jitter: 0.02 };
  assert.deepEqual(snapshot(now, old), { kbps: 32, loss: 1, jitter: 20, concealment: 4 });
  assert.equal(snapshot(old, now).kbps, undefined);
  assert.equal(snapshot(now, now).loss, undefined);
  assert.equal(snapshot(now).loss, undefined);
  assert.equal(snapshot({timestamp: 2000, bytesSent: 8000}, {timestamp: 0, bytesSent: 0}).kbps, 32);
});

test('stats map only live audio to the matching participant', () => {
  const rows = [{ id: 'one', type: 'inbound-rtp', kind: 'audio', ssrc: 1 },
    { type: 'inbound-rtp', kind: 'video', ssrc: 2 }, { type: 'inbound-rtp', kind: 'audio', ssrc: 3, trackIdentifier: 'old' }];
  const result = createStatsReader()(undefined, rows, new Map([[1, { userId: 'A', ssrc: 1 }], [2, { userId: 'B' }], ['old', { userId: 'C', ssrc: 44 }]]));
  assert.deepEqual([...result.receive.keys()], ['A']);
});

test('uplink jitter uses only the associated remote report, in ms, and clears when missing', () => {
  const read = createStatsReader();
  const up = new Map([
    ['send', { type: 'outbound-rtp', kind: 'audio', id: 'send', remoteId: 'rx' }],
    ['rx', { type: 'remote-inbound-rtp', jitter: 0.019 }],
    ['other', { type: 'remote-inbound-rtp', jitter: 0.15 }],
  ]);
  const jitter = () => read(up, undefined, new Map()).uplinkJitter;
  assert.equal(jitter(), 19);
  up.get('rx').jitter = 0;
  assert.equal(jitter(), 0);
  up.delete('rx');
  assert.equal(jitter(), undefined);
});
