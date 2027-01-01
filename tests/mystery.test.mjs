import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backend } from './server.mjs';

const engine = backend('./src/games/engine');
const { getPack } = backend('./src/games/catalog');
const { routesFor } = backend('./src/games/tableAudio');
const book = backend('./src/games/mystery/rain');
const inn = backend('./src/games/mystery/inn');
const pack = getPack(book.id);
const schema = pack.schema(book.max);

function setup(size = 4, interim = true, story = book) {
  const pack = getPack(story.id);
  const schema = pack.schema(story.max);
  const g = engine.createTable(story.id, size);
  const context = { online: new Set(), voice: new Set(), muted: new Set() };
  let now = 50000;
  const uid = i => 'u' + i;
  const pos = i => g.data.positions[i];
  const view = i => engine.project(g, uid(i), context);
  const identity = role => g.seats.find(s => s.role.skill === role).no;
  const motion = i => pack.motion(g, engine.participant(g, uid(i)));
  function watch(i) {
    const ghost = engine.observe(g, { userId: uid(i), nickname: '观众' + i });
    context.online.add(uid(i));
    context.voice.add(uid(i));
    return ghost;
  }
  const act = (i, action, data = {}) => engine.act(g, uid(i),
    { id: g.id, epoch: g.epoch, action, ...data }, now, context);
  const move = (i, dx, dy, data = {}, ms = 125) => engine.move(g, uid(i),
    { id: g.id, epoch: g.epoch, dx, dy, step: pos(i)?.step, ...data }, now += ms, context);
  function due(phase) {
    if (phase === 'discuss' && g.phase === 'explore') {
      if (!g.data.gather) due('explore');
      due('gather');
    }
    const current = g.phase;
    do {
      assert.ok(g.until > now, 'no pending deadline in ' + g.phase);
      now = g.until;
      engine.tick(g, now, context);
    } while (current === g.phase && ['opening','scene'].includes(current));
    if (phase) assert.equal(g.phase, phase);
  }
  for (let i = 1; i <= size; ++i) {
    const userId = uid(i);
    engine.enter(g, { userId, nickname: '玩家' + i });
    context.online.add(userId);
    context.voice.add(userId);
  }
  act(1, 'configure', { options: { ...pack.defaults(size), interim } });
  function start() {
    for (const s of g.seats) act(s.no, 'ready', { ready: true });
    due('opening');
    due('read');
    for (const s of g.seats) act(s.no, 'seen');
    assert.equal(g.phase, 'scene');
    due('explore');
  }
  const inspect = n => act(n, 'inspect', { step: pos(n).step });
  // Traverse actual collision tiles. No teleport or server-side test commands.
  function walk(i, target) {
    const room = schema.script.maps.find(m => m.id === pos(i).map);
    const queue = [[pos(i).x, pos(i).y, []]];
    const visited = new Set();
    for (const [x, y, path] of queue) {
      if (room.tiles[y]?.[x] !== '.' || visited.has(x + ',' + y)) continue;
      visited.add(x + ',' + y);
      if (x === target.x && y === target.y) {
        for (const [dx, dy] of path) move(i, dx, dy);
        return;
      }
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        queue.push([x + dx, y + dy, [...path, [dx, dy]]]);
      }
    }
    assert.fail('unreachable spot ' + target.id);
  }
  function visit(i, id) {
    const maps = schema.script.maps;
    const dest = maps.find(m => m.places.some(p => p.id === id));
    for (let hops = 0; pos(i).map !== dest.id; hops++) {
      assert.ok(hops < maps.length);
      const room = maps.find(m => m.id === pos(i).map);
      const door = room.exits?.find(d => d.to === dest.id) ?? room.door;
      walk(i, door);
      act(i, i < 0 ? 'passage' : 'inspect', { step: pos(i).step });
      assert.equal(pos(i).map, door.to);
    }
    walk(i, dest.places.find(p => p.id === id));
  }
  function reveal(i, id) {
    visit(i, id);
    inspect(i);
    const target = { at: id, step: pos(i).step };
    if (!view(i).me.drama.detail.open) act(i, 'uncover', target);
    return target;
  }
  function search(i, id) {
    const target = reveal(i, id);
    const before = view(i).me.drama;
    const privateAction = before.profile.tasks.some(t => !t.done && t.at === id);
    if (privateAction) act(i, 'personal', target);
    if (!privateAction || (before.locations.includes(id) && !before.detail.needs)) act(i, 'take', target);
  }
  function vote(target = 0) {
    assert.equal(g.phase, 'ballot');
    for (const s of g.seats.filter(s => s.alive)) act(s.no, 'choose', { target: s.no === target ? 0 : target });
  }
  return { g, due, view, pos, identity, motion, act, move, start, inspect, walk, search, vote,
    visit, reveal, watch, context, time: () => now, wait: ms => { now += ms; } };
}

test('opening and act lines use one server turn each, including skipped, stale and unattended turns', () => {
  for (const story of [book, inn]) {
    const { g, act, watch, due, time, wait, view, context } = setup(4, false, story);
    for (const s of g.seats) act(s.no,'ready',{ ready:true });
    due('opening');
    watch(-1);
    const timeout = () => {
      wait(g.until - time());
      engine.tick(g, time(), context);
    };
    const checkLines = (lines, phase) => {
      let spoken = 0;
      for (const [index, [name]] of lines.entries()) {
        assert.equal(g.phase,phase);
        assert.equal(g.data.line,index);
        const seat = g.seats.find(s => s.role.name === name);
        const routes = routesFor(g);
        if (!seat) {
          assert.equal(routes.size, 0);
          assert.throws(() => act(1,'skipLine'));
          timeout();
          continue;
        }
        assert.equal(g.speaker,seat.no);
        assert.equal(g.until-time(),25000);
        assert.equal(routes.size,1);
        assert.ok(routes.get('u'+seat.no).audience.has('u-1'));
        if (phase === 'opening') assert.equal(view(seat.no).me.role,undefined);
        assert.throws(() => act(-1,'finishLine'));
        assert.throws(() => act(seat.no%4+1,'skipLine'));
        const epoch = g.epoch;
        if (phase === 'opening') act(seat.no,spoken ? 'skipLine' : 'finishLine');
        else timeout();
        assert.throws(() => act(g.speaker || seat.no,'finishLine',{epoch}));
        assert.ok(!routesFor(g).has('u'+seat.no) || g.speaker === seat.no || g.phase === 'explore');
        spoken++;
      }
      assert.ok(spoken >= 2);
    };
    checkLines(story.opening,'opening');
    assert.equal(g.phase,'read');
    for (const s of g.seats) act(s.no,'seen');
    checkLines(story.acts[0].scene,'scene');
    assert.equal(g.phase,'explore');
  }
});

