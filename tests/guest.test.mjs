import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { memberCodes, memberLabel } from '../frontend/src/utils/memberNames.ts';
import { getSavedNickname, saveNickname } from '../frontend/src/utils/cookies.ts';
import { preferences } from '../frontend/src/utils/preferences.ts';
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

test('quota errors preserve the latest microphone choice on this page', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  const disk = new Map([['vc_muted', 'false']]);
  let blocked = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => disk.get(key) ?? null,
      setItem(key, value) {
        if (blocked) throw new Error('Quota exceeded');
        disk.set(key, value);
      },
      removeItem: key => disk.delete(key),
    },
  });
  preferences.setItem('vc_muted', 'true');
  assert.equal(preferences.getItem('vc_muted'), 'true');
  assert.equal(disk.get('vc_muted'), 'false');
  blocked = false;
  preferences.setItem('vc_muted', 'false');
  assert.equal(preferences.getItem('vc_muted'), 'false');
  preferences.removeItem('vc_muted');
  assert.equal(preferences.getItem('vc_muted'), null);
});

test('both deployment modes ship the browser policy tested on the production bundle', () => {
  const read = path => readFileSync(new URL('../docker/' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.match(read('frontend.Dockerfile'), /COPY docker\/nginx\/security-headers\.inc \/etc\/nginx\/security-headers\.inc/);
  for (const file of ['nginx/default.conf', 'nginx/default.conf.template', 'nginx/frontend-only.conf']) {
    assert.match(read(file), /include \/etc\/nginx\/security-headers\.inc;/);
  }
  const base = read('nginx/default.conf.template');
  const config = read('nginx/default.conf');
  assert.match(config, /proxy_set_header Host \$http_host;/);
  assert.equal(base.replaceAll('BACKEND_PORT_PLACEHOLDER', config.match(/host\.docker\.internal:(\d+)/)[1]), config);
});

test('an incomplete nickname write never extends automatic entry for an older visitor', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  let failAt = 'vc_nickname';
  const disk = new Map([['vc_nickname', '旧昵称'], ['vc_nickname_expires', '1']]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => disk.get(key) ?? null,
      setItem(key, value) {
        if (key === failAt) throw new Error('Quota exceeded');
        disk.set(key, value);
      },
      removeItem: key => disk.delete(key),
    },
  });
  assert.equal(saveNickname('新昵称'), false);
  assert.equal(getSavedNickname(), null);
  assert.equal(disk.size, 0);
  failAt = 'vc_nickname_expires';
  assert.equal(saveNickname('第二次尝试'), false);
  assert.equal(disk.size, 0);
  failAt = '';
  assert.equal(saveNickname('成功写入'), true);
  assert.equal(getSavedNickname(), '成功写入');
});

test('roster and voice controls can distinguish shared names even with colliding short IDs', () => {
  const users = ['a0001', 'a0002', 'b0011'].map(userId => ({ userId, nickname: '同名' }));
  const codes = memberCodes([...users, ...users, { userId: 'b0012', nickname: '其他' }]);
  assert.equal(codes.size, 3);
  assert.equal(new Set(users.map(user => memberLabel(user, codes.get(user.userId)))).size, 3);
  assert.equal(memberLabel(users[0], codes.get(users[0].userId)), '同名 #a0001');
});
