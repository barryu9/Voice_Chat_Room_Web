import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backend } from './server.mjs';

const { createAttemptWindow } = backend('./src/services/attemptWindow');
const { parseOrigins, allowHandshake, validateProduction, clientAddress } = backend('./src/config/requestPolicy');

test('production origins are explicit and same-origin polling can omit Origin', () => {
  const origins = parseOrigins('https://room.example/, https://alt.example:8443', true);
  assert.deepEqual(origins, ['https://room.example', 'https://alt.example:8443']);
  for (const invalid of ['*', '', 'null', 'http://room.example', 'https://room.example/path', 'https://*.example']) {
    assert.throws(() => parseOrigins(invalid, true));
  }
  assert.equal(allowHandshake({ origin: origins[1], upgrade: 'websocket' }, origins, true), true);
  assert.equal(allowHandshake({ origin: 'https://unlisted.example' }, origins, true), false);
  assert.equal(allowHandshake({ origin: 'null' }, origins, true), false);
  assert.equal(allowHandshake({ host: 'room.example', 'sec-fetch-site': 'same-origin' }, origins, true), true);
  assert.equal(allowHandshake({ host: 'room.example', upgrade: 'websocket' }, origins, true), false);
  assert.equal(allowHandshake({ host: 'room.example', 'sec-fetch-site': 'cross-site' }, origins, true), false);
  assert.equal(allowHandshake({}, '*', false), true);
  assert.throws(() => validateProduction('admin123', ''));
  assert.throws(() => validateProduction('a long test value', 'invalid'));
  assert.doesNotThrow(() => validateProduction('a long test value', '127.0.0.1'));
});

test('client addresses honor X-Real-IP only from the configured immediate proxy', () => {
  const socket = { handshake: { address: '::ffff:127.0.0.1', headers: { 'x-real-ip': '192.0.2.1' } } };
  assert.equal(clientAddress(socket, ''), '127.0.0.1');
  assert.equal(clientAddress(socket, '127.0.0.1'), '192.0.2.1');
  socket.handshake.headers['x-real-ip'] = 'not an address';
  assert.equal(clientAddress(socket, '127.0.0.1'), '127.0.0.1');
});

test('attempt counters limit failures across sessions, expire, clear and bound memory', () => {
  const window = createAttemptWindow(2, 5000, 2);
  assert.equal(window.record('one', 0), 0);
  assert.equal(window.record('one', 1), 5);
  assert.equal(window.remaining('one', 4000), 1);
  assert.equal(window.record('two', 4000), 0);
  assert.equal(window.remaining('extra', 4000), 1);
  assert.equal(window.remaining('extra', 5000), 0);
  assert.equal(window.record('two', 5000), 4);
  window.clear('two');
  assert.equal(window.remaining('two', 5001), 0);
});