test('the public evidence path survives withheld props, hidden roles and loss of the reporter', () => {
  for (const story of [book, inn]) {
    const { start, g, due, act, view, identity, vote, reveal } = setup(4, true, story);
    start();
    const isInn = story === inn;
    const reader = identity(isInn ? 'hostess' : 'projection');
    const path = isInn
      ? [['bells','lamps','threshold','timer','hook','lime','scrap','wound','shut'],
        ['tablets','routes','dispatch','doses','portrait','contract','scabbard','cloth'],
        ['stitches','labels','register','pawn']]
      : [['track','watch'],['door','call'],['shift']];
    const investigate = (n, chapter, id) => {
      const clue = chapter.clues.find(c => c.id === id);
      const place = reveal(n,clue.at);
      assert.equal(view(n).me.drama.detail.needs,undefined,id);
      act(n,'take',place);
      if (clue.puzzle) act(n,'solve',{...place,clue:id,answer:['269','374','2215'][g.round-1]});
      const evidence = view(n).me.drama.evidence.find(e => e.id === id);
      assert.ok(evidence,id);
      return evidence;
    };
    for (const [i, ids] of path.entries()) {
      const chapter = story.acts[i];
      for (const id of ids) {
        assert.ok(!chapter.clues.find(c=>c.id===id).unique);
        investigate(reader,chapter,id);
      }
      assert.equal(view(reader).me.drama.call,true);
      if (!isInn && i===2) {
        const lamp = investigate(reader,chapter,'lamp');
        assert.equal(lamp.forRole,undefined);
        assert.match(lamp.text,/操作图/);
        investigate(reader,chapter,'photo');
      }
      act(reader,'summon');
      due('discuss');
      if (i===2) break;
      if (!isInn && i===0) { due('ballot'); vote(identity('press')); }
      due('scene');
      due('explore');
    }
    due('ballot');
    vote(identity(story.culprit));
    assert.equal(g.result.winner,'平民');
  }
});

test('only the first player of an empty table can bring compatible house rules', () => {
  for (const kind of ['moon','harbor',book.id,inn.id]) {
    const table = engine.createTable(kind,12);
    const options = structuredClone(table.options);
    const clock = getPack(kind).schema(table.capacity).clocks[0];
    options.clocks[clock.key] = clock.min === options.clocks[clock.key] ? clock.max : clock.min;
    const host = { userId:'host', nickname:'房主' };
    const defaults = structuredClone(table.options);
    for (const bad of [{ kind:'other', options }, { kind, options:{...options, size:99} },
      { kind, options:{...options, clocks:null} }]) {
      const fresh = engine.createTable(kind,12);
      engine.enter(fresh,host,undefined,bad);
      assert.deepEqual(fresh.options,defaults);
    }
    const first = engine.enter(table,host,undefined,{ kind, options });
    assert.deepEqual(table.options,options);
    engine.enter(table,{userId:'second',nickname:'来客'},undefined,{ kind, options:defaults });
    engine.enter(table,host,first,{ kind, options:defaults });
    assert.deepEqual(table.options,options);
  }
});

test('stage and reading permissions are independent, without granting line control or ghost speech', () => {
  for (const stageTalk of [false,true]) for (const readTalk of [false,true]) {
    const { g, act, due, watch, vote, identity, wait, time, context } = setup();
    assert.throws(() => act(1,'configure',{ options:{...g.options,stageTalk:'yes'} }));
    assert.throws(() => act(1,'configure',{ options:{...g.options,readTalk:1} }));
    act(1,'configure',{ options:{...g.options,stageTalk,readTalk} });
    for (const s of g.seats) act(s.no,'ready',{ready:true});
    due('opening');
    watch(-1);
    const first = routesFor(g).get('u1')?.boundary;
    while (g.phase === 'opening') {
      const routes = routesFor(g);
      assert.equal(routes.size,stageTalk ? 4 : g.speaker ? 1 : 0);
      for (const [id, route] of routes) {
        assert.notEqual(id,'u-1');
        assert.ok(route.audience.has('u-1'));
      }
      if (stageTalk) assert.equal(routes.get('u1').boundary, first);
      if (g.speaker) {
        assert.throws(() => act(g.speaker % 4 + 1,'finishLine'));
        act(g.speaker,'finishLine');
      } else {
        wait(g.until-time());
        engine.tick(g,time(),context);
      }
    }
    assert.equal(g.phase,'read');
    assert.equal(routesFor(g).size,readTalk ? 4 : 0);
    assert.equal(routesFor(g).has('u-1'),false);
    for (const s of g.seats) act(s.no,'seen');
    assert.equal(routesFor(g).size,stageTalk ? 4 : g.speaker ? 1 : 0);
    if (stageTalk) assert.notEqual(routesFor(g).get('u1').boundary,first);
    due('explore');
    due('explore'); // assembly countdown still uses separate scene channels
    assert.equal(routesFor(g).get('u1').mode,'scene');
    due('gather');
    assert.equal(routesFor(g).size,stageTalk ? 4 : 0);
    due('discuss');
    due('ballot');
    const out = identity('press');
    vote(out);
    due('scene');
    assert.equal(routesFor(g).size,stageTalk ? 3 : g.speaker ? 1 : 0);
    assert.ok(!routesFor(g).has('u'+out));
  }
});

test('every clue, empty unique site and private action has a distinct private return visit', () => {
  const { memories, absent, privateVisits } = backend('./src/games/mystery/revisits');
  const seen = new Set();
  for (const script of [book,inn]) {
    const publicView = JSON.stringify(getPack(script.id).schema(script.max));
    function verify(text,key) {
      assert.ok(text?.length > 8,key);
      assert.ok(!publicView.includes(text) && !seen.has(text),key);
      seen.add(text);
    }
    for (const c of script.acts.flatMap(a => a.clues)) {
      verify(memories[c.id],c.id);
      if (c.unique) verify(absent[c.id],c.id);
    }
    for (const c of script.cast) for (const at of [c.task[0],c.required?.[0],c.power?.at]) {
      if (at) verify(privateVisits[at],at);
    }
  }
  const { start, view, act, inspect, reveal, identity } = setup();
  start();
  const owner = identity('projection');
  const target = reveal(owner,'screen');
  act(owner,'personal',target);
  act(owner,'leaveSite',target);
  inspect(owner);
  assert.equal(view(owner).me.drama.detail.open,true);
  assert.equal(view(owner).me.drama.detail.revisit,privateVisits.screen);
});

