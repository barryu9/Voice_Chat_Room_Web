import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backend } from './server.mjs';

const engine = backend('./src/games/engine');
const { getPack } = backend('./src/games/catalog');
const { routesFor } = backend('./src/games/tableAudio');
const book = backend('./src/games/mystery/rain');
const inn = backend('./src/games/mystery/inn');
const campus = backend('./src/games/mystery/campus');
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
    if (!privateAction || (before.locations.includes(id) && !before.detail.needs)) {
      act(i, 'take', { ...target, tool:before.detail.tool });
    }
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

test('panorama visits require personal clearance, keep the actor in place and share normal investigation locks', () => {
  const { start, act, view, pos, reveal, watch, identity, visit, inspect, due } = setup(4,false);
  start();
  watch(-1);
  const me = identity('press'), other = identity('tickets');
  const drama = n => view(n).me.drama;
  const open = (n,at) => act(n,'inspect',{ step:pos(n).step,at });
  assert.throws(() => open(me,'locker'),/亲自确认/);
  assert.throws(() => open(-1,'locker'));
  for (const at of ['clock','desk','ticket']) {
    const site = reveal(me,at);
    act(me,'take',site);
    act(me,'leaveSite',site);
  }
  const before = {...pos(me)};
  const locker = {at:'locker', step:before.step};
  assert.throws(() => open(other,'locker'),/亲自确认/);
  assert.throws(() => open(me,'tray'),/当前场景/);
  assert.throws(() => open(me,'missing'),/当前场景/);
  assert.throws(() => act(me,'inspect',{...locker,step:before.step-1}),/位置/);
  visit(other,'locker');
  inspect(other);
  assert.throws(() => open(me,'locker'),/正在调查/);
  assert.equal(drama(me).detail,undefined);
  act(other,'leaveSite',{at:'locker',step:pos(other).step});
  open(me,'locker');
  assert.ok(drama(me).detail.panorama);
  assert.equal(drama(other).activities[0].at,'locker');
  assert.throws(() => inspect(other),/正在调查/);
  assert.throws(() => open(me,'desk'),/先退出/);
  assert.throws(() => act(me,'uncover',{...locker,at:'ticket'}));
  act(me,'uncover',locker);
  act(me,'personal',locker);
  assert.ok(drama(me).profile.tasks.find(t=>t.at==='locker').done);
  act(me,'leaveSite',locker);
  assert.deepEqual(pos(me),before);
  assert.throws(() => act(me,'personal',locker));
  inspect(other);
  const bag = drama(me).evidence;
  const desk = {at:'desk',step:before.step};
  open(me,'desk');
  if (!drama(me).detail.open) act(me,'uncover',desk);
  act(me,'confirmSite',desk);
  act(me,'arrange',{...desk,serial:drama(me).detail.review,leaveOpen:false});
  assert.equal(drama(me).detail.open,false);
  assert.deepEqual(drama(me).evidence,bag);
  visit(me,'clock');
  assert.equal(drama(me).detail,undefined);
  assert.throws(() => act(me,'uncover',desk));
  open(me,'ticket');
  due('discuss');
  assert.throws(() => open(me,'clock'));
  assert.equal(drama(me).detail,undefined);
});

test('discussion maps reveal only performed acts, and panorama progress survives restores and transfers', () => {
  const { start, act, view, reveal, watch, due, identity, g } = setup(4,false);
  act(1,'configure',{options:{...g.options,hideChecked:true}});
  start();
  watch(-1);
  const me = identity('press'), owner = identity('projection'), clerk = identity('tickets');
  const drama = n => view(n).me.drama;
  assert.deepEqual(drama(me).atlas,drama(-1).atlas);
  assert.equal(drama(me).atlas.length,book.acts[0].atlas.length);
  assert.deepEqual(drama(me).panoramas,[]);
  const wrist = reveal(me,'clock');
  act(me,'take',wrist);
  act(me,'leaveSite',wrist);
  const clock = reveal(me,'desk');
  act(me,'take',clock);
  act(me,'arrange',{...clock,leaveOpen:false,serial:drama(me).receipt.serial});
  act(me,'leaveSite',clock);
  assert.deepEqual(drama(me).panoramas,[]);
  const ticket = reveal(owner,'ticket');
  act(owner,'take',ticket);
  act(owner,'leaveSite',ticket);
  assert.deepEqual(drama(me).panoramas,[]);
  assert.deepEqual(drama(me).scenery,[{at:'clock',round:1},{at:'ticket',round:1}]);
  assert.deepEqual(drama(clerk).scenery,drama(me).scenery);
  assert.deepEqual(drama(clerk).panoramas,[]);
  act(owner,'offer',{target:me,clue:'stub'});
  act(me,'exchange',{decision:'accept',token:drama(me).offer.token});
  assert.deepEqual(drama(owner).confirmed,['ticket']);
  assert.ok(drama(me).locations.includes('ticket'));
  assert.deepEqual(drama(me).panoramas,[]);
  const task = reveal(clerk,'ticket');
  assert.equal(drama(clerk).detail.spent,true);
  act(clerk,'personal',task);
  assert.deepEqual(drama(clerk).confirmed,[]);
  assert.equal(drama(clerk).detail.action,'confirmSite');
  assert.throws(()=>act(clerk,'take',task));
  assert.throws(()=>act(-1,'confirmSite',task));
  act(clerk,'confirmSite',task);
  assert.ok(!drama(clerk).evidence.some(e=>e.id==='stub'));
  assert.deepEqual(drama(clerk).confirmed,['ticket']);
  assert.deepEqual(drama(clerk).panoramas,[]);
  act(clerk,'leaveSite',task);
  const compare = reveal(me,'ticket');
  assert.equal(drama(me).detail.action,'confirmSite');
  assert.ok(!drama(me).detail.spent);
  assert.deepEqual(drama(me).panoramas,[]);
  act(me,'confirmSite',compare);
  assert.equal(g.data.evidence.filter(e=>e.id==='stub').length,1);
  assert.deepEqual(drama(me).panoramas,['foyer']);
  assert.deepEqual(drama(me).counts,{});
  act(me,'leaveSite',compare);
  pack.restore(g);
  assert.deepEqual(drama(me).panoramas,['foyer']);
  assert.deepEqual(drama(clerk).confirmed,['ticket']);
  act(me,'summon');
  const until = g.until;
  for (const seat of [me,owner,clerk,-1]) {
    assert.match(drama(seat).gathering,/号 · 陆遥 发起了讨论/);
    assert.equal(view(seat).until,until);
  }
  due('gather');
  assert.equal(drama(me).panoramas,undefined);
  due('discuss');
  assert.deepEqual(drama(me).panoramas,['foyer']);
  assert.equal(drama(-1).atlas.length,book.acts[0].atlas.length);
  assert.deepEqual(drama(-1).atlas,drama(me).atlas);
  assert.ok(!JSON.stringify(view(-1)).includes(book.acts[1].atlas[0].text));
  assert.ok(!JSON.stringify(view(-1)).includes(book.acts[0].clues.find(c=>c.id==='stub').text));
  assert.deepEqual(drama(-1).scenery,[{at:'clock',round:1},{at:'ticket',round:1}]);
  due('scene');
  assert.equal(drama(me).atlas,undefined);
  due('explore');
  assert.deepEqual(drama(me).panoramas,[]);
  due('discuss');
  assert.deepEqual(drama(me).scenery,[]);
  assert.deepEqual(drama(me).atlas.map(v=>v.name),book.acts.slice(0,2).flatMap(a=>a.atlas.map(n=>n.name)));
  assert.ok(!JSON.stringify(view(-1)).includes(book.acts[2].atlas[0].text));
});

test('physical exhibits can be withheld without giving away who took them or blocking a public summons', () => {
  for (const first of ['repair','projection']) {
    const { start, act, view, reveal, due, identity, g, watch } = setup(4,false);
    start();
    watch(-1);
    const holder = identity(first), other = identity('tickets');
    const drama = n => view(n).me.drama;
    function take(n,at) {
      const target = reveal(n,at);
      act(n,'take',{ ...target, tool:drama(n).detail.tool });
      act(n,'leaveSite',target);
    }
    function withhold(id) {
      const c = book.acts[g.round-1].clues.find(v=>v.id===id);
      take(holder,c.at);
      assert.ok(drama(holder).evidence.some(e=>e.id===id && e.unique));
      const retry = reveal(other,c.at);
      assert.equal(drama(other).detail.spent,true);
      assert.equal(drama(other).detail.revisit,backend('./src/games/mystery/revisits').absent[id]);
      assert.throws(()=>act(other,'take',retry));
      assert.throws(()=>act(other,'offer',{target:holder,clue:id}));
      act(other,'leaveSite',retry);
      for (const n of [other,-1]) {
        assert.ok(!JSON.stringify(view(n)).includes(c.text));
        assert.ok(!JSON.stringify(view(n)).includes(c.story));
      }
      assert.equal(g.data.evidence.filter(e=>e.id===id).length,1);
    }
    due('discuss'); due('scene'); due('explore');
    take(holder,'ticket');
    withhold('ledger');
    withhold('call');
    take(other,'stairs');
    assert.equal(drama(other).call,false);
    take(other,'clock');
    act(other,'summon');
    due('discuss');
    assert.deepEqual(drama(other).shown,[]);
    assert.throws(()=>act(other,'exhibit',{clue:'ledger'}));
    due('scene'); due('explore');
    withhold('shift');
    withhold('letter');
    take(other,'ticket');
    assert.equal(drama(other).call,false);
    take(other,'stairs');
    assert.equal(drama(other).call,true);
    act(other,'summon');
    due('discuss');
    assert.deepEqual(drama(other).shown,[]);
    assert.ok(!JSON.stringify(view(other)).includes('带盒上的当班签收栏'));
    due('ballot');
  }
  for (const id of ['heel','plum','pawn']) assert.ok(inn.acts[2].clues.find(c=>c.id===id).unique);
});

