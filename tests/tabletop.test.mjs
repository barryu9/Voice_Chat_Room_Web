import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backend } from './server.mjs';
const engine = backend('./src/games/engine');
const { games, getPack } = backend('./src/games/catalog');

function setup(kind = 'moon', n = 8, members = n) {
  const game = engine.createTable(kind, 12);
  const context = { online: new Set(), voice: new Set(), muted: new Set() };
  let now = 50000;
  function action(i, action, fields = {}) {
    engine.act(game, 'id' + i, { id: game.id, epoch: game.epoch, action, ...fields }, now, context);
  }
  function due() {
    const deadline = engine.nextWake(game);
    assert.ok(Number.isFinite(deadline) && deadline >= now);
    now = deadline;
    engine.tick(game, now, context);
  }
  const view = i => engine.project(game, 'id' + i, context);
  for (let i = 1; i <= members; i++) {
    const userId = 'id' + i;
    engine.enter(game, { userId, nickname: '玩家' + i });
    context.online.add(userId);
    context.voice.add(userId);
    if (i === 1) action(1, 'configure', { options: getPack(kind).defaults(n) });
  }
  function deal() {
    for (let i = 1; i <= members; i++) action(i, 'ready', { ready: true });
    assert.equal(game.phase, 'countdown');
    due();
    assert.equal(game.phase, 'reveal');
    const roles = game.options.roles.flatMap(r => Array(r.count).fill(r));
    game.seats.forEach((s, i) => { s.role = roles[i]; });
    for (let i = 1; i <= members; i++) action(i, 'seen');
  }
  return { game, action, due, view, context, deal, pick: (i, target) => action(i, 'choose', { target }) };
}

test('table seats, authority and customization are independent of voice identities', () => {
  const { game, action, context, view } = setup('moon', 8, 2);
  assert.equal(view(1).owner, 1);
  assert.throws(() => action(2, 'configure', { options: game.options }), /桌主/);
  assert.throws(() => action(2, 'move', { target: 1 }), /有人/);
  action(2, 'move', { target: 7 });
  assert.equal(view(2).me.no, 7);
  action(2, 'ready', { ready: true });
  const options = structuredClone(game.options);
  options.roles[2] = { name: '守灯人', skill: 'guard', limit: 2, count: 1, unique: true, side: '影狼' };
  action(1, 'configure', { options });
  assert.equal(game.options.roles[2].side, '居民');
  assert.equal(game.options.roles[2].limit, 2);
  assert.equal(game.seats[1].ready, false);
  for (const fn of [
    o => { o.size = 13; }, o => { o.roles[0].skill = 'not-a-skill'; },
    o => { o.roles[0].count++; }, o => { o.roles[1].name = '影狼'; },
    o => { o.clocks.turn = -5; }, o => { o.roles[2].limit = 2.2; },
    o => { o.roles[2].name = '存疑'; }, o => { o.roles[2].name = '巡夜人'; },
    o => { o.roles[0].count = 5; o.roles[3].count = 1; },
  ]) {
    const invalid = structuredClone(options);
    fn(invalid);
    assert.throws(() => action(1, 'configure', { options: invalid }));
  }
  context.voice.delete('id2');
  assert.throws(() => action(2, 'ready', { ready: true }), /语音/);
  context.online.delete('id1');
  engine.departure(game, 'id1', 51000, context, true);
  assert.equal(view(2).owner, 7);
});

test('moon seats receive only their own role, notes and authorized team proposals', () => {
  const { game, action, deal, due, view, pick } = setup();
  deal();
  assert.equal(game.phase, 'night');
  assert.deepEqual(engine.audioGroups(game), [{ mode: 'team', send: [1, 2], receive: [1, 2] }]);
  assert.equal(engine.project(game, 'unknown', {}), null);
  const before = structuredClone(view(5));
  assert.deepEqual(view(1).me.allies, [2]);
  assert.deepEqual(view(3).me.allies, []);
  assert.ok(!('role' in view(1).seats[1]));
  assert.throws(() => pick(1, 2));
  assert.throws(() => pick(6, 3));
  pick(1, 5);
  assert.throws(() => pick(1, 6));
  assert.equal(view(2).me.proposals[1], 5);
  pick(2, 5);
  pick(3, 1);
  pick(4, 5);
  assert.deepEqual(view(5), before);
  assert.equal(game.phase, 'night');
  due();
  assert.equal(game.phase, 'dawn');
  assert.match(view(3).me.notes[0], /影狼/);
  assert.deepEqual(view(5).me.notes, []);
  assert.match(game.log.at(-1), /无人出局/);
  due();
  assert.equal(game.speaker, 1);
  const old = game.epoch;
  assert.throws(() => action(2, 'pass'));
  action(1, 'pass');
  assert.throws(() => action(2, 'pass', { epoch: old }), /阶段/);
  assert.equal(game.speaker, 2);
  while (game.phase === 'speech') due();
  assert.equal(game.phase, 'vote');
  for (let n = 1; n <= 8; n++) pick(n, n % 2 ? 2 : 1);
  assert.equal(game.phase, 'plea');
  assert.equal(game.speaker, 1);
  due(); due();
  assert.equal(game.phase, 'runoff');
  assert.throws(() => pick(4, 5));
  for (let n = 1; n <= 8; n++) pick(n, n === 1 ? 0 : 1);
  assert.equal(game.phase, 'outcome');
  assert.equal(game.seats[0].alive, false);
  due();
  assert.deepEqual(engine.audioGroups(game)[0].send, [2]);
  assert.throws(() => pick(1, 5));
  assert.throws(() => pick(4, 5));
  pick(2, 3);
  pick(3, 2);
  due();
  assert.equal(game.seats[2].alive, false);
  assert.equal(view(3).me.notes.length, 1);
  due();
  while (game.phase === 'speech') due();
  pick(4, 2);
  due();
  assert.equal(game.result.winner, '居民');
  assert.equal(view(8).result.roles.length, 8);
  const oldId = game.id;
  for (let i = 1; i <= 8; i++) action(i, 'again');
  assert.notEqual(game.id, oldId);
  assert.equal(game.phase, 'lobby');
  assert.equal(view(3).me.role, undefined);
  assert.deepEqual(game.record, []);
});