test('finds leave traces immediately, only a reversible restoration signals nearby players', () => {
  const { start, view, act, visit, reveal, watch, g, inspect } = setup();
  start();
  watch(-1);
  visit(3,'projector');
  const target = reveal(1,'clock');
  act(1,'take',target);
  const me = i => view(i).me.drama;
  assert.equal(g.data.traces.watch,true);
  assert.ok(me(1).detail.revisit);
  assert.ok(me(2).activities.every(a => !a.emphasis));
  const request = {...target,serial:me(1).receipt.serial,leaveOpen:false};
  act(1,'arrange',request);
  assert.equal(g.data.traces.watch,false);
  assert.equal(me(2).activities[0].emphasis,true);
  assert.doesNotMatch(me(2).activities[0].text,/恢复|线索|背包|腕表/);
  assert.deepEqual(me(3).activities,[]);
  assert.deepEqual(me(-1).activities,[]);
  act(1,'leaveSite',target);
  inspect(1);
  assert.ok(me(1).detail.revisit);
  assert.throws(() => act(1,'arrange',request));
  const other = setup(4,false,inn);
  other.start();
  const well = other.reveal(1,'well');
  other.act(1,'take',well);
  const { receipt } = other.view(1).me.drama;
  assert.equal(receipt.arrange,false);
  assert.ok(receipt.irreversible);
  assert.throws(() => other.act(1,'arrange',{...well,serial:receipt.serial,leaveOpen:false}));
  assert.equal(other.g.data.traces.hook,true);
});

test('rainy night admits 4–6, fixes the cast and keeps the case solution off the public information', () => {
  assert.throws(() => engine.createTable(book.id, 3));
  const safe = JSON.stringify(schema);
  for (const c of book.cast) {
    for (const text of [c.story, c.secret, c.task[2]]) assert.ok(!safe.includes(text));
  }
  for (const a of book.acts) for (const c of a.clues) assert.ok(!safe.includes(c.text));
  for (const size of [4, 5, 6]) {
    const { g, act, due, view, identity, time } = setup(size);
    assert.equal(g.options.roles.length, size);
    const options = structuredClone(g.options);
    options.roles[0].side = '凶手';
    act(1, 'configure', { options });
    assert.equal(g.options.roles[0].side, '剧中人');
    for (const n of [179, 301]) {
      options.clocks.read = n;
      assert.throws(() => act(1, 'configure', { options }), /读本/);
    }
    for (const seat of g.seats) act(seat.no, 'ready', { ready: true });
    due('opening');
    assert.deepEqual(engine.audioGroups(g), []);
    for (const s of g.seats) {
      const { me } = view(s.no);
      assert.equal(me.role, undefined);
      assert.deepEqual(me.drama.lines, book.opening);
      assert.equal(me.drama.profile, undefined);
    }
    due('read');
    assert.equal(g.until-time(),240000);
    assert.equal(new Set(g.seats.map(s => s.role.skill)).size, size);
    assert.ok(identity(book.culprit));
    for (const { no } of g.seats) {
      const v = view(no);
      const data = JSON.stringify(v);
      assert.equal(v.me.drama.profile.tasks.filter(t => t.mandatory).length, no === identity(book.culprit) ? 1 : 0);
      for (const c of book.cast) {
        assert.equal(data.includes(c.secret), c.id === v.me.role.skill);
        assert.ok(!data.includes(c.task[2]));
      }
      assert.equal(v.me.drama.resolution, undefined);
      assert.ok(!data.includes(book.truth[0]));
      assert.ok(!data.includes(book.acts[0].scene[0][1]));
    }
    act(1, 'seen');
    assert.throws(() => act(1, 'seen'));
    assert.throws(() => act(2, 'fast'));
    due('scene');
    due('explore');
  }
});

test('exclusive activity discloses gestures to peers but private finds and memories stay independent', () => {
  const { start, act, pos, view, visit, identity, inspect, watch, due, g } = setup();
  start();
  const owner = identity('repair');
  const friend = owner === 1 ? 2 : 1;
  watch(-1);
  visit(owner, 'clock');
  visit(friend, 'clock');
  const here = { step:pos(owner).step, at:'clock' };
  const other = { step:pos(friend).step, at:'clock' };
  const radio = routesFor(g).get('u' + owner).boundary;
  const personal = () => view(owner).me.drama.profile.tasks.find(t => t.at === 'clock');
  const drama = i => view(i).me.drama;
  assert.throws(() => act(owner, 'uncover', here));
  inspect(owner);
  assert.equal(drama(owner).detail.open, false);
  assert.equal(drama(friend).detail, undefined);
  assert.equal(drama(-1).detail, undefined);
  assert.throws(() => act(owner, 'take', here));
  assert.throws(() => act(owner, 'personal', here));
  assert.throws(() => act(owner, 'uncover', { ...here, at:'ticket' }));
  for (const verb of ['uncover', 'take', 'personal']) assert.throws(() => act(-1, verb, here));
  assert.throws(() => inspect(friend),/正在调查前厅钟/);
  assert.equal(drama(friend).activities[0].no,owner);
  act(owner,'leaveSite',here);
  inspect(friend);
  act(friend, 'uncover', other);
  assert.equal(drama(owner).detail, undefined);
  assert.equal(drama(-1).evidence.length, 0);
  assert.throws(() => act(friend, 'personal', other));
  act(friend, 'take', other);
  assert.ok(!JSON.stringify(view(owner)).includes('停在 21:10 的表'));
  assert.deepEqual(drama(-1).scenery,[{at:'clock',round:1}]);
  act(friend,'leaveSite',other);
  inspect(owner);
  assert.equal(drama(-1).evidence.length,0);
  assert.ok(!JSON.stringify(view(-1)).includes('停在 21:10 的表'));
  assert.equal(drama(owner).detail.exposed,true);
  assert.equal(drama(owner).detail.spent,false);
  assert.equal(personal().done, false);
  act(owner,'take',here);
  assert.throws(() => act(owner,'take',here));
  act(owner, 'personal', here);
  assert.ok(personal().reward);
  assert.ok(!JSON.stringify(view(friend)).includes(personal().reward));
  assert.ok(!JSON.stringify(view(-1)).includes(personal().reward));
  assert.throws(() => act(owner, 'personal', here));
  assert.deepEqual(drama(owner).evidence.map(e => e.id),['watch','repair-task']);
  assert.deepEqual(drama(friend).evidence.map(e => e.id),['watch']);
  assert.equal(routesFor(g).get('u' + owner).boundary, radio);
  visit(owner, 'ticket');
  assert.equal(drama(owner).detail, undefined);
  assert.throws(() => act(owner, 'take', here));
  inspect(owner);
  due('explore');
  assert.equal(drama(owner).detail.at, 'ticket');
  due('gather');
  assert.equal(drama(owner).detail, undefined);
  assert.throws(() => act(owner, 'uncover', { at:'ticket', step:pos(owner).step }));
});

