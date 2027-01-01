import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backend } from './server.mjs';

const { applyMicrophone } = backend('./src/services/microphoneService');

function setup(paused = true) {
  const announcements = [];
  const operations = [];
  const instance = {
    id: 'audio', paused, closed: false,
    async resume() { operations.push('resume'); this.paused = false; },
    async pause() { operations.push('pause'); this.paused = true; },
  };
  const info = { instance, socketId: 'speaker', userId: 'member', selfMuted: paused, muted: false };
  let current = info;
  const room = {
    roomId: 'mic-unit-test',
    getProducer: id => id === instance.id ? current : undefined,
    closeVoice(sid, reason) {
      assert.equal(sid, info.socketId);
      assert.equal(reason, 'mic-error');
      instance.closed = true;
      current = null;
      return false;
    },
    broadcast: (_, event, data) => {
      assert.equal(event, 'self:muted');
      announcements.push(data.muted);
    },
  };
  const apply = (muted, sequence) => applyMicrophone(room, info, muted, { sequence });
  return { room, instance, info, apply, operations, announcements, replace() { current = { ...info }; } };
}

test('a reader loses their grant both before and during a resume without affecting the next turn', async () => {
  const { room, info, instance, announcements } = setup();
  let grant = 'line';
  room.table = { audio: {
    permits: (id,key) => id === info.userId && grant === key,
    publish: room.broadcast,
  } };
  const unmute = (sequence,key) => applyMicrophone(room,info,false,{sequence,grant:key});
  assert.equal((await unmute(1,'earlier')).expiredGrant,true);
  assert.equal(instance.paused,true);
  const resume = instance.resume;
  instance.resume = async () => {
    await resume.call(instance);
    grant = 'explore';
  };
  const revoked = await unmute(2,'line');
  assert.ok(revoked.muted && revoked.expiredGrant);
  assert.equal(instance.paused,true);
  assert.deepEqual(announcements,[]);
  assert.equal((await unmute(3,'explore')).muted,false);
  assert.deepEqual(announcements,[false]);
});

test('a burst of conflicting mic commands is serialized and only the final intent is announced', async () => {
  const { instance, info, apply, operations, announcements } = setup();
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const original = instance.resume.bind(instance);
  instance.resume = async () => {
    started.resolve();
    await gate.promise;
    await original();
  };
  const open = apply(false, 1);
  await started.promise;
  const requests = [open, apply(false, 1)];
  for (let sequence = 2; sequence <= 200; sequence++) requests.push(apply(sequence % 2 === 0, sequence));
  assert.equal(info.selfMuted, true);
  assert.deepEqual(operations, []);
  gate.resolve();
  const replies = await Promise.all(requests);
  assert.ok(replies.every(ack => ack.muted));
  assert.deepEqual(operations, ['resume', 'pause']);
  assert.deepEqual(announcements, []);
  assert.equal(instance.paused, true);
  await assert.rejects(apply(false, 199), /sequence/);
  await assert.rejects(apply(false, 200), /sequence/);
});

test('a mute arriving as a no-op finishes still closes the mic', async () => {
  const { instance, apply, announcements } = setup(false);
  const same = apply(false, 1);
  await Promise.resolve();
  const mute = apply(true, 2);
  await same;
  assert.equal((await mute).muted, true);
  assert.equal(instance.paused, true);
  assert.deepEqual(announcements, [true]);
});

test('a duplicate cannot override a one-shot moderator mute', async () => {
  const { apply, operations, announcements } = setup();
  assert.deepEqual(await apply(false, 1), { sequence: 1, producerId: 'audio', muted: false, restricted: false });
  await apply(true);
  assert.equal((await apply(false, 1)).muted, true);
  assert.deepEqual(operations, ['resume', 'pause']);
  assert.deepEqual(announcements, [false, true]);
  assert.equal((await apply(false, 2)).muted, false);
});

test('a retired producer cannot publish its late result to a replacement', async () => {
  const { instance, apply, announcements, replace } = setup();
  instance.resume = async () => { replace(); instance.paused = false; };
  await assert.rejects(apply(false, 1), /session ended/);
  assert.deepEqual(announcements, []);
});

test('an unconfirmed resume is explicitly paused and a failed pause ends voice', async () => {
  const { instance, apply, operations, announcements } = setup();
  instance.resume = async () => { throw new Error('simulated resume failure'); };
  assert.equal((await apply(false, 1)).muted, true);
  assert.deepEqual(operations, ['pause']);
  assert.deepEqual(announcements, []);
  const stuck = setup(false);
  let tries = 0;
  stuck.instance.pause = async () => { tries++; throw new Error('simulated pause failure'); };
  await assert.rejects(stuck.apply(true, 1), /pause failure/);
  assert.equal(tries, 2);
  assert.equal(stuck.instance.closed, true);
  assert.deepEqual(stuck.announcements, []);
});