test('a drawn-out game times out, an interrupted countdown never deals cards', () => {
  const { game, action, context, due, deal } = setup();
  for (let i = 1; i <= 8; i++) action(i, 'ready', { ready: true });
  context.voice.delete('id4');
  due();
  assert.equal(game.phase, 'lobby');
  assert.ok(game.seats.every(s => !s.ready && !s.role));
  context.voice.add('id4');
  deal();
  for (let i = 0; i < 80 && !game.result; i++) due();
  assert.equal(game.result.winner, '平局');
});

test('harbor signals, consent, cabin isolation, recall, nomination and majority verdict', () => {
  const { game, deal, view, action, pick, due } = setup('harbor');
  deal();
  pick(1, 4); pick(2, 4); pick(3, 2); pick(4, 1);
  due();
  assert.equal(game.phase, 'port');
  assert.match(view(3).me.notes[0], /1 名/);
  assert.match(view(4).me.notes[0], /港务局/);
  assert.equal(view(5).me.notes.length, 0);
  action(5, 'invite', { target: 6 });
  assert.ok(!view(1).me.request);
  assert.throws(() => action(7, 'accept', { target: 5 }));
  action(6, 'dock');
  assert.throws(() => action(5, 'invite', { target: 6 }));
  action(1, 'invite', { target: 2 });
  action(2, 'accept', { target: 1 });
  assert.equal(view(1).me.partner, 2);
  assert.equal(view(3).me.partner, undefined);
  const groups = engine.audioGroups(game);
  assert.deepEqual(groups[0].send, [3, 4, 5, 6, 7, 8]);
  assert.deepEqual(groups[1].receive, [2, 1]);
  action(4, 'invite', { target: 3 });
  due();
  assert.equal(view(3).me.request, undefined);
  assert.equal(view(2).me.partner, 1);
  due();
  assert.equal(game.phase, 'nominate');
  assert.equal(view(1).me.partner, undefined);
  pick(4, 1);
  due();
  assert.equal(game.speaker, 4);
  action(4, 'pass');
  assert.equal(game.speaker, 1);
  action(1, 'pass');
  assert.equal(game.phase, 'verdict');
  for (let n = 1; n <= 8; n++) pick(n, n <= 5 ? 1 : 0);
  assert.equal(game.phase, 'bulletin');
  assert.ok(!game.seats[0].alive);
  assert.match(game.log.at(-1), /走私团/);
});

test('moon checks parity immediately after night and after exile, even with farewell on', () => {
  const { game, deal, pick, due, view, action } = setup('moon', 6);
  game.options.farewell = true;
  assert.deepEqual(view(1).objectives.map(o => o.side), ['居民', '影狼', '平局']);
  deal();
  pick(1, 6); pick(2, 6);
  due();
  assert.equal(game.phase, 'dawn');
  due();
  while (game.phase === 'speech') due();
  pick(1, 5);
  due();
  assert.equal(game.phase, 'end');
  assert.equal(view(6).result.winner, '影狼');
  assert.equal(game.until, 0);
  assert.throws(() => action(1, 'pass'));
  const other = setup('moon', 6);
  other.deal();
  other.due();
  other.due();
  while (other.game.phase === 'speech') other.due();
  other.pick(1, 5);
  other.due();
  other.due();
  other.pick(2, 6);
  other.due();
  assert.equal(other.game.phase, 'end');
  assert.equal(other.game.result.winner, '影狼');
});