test('hand-offs require living players in one scene, expire and cannot be replayed or spoofed', () => {
  const { g, context, start, search, visit, view, act, wait, watch, time, due, walk, pos } = setup();
  start();
  watch(-1);
  search(1,'clock');
  const owns = no => view(no).me.drama.evidence.some(e => e.id === 'watch');
  const offer = (to = 2) => act(1,'offer',{ clue:'watch',target:to });
  const answer = (no,decision,token) => act(no,'exchange',{token,decision});
  const pending = no => view(no).me.drama.offer;
  visit(2,'projector');
  assert.throws(offer,/同一场景/);
  visit(2,'ticket');
  assert.ok(Math.abs(pos(1).x-pos(2).x) > 1);
  assert.throws(() => offer(1));
  assert.throws(() => offer(-1));
  assert.throws(() => act(2,'offer',{clue:'watch',target:1}));
  const other = view(4);
  offer();
  assert.deepEqual(view(4),other);
  const first = pending(2).token;
  assert.equal(pending(-1),undefined);
  assert.ok(!JSON.stringify(view(2)).includes(book.acts[0].clues[1].title));
  assert.ok(!JSON.stringify(view(2)).includes(book.acts[0].clues[1].text));
  assert.ok(owns(1) && !owns(2));
  assert.throws(() => answer(1,'accept',first));
  assert.throws(() => answer(3,'accept',first));
  assert.throws(() => answer(2,'cancel',first));
  assert.throws(() => answer(2,'accept','stale'));
  answer(2,'decline',first);
  wait(3000);
  offer();
  assert.throws(() => answer(2,'accept',first));
  answer(1,'cancel',pending(1).token);
  wait(3000);
  offer();
  const expiry = engine.nextWake(g);
  assert.equal(expiry,time()+30000);
  wait(30000);
  assert.throws(() => answer(2,'accept',pending(2).token));
  engine.tick(g,time(),context);
  assert.equal(pending(1),undefined);
  offer();
  const abandoned = pending(1).token;
  visit(2,'clock');
  assert.ok(pending(1));
  visit(2,'projector');
  assert.equal(pending(1),undefined);
  visit(2,'clock');
  assert.throws(() => answer(2,'accept',abandoned));
  wait(3000);
  offer();
  engine.departure(g,'u2',time(),context,true);
  assert.equal(pending(1),undefined);
  wait(3000);
  context.online.delete('u2');
  assert.throws(offer);
  context.online.add('u2');
  const room = schema.script.maps.find(m => m.id === pos(2).map);
  const adjacent = [[0,1],[0,-1],[1,0],[-1,0]].map(([x,y]) => ({x:pos(2).x+x,y:pos(2).y+y}))
    .find(p => room.tiles[p.y][p.x] === '.');
  walk(2,adjacent);
  offer();
  const token = pending(2).token;
  answer(2,'accept',token);
  assert.ok(owns(2) && owns(1));
  assert.equal(view(2).me.drama.call,true);
  assert.equal(view(1).me.drama.call,true);
  assert.equal(view(2).me.drama.receipt.from,1);
  assert.throws(() => answer(2,'accept',token));
  assert.throws(() => act(1,'offer',{clue:'watch',target:2}));
  assert.equal(g.data.evidence.length,2);
  assert.throws(() => act(2,'offer',{clue:'watch',target:1}),/已经有/);
  act(2,'offer',{clue:'watch',target:3});
  due('explore');
  due('gather');
  assert.equal(pending(1),undefined);
  assert.ok(owns(2));
});

test('legacy snapshots retain private finds and old public logs do not leak them on rejoin', () => {
  const { start,g,identity,search,view } = setup();
  start();
  const actor = identity('repair');
  const other = actor % 4 + 1;
  search(actor,'clock');
  delete g.data.evidence[0].owner;
  delete g.seats.find(s => s.no === actor).notes;
  const old = book.acts[0].clues[1];
  g.log.push('第1轮 · 2 号发现了' + old.title);
  g.record.push('第1轮 · 补充证词 · ' + old.text);
  g.data.reports.push({round:1,text:old.text});
  pack.restore(g);
  pack.restore(g);
  assert.deepEqual(view(actor).me.drama.evidence.map(e => e.id),['watch','repair-task']);
  assert.equal(view(other).me.drama.evidence.length,0);
  assert.ok(!JSON.stringify(view(other)).includes(old.title));
  assert.ok(!JSON.stringify(view(other)).includes(old.text));
  assert.ok(!JSON.stringify(g.record).includes(old.text));
});

test('a specialist must receive the prop before using it, even when its finder knows its name', () => {
  const { start, identity, view, act, search, visit, due, reveal } = setup(4,false);
  start();
  for (let n = 0; n < 2; ++n) { due('discuss'); due('scene'); due('explore'); }
  const press = identity('press');
  const finder = identity('tickets');
  const third = identity('repair');
  search(finder,'safelight');
  const drama = no => view(no).me.drama;
  assert.equal(drama(finder).evidence[0].forRole,'press');
  const target = reveal(finder,'tray');
  assert.throws(() => act(finder,'take',target),/白光/);
  act(finder,'leaveSite',target);
  const print = reveal(press,'tray');
  assert.throws(() => act(press,'take',print),/白光/);
  visit(third,'tray');
  assert.throws(() => act(finder,'offer',{clue:'lamp',target:third}),/能使用/);
  act(finder,'offer',{clue:'lamp',target:press});
  assert.throws(() => act(press,'take',print),/白光/);
  act(press,'exchange',{decision:'accept',token:drama(press).offer.token});
  assert.equal(drama(press).detail.needs,undefined);
  act(press,'take',print);
  assert.ok(drama(press).evidence.some(e => e.id === 'photo'));
  assert.deepEqual(drama(finder).evidence,[]);
  assert.deepEqual(drama(third).evidence,[]);
});

test('discussion exhibits are opt-in, one per participant, replaceable and phase bound', () => {
  const { start, search, view, act, due, watch, g } = setup();
  start();
  watch(-1);
  const show = (no,clue) => act(no,'exhibit',{clue});
  const visible = no => view(no).me.drama.shown;
  search(1,'ticket');
  search(1,'clock');
  search(2,'projector');
  assert.throws(() => show(1,'watch'));
  due('discuss');
  assert.deepEqual(visible(-1),[]);
  assert.throws(() => show(3,'track'));
  assert.throws(() => show(-1,'watch'));
  show(1,'stub');
  show(2,'track');
  assert.deepEqual(visible(3).map(e => e.id),['stub','track']);
  assert.equal(visible(-1)[0].story,undefined);
  assert.deepEqual(view(3).me.drama.evidence,[]);
  show(1,'watch');
  assert.deepEqual(visible(4).map(e => e.id),['watch','track']);
  show(2,null);
  assert.deepEqual(visible(-1).map(e => e.id),['watch']);
  assert.ok(!JSON.stringify(g.log).includes('停在 21:10 的表'));
  due('ballot');
  assert.deepEqual(visible(4),[]);
  assert.ok(g.seats.every(s => !s.exhibit));
  assert.throws(() => show(1,'watch'));
});