test('the public evidence path survives withheld props, hidden roles and loss of the reporter', () => {
  for (const story of [book, inn]) {
    const { start, g, due, act, view, identity, vote, reveal } = setup(4, true, story);
    start();
    const isInn = story === inn;
    const reader = identity(isInn ? 'hostess' : 'projection');
    const path = story.acts.map(a=>a.clues.filter(c=>!c.unique).map(c=>c.id));
    const investigate = (n, chapter, id) => {
      const clue = chapter.clues.find(c => c.id === id);
      const place = reveal(n,clue.at);
      assert.equal(view(n).me.drama.detail.needs,undefined,id);
      act(n,'take',{ ...place, tool:view(n).me.drama.detail.tool });
      if (clue.puzzle) act(n,'solve',{...place,clue:id,answer:['269','374','2215'][g.round-1]});
      const evidence = view(n).me.drama.evidence.find(e => e.id === id);
      assert.ok(evidence,id);
      act(n,'leaveSite',place);
      return evidence;
    };
    for (const [i, ids] of path.entries()) {
      const chapter = story.acts[i];
      for (const id of ids) {
        assert.ok(!chapter.clues.find(c=>c.id===id).unique);
        investigate(reader,chapter,id);
      }
      if (isInn && i>0) {
        // A different player solves and withholds the unique document.
        const keeper = identity('porter');
        const lock = chapter.clues.find(c=>c.puzzle);
        assert.ok(lock.unique);
        assert.equal(view(reader).me.drama.call,false);
        for (const key of lock.needs) investigate(keeper,chapter,key);
        investigate(keeper,chapter,lock.id);
        assert.ok(!view(reader).me.drama.evidence.some(c=>c.id===lock.id));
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
    for (const c of script.cast) for (const action of [...c.tasks,...c.powers]) {
      const key = c.id+'-'+action.id;
      verify(privateVisits[key],key);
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
  assert.equal(view(owner).me.drama.detail.revisit,privateVisits['projection-task']);
});

test('finds leave traces immediately, only a reversible restoration signals nearby players', () => {
  const { start, view, act, visit, reveal, watch, g, inspect } = setup();
  start();
  watch(-1);
  visit(3,'projector');
  const target = reveal(1,'desk');
  act(1,'take',target);
  const me = i => view(i).me.drama;
  assert.equal(g.data.traces.impact,true);
  assert.ok(me(1).detail.revisit);
  assert.ok(me(2).activities.every(a => !a.emphasis));
  const request = {...target,serial:me(1).receipt.serial,leaveOpen:false};
  act(1,'arrange',request);
  assert.equal(g.data.traces.impact,false);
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
    for (const text of [c.story, c.secret, ...c.tasks.flatMap(t => [t.reward,t.proof])]) assert.ok(!safe.includes(text));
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
      assert.equal(v.me.drama.profile.tasks.length,2);
      assert.equal(v.me.drama.profile.powers.length,2);
      assert.ok(v.me.drama.profile.tasks.every(t => t.hint && !t.done && !t.title && !t.mandatory));
      for (const c of book.cast) {
        assert.equal(data.includes(c.secret), c.id === v.me.role.skill);
        for (const t of c.tasks) assert.ok(!data.includes(t.reward) && !data.includes(t.proof));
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
  assert.throws(() => act(owner, 'personal', { ...here, at:'desk' }));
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
  assert.equal(drama(owner).detail.exposed,false);
  assert.equal(drama(owner).detail.spent,true);
  assert.equal(personal().done, false);
  assert.throws(() => act(owner,'take',here));
  act(owner, 'personal', here);
  assert.ok(personal().reward);
  assert.ok(!JSON.stringify(view(friend)).includes(personal().reward));
  assert.ok(!JSON.stringify(view(-1)).includes(personal().reward));
  assert.throws(() => act(owner, 'personal', here));
  assert.deepEqual(drama(owner).evidence.map(e => e.id),['repair-task']);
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
  search(1,'desk');
  const owns = no => view(no).me.drama.evidence.some(e => e.id === 'impact');
  const offer = (to = 2) => act(1,'offer',{ clue:'impact',target:to });
  const answer = (no,decision,token) => act(no,'exchange',{token,decision});
  const pending = no => view(no).me.drama.offer;
  visit(2,'projector');
  assert.throws(offer,/同一场景/);
  visit(2,'ticket');
  assert.ok(Math.abs(pos(1).x-pos(2).x) > 1);
  assert.throws(() => offer(1));
  assert.throws(() => offer(-1));
  assert.throws(() => act(2,'offer',{clue:'impact',target:1}));
  const other = view(4);
  offer();
  assert.deepEqual(view(4),other);
  const first = pending(2).token;
  assert.equal(pending(-1),undefined);
  assert.ok(!JSON.stringify(view(2)).includes(book.acts[0].clues.find(c=>c.id==='impact').title));
  assert.ok(!JSON.stringify(view(2)).includes(book.acts[0].clues.find(c=>c.id==='impact').text));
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
  visit(2,'desk');
  assert.ok(pending(1));
  visit(2,'projector');
  assert.equal(pending(1),undefined);
  visit(2,'desk');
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
  assert.equal(view(2).me.drama.call,false);
  assert.equal(view(1).me.drama.call,false);
  assert.equal(view(2).me.drama.receipt.from,1);
  assert.throws(() => answer(2,'accept',token));
  assert.throws(() => act(1,'offer',{clue:'impact',target:2}));
  assert.equal(g.data.evidence.length,2);
  assert.throws(() => act(2,'offer',{clue:'impact',target:1}),/已经有/);
  act(2,'offer',{clue:'impact',target:3});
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
  g.data.evidence.push({...g.data.evidence[0],owner:other});
  delete g.seats.find(s => s.no === actor).notes;
  g.seats.find(s => s.no === actor).taskDone = true;
  const old = book.acts[0].clues[1];
  g.log.push('第1轮 · 2 号发现了' + old.title);
  g.record.push('第1轮 · 补充证词 · ' + old.text);
  g.log.push('第1轮 · 迟到的呼救');
  g.record.push('第2轮 · 楼座的第二个人');
  g.data.reports.push({round:1,text:old.text});
  pack.restore(g);
  pack.restore(g);
  assert.equal(g.log.at(-1),'第1轮 · ' + book.acts[0].title);
  assert.equal(g.record.at(-1),'第2轮 · ' + book.acts[1].title);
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
  assert.throws(() => act(finder,'take',target),/陆遥.*接过/);
  act(finder,'leaveSite',target);
  const print = reveal(press,'tray');
  assert.throws(() => act(press,'take',print),/白光/);
  visit(third,'tray');
  assert.throws(() => act(finder,'offer',{clue:'lamp',target:third}),/能使用/);
  act(finder,'offer',{clue:'lamp',target:press});
  assert.throws(() => act(press,'take',print),/白光/);
  act(press,'exchange',{decision:'accept',token:drama(press).offer.token});
  assert.equal(drama(press).detail.needs,undefined);
  assert.equal(drama(press).detail.tool,'lamp');
  assert.throws(() => act(press,'take',print), /工具/);
  assert.throws(() => act(press,'take',{...print, tool:'key'}), /工具/);
  act(press,'take',{...print, tool:'lamp'});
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
  search(3, 'desk');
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

test('inn has eight private abilities, 32 reachable clues, three solution gates and one final vote', () => {
  const { g, act, start, due, pos, time, wait, view, identity, reveal, search, vote } = setup(4, true, inn);
  const pack = getPack('inn');
  const publicInfo = JSON.stringify(pack.schema(4));
  assert.equal(g.options.interim, false);
  assert.equal(pack.schema(4).script.maps.length, 4);
  assert.equal(pack.schema(4).script.maps.every(m => m.tiles.length === 17 && m.tiles[0].length === 29), true);
  assert.equal(pack.schema(4).script.maps.flatMap(m => m.places).length, 33);
  start();
  for (const c of inn.cast) {
    const i = identity(c.id);
    const other = i % 4 + 1;
    assert.ok(!publicInfo.includes(c.secret));
    assert.throws(() => act(i, 'power', { step: 0 }));
    for (const power of c.powers) {
      const target = reveal(i,power.at);
      const cast = () => act(i,'power',target);
      cast();
      assert.equal(view(i).me.drama.profile.powers.find(p => p.at === power.at).reward,power.reward);
      assert.ok(!JSON.stringify(view(other)).includes(power.reward));
      assert.throws(cast);
      act(i,'leaveSite',target);
    }
    for (const task of c.tasks) {
      const target = reveal(i,task.at);
      act(i,'personal',target);
      act(i,'leaveSite',target);
    }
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
  assert.equal(count, 32);
  due('ballot');
  vote();
  assert.equal(g.result.winner, '凶手');
  assert.equal(view(4).me.drama.resolution.title, inn.endings.perfect[0]);
});

test('an inn timeout offers a discussion prompt without disclosing withheld clues and never requires a task', () => {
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
    assert.equal(g.result.winner, '凶手');
    assert.equal(view(1).me.drama.resolution.title, inn.endings.escaped[0]);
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
  const { start, reveal, identity, view, act, watch, due, g } = setup(6);
  start();
  watch(-1);
  for (const c of book.cast) {
    const actor = identity(c.id);
    for (const action of [...c.tasks,...c.powers]) {
      const point = reveal(actor,action.at);
      const kind = action.label ? 'personal' : 'power';
      act(actor,kind,point);
      assert.throws(() => act(actor,kind,point));
      act(actor,'leaveSite',point);
      const notes = view(actor).me.drama.evidence;
      const note = notes.find(e => e.id === c.id+'-'+action.id);
      assert.ok(note.record && !note.key && !note.item);
      assert.equal(note.text,action.proof || action.reward);
      assert.ok(!JSON.stringify(view(-1)).includes(action.reward));
      for (const { no } of g.seats) {
        if (actor !== no) assert.ok(!JSON.stringify(view(no)).includes(action.reward));
      }
    }
    const me = view(actor).me.drama;
    assert.ok([...me.profile.tasks,...me.profile.powers].every(t => t.done && t.reward));
    assert.equal(me.call,false);
  }
  due('discuss');
  for (const c of book.cast) {
    const no = identity(c.id);
    const t = c.tasks[0];
    act(no,'exhibit',{clue:c.id+'-'+t.id});
    const spectator = view(-1).me.drama;
    assert.equal(spectator.shown.find(e => e.no === no).text,t.proof);
    assert.ok(!JSON.stringify(spectator).includes(t.reward));
  }
});

test('all three acts support cooperative investigation and require personal possession', () => {
  const { g, view, act, due, start, search, identity, vote, pos, reveal } = setup(5);
  start();
  const culprit = identity(book.culprit);
  const civilian = identity('press');
  search(1, 'clock');
  assert.throws(() => act(2, 'summon'));
  assert.equal(view(1).me.drama.call, false);
  assert.throws(() => act(1, 'take', { at: 'clock', step: pos(1).step }), /没有新的/);
  search(1, 'ticket');
  assert.equal(view(1).me.drama.call, true);
  assert.equal(view(2).me.drama.call, false);
  search(2, 'projector');
  search(3, 'desk');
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
  const locked = reveal(civilian,'locker');
  assert.throws(() => act(civilian,'take',locked), /玉兰/);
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
  search(2, 'ticket');
  assert.equal(view(2).me.drama.reports.length, 0);
  assert.equal(g.seats.flatMap(s => view(s.no).me.drama.evidence.filter(e => e.key)).length,8);
  due('discuss');
  due('ballot');
  vote(culprit);
  assert.equal(g.phase, 'end');
  assert.equal(g.result.winner, '平民');
  assert.deepEqual(view(1).me.drama.resolution.truth, book.truth);
});

test('a new look at each body is private, repeatable and does not disturb the scene or advance a summons', () => {
  for (const story of [inn,book]) {
    const { g, start, due, watch, visit, reveal, act, view, inspect } = setup(4,false,story);
    const { body, places } = story.maps.find(m => m.body);
    const spot = places.find(p => p.id === body.at);
    assert.equal(Math.max(Math.abs(spot.x-body.x), Math.abs(spot.y-body.y)),1);
    start();
    watch(-1);
    const me = n => view(n).me.drama;
    const surveyed = new Set();
    for (const [i, chapter] of story.acts.entries()) {
      if (i) { due('scene'); due('explore'); }
      const c = chapter.clues.find(v => v.at === body.at);
      assert.ok(c.observation && !c.unique && !c.item && !c.puzzle);
      assert.ok(!JSON.stringify(getPack(story.id).schema(4)).includes(c.text));
      assert.ok(!chapter.keys.includes(c.id) && !chapter.callNeeds?.includes(c.id));
      assert.ok(!surveyed.has(c.id));
      surveyed.add(c.id);
      visit(-1,body.at);
      assert.throws(()=>inspect(-1));
      visit(2,body.at);
      const target = reveal(1,body.at);
      assert.throws(()=>inspect(2));
      act(1,'take',target);
      const {receipt} = me(1);
      assert.equal(receipt.id,c.id);
      assert.equal(receipt.arrange,false);
      assert.throws(()=>act(1,'arrange',{...target,serial:receipt.serial,leaveOpen:false}));
      assert.equal(me(1).call,false);
      act(1,'leaveSite',target);
      getPack(story.id).restore(g);
      for (const n of [2,-1]) {
        assert.ok(!JSON.stringify(me(n)).includes(c.text));
        assert.ok(!me(n).scenery.some(v=>v.at===body.at));
      }
      assert.equal(g.data.traces?.[c.id],undefined);
      assert.ok(me(2).locations.includes(body.at));
      const again = reveal(1,body.at);
      assert.ok(me(1).detail.revisit);
      assert.throws(()=>act(1,'take',again));
      act(1,'leaveSite',again);
      const second = reveal(2,body.at);
      act(2,'take',second);
      assert.equal(me(2).receipt.id,c.id);
      assert.equal(g.data.evidence.filter(e=>e.id===c.id).length,2);
      due('discuss');
    }
  }
});

test('the inn links the family jewel to corroborating finds without publishing a private motive', () => {
  const { start, identity, view, watch } = setup(4,false,inn);
  start();
  watch(-1);
  const role = id => view(identity(id)).me.drama.profile;
  for (const id of ['fighter','porter']) {
    const { story, headings } = role(id);
    for (const key of Object.keys(headings)) assert.ok(story.split('\n')[key]);
    assert.match(story,/车旗/);
    assert.match(story,/柜锁/);
    assert.doesNotMatch(story,/只躲过投票也保不住你|还得在终投前/);
    for (const n of [-1,1,2,3,4]) {
      if (n!==identity(id)) assert.ok(!JSON.stringify(view(n)).includes(headings[1]));
    }
  }
  const clue = id => inn.acts.flatMap(a=>a.clues).find(c=>c.id===id).text;
  assert.match(clue('mengPouch'),/蔡记.*三星抱月/);
  assert.match(clue('contract'),/夜明珠.*工钱/);
  assert.match(clue('cloth'),/酉时.*披风.*送回东厢衣柜/);
  assert.doesNotMatch(clue('cloth'),/22:58|金托/);
  assert.match(role('fighter').timeline.find(([t])=>t==='22:58')[1],/空金托/);
  assert.match(clue('gem'),/三点暗星.*细砂/);
  assert.match(clue('tablets'),/车旗.*明午/);
  assert.match(inn.truth.join(''),/夜明珠.*蔡家/);
});

test('each case puts a single victim on the grid, separate from doors and searches', () => {
  for (const [script, room, name] of [[book,'hall','宋延'],[inn,'yard','孟三春'],[campus,'campusGround','张耀']]) {
    const maps = getPack(script.id).schema(script.max).script.maps.filter(m=>m.body);
    assert.equal(maps.length,1);
    const [m] = maps;
    assert.equal(m.id,room);
    assert.equal(m.body.name,name);
    assert.equal(m.tiles[m.body.y][m.body.x],'.');
    assert.ok(![m.door,...(m.exits || []),...m.places].some(p=>p.x===m.body.x && p.y===m.body.y));
  }
});

test('public confirmations can be withdrawn, only unanimity ends early, the ordinary clock still ends discussion', () => {
  for (const script of [book,inn]) {
    const { g, start, due, view, act, watch, time, context } = setup(4,false,script);
    start();
    watch(-1);
    assert.throws(()=>act(1,'retractConclusion'));
    due('discuss');
    const until = g.until;
    const epoch = g.epoch;
    assert.deepEqual(view(-1).me.drama.concluded,[]);
    act(1,'conclude');
    act(2,'conclude');
    assert.throws(()=>act(1,'conclude'));
    assert.throws(()=>act(3,'retractConclusion'));
    assert.throws(()=>act(-1,'conclude'));
    assert.deepEqual(view(-1).me.drama.concluded,[1,2]);
    act(2,'retractConclusion');
    act(3,'conclude');
    act(4,'conclude');
    assert.equal(g.phase,'discuss');
    assert.equal(g.until,until);
    assert.equal(g.epoch,epoch);
    assert.deepEqual(view(1).me.drama.concluded,[1,3,4]);
    assert.equal(view(2).me.choice,undefined);
    assert.ok(time()<until);
    act(2,'conclude');
    assert.equal(g.phase,'scene');
    assert.equal(view(1).me.drama.concluded,undefined);
    assert.throws(()=>act(3,'retractConclusion',{epoch}));
    due('explore');
    due('discuss');
    assert.deepEqual(view(1).me.drama.concluded,[]);
    act(4,'conclude');
    context.online.delete('u2');
    act(1,'conclude');
    act(3,'conclude');
    assert.equal(g.phase,'discuss');
    due('scene');
    assert.equal(g.round,3);
    due('explore');
    due('discuss');
    due('ballot');
    act(1,'choose',{target:2});
    assert.throws(()=>act(1,'retractConclusion'));
    assert.equal(view(-1).me.drama.concluded,undefined);
    assert.equal(view(4).me.drama.concluded,undefined);
  }
});

test('only holders can call a discussion, an eliminated witness cannot act, the last three still vote', () => {
  const { g, act, due, start, search, view, vote, identity, move } = setup();
  start();
  const witness = identity('press');
  const suspect = identity(book.culprit);
  search(witness, 'clock');
  search(witness, 'desk');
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
  assert.throws(() => act(witness, 'retractConclusion'));
  assert.equal(routesFor(g).has('u' + witness), false);
  for (const s of g.seats.filter(s=>s.alive)) act(s.no,'conclude');
  assert.equal(g.phase,'scene');
  assert.equal(g.round, 3);
  due('explore');
  due('discuss');
  due('ballot');
  assert.throws(() => act(witness, 'choose', { target: suspect }));
  assert.throws(() => act(suspect, 'choose', { target: witness }));
  vote(suspect);
  assert.equal(g.result.winner, '平民');
});

test('the vote alone decides victory with zero, either or both optional tasks', () => {
  for (const [branch, doCover, doExtra, winner] of [
    ['caught', true, true, '平民'], ['escaped', true, false, '凶手'],
    ['perfect', true, true, '凶手'], ['escaped', false, true, '凶手'], ['escaped', false, false, '凶手'],
  ]) {
    const { g, due, view, start, identity, search, vote, act } = setup(4, branch === 'caught');
    start();
    const culprit = identity(book.culprit);
    if (doCover) search(culprit, 'locker');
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
    assert.deepEqual(finish.tasks.map(t => t.done),[doCover,doExtra]);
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
  const first = reveal(1,'desk');
  act(1,'take',first);
  for (const leaveOpen of [true,false]) {
    const n = leaveOpen ? 1 : 2;
    const here = {at:'desk',step:pos(n).step};
    const serial = me(n).receipt.serial;
    assert.equal(me(n).receipt.arrange,true);
    act(n,'arrange',{...here,serial,leaveOpen});
    assert.throws(() => act(n,'arrange',{...here,serial,leaveOpen}));
    act(n,'leaveSite',here);
    visit(n+1,'desk');
    inspect(n+1);
    assert.equal(me(n+1).detail.open,leaveOpen);
    assert.equal(me(n+1).detail.exposed,leaveOpen);
    const target = {at:'desk',step:pos(n+1).step};
    if (!leaveOpen) act(n+1,'uncover',target);
    act(n+1,'take',target);
  }
  assert.equal(g.data.evidence.filter(e => e.id==='impact').length,3);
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

test('a single original wins the race even when another player has already tried the lock', () => {
  const { start, view, act, search, due, pos, reveal, g, identity } = setup(4,false,inn);
  start();
  due('discuss'); due('scene'); due('explore');
  const first = identity('porter'), second = identity('fighter');
  const id = 'dispatch';
  const drama = n => view(n).me.drama;
  function unlock(n) {
    for (const at of ['medicine','altar','map','scroll']) search(n,at);
    assert.equal(drama(n).challenge.id,id);
    return {at:'scroll',step:pos(n).step,clue:id};
  }
  const abandoned = unlock(second);
  act(second,'solve',{...abandoned,answer:'000'});
  act(second,'leaveSite',abandoned);
  const win = unlock(first);
  act(first,'solve',{...win,answer:'374'});
  assert.ok(drama(first).evidence.some(e=>e.id===id && e.unique));
  assert.equal(drama(first).receipt.arrange,false);
  act(first,'leaveSite',win);
  const empty = reveal(second,'scroll');
  assert.ok(drama(second).detail.spent);
  assert.equal(drama(second).challenge,undefined);
  assert.throws(()=>act(second,'solve',{...empty,clue:id,answer:'374'}));
  assert.equal(g.data.evidence.filter(e=>e.id===id).length,1);
  assert.equal(drama(second).call,true);
  act(first,'offer',{target:second,clue:id});
  act(second,'exchange',{decision:'accept',token:drama(second).offer.token});
  assert.ok(!drama(first).evidence.some(e=>e.id===id));
  assert.ok(drama(second).evidence.some(e=>e.id===id));
  assert.ok(!drama(second).detail.spent);
  assert.equal(g.data.evidence.filter(e=>e.id===id).length,1);
  act(second,'leaveSite',empty);
  getPack(inn.id).restore(g);
  const again = reveal(first,'scroll');
  assert.ok(drama(first).detail.spent);
  assert.throws(()=>act(first,'take',again));
  due('discuss');
  assert.throws(()=>act(first,'exhibit',{clue:id}));
  act(second,'exhibit',{clue:id});
  assert.equal(drama(first).shown[0].no,second);
});

test('public chapter prompts do not supply a suspect, a decisive time, a private item or a solution', () => {
  for (const story of [book,inn]) {
    const { start, due, watch, view, g } = setup(4,false,story);
    start();
    watch(-1);
    const drama = n => view(n).me.drama;
    for (const [i,chapter] of story.acts.entries()) {
      const prompts = [chapter.title,chapter.scene[0][0],chapter.lead,chapter.question,chapter.fallback];
      for (const text of prompts) {
        assert.doesNotMatch(text,/\d\d:\d\d|17\s*号|第二个人|迟到的呼救|洪二郎|两座洪|夜班|短匕|短衫|反光|铜扣|针脚|鞋印|衣柜|门牌|寄存|袖口|[0-9]{3,}/);
        for (const c of story.cast) assert.ok(!text.includes(c.name),text);
      }
      for (const no of [-1,1,2,3,4]) {
        assert.equal(drama(no).question,chapter.lead);
        assert.ok(!JSON.stringify(drama(no)).includes(chapter.question));
      }
      due('discuss');
      for (const no of [-1,1,2,3,4]) {
        const d = drama(no);
        assert.equal(d.question,chapter.question);
        assert.equal(d.reports.at(-1).text,chapter.fallback);
        assert.equal(d.shown.length,0);
        assert.ok(!JSON.stringify(d).includes(story.acts[i+1]?.title ?? 'no-future-title'));
      }
      if (i < 2) { due('scene'); due('explore'); }
    }
    due('ballot');
    assert.equal(drama(1).question,undefined);
    assert.equal(g.phase,'ballot');
  }
});

test('the inn keeps the tools, specialist powers and notes separate across handoffs and reloads', () => {
  const { start, due, act, reveal, visit, identity, view, g } = setup(4,false,inn);
  start();
  const collector = identity('porter'), maker = identity('fighter'), expert = identity('brother');
  const drama = n => view(n).me.drama;
  const evidence = (n,id) => drama(n).evidence.find(c => c.id === id);
  function take(n, at, tool) {
    const point = reveal(n,at);
    assert.equal(drama(n).detail.tool,tool);
    assert.equal(drama(n).detail.needs,undefined);
    act(n,'take',{...point,tool});
    act(n,'leaveSite',point);
  }
  const accept = n => act(n,'exchange',{token:drama(n).offer.token,decision:'accept'});
  due('discuss'); due('scene'); due('explore');
  take(collector,'laundry');
  take(collector,'medicine');
  take(maker,'medicine');
  assert.equal(evidence(collector,'doses').unique,false);
  assert.equal(evidence(maker,'doses').unique,false);
  take(maker,'sabre');
  take(maker,'cabinet','scabbard');
  assert.ok(evidence(maker,'gem') && !evidence(maker,'cloth'));
  take(expert,'ink');
  take(expert,'pillow','portrait');
  assert.ok(evidence(expert,'contract') && !evidence(expert,'doses'));
  due('discuss'); due('scene'); due('explore');
  take(collector,'books');
  assert.ok(evidence(collector,'pawn') && !evidence(collector,'register'));
  take(collector,'shed');
  const blocked = reveal(collector,'mud');
  assert.match(drama(collector).detail.needs,/蔡思娘/);
  assert.throws(() => act(collector,'take',{...blocked,tool:'clay'}));
  act(collector,'leaveSite',blocked);
  const target = reveal(maker,'mud');
  visit(expert,'well');
  assert.throws(() => act(collector,'offer',{clue:'clay',target:expert}),/能使用/);
  act(collector,'offer',{clue:'clay',target:maker});
  assert.throws(() => act(maker,'take',{...target,tool:'clay'}));
  accept(maker);
  assert.equal(drama(maker).detail.tool,'clay');
  assert.throws(() => act(maker,'take',{...target,tool:'hook'}));
  act(maker,'take',{...target,tool:'clay'});
  assert.ok(evidence(maker,'clay').record && evidence(maker,'print').item);
  assert.ok(!evidence(collector,'clay'));
  assert.throws(() => act(maker,'offer',{clue:'clay',target:collector}));
  act(maker,'leaveSite',target);
  const tip = reveal(collector,'privy');
  assert.throws(() => act(collector,'power',tip));
  act(collector,'take',tip);
  act(collector,'leaveSite',tip);
  const before = reveal(maker,'privy');
  assert.ok(drama(maker).detail.spent);
  act(maker,'power',before);
  assert.ok(drama(maker).profile.powers[0].reward && !evidence(maker,'tip'));
  assert.throws(() => act(maker,'power',before));
  act(maker,'leaveSite',before);
  act(collector,'offer',{clue:'tip',target:expert});
  accept(expert);
  take(collector,'bed');
  const blade = reveal(expert,'blade');
  act(expert,'power',blade);
  assert.ok(evidence(collector,'sword').unique && drama(expert).profile.powers[0].reward);
  assert.ok(!evidence(expert,'sword'));
  act(expert,'leaveSite',blade);
  const loaded = JSON.parse(JSON.stringify(g));
  getPack(inn.id).restore(loaded);
  const reloaded = getPack(inn.id).project(loaded,loaded.seats[maker-1]).drama;
  assert.ok(reloaded.evidence.some(c => c.id==='clay' && c.record && !c.item));
  assert.ok(reloaded.profile.powers[0].reward);
  take(expert,'drawer','tip');
  take(maker,'kitchen','print');
  assert.ok(evidence(expert,'plum') && evidence(maker,'heel'));
  assert.ok(!JSON.stringify(drama(collector)).includes(drama(maker).profile.powers[0].reward));
});

test('map pointers are explicit public sites, limited to one per living player and discussion', () => {
  for (const story of [book,inn]) {
    const { start, act, due, view, watch, g } = setup(4,false,story);
    start();
    watch(-1);
    const [a,b] = story.maps[0].places;
    const point = (no,at) => act(no,'pointMap',{at,text:'不要转发'});
    const pointers = n => view(n).me.drama.pointers;
    assert.throws(() => point(1,a.id));
    assert.equal(pointers(-1),undefined);
    due('discuss');
    assert.throws(() => point(-1,a.id));
    assert.throws(() => point(1,'private'));
    assert.throws(() => point(1,{id:b.id}));
    point(1,a.id);
    point(2,b.id);
    assert.deepEqual(pointers(-1),[{no:1,at:a.id},{no:2,at:b.id}]);
    assert.deepEqual(pointers(3),pointers(-1));
    point(1,b.id);
    assert.equal(pointers(3).length,2);
    point(2,null);
    assert.deepEqual(pointers(2),[{no:1,at:b.id}]);
    getPack(story.id).disconnect(g,1);
    assert.deepEqual(pointers(-1),[]);
    point(3,a.id);
    due('scene'); due('explore');
    assert.equal(pointers(2),undefined);
    due('discuss');
    assert.deepEqual(pointers(-1),[]);
  }
});

test('alternate tools require the actual specialist and open a single shared original', () => {
  for (const story of [book,inn]) for (const both of [false,true]) {
    const { start, due, act, reveal, identity, visit, view, g } = setup(4,false,story);
    const clues = story.acts[1].clues;
    const find = id => clues.find(c => c.id === id);
    const goal = clues.find(c => c.alternatives);
    const first = find(goal.needs), spare = find(goal.alternatives[0]);
    start();
    due('discuss'); due('scene'); due('explore');
    const specialist = identity(spare.forRole), other = identity(story.culprit);
    const me = n => view(n).me.drama;
    function obtain(no,item,tool) {
      const point = reveal(no,item.at);
      act(no,'take',{...point,tool});
      act(no,'leaveSite',point);
    }
    obtain(other,spare);
    const denied = reveal(other,goal.at);
    assert.equal(me(other).detail.tools,undefined);
    assert.throws(() => act(other,'take',{...denied,tool:spare.id}));
    act(other,'leaveSite',denied);
    if (both) obtain(specialist,first);
    const target = reveal(specialist,goal.at);
    visit(other,goal.at);
    act(other,'offer',{target:specialist,clue:spare.id});
    assert.throws(() => act(specialist,'take',{...target,tool:spare.id}));
    act(specialist,'exchange',{token:me(specialist).offer.token,decision:'accept'});
    assert.deepEqual(me(specialist).detail.tools,both ? [first.id,spare.id] : [spare.id]);
    assert.throws(() => act(specialist,'take',target));
    if (!both) assert.throws(() => act(specialist,'take',{...target,tool:first.id}));
    act(specialist,'take',{...target,tool:spare.id});
    act(specialist,'leaveSite',target);
    if (!both) obtain(other,first);
    const empty = reveal(other,goal.at);
    assert.ok(me(other).detail.spent && !me(other).detail.tools);
    assert.throws(() => act(other,'take',{...empty,tool:first.id}));
    assert.equal(g.data.evidence.filter(e => e.id===goal.id).length,1);
  }
});

test('legacy cover notes migrate once and cannot disclose their private text in discussion', () => {
  for (const story of [inn,book]) {
    const { start, g, identity, view, act, due, reveal } = setup(4,false,story);
    start();
    const no = identity(story.culprit);
    const seat = g.seats[no-1], cover = story.cast.find(c => c.id === story.culprit).tasks[0];
    seat.requiredDone = true;
    seat.notes = [{id:story.culprit+'-required',round:1,text:'旧版私密信息'}];
    const pack = getPack(story.id);
    pack.restore(g); pack.restore(g);
    const profile = view(no).me.drama.profile;
    assert.deepEqual(profile.tasks.map(t => t.done),[true,false]);
    assert.equal(profile.tasks[0].reward,cover.reward);
    assert.equal(seat.notes.length,1);
    const target = reveal(no,cover.at);
    assert.throws(() => act(no,'personal',target));
    due('discuss');
    act(no,'exhibit',{clue:story.culprit+'-cover'});
    const other = view(no%4+1).me.drama;
    assert.equal(other.shown[0].text,cover.proof);
    assert.ok(!JSON.stringify(other).includes(cover.reward));
    assert.ok(!JSON.stringify(other).includes('旧版私密信息'));
  }
});

test('a single stored original cannot prevent the other investigators solving the fixed puzzles', () => {
  for (const story of [inn,book]) for (const chapter of story.acts) {
    const byId = id => chapter.clues.find(c=>c.id===id);
    const shared = chapter.clues.filter(c=>!c.unique);
    for (const c of chapter.clues.filter(c=>c.unique)) {
      const reached = new Set();
      for (const step of chapter.clues) {
        if (c !== step && [].concat(step.needs || []).every(id => reached.has(id))) reached.add(step.id);
      }
      assert.ok(shared.every(t => reached.has(t.id)),c.id);
      if (chapter.traceCall && chapter.traceCall !== c.id) assert.ok(reached.has(chapter.traceCall),c.id);
      if (story.callCount) {
        assert.ok(shared.length >= story.callCount && shared.some(t => chapter.keys.includes(t.id)));
      }
      if (c.forRole) assert.ok(story.cast.slice(0, story.min).some(r => r.id === c.forRole));
      for (const step of chapter.clues.filter(t=>t.puzzle)) {
        assert.ok(step.needs.every(id=>!byId(id).unique));
      }
    }
  }
});

test('portable originals are the majority in each book and puzzle inputs remain independently accessible', () => {
  for (const script of [inn,book]) {
    const all = script.acts.flatMap(a=>a.clues);
    assert.ok(all.filter(c=>c.unique).length>all.length/2);
    for (const a of script.acts) {
      for (const c of a.clues) {
        if (c.item || c.forRole) assert.ok(c.unique,c.id);
        if (c.unique) assert.ok(!c.readOpen,c.id);
        if (!c.unique || c.puzzle) {
          for (const input of [].concat(c.needs||[])) assert.ok(!a.clues.find(v=>v.id===input).unique,input);
        }
      }
    }
  }
});

test('a solved lock stays open to everyone until restored, and re-solving cannot duplicate rewards', () => {
  const {g,act,start,reveal,view,watch,visit,inspect} = setup(4,false,inn);
  start();
  watch(-1);
  const me = i => view(i).me.drama;
  for (const at of ['gong','lamp','privy']) act(1,'take',reveal(1,at));
  const place = reveal(1,'palm');
  act(1,'take',place);
  const answer = {...place,clue:'timer',answer:'269'};
  assert.ok(me(1).challenge && me(1).locations.includes('palm'));
  assert.ok(!me(-1).scenery.some(v=>v.at==='palm'));
  act(1,'solve',answer);
  const serial = me(1).receipt.serial;
  assert.ok(me(-1).scenery.some(v=>v.at==='palm'));
  assert.deepEqual(me(-1).scenery,me(1).scenery);
  act(1,'leaveSite',place);
  const open = reveal(2,'palm');
  assert.ok(me(2).detail.open && me(2).detail.exposed && !me(2).detail.lock);
  assert.equal(me(2).detail.needs,undefined);
  assert.ok(me(2).locations.includes('palm'));
  assert.throws(()=>act(2,'solve',{...answer,...open}));
  act(2,'take',open);
  assert.ok(!me(2).challenge);
  assert.deepEqual(me(2).evidence.map(e=>e.id),['timer']);
  assert.equal(me(1).activities[0].spot,undefined);
  assert.match(me(1).activities[0].text,/已经露出/);
  act(2,'arrange',{...open,leaveOpen:false,serial:me(2).receipt.serial});
  assert.ok(!me(-1).scenery.some(v=>v.at==='palm'));
  assert.ok(me(1).confirmed.includes('palm') && me(2).confirmed.includes('palm'));
  act(2,'leaveSite',open);
  const third = reveal(3,'palm');
  assert.ok(me(3).detail.needs);
  assert.throws(()=>act(3,'take',third));
  act(3,'leaveSite',third);

  visit(1,'palm');
  inspect(1);
  assert.equal(me(1).detail.open,false);
  assert.throws(()=>act(1,'arrange',{...place,leaveOpen:true,serial}));
  for (const leaveOpen of [false,true]) {
    act(1,'uncover',place);
    assert.ok(me(1).detail.lock);
    act(1,'confirmSite',place);
    assert.equal(me(1).challenge.id,'timer');
    assert.equal(me(1).challenge.mistakes,0);
    act(1,'solve',answer);
    assert.equal(me(1).receipt.serial,serial);
    const review = me(1).detail.review;
    assert.ok(review>serial);
    assert.throws(()=>act(1,'arrange',{...place,leaveOpen,serial}));
    act(1,'arrange',{...place,leaveOpen,serial:review});
    assert.throws(()=>act(1,'arrange',{...place,leaveOpen,serial:review}));
    assert.equal(g.data.traces.timer,leaveOpen);
    assert.equal(me(-1).scenery.some(e=>e.at==='palm'),leaveOpen);
  }
  assert.equal(g.data.evidence.filter(e=>e.id==='timer').length,2);
  act(1,'leaveSite',place);
  const last = reveal(4,'palm');
  act(4,'take',last);
  assert.deepEqual(me(4).confirmed,['palm']);
});

test('a gift cannot bypass a restored lock or stand in for checking the scene', () => {
  const {g,act,start,search,pos,view,reveal} = setup(4,false,inn);
  start();
  const me = i => view(i).me.drama;
  for (const at of ['gong','lamp','privy','palm']) search(1,at);
  const place = {at:'palm',step:pos(1).step};
  act(1,'solve',{...place,clue:'timer',answer:'269'});
  act(1,'arrange',{...place,leaveOpen:false,serial:me(1).receipt.serial});
  act(1,'leaveSite',place);
  for (const at of ['gong','lamp','privy','palm']) search(2,at);
  assert.equal(me(2).challenge.id,'timer');
  act(1,'offer',{target:2,clue:'timer'});
  act(2,'exchange',{decision:'accept',token:me(2).offer.token});
  assert.equal(me(2).challenge.id,'timer');
  assert.ok(me(2).locations.includes('palm'));
  act(2,'solve',{...place,step:pos(2).step,clue:'timer',answer:'269'});
  assert.ok(me(2).detail.review);
  assert.equal(g.data.evidence.filter(e=>e.id==='timer').length,2);
  assert.ok(me(2).confirmed.includes('palm'));
  getPack(inn.id).restore(g);
  const empty = reveal(3,'palm');
  assert.ok(me(3).detail.exposed);
  act(3,'leaveSite',empty);
});

test('every seat can confirm every public point across both scripts, even with all originals withheld', () => {
  for (const story of [book,inn]) {
    const {g,start,due,view,act,identity,watch,reveal,vote} = setup(story.max,false,story);
    const me = n => view(n).me.drama;
    start();
    watch(-1);
    const rooms = story.maps.map(m=>m.id);
    for (const [index,chapter] of story.acts.entries()) {
      if (index) { due('scene'); due('explore'); }
      for (const c of chapter.clues) {
        const owner = ['print','heel','clay'].includes(c.id) ? identity('fighter') :
          ['tip','plum'].includes(c.id) ? identity('brother') :
          ['lamp','photo'].includes(c.id) ? identity('press') : 1;
        const target = reveal(owner,c.at);
        assert.equal(me(owner).detail.action,'take');
        assert.throws(()=>act(owner,'confirmSite',target));
        act(owner,'take',{...target,tool:me(owner).detail.tool});
        if (c.puzzle) act(owner,'solve',{...target,clue:c.id,answer:c.puzzle.answer});
        const {receipt} = me(owner);
        assert.equal(receipt.arrange,!c.observation && !c.unique && !c.irreversible && !c.consumes,c.id);
        if (!receipt.arrange) {
          assert.throws(()=>act(owner,'arrange',{...target,leaveOpen:false,serial:receipt.serial}));
          assert.equal(g.data.traces?.[c.id],c.observation ? undefined : true);
        }
        act(owner,'leaveSite',target);
        for (const s of g.seats.filter(s=>s.no!==owner)) {
          const n = s.no;
          const second = reveal(n,c.at);
          const before = me(n);
          assert.ok(before.locations.includes(c.at),c.id);
          assert.equal(before.detail.action,c.unique ? 'confirmSite' : 'take',c.id);
          assert.ok(!before.detail.lock && !before.detail.needs && !before.detail.tool,c.id);
          act(n,before.detail.action,second);
          assert.ok(me(n).confirmed.includes(c.at),c.id);
          assert.equal(me(n).challenge,undefined);
          if (c.unique) {
            assert.deepEqual(me(n).evidence,before.evidence);
            assert.equal(me(n).detail.review,undefined);
            assert.ok(!JSON.stringify(me(n)).includes(c.text));
          }
          act(n,'leaveSite',second);
        }
        assert.equal(g.data.evidence.filter(e=>e.id===c.id).length,c.unique ? 1 : story.max);
      }
      getPack(story.id).restore(g);
      due('discuss');
      for (const s of g.seats) {
        assert.deepEqual(me(s.no).panoramas,rooms);
        assert.deepEqual(me(s.no).scenery,me(-1).scenery);
        for (const {done,total} of Object.values(me(s.no).counts)) assert.equal(done,total);
      }
    }
    due('ballot');
    vote();
    assert.equal(g.phase,'end');
    assert.deepEqual(me(-1).panoramas,rooms);
  }
});

test('moving an outer cover can reveal a lock without giving away its contents', () => {
  const { start, due, visit, reveal, watch, act, view } = setup(4,false,inn);
  start();
  watch(-1);
  const me = i => view(i).me.drama;
  for (const [at,round] of [['pillow',2],['wardrobe',3]]) {
    due('discuss'); due('scene'); due('explore');
    visit(-1,at);
    const target = reveal(1,at);
    assert.ok(me(1).detail.needs);
    assert.deepEqual(me(-1).scenery,[{ at, round, preview:true }]);
    assert.throws(()=>act(1,'take',target));
    assert.equal(me(1).evidence.length,0);
    assert.ok(!me(1).confirmed.includes(at));
    act(1,'leaveSite',target);
    assert.deepEqual(me(-1).scenery,[]);
  }
});

test('the bed, blade and pigeon loft show separate actions to nearby players and ghosts', () => {
  const { start, identity, reveal, visit, inspect, watch, act, due, view } = setup(4,false,inn);
  start();
  watch(-1);
  const brother = identity('brother'), porter = identity('porter');
  const seen = n => view(n).me.drama.scenery;
  visit(-1,'blade');
  visit(porter,'bed');
  const blade = reveal(brother,'blade');
  assert.deepEqual(seen(-1),[{ at:'blade', round:1, secondary:true, preview:true }]);
  assert.deepEqual(seen(porter),seen(-1));
  act(brother,'power',blade);
  assert.deepEqual(seen(-1),[]);
  act(brother,'leaveSite',blade);
  visit(-1,'cage');
  const cage = reveal(porter,'cage');
  assert.deepEqual(seen(-1),[{ at:'cage', round:1, secondary:true, preview:true }]);
  assert.deepEqual(seen(brother),[]);
  act(porter,'personal',cage);
  assert.deepEqual(seen(-1),[{ at:'cage', round:1, secondary:true }]);
  act(porter,'leaveSite',cage);
  for (let i=0;i<2;i++) { due('discuss'); due('scene'); due('explore'); }
  visit(-1,'bed');
  visit(porter,'bed');
  visit(brother,'bed');
  inspect(brother);
  assert.deepEqual(seen(-1),[]);
  const bed = reveal(brother,'bed');
  assert.deepEqual(seen(-1),[{ at:'bed', round:3, preview:true }]);
  assert.deepEqual(seen(porter),seen(-1));
  act(brother,'leaveSite',bed);
  assert.deepEqual(seen(-1),[]);
  act(brother,'take',reveal(brother,'bed'));
  assert.deepEqual(seen(-1),[{ at:'bed', round:3 }]);
  act(brother,'leaveSite',bed);
  inspect(porter);
  assert.match(view(porter).me.drama.detail.revisit,/床幔.*木格.*空/);
  assert.deepEqual(seen(porter),seen(-1));
});

test('uncommitted previews vanish on leave or timeout, and an expired decision cannot undo a later find', () => {
  const {g,start,act,reveal,inspect,watch,view,time,wait} = setup();
  const me = n => view(n).me.drama;
  start();
  watch(-1);
  const first = reveal(1,'desk');
  assert.deepEqual(me(-1).scenery,[{at:'desk',round:1,preview:true}]);
  assert.deepEqual(me(1).scenery,me(2).scenery);
  assert.equal(me(1).counts.foyer.done,0);
  act(1,'leaveSite',first);
  assert.deepEqual(me(-1).scenery,[]);
  reveal(1,'desk');
  wait(76000);
  pack.expire(g,time());
  assert.deepEqual(me(-1).scenery,[]);
  assert.equal(me(1).counts.foyer.done,0);
  act(1,'take',reveal(1,'desk'));
  const old = {...first,serial:me(1).receipt.serial,leaveOpen:false};
  act(1,'leaveSite',first);
  inspect(1);
  assert.throws(()=>act(1,'arrange',old));
  act(1,'confirmSite',first);
  const review = me(1).detail.review;
  act(1,'leaveSite',first);
  const second = reveal(2,'desk');
  act(2,'take',second);
  act(2,'leaveSite',second);
  inspect(1);
  assert.throws(()=>act(1,'arrange',{...old,serial:review}));
  assert.equal(g.data.traces.impact,true);
  assert.equal(me(1).counts.foyer.done,1);
});

test('restoring old snapshots credits finders, preserves restored sites and rejects undoing destruction', () => {
  const {g,start,act,view,reveal} = setup(4,false,inn);
  start();
  const place = reveal(1,'gong');
  act(1,'take',place);
  act(1,'arrange',{...place,serial:view(1).me.drama.receipt.serial,leaveOpen:false});
  act(1,'offer',{target:2,clue:'bells'});
  act(2,'exchange',{decision:'accept',token:view(2).me.drama.offer.token});
  act(1,'take',reveal(1,'well'));
  for (const s of g.seats) delete s.surveyed;
  g.data.traces.hook = false;
  getPack(inn.id).restore(g);
  assert.equal(g.data.traces.bells,false);
  assert.equal(g.data.traces.hook,true);
  assert.deepEqual(g.seats[0].surveyed,['bells','hook']);
  assert.deepEqual(g.seats[1].surveyed,[]);
  const at = reveal(2,'gong');
  assert.equal(view(2).me.drama.detail.action,'confirmSite');
  act(2,'confirmSite',at);
  assert.ok(view(2).me.drama.detail.review);
  assert.equal(g.data.evidence.filter(e=>e.id==='bells').length,2);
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
    assert.deepEqual(view(1).me.drama.concluded,[]);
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
  search(2,'desk');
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

test('a private inspection beside an untouched public prop does not preview or claim it', () => {
  for (const [story,skill,at] of [[book,'repair','clock'],[inn,'fighter','seal']]) {
    const { start, identity, visit, inspect, act, pos, view } = setup(4,false,story);
    start();
    const owner=identity(skill), peer=owner===1 ? 2 : 1;
    const drama=n=>view(n).me.drama;
    visit(owner,at);
    visit(peer,at);
    inspect(owner);
    const target={at,step:pos(owner).step};
    assert.equal(drama(owner).detail.open,false);
    assert.throws(()=>act(peer,'personal',target));
    act(owner,'personal',target);
    assert.equal(drama(owner).detail.open,false);
    assert.equal(drama(owner).evidence.length,1);
    assert.equal(drama(owner).profile.tasks.find(t=>t.at===at).done,true);
    // Removing the letter leaves its own trace, without turning the watch over.
    assert.deepEqual(drama(peer).scenery,at==='clock' ? [{at,round:1,secondary:true}] : []);
    assert.throws(()=>act(owner,'personal',target));
    assert.throws(()=>act(owner,'take',target));
    act(owner,'leaveSite',target);
    inspect(peer);
    assert.equal(drama(peer).detail.open,false);
    assert.equal(drama(peer).detail.spent,false);
  }
});

test('rain uses the actual cast for live lines, substituted speakers and the transcript', () => {
  for (const size of [4,5,6]) {
    const { g,act,due,view }=setup(size,false);
    const me=()=>view(1).me.drama;
    for (const s of g.seats) act(s.no,'ready',{ready:true});
    due('opening'); due('read');
    for (const s of g.seats) act(s.no,'seen');
    for (const [i,name,min] of [[0,'黎音',5],[1,'顾伯',6]]) {
      const lines=me().lines;
      assert.equal(lines.filter(([who])=>who===name).length,Number(size>=min));
      if (i===1) assert.equal(lines[1][0],size===6?'顾伯':book.acts[1].scene[1][0]);
      assert.equal(me().recap.length,i+1);
      due('explore');
      assert.deepEqual(me().recap.at(-1).lines,lines);
      if (!i) { due('discuss'); due('scene'); }
    }
  }
});

test('the backup key still works after the projectionist is voted out and the first key is hidden', () => {
  const { start,identity,due,vote,act,reveal,view }=setup(4,true);
  start();
  due('discuss'); due('ballot'); vote(identity('projection')); due('scene'); due('explore');
  const other=identity('tickets'), culprit=identity(book.culprit);
  for (const [n,at] of [[culprit,'ticket'],[other,'projector']]) {
    const target=reveal(n,at);
    act(n,'take',target);
    act(n,'leaveSite',target);
  }
  const target=reveal(other,'locker');
  assert.deepEqual(view(other).me.drama.detail.tools,['service']);
  act(other,'take',{...target,tool:'service'});
  assert.ok(view(other).me.drama.evidence.some(e=>e.id==='ledger'));
});

test('a hidden tool leaves limited, private observations, never the full evidence', () => {
  for (const [story,pairs] of [[inn,[['shed','kitchen','heel'],['privy','drawer','plum']]], [book,[['safelight','tray','photo']]]]) {
    const { start,due,identity,reveal,view,act }=setup(4,false,story);
    start();
    for(let round=1;round<3;round++) { due('discuss'); due('scene'); due('explore'); }
    const thief=identity(story.culprit), reader=identity(story===inn?'hostess':'press');
    for (const [source,at,id] of pairs) {
      const tool=reveal(thief,source);
      act(thief,'take',tool);
      act(thief,'leaveSite',tool);
      const target=reveal(reader,at);
      const c=story.acts[2].clues.find(c=>c.id===id);
      const mine=view(reader).me.drama;
      assert.ok(mine.detail.needs.includes(c.glance));
      assert.ok(!mine.detail.needs.includes(c.text));
      assert.ok(!JSON.stringify(view(thief)).includes(c.glance));
      assert.throws(()=>act(reader,'take',target));
      assert.ok(!view(reader).me.drama.evidence.some(e=>e.id===id));
      act(reader,'leaveSite',target);
    }
  }
});

test('inn puzzles are solvable from each chapter alone and hints do not reveal held-back originals', () => {
  const { start,due,identity,act,view,reveal,wait }=setup(4,false,inn);
  start();
  const n=identity('brother'), owner=identity(inn.culprit);
  const me=()=>view(n).me.drama;
  const cn=s=>'零一二三四五六七八九十'.indexOf(s);
  const evidence=id=>me().evidence.find(e=>e.id===id).text;
  const codes=[
    () => {
      const tags=Object.fromEntries(Array.from(evidence('bells').matchAll(/([东南西])廊[^，。]+?为(.)/g),m=>[m[1],cn(m[2])]));
      assert.match(evidence('lamps'),/东廊.*点亮时，南廊.*已经燃着/);
      assert.match(evidence('threshold'),/最后点亮的是西廊/);
      const orders=['东南西','东西南','南东西','南西东','西东南','西南东'].filter(s=>s.endsWith('西') && s.indexOf('南')<s.indexOf('东'));
      assert.equal(orders.length,1);
      return Array.from(orders[0],k=>tags[k]).join('');
    },
    () => {
      const map=evidence('routes');
      const stops=Array.from(map.matchAll(/往(北岭|燕矶山)，(.)驿/g),m=>cn(m[2]));
      const months=[cn(evidence('tablets').match(/北岭.*十年前(.)月/)[1]),cn(map.match(/燕矶山寨破于十年前(.)月/)[1])];
      assert.match(map,/先亡一寨.*后亡一寨.*两数之差/);
      assert.ok(months[0]>0 && months[0]<months[1]);
      return stops.join('')+Math.abs(stops[1]-stops[0]);
    },
    () => {
      const key=Object.fromEntries(Array.from(evidence('stitches').matchAll(/([黄白青])线绣成[^。]+?记(.)/g),m=>[m[1],cn(m[2])]));
      const basin=evidence('labels');
      assert.match(basin,/末格用前三数之和的个位/);
      const digits=basin.match(/从贴腕处向外依次为([黄白青、]{5})/)[1].split('、').map(k=>key[k]);
      assert.ok(!me().evidence.some(e=>e.id==='scrap'));
      return digits.join('')+digits.reduce((a,b)=>a+b)%10;
    },
  ];
  for (const [i,chapter] of inn.acts.entries()) {
    if(i) { due('discuss'); due('scene'); due('explore'); }
    const lock=chapter.clues.find(c=>c.puzzle);
    if(i===1) {
      const map=chapter.clues.find(c=>c.id==='routes');
      const surveyed=reveal(n,map.at);
      act(n,'take',surveyed);
      const entry=me().evidence.find(e=>e.id===map.id);
      assert.ok(entry);
      assert.doesNotMatch(JSON.stringify(entry),/同姓|同一个姓|北岭洪|洪氏|两家洪/);
      act(n,'leaveSite',surveyed);
      const closed=reveal(n,lock.at);
      assert.match(me().detail.needs,/东厢香案上供着牌位，得先去看看写着哪家香火、哪天上的香。/);
      assert.doesNotMatch(me().detail.needs,/同一个姓|洪氏|北岭|燕矶/);
      act(n,'leaveSite',closed);
    }
    for(const id of lock.needs) {
      if (me().evidence.some(e=>e.id===id)) continue;
      const point=reveal(n,chapter.clues.find(c=>c.id===id).at);
      act(n,'take',point); act(n,'leaveSite',point);
    }
    const point=reveal(n,lock.at);
    act(n,'take',point);
    const solve=answer=>act(n,'solve',{...point,clue:lock.id,answer});
    assert.equal(me().challenge.solution,undefined);
    if(i===2) {
      solve('0000'); wait(3000); solve('0000'); wait(3000);
      assert.equal(me().challenge.hint,'从贴腕处向外读，依次是二白一黄。末格留不下两位数。');
      assert.equal(me().challenge.solution,undefined);
    }
    solve(codes[i]());
    assert.ok(evidence(lock.id));
    act(n,'leaveSite',point);
  }
  const heel=inn.acts[2].clues.find(c=>c.id==='heel');
  assert.match(heel.text,/东厢夜班旧公鞋.*东厢记号.*混穿.*缺角.*间距/);
  assert.match(heel.glance,/东厢夜班旧公鞋.*没法核对/);
  assert.doesNotMatch([heel.text,heel.story,heel.glance].join(''),/洪江水|水字|“水”|实名/);
  const defense=view(owner).me.drama.profile.question;
  assert.match(defense,/灶间旧公鞋.*思娘.*红生.*平票/);
  assert.ok(!JSON.stringify(view(n)).includes(defense));
});

function campusTable(interim=false) {
  const t=setup(5,interim,campus);
  t.start();
  const me=n=>t.view(n).me.drama;
  const take=(n,at,tool)=>{
    const point=t.reveal(n,at);
    t.act(n,'take',{...point,tool});
    return point;
  };
  function find(n,at) {
    t.act(n,'leaveSite',take(n,at));
  }
  function next(target=0) {
    t.due('discuss');
    if(interim) {
      t.due('ballot');
      t.vote(target);
    }
    t.due('scene');
    t.due('explore');
  }
  return {...t,me,take,find,next};
}

test('campus witness accounts, watch and closing account agree without giving away a hidden watch',()=>{
  const role=id=>campus.cast.find(p=>p.id===id);
  const clue=id=>campus.acts.flatMap(a=>a.clues).find(c=>c.id===id);
  const light=role('wangMian').powers.find(p=>p.id==='insight');
  for (const text of [light.proof,light.reward,role('wangMian').story,role('zhaoYue').story])
    assert.match(text,/23:24/);
  const scene=role(campus.culprit);
  const minute='23:34';
  assert.doesNotMatch(JSON.stringify(campus),/未接来电|老陈回拨|拨给门卫室/);
  const shared=campus.acts.flatMap(a=>a.clues).filter(k=>!k.unique);
  assert.doesNotMatch(JSON.stringify(shared),/23:34/);
  const assay=role('wangMian').powers.find(p=>p.id==='power');
  assert.doesNotMatch(assay.reward,/绝不会让人脸上留下|致命粉末/);
  assert.doesNotMatch(clue('powderMatch').text,/死亡微笑|本案虚构/);
  assert.doesNotMatch(clue('powderMatch').thoughts.noteTorn,/半张|纸角|说明书/);
  assert.doesNotMatch(clue('powderMatch').thoughts.toiletLid,/反光|封盖|铝箔/);
  assert.doesNotMatch(role('haoNing').powers.find(p=>p.id==='insight').reward,/平底鞋|高跟鞋/);
  for (const text of [clue('campusWatch').text,scene.story,scene.secret,
    scene.timeline.find(([time])=>time.startsWith('23:33'))[1],campus.truth.join('\n')]) {
    assert.ok(text.includes(minute));
    assert.doesNotMatch(text,/23:35/);
  }
});

test('campus keeps legible numbers private while a unique prop is being inspected',()=>{
  const {me,reveal,act,next,identity,watch}=campusTable();
  watch(-1);
  const n=identity('linXia'), peer=identity('haoNing');
  for(const round of [1,3]) {
    if (round===3) { next(); next(); }
    const spot=reveal(n,'cpGrass');
    const shown=i=>me(i).scenery.some(v=>v.at==='cpGrass'&&v.round===round&&v.preview);
    assert.ok(shown(n));
    assert.ok(!shown(peer) && !shown(-1));
    act(n,'take',spot);
    assert.ok(!shown(n));
    act(n,'leaveSite',spot);
  }
});

test('campus has five private scripts, no public answers, and a silent spectator',()=>{
  const pack=getPack('campus');
  assert.equal(pack.defaults(5).interim,false);
  assert.equal(pack.schema(5).presets.length,1);
  assert.throws(()=>pack.defaults(4));
  const {g,watch,me,view,find,identity}=campusTable();
  watch(-1);
  assert.equal(me(-1).profile,undefined);
  assert.equal(g.seats.length,5);
  const publicBook=JSON.stringify(pack.schema(5));
  for(const role of campus.cast) {
    const n=identity(role.id);
    const file=me(n).profile;
    assert.ok(file.story.split('\n').length>=8);
    assert.equal(file.impressions.length,4);
    assert.equal(file.tasks.length,2);
    assert.equal(file.powers.length,2);
    assert.ok(!publicBook.includes(role.secret));
    for(const other of g.seats) if(other.no!==n) assert.ok(!JSON.stringify(view(other.no)).includes(role.secret));
  }
  const actor=identity('linXia');
  find(actor,'cpGrass');
  assert.ok(me(actor).evidence.some(e=>e.id==='campusWatch'));
  for(const seat of [...g.seats,...g.ghosts]) if(seat.no!==actor)
    assert.doesNotMatch(JSON.stringify(view(seat.no)),/23:34/);
  for(const c of campus.acts.flatMap(a=>a.clues).filter(c=>c.puzzle)) {
    assert.ok(!publicBook.includes(c.puzzle.answer));
    assert.ok(!publicBook.includes(c.puzzle.explain));
  }
});

test('campus missed observations can be recovered, without adding to current call count or duplicating facts',()=>{
  const {act,me,next,reveal,take,find,identity,wait}=campusTable();
  const n=identity('liChuan');
  next();
  let point=reveal(n,'cpLocker');
  assert.match(me(n).detail.needs,/布告栏/);
  assert.throws(()=>act(n,'take',point));
  act(n,'leaveSite',point);
  find(n,'cpBoard');
  assert.equal(me(n).evidence.find(c=>c.id==='campusMap').round,1);
  point=reveal(n,'cpLocker');
  assert.match(me(n).detail.needs,/音乐室/);
  assert.doesNotMatch(me(n).detail.needs,/423|黑市/);
  act(n,'leaveSite',point);
  find(n,'cpBeethoven');
  function lock(at,id,answer,tool) {
    const point=take(n,at,tool);
    const solve=code=>act(n,'solve',{...point,clue:id,answer:code});
    for(let i=1;i<=3;i++) {
      solve('0'.repeat(answer.length));
      const q=me(n).challenge;
      assert.equal(q.mistakes,i);
      assert.equal(!!q.hint,i>=2);
      assert.ok(!q.hint?.includes(answer));
      assert.equal(q.solution?.answer,i===3?answer:undefined);
      wait(3050);
    }
    solve(answer);
    assert.ok(me(n).evidence.some(c=>c.id===id));
    return point;
  }
  act(n,'leaveSite',lock('cpLocker','lockerList','423'));
  next();
  assert.ok(me(n).locations.includes('cpStall'));
  for(const [need,at] of [[/长椅/,'cpRecord'],[/隔间/,'cpStall'],[/水箱/,'cpTank'],[/门卫室/,'cpGuard']]) {
    point=reveal(n,'cpDesk');
    assert.match(me(n).detail.needs,need);
    assert.doesNotMatch(me(n).detail.needs,/2110|死亡微笑|半张纸|纸角|有东西反光|铝箔/);
    assert.equal(me(n).challenge,undefined);
    act(n,'leaveSite',point);
    find(n,at);
  }
  assert.equal(me(n).call,false);
  assert.deepEqual(me(n).evidence.slice(-4).map(c=>c.round),[1,2,2,3]);
  point=lock('cpDesk','powderMatch','2110','cottonSwab');
  assert.ok(me(n).call);
  act(n,'arrange',{...point,serial:me(n).receipt.serial,leaveOpen:false});
  act(n,'leaveSite',point);
  point=reveal(n,'cpDesk');
  act(n,'confirmSite',{...point,tool:'cottonSwab'});
  assert.equal(me(n).challenge.mistakes,0);
  act(n,'solve',{...point,clue:'powderMatch',answer:'2110'});
  assert.equal(me(n).evidence.filter(c=>c.id==='powderMatch').length,1);
});

test('campus accepts specialist handoff and leaves the shared supply available to multiple players',()=>{
  const {act,me,next,find,take,identity,visit,reveal}=campusTable();
  const specialist=identity('wangMian'), peer=identity('liChuan');
  next(); next();
  for(const n of [specialist,peer]) for(const at of ['cpRecord','cpStall','cpTank']) find(n,at);
  find(peer,'cpKit');
  const blocked=reveal(peer,'cpDesk');
  assert.match(me(peer).detail.needs,/王勉/);
  assert.match(me(peer).detail.needs,/门卫室/);
  assert.throws(()=>act(peer,'take',{...blocked,tool:'testKit'}));
  act(peer,'leaveSite',blocked);
  visit(specialist,'cpDrawer');
  act(peer,'offer',{target:specialist,clue:'testKit'});
  assert.ok(!me(specialist).evidence.some(e=>e.id==='testKit'));
  act(specialist,'exchange',{decision:'accept',token:me(specialist).offer.token});
  assert.ok(!me(peer).evidence.some(e=>e.id==='testKit'));
  for(const n of [specialist,peer]) find(n,'cpGuard');
  const point=take(specialist,'cpDesk','testKit');
  assert.deepEqual(me(specialist).challenge.materials,['bodySmile','toiletLid','noteTorn','testKit']);
  act(specialist,'solve',{...point,clue:'powderMatch',answer:'2110'});
  act(specialist,'leaveSite',point);
  find(peer,'cpDesk');
  assert.ok(me(peer).evidence.some(c=>c.id==='powderMatch'));
});

test('campus survives two civilian eliminations and rejects an old lock session after a tool transfer',()=>{
  const {g,act,me,next,find,take,identity,visit,due,vote}=campusTable(true);
  const n=identity('zhaoYue'), other=identity('linXia');
  next(identity('wangMian'));
  next(identity('haoNing'));
  for(const at of ['cpRecord','cpStall','cpTank','cpKit','cpGuard']) find(n,at);
  assert.match(me(n).evidence.find(c=>c.id==='testKit').text,/入门图解/);
  visit(other,'cpKit');
  const point=take(n,'cpDesk','testKit');
  assert.ok(me(n).challenge);
  act(n,'offer',{target:other,clue:'testKit'});
  act(other,'exchange',{decision:'accept',token:me(other).offer.token});
  assert.equal(me(n).challenge,undefined);
  const solve=()=>act(n,'solve',{...point,clue:'powderMatch',answer:'2110'});
  assert.throws(solve);
  act(n,'take',{...point,tool:'cottonSwab'});
  solve();
  assert.equal(me(n).evidence.filter(c=>c.id==='powderMatch').length,1);
  due('discuss');due('ballot');vote(other);
  assert.equal(g.result.winner,'平民');
});