function voyage(t, target, votes) {
  const { game, due, pick } = t;
  assert.equal(game.phase, 'watch');
  due(); due();
  if (target) {
    pick(game.seats.find(s => s.alive && s.no !== target).no, target);
    due(); due(); due();
    assert.equal(game.phase, 'verdict');
    for (const s of game.seats.filter(s => s.alive)) pick(s.no, votes-- > 0 ? 1 : 0);
  } else due();
  if (game.phase === 'bulletin') due();
}

test('harbor counts every eligible voter and gives the last successful removal priority over expiry', () => {
  const t = setup('harbor', 6);
  assert.deepEqual(t.view(1).objectives.map(o => o.side), ['港务局', '走私团']);
  assert.ok(t.view(1).objectives.every(o => o.text.includes('3 航次')));
  t.deal();
  voyage(t, 1, 3);
  assert.equal(t.game.seats[0].alive, true, 'exactly half is not a majority');
  voyage(t, 0);
  assert.equal(t.game.round, t.game.options.voyages);
  voyage(t, 1, 4);
  assert.equal(t.game.phase, 'end');
  assert.equal(t.view(1).result.winner, '港务局');
  const expired = setup('harbor', 5);
  expired.deal();
  for (let i = 0; i < 3; i++) voyage(expired, 0);
  assert.equal(expired.game.result.winner, '走私团');
  assert.match(expired.game.result.reason, /最后一船/);
  const parity = setup('harbor', 7);
  parity.deal();
  for (const target of [7, 6, 5]) voyage(parity, target, 7);
  assert.equal(parity.game.round, 3);
  assert.equal(parity.game.result.winner, '走私团');
  assert.match(parity.game.result.reason, /控制半数/);
});

test('the handbook and engine share house-rule thresholds, including resets and a final-day victory', () => {
  const moon = setup();
  const configure = drawAfter => moon.action(1, 'configure', { options: { ...moon.game.options, drawAfter } });
  for (const invalid of [0, 1, 2.5, 6, '3']) assert.throws(() => configure(invalid));
  configure(2);
  assert.match(moon.view(1).objectives.at(-1).text, /连续 2 个/);
  moon.deal();
  const toVote = () => {
    for (let i = 0; i < 15 && moon.game.phase !== 'vote'; i++) moon.due();
    assert.equal(moon.game.phase, 'vote');
  };
  toVote(); moon.due();
  assert.equal(moon.view(1).me.stale, 1);
  moon.due();
  moon.pick(1, 8);
  moon.due();
  assert.equal(moon.view(1).me.stale, 0);
  toVote(); moon.due();
  assert.equal(moon.view(1).me.stale, 0);
  toVote(); moon.due();
  assert.equal(moon.view(1).me.stale, 1);
  toVote(); moon.due();
  assert.equal(moon.game.phase, 'end');
  assert.equal(moon.game.round, 4);
  assert.equal(moon.game.result.winner, '平局');
  assert.equal(moon.game.until, 0);
  const harbor = setup('harbor', 6);
  const voyages = extraVoyages => harbor.action(1, 'configure', {
    options: { ...harbor.game.options, extraVoyages, voyages: 1000 },
  });
  for (const invalid of [0, 1.5, 4, '2']) assert.throws(() => voyages(invalid));
  voyages(1);
  assert.equal(harbor.game.options.voyages, 2);
  assert.ok(harbor.view(1).objectives.every(o => o.text.includes('2 航次')));
  harbor.deal();
  voyage(harbor, 0);
  voyage(harbor, 1, 6);
  assert.equal(harbor.game.result.winner, '港务局');
});

test('each registered pack finishes at every supported size, without a host or human bot decisions', () => {
  for (const pack of games) {
    for (let count = pack.min; count <= pack.max; count++) {
      for (let rep = 0; rep < 15; rep++) {
        const { game, action, context, due, view } = setup(pack.id, count, 1);
        context.voice.clear();
        const options = { ...game.options, drawAfter: 2 + (rep % 4), extraVoyages: 1 + (rep % 3) };
        action(1, 'configure', { options });
        action(1, 'fill');
        assert.equal(view(1).solo, true);
        action(1, 'ready', { ready: true });
        let ticks = 0;
        while (!game.result && ticks++ < 750) {
          const epoch = game.epoch;
          const collecting = game.phase === 'explore' && !game.data.gather;
          if (rep % 2) due();
          else action(1, 'fast');
          if (collecting) {
            assert.equal(game.epoch, epoch);
            assert.ok(game.data.gather && game.until);
          } else assert.ok(game.epoch > epoch);
        }
        assert.ok(game.result, pack.id + ' stalled at ' + game.phase);
        assert.ok(view(1).objectives.some(o => o.side === game.result.winner));
        assert.ok(pack.skills.every(skill => view(1).objectives.some(o => o.side === skill.side)));
        assert.equal(view(1).result.roles.length, count);
        assert.deepEqual(new Set(game.seats.map(s => s.no)).size, count);
      }
    }
  }
});