test('a timed or player-triggered call preserves movement, speech and the original grace deadline', () => {
  const { g, act, start, due, pos, move, time, view, search } = setup();
  const options = pack.defaults(4);
  assert.equal(options.clocks.grace, 30);
  for (const grace of [4, 121, 25.1]) {
    assert.throws(() => act(1, 'configure', { options: { ...options, clocks: { ...options.clocks, grace } } }));
  }
  options.clocks.grace = 45;
  act(1, 'configure', { options });
  start();
  const epoch = g.epoch;
  const grant = routesFor(g).get('u1').boundary;
  due('explore');
  const stop = g.until;
  assert.equal(g.until - time(), 45000);
  assert.equal(g.epoch, epoch);
  assert.equal(routesFor(g).get('u1').boundary, grant);
  assert.equal(view(1).me.drama.gathering, '探索时间到');
  const before = pos(1).step;
  search(1, 'projector');
  search(2, 'clock');
  assert.ok(pos(1).step > before);
  assert.equal(g.until, stop);
  assert.throws(() => act(2, 'summon'));
  due('gather');
  assert.equal(g.until - time(), 6000);
  assert.equal(routesFor(g).size, 0);
  assert.throws(() => move(1, 1, 0));
  assert.ok(view(2).me.drama.gathering);
  due('discuss');
  assert.equal(routesFor(g).size, 4);
  assert.deepEqual(view(1).me.drama.reports, []);
});

test('inn has four private abilities, 28 reachable clues, three solution gates and one final vote', () => {
  const { g, act, start, due, pos, time, wait, view, identity, reveal, search, vote } = setup(4, true, inn);
  const pack = getPack('inn');
  const publicInfo = JSON.stringify(pack.schema(4));
  assert.equal(g.options.interim, false);
  assert.equal(pack.schema(4).script.maps.length, 4);
  assert.equal(pack.schema(4).script.maps.every(m => m.tiles.length === 17 && m.tiles[0].length === 29), true);
  assert.equal(pack.schema(4).script.maps.flatMap(m => m.places).length, 32);
  start();
  for (const c of inn.cast) {
    const i = identity(c.id);
    const other = i % 4 + 1;
    assert.ok(!publicInfo.includes(c.secret) && !publicInfo.includes(c.power.reward));
    assert.throws(() => act(i, 'power', { step: 0 }));
    const target = reveal(i, c.power.at);
    const cast = () => act(i, 'power', target);
    cast();
    assert.equal(view(i).me.drama.profile.power.reward, c.power.reward);
    assert.ok(!JSON.stringify(view(other)).includes(c.power.reward));
    assert.throws(cast);
    search(i, c.task[0]);
    if (c.required) search(i, c.required[0]);
    assert.ok(view(i).me.drama.profile.tasks.every(t => t.done));
  }
  let count = 0;
  const codes = ['269', '374', '2215'];
  for (const [index, chapter] of inn.acts.entries()) {
    const investigator = index + 1;
    const lock = chapter.clues.find(c => c.puzzle);
    assert.throws(() => search(investigator, lock.at), error => !/需要先|请先在/.test(error.message));
    for (const c of chapter.clues) {
      assert.ok(!publicInfo.includes(c.text));
      const finder = ['clay','print','heel'].includes(c.id) ? identity('fighter') :
        ['tip','plum'].includes(c.id) ? identity('brother') : investigator;
      search(finder, c.at);
      if (c.puzzle) {
        const solve = (who, answer) => act(who, 'solve', { at: c.at, step: pos(who).step, clue: c.id, answer });
        const challenge = () => view(investigator).me.drama.challenge;
        assert.equal(challenge().question, c.puzzle.question);
        assert.ok(!JSON.stringify(challenge()).includes(codes[index]));
        assert.equal(view(4).me.drama.challenge, undefined);
        assert.throws(() => solve(4, codes[index]));
        solve(investigator, '12345');
        assert.equal(challenge().mistakes, 1);
        assert.throws(() => solve(investigator, codes[index]), /稍候/);
        wait(3000);
        solve(investigator, '12345');
        assert.ok(challenge().hint);
        assert.equal(challenge().solution,undefined);
        wait(3000);
        solve(investigator, '12345');
        assert.deepEqual(challenge().solution,{answer:codes[index],steps:c.puzzle.explain});
        assert.equal(view(4).me.drama.challenge,undefined);
        wait(3000);
        solve(investigator, codes[index]);
        assert.equal(challenge(), undefined);
        assert.throws(() => solve(investigator, codes[index]));
      }
      assert.equal(g.data.evidence.length, ++count);
      if (c.id === 'timer') assert.equal(view(investigator).me.drama.call,false);
      if (c.id === 'scrap') assert.equal(view(investigator).me.drama.call,true);
      for (const s of g.seats) assert.equal(view(s.no).me.drama.evidence.some(e => e.id === c.id),s.no === finder);
      if (g.data.gather) assert.ok(g.until > time() && g.until - time() <= 30000);
    }
    assert.equal(g.data.gather,undefined);
    assert.ok(view(investigator).me.drama.call);
    act(investigator,'summon');
    assert.match(g.data.gather,/号.*发起/);
    due('discuss');
    if (index < 2) {
      due('scene');
      assert.equal(g.round, index + 2);
      assert.ok(g.seats.every(s => s.alive));
      due('explore');
    }
  }
  assert.equal(count, 28);
  due('ballot');
  vote();
  assert.equal(g.result.winner, '凶手');
  assert.equal(view(4).me.drama.resolution.title, inn.endings.perfect[0]);
});

test('an inn timeout offers a discussion prompt without disclosing withheld clues and respects the required task', () => {
  for (const complete of [false, true]) {
    const { g, start, identity, search, due, view, vote } = setup(4, false, inn);
    start();
    if (complete) search(identity(inn.culprit), 'cage');
    for (let chapter = 1; chapter <= 3; chapter++) {
      due('discuss');
      assert.equal(view(1).me.drama.reports.length, chapter);
      assert.doesNotMatch(view(1).me.drama.reports[0].text, /两白一黄|23:11/);
      if (chapter < 3) { due('scene'); due('explore'); }
    }
    due('ballot');
    vote();
    assert.equal(g.result.winner, complete ? '凶手' : '平民');
    assert.equal(view(1).me.drama.resolution.title, inn.endings[complete ? 'escaped' : 'failed'][0]);
  }
});

test('ghosts cannot influence a case or send audio before review, but can cross scenes independently', () => {
  const { g, start, due, watch, act, view, visit, motion, vote, identity } = setup(4, true, inn);
  watch(-1);
  assert.ok(!routesFor(g).has('u-1'));
  assert.throws(() => act(-1, 'ready', { ready: true }));
  start();
  for (let i = 2; i <= 6; i++) watch(-i);
  assert.throws(() => watch(-7), /观战席已满/);
  assert.equal(view(-1).watching, 6);
  assert.equal(view(-1).seats.length, 4);
  assert.ok(!view(-1).me.drama.profile && !view(-1).me.role);
  for (const action of ['inspect','uncover','take','personal','power','solve','move','configure','summon','conclude','fast','fill','again','passage']) {
    assert.throws(() => act(-1, action, { step: 0 }));
  }
  assert.ok(motion(1).figures.some(f => f.no === -1 && f.ghost));
  assert.ok(routesFor(g).get('u1').audience.has('u-1'));
  visit(-1, 'privy');
  assert.ok(!motion(1).figures.some(f => f.no === -1));
  assert.ok(!routesFor(g).get('u1').audience.has('u-1'));
  visit(3, 'well');
  assert.ok(routesFor(g).get('u3').audience.has('u-1'));
  assert.ok(!routesFor(g).has('u-1'));
  for (let i = 0; i < 3; i++) {
    due('discuss');
    assert.ok(routesFor(g).get('u1').audience.has('u-1'));
    assert.ok(!routesFor(g).has('u-1'));
    assert.throws(() => act(-1, 'conclude'));
    if (i < 2) { due('scene'); due('explore'); }
  }
  due('ballot');
  assert.throws(() => act(-1, 'choose', { target: 1 }));
  vote(identity(inn.culprit));
  assert.equal(g.result.winner, '平民');
  assert.equal(view(-1).me.drama.resolution.culprit, identity(inn.culprit));
  assert.ok(routesFor(g).get('u-1').audience.has('u1'));
  assert.throws(() => act(-1, 'again'));
});

test('server validates each step, door, position sequence, scene and audio audience', () => {
  const { g, move, act, start, motion, inspect, walk, pos } = setup(6);
  start();
  assert.throws(() => move(1, 1, 1));
  assert.throws(() => move(1, 0, -2));
  assert.throws(() => move(1, 1, 0, { epoch: g.epoch - 1 }));
  assert.throws(() => inspect(1));
  move(1, 0, -1);
  assert.throws(() => move(1, 0, -1, {}, 20), { message: '移动太快', retryAfterMs: 80 });
  assert.throws(() => move(1, 0, -1, { step: 0 }), /位置/);
  walk(1, book.maps[0].door);
  assert.throws(() => move(1, 0, -1), /无法通过/);
  assert.throws(() => act(1, 'inspect', { step: 0 }));
  inspect(1);
  assert.equal(motion(1).map, 'hall');
  assert.deepEqual(motion(1).figures.map(f => f.no), [1]);
  assert.deepEqual(motion(2).figures.map(f => f.no), [2,3,4,5,6]);
  assert.ok(!JSON.stringify(motion(1)).includes('role'));
  const routes = routesFor(g);
  assert.equal(routes.get('u1').audience.has('u2'), false);
  assert.equal(routes.get('u2').audience.has('u1'), false);
  assert.equal(routes.get('u3').audience.has('u2'), true);
  for (let i = 2; i <= 6; i++) {
    walk(i, book.maps[0].door);
    inspect(i);
  }
  assert.equal(new Set(g.seats.map(s => pos(s.no).x + '/' + pos(s.no).y)).size, 6);
  assert.equal(motion(2).figures.length, 6);
  assert.equal(routesFor(g).get('u1').audience.size, 6);
  assert.equal(routesFor(g).get('u1').boundary, routes.get('u1').boundary);
  assert.notEqual(routesFor(g).get('u2').boundary, routes.get('u2').boundary);
});

test('all personal investigations return private hints and never publish private tasks', () => {
  const { start, search, identity, view } = setup(6);
  start();
  // One investigation per character, in the order that avoids closing act one too soon.
  for (const id of ['projection','press','tickets','keeper','repair','singer']) {
    const c = book.cast.find(c => c.id === id);
    const actor = identity(id);
    if (c.required) search(actor, c.required[0]);
    search(actor, c.task[0]);
    assert.equal(view(actor).me.drama.profile.tasks.every(t => t.done), true);
    assert.equal(view(actor).me.drama.profile.tasks.at(-1).reward, c.task[2]);
    for (const no of [1,2,3,4,5,6]) {
      if (actor === no) continue;
      assert.ok(!JSON.stringify(view(no)).includes(c.task[2]));
      if (c.required) assert.ok(!JSON.stringify(view(no)).includes(c.required[2]));
    }
  }
});

test('all three acts support cooperative investigation and require personal possession', () => {
  const { g, view, act, due, start, search, identity, vote, pos } = setup(5);
  start();
  const culprit = identity(book.culprit);
  const civilian = identity('press');
  search(1, 'clock');
  assert.throws(() => act(2, 'summon'));
  assert.equal(view(1).me.drama.call, true);
  assert.equal(view(2).me.drama.call, false);
  assert.throws(() => act(1, 'take', { at: 'clock', step: pos(1).step }), /没有新的/);
  search(2, 'projector');
  due('discuss');
  assert.equal(g.phase, 'discuss');
  assert.equal(view(1).me.drama.collected, 1);
  due('ballot');
  assert.throws(() => act(1, 'choose', { target: 1 }));
  act(1, 'choose', { target: 2 });
  assert.throws(() => act(1, 'choose', { target: 3 }));
  act(2, 'choose', { target: 1 });
  due('verdict');
  assert.equal(g.seats.filter(s => s.alive).length, 5);
  due('scene');
  due('explore');
  assert.throws(() => search(civilian, 'locker'), /玉兰/);
  assert.doesNotMatch(view(civilian).me.drama.detail.needs,/柜台小钥匙|售票窗/);
  act(civilian,'leaveSite',{at:'locker',step:pos(civilian).step});
  search(culprit, 'locker');
  assert.equal(view(culprit).me.drama.profile.tasks[0].done, true);
  assert.ok(!view(culprit).me.drama.evidence.some(e => e.id === 'ledger'));
  act(culprit,'leaveSite',{at:'locker',step:pos(culprit).step});
  search(civilian, 'ticket');
  search(civilian, 'locker');
  search(5, 'stairs');
  due('discuss');
  assert.equal(g.phase, 'discuss');
  due('ballot');
  vote();
  due('scene');
  due('explore');
  assert.throws(() => search(culprit, 'tray'), /白光/);
  act(culprit,'leaveSite',{at:'tray',step:pos(culprit).step});
  search(civilian, 'safelight');
  search(civilian, 'tray');
  search(1, 'desk');
  assert.equal(view(2).me.drama.reports.length, 0);
  assert.equal(g.seats.flatMap(s => view(s.no).me.drama.evidence.filter(e => e.key)).length,6);
  due('discuss');
  due('ballot');
  vote(culprit);
  assert.equal(g.phase, 'end');
  assert.equal(g.result.winner, '平民');
  assert.deepEqual(view(1).me.drama.resolution.truth, book.truth);
});

test('only holders can call a discussion, an eliminated witness cannot act, the last three still vote', () => {
  const { g, act, due, start, search, view, vote, identity, move } = setup();
  start();
  const witness = identity('press');
  const suspect = identity(book.culprit);
  search(witness, 'clock');
  act(witness, 'summon');
  due('discuss');
  assert.equal(view(1).me.drama.reports[0].text, book.acts[0].fallback);
  due('ballot');
  vote(witness);
  due('scene');
  due('explore');
  assert.throws(() => move(witness, 0, -1));
  assert.throws(() => act(witness, 'inspect', { step: 0 }));
  assert.throws(() => act(witness, 'summon'));
  assert.equal(routesFor(g).has('u' + witness), false);
  assert.ok(routesFor(g).get('u' + suspect).audience.has('u' + witness));
  due('discuss');
  assert.throws(() => act(witness, 'conclude'));
  assert.equal(routesFor(g).has('u' + witness), false);
  due('scene');
  assert.equal(g.round, 3);
  due('explore');
  due('discuss');
  due('ballot');
  assert.throws(() => act(witness, 'choose', { target: suspect }));
  assert.throws(() => act(suspect, 'choose', { target: witness }));
  vote(suspect);
  assert.equal(g.result.winner, '平民');
});

test('early detection overrides tasks, remaining endings check required and optional tasks separately', () => {
  for (const [branch, doRequired, doExtra, winner] of [
    ['caught', true, true, '平民'], ['escaped', true, false, '凶手'],
    ['perfect', true, true, '凶手'], ['failed', false, true, '平民'], ['failed', false, false, '平民'],
  ]) {
    const { g, due, view, start, identity, search, vote, act } = setup(4, branch === 'caught');
    start();
    const culprit = identity(book.culprit);
    if (doRequired) search(culprit, 'locker');
    if (doExtra) search(culprit, 'clock');
    due('discuss');
    if (branch === 'caught') {
      due('ballot');
      vote(culprit);
      assert.equal(g.round, 1);
    } else {
      for (let i = 2; i <= 3; i++) {
        due('scene');
        due('explore');
        due('discuss');
      }
      due('ballot');
      due('end');
    }
    assert.equal(g.result.winner, winner);
    const finish = view(2).me.drama.resolution;
    assert.equal(finish.title, book.endings[branch][0]);
    assert.equal(finish.required, doRequired);
    assert.equal(finish.optional, doExtra);
    const id = g.id;
    for (const no of [1,2,3,4]) act(no, 'again');
    assert.notEqual(g.id, id);
    assert.equal(view(1).me.drama, undefined);
    assert.deepEqual(g.data, {});
  }
});
test('players claim roles, swap by consent and keep first-person impressions off other seats', () => {
  const { g, start, time, wait, context, view, act, identity } = setup(6);
  const cast = (n,character) => act(n,'cast',{character});
  cast(2,'press');
  assert.throws(() => cast(3,'press'),/已经有人/);
  assert.throws(() => cast(4,'hostess'),/未登场/);
  cast(1,'keeper');
  cast(3,'tickets');
  act(2,'swap',{target:1});
  const token = view(1).me.casting.swap.token;
  assert.equal(view(3).me.casting.swap,undefined);
  assert.throws(() => act(2,'replySwap',{token,accept:true}));
  assert.throws(() => act(3,'swap',{target:1}));
  assert.throws(() => act(1,'ready',{ready:true}));
  act(1,'replySwap',{token,accept:true});
  assert.throws(() => act(1,'replySwap',{token,accept:true}));
  act(3,'swap',{target:1});
  const expired = view(3).me.casting.swap.token;
  wait(30001);
  engine.tick(g,time(),context);
  assert.equal(view(1).me.casting.swap,undefined);
  assert.throws(() => act(1,'replySwap',{token:expired,accept:true}));
  cast(3,null);
  start();
  assert.equal(identity('press'),1);
  assert.equal(identity('keeper'),2);
  assert.equal(new Set(g.seats.map(s => s.role.skill)).size,6);
  for (const s of g.seats) {
    const profile = view(s.no).me.drama.profile;
    assert.equal(profile.impressions.length,5);
    assert.ok(profile.story.length > 300 && profile.story.includes('\n'));
    assert.ok(profile.impressions.every(i => i.no !== s.no && i.text.length > 10));
    assert.ok(!JSON.stringify(view(s.no%6+1)).includes(profile.secret));
  }
});

test('common evidence can be left open, copied, restored and investigated again without stealing it', () => {
  const { start, view, act, reveal, g, inspect, visit, pos } = setup();
  start();
  const me = n => view(n).me.drama;
  const first = reveal(1,'clock');
  act(1,'take',first);
  for (const leaveOpen of [true,false]) {
    const n = leaveOpen ? 1 : 2;
    const here = {at:'clock',step:pos(n).step};
    const serial = me(n).receipt.serial;
    assert.equal(me(n).receipt.arrange,true);
    act(n,'arrange',{...here,serial,leaveOpen});
    assert.throws(() => act(n,'arrange',{...here,serial,leaveOpen}));
    act(n,'leaveSite',here);
    visit(n+1,'clock');
    inspect(n+1);
    assert.equal(me(n+1).detail.open,leaveOpen);
    assert.equal(me(n+1).detail.exposed,leaveOpen);
    const target = {at:'clock',step:pos(n+1).step};
    if (!leaveOpen) act(n+1,'uncover',target);
    act(n+1,'take',target);
  }
  assert.equal(g.data.evidence.filter(e => e.id==='watch').length,3);
  assert.equal(me(4).evidence.length,0);
  const ticket = reveal(4,'ticket');
  act(4,'take',ticket);
  assert.equal(me(4).receipt.arrange,false);
  act(4,'leaveSite',ticket);
  const empty = reveal(3,'ticket');
  assert.equal(me(3).detail.spent,true);
  assert.throws(() => act(3,'take',empty));
  assert.equal(g.data.evidence.filter(e => e.id==='stub').length,1);
});

test('the exclusive site lock follows presence, expires on inactivity and only emits allowed scene events', () => {
  const { start, view, act, context, time, wait, visit, inspect, reveal, watch, g } = setup();
  start();
  watch(-1);
  visit(3,'projector');
  const spot = reveal(1,'clock');
  visit(2,'clock');
  const activity = n => view(n).me.drama.activities;
  assert.equal(activity(2)[0].spot,'start');
  assert.throws(() => act(1,'gesture',{...spot,gesture:'秘密'}));
  act(1,'gesture',{...spot,gesture:'lens',answer:'绝密内容'});
  assert.match(activity(2)[0].text,/放大镜/);
  assert.ok(!JSON.stringify(activity(2)).includes('绝密内容'));
  assert.deepEqual(activity(3),[]);
  assert.deepEqual(activity(-1),[]);
  assert.throws(() => inspect(2),/1 号.*正在调查前厅钟/);
  wait(75001);
  engine.tick(g,time(),context);
  assert.equal(view(1).me.drama.detail,undefined);
  inspect(2);
  context.online.delete('u2');
  engine.departure(g,'u2',time(),context,false);
  inspect(1);
  assert.equal(activity(4)[0].no,1);
  visit(1,'desk');
  assert.deepEqual(activity(4),[]);
});

test('a shared puzzle result dismisses the same active lock and still belongs to both players', () => {
  const {act,start,search,pos,view} = setup(4,false,inn);
  start();
  const investigate = i => {
    for (const at of ['gong','lamp','privy','palm']) search(i,at);
    assert.ok(view(i).me.drama.challenge);
  };
  investigate(1);
  const place = {at:'palm',step:pos(1).step};
  act(1,'solve',{...place,clue:'timer',answer:'269'});
  act(1,'leaveSite',place);
  investigate(2);
  act(1,'offer',{target:2,clue:'timer'});
  act(2,'exchange',{decision:'accept',token:view(2).me.drama.offer.token});
  for (const no of [1,2]) {
    assert.equal(view(no).me.drama.challenge,undefined);
    assert.ok(view(no).me.drama.evidence.some(c => c.id==='timer'));
  }
});

test('all entrances land just inside the matching door and remain walkable', () => {
  for (const script of [book,inn]) {
    const {start,visit,walk,pos,inspect} = setup(4,true,script);
    start();
    const doors = m => [m.door,...(m.exits||[])];
    for (const origin of script.maps) for (const exit of doors(origin)) {
      visit(1,origin.places[0].id);
      walk(1,exit);
      inspect(1);
      const dest = script.maps.find(m => m.id === exit.to);
      assert.equal(pos(1).map,dest.id);
      const back = doors(dest).find(d => d.to === origin.id);
      const dx = pos(1).x-back.x, dy = pos(1).y-back.y;
      assert.ok(Math.abs(dx)+Math.abs(dy)<=3);
      assert.ok(back.x<4 ? dx>0 : back.x>=dest.tiles[0].length-4 ? dx<0 :
        back.y<dest.tiles.length/2 ? dy>0 : dy<0);
      assert.equal(dest.tiles[pos(1).y][pos(1).x],'.');
    }
  }
});

test('the host can disable solution disclosure without disabling hints or organic solutions', () => {
  const {g,act,start,view,search,pos,wait} = setup(4,false,inn);
  const options = {...g.options,hideChecked:true,puzzleHelp:false};
  assert.throws(() => act(2,'configure',{options}));
  assert.throws(() => act(1,'configure',{options:{...options,puzzleHelp:1}}));
  act(1,'configure',{options});
  start();
  assert.equal(view(2).options.hideChecked,true);
  for (const at of ['gong','lamp','privy','palm']) search(1,at);
  const attempt = answer => act(1,'solve',{at:'palm',step:pos(1).step,clue:'timer',answer});
  for (let i=0;i<4;i++) { attempt('123'); wait(3000); }
  assert.ok(view(1).me.drama.challenge.hint);
  assert.equal(view(1).me.drama.challenge.solution,undefined);
  attempt('269');
  assert.equal(view(1).me.drama.challenge,undefined);
});

test('time extensions in both phases require a strict majority, have a shared cooldown and never reset routes', () => {
  for (const count of [4,5,6]) {
    const {g,act,start,view,watch,context,time,wait,due} = setup(count);
    const clocks = {...g.options.clocks,explore:3600,discuss:1800};
    assert.throws(() => act(1,'configure',{options:{...g.options,clocks:{...clocks,explore:3601}}}));
    act(1,'configure',{options:{...g.options,clocks}});
    start();
    watch(-1);
    const proposal = n => view(n).me.drama.extension;
    const first = g.until;
    assert.equal(first-time(),3600000);
    const boundary = routesFor(g).get('u1').boundary;
    assert.throws(() => act(-1,'extend'));
    act(2,'extend');
    const token = proposal(1).vote.token;
    const vote = (n,accept=true) => act(n,'voteTime',{token,accept});
    assert.throws(() => vote(2));
    assert.throws(() => vote(-1));
    assert.throws(() => act(3,'extend'));
    const needed = Math.floor(count/2)+1;
    assert.equal(proposal(3).vote.need,needed);
    for (let i=3;i<=needed;i++) vote(i);
    assert.equal(g.until,first);
    vote(1);
    assert.equal(g.until,first+180000);
    assert.equal(routesFor(g).get('u1').boundary,boundary);
    assert.throws(() => vote(1));
    assert.throws(() => act(count,'extend'),/冷却/);
    wait(120000);
    engine.tick(g,time(),context);
    act(count,'extend');
    const timeout = proposal(1).vote.token;
    wait(30001);
    engine.tick(g,time(),context);
    assert.throws(() => act(1,'voteTime',{token:timeout,accept:true}));
    assert.equal(g.until,first+180000);
    assert.throws(() => act(1,'extend'),/冷却/);
    due('explore');
    assert.throws(() => act(2,'extend'));
    due('gather');
    due('discuss');
    const end = g.until;
    assert.equal(end-time(),1800000);
    act(1,'conclude');
    act(count,'extend');
    const token2 = proposal(1).vote.token;
    for (let n=1;n<needed;n++) act(n,'voteTime',{token:token2,accept:true});
    assert.equal(g.until,end+180000);
    assert.deepEqual(g.choices,{});
    assert.throws(() => act(1,'extend'));
  }
});

test('refusals and a phase ending close open requests, without letting the next phase skip cooldown', () => {
  const {g,act,start,view,time,wait,context,search,due,vote} = setup(5);
  start();
  const deadline = g.until;
  const innocent = g.seats.find(s => s.role.side==='平民').no;
  act(1,'extend');
  const first = view(2).me.drama.extension.vote;
  for (const n of [2,3,4]) act(n,'voteTime',{token:first.token,accept:false});
  assert.equal(g.until,deadline);
  assert.equal(view(3).me.drama.extension.vote,undefined);
  wait(120000);
  engine.tick(g,time(),context);
  search(2,'clock');
  act(2,'extend');
  const late = view(3).me.drama.extension.vote;
  act(2,'summon');
  assert.equal(view(2).me.drama.extension,undefined);
  due('discuss');
  assert.throws(() => act(3,'voteTime',{token:late.token,accept:true}));
  assert.throws(() => act(4,'extend'),/冷却/);
  due('ballot');
  vote(innocent);
  due('scene');
  due('explore');
  assert.throws(() => act(innocent,'extend'));
  act(3,'extend');
  assert.equal(view(3).me.drama.extension.vote.need,3);
});
