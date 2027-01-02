const {
  GameError, check, integer, stage, living, log, finish, voiceGroup, seatAt, leaders,
  numbers, voteLog, submitted, submit,
} = require('../rules');
const activity = require('./activity');
const extension = require('./extension');
const casting = require('./casting');
const relations = require('./relations');
const { revisit } = require('./revisits');
const { inventory } = require('./inventory');

const standardClocks = [
  { key: 'read', title: '独立读本', seconds: 240, min: 180, max: 300 },
  { key: 'explore', title: '每幕探索', seconds: 180, min: 45, max: 3600 },
  { key: 'grace', title: '集合缓冲', seconds: 30, min: 5, max: 120 },
  { key: 'discuss', title: '集中讨论', seconds: 120, min: 30, max: 1800 },
  { key: 'ballot', title: '每次投票', seconds: 40, min: 10, max: 90 },
];
const lineSeconds = 25;
const sides = ['平民', '凶手'];
const onTile = (a, b) => a.x === b.x && a.y === b.y;
const occupations = c => ({ skill: c.id, name: c.name, count: 1, limit: 0, unique: false, side: '剧中人' });

// An independent case owns every secret and prop. Only whitelisted fields may
// appear in the room schema, the moving figures or another player's notebook.
function createMystery(book) {
  const { id, title, edition, min, max, acts, cast, maps, spawns } = book;
  const clocks = standardClocks.map(c => ({ ...c, seconds: book.timers?.[c.key] ?? c.seconds }));
  const votes = book.votes || [];
  const doors = m => [m.door, ...(m.exits || [])];
  const everyone = g => g.seats.concat(g.ghosts || []);
  const roleOf = seat => cast.find(c => c.id === seat.role.skill);
  const killer = game => game.seats.find(s => s.role.skill === book.culprit);
  const act = g => acts[g.round - 1];
  const mapOf = name => maps.find(m => m.id === name);
  const where = (game, seat) => game.data.positions[seat.no];
  const places = maps.flatMap(m => m.places.map(p => ({ ...p, map: m.id })));
  const site = key => places.find(p => p.id === key);
  const clues = acts.flatMap(a => a.clues);
  const clue = key => clues.find(c => c.id === key);
  // A missed, non-exclusive fact can be re-read at an authored site.
  // These are personal notes, never a new discovery for this act's vote.
  const investigations = acts.map((a,index)=>{
    const byPlace = new Map(a.clues.map(c=>[c.at,c]));
    for (const ref of a.rechecks || []) {
      const original = clue(ref.id);
      const source = acts.findIndex(previous=>previous.clues.includes(original));
      check(source >= 0 && source < index && site(ref.at) && !byPlace.has(ref.at) &&
        !original.unique && !original.item && !original.puzzle && !original.needs, '只能回查前幕无前置的公开现场');
      byPlace.set(ref.at,{...original,at:ref.at,observation:true,sourceRound:source+1});
    }
    return byPlace;
  });
  const inputs = c => [].concat(c?.needs || []);
  const toolFor = c => inputs(c).find(key => clue(key).item);
  const toolsFor = c => [toolFor(c), ...(c?.alternatives || [])].filter(Boolean);
  const usableTools = (g,s,c) => toolsFor(c).filter(id => bag.usable(g,s,id));
  const bag = inventory(book,clue,roleOf);
  const found = (g, key) => g.data.evidence.some(e => e.id === key);
  const exposed = (g,c) => !!(c && g.data.traces?.[c.id]);
  const checked = (s,c) => s.surveyed?.includes(c.id);
  const opened = (g,c) => exposed(g,c) && !!(c.unique || c.readOpen || c.puzzle);
  function interaction(g,s,c) {
    if (!c || s.detail?.completed) return;
    if (!bag.owned(g,s,c.id) && !(c.unique && found(g,c.id))) return 'take';
    if (!checked(s,c) || bag.reversible(c)) return 'confirmSite';
  }
  const progress = s => roleOf(s).tasks.map(t => ({ label:t.label, done:bag.completed(s,t) }));

  check(cast.length === max && spawns.length >= max && acts.length > 0);
  check(cast.slice(0, min).some(c => c.id === book.culprit));
  check(new Set(clues.map(c => c.id)).size === clues.length);
  check(new Set(cast.map(c => c.id)).size === cast.length);
  check(new Set(places.map(p => p.id)).size === places.length);
  for (const map of maps) {
    check(map.chart?.length === 2 && map.chart.every(v => Number.isFinite(v) && v >= 0 && v <= 100));
    const walkable = (x, y) => map.tiles[y]?.[x] === '.';
    check(doors(map).every(d => mapOf(d.to) && doors(mapOf(d.to)).filter(o => o.to === map.id).length === 1) && map.tiles.every(row => row.length === map.tiles[0].length));
    check([...doors(map), ...map.places].every(p => walkable(p.x, p.y)));
    if (map.body) {
      check(map.body.name && map.body.location && walkable(map.body.x, map.body.y));
      check(map.places.some(p => p.id === map.body.at && Math.max(Math.abs(p.x-map.body.x),Math.abs(p.y-map.body.y)) === 1), '遗体旁应有查看位置');
      check(![...doors(map), ...map.places].some(p => onTile(map.body, p)), '遗体标记不能覆盖门或调查点');
    }
    check([map.start, ...(map.entries || []), ...(map === maps[0] ? spawns : [])].every(([x, y]) => walkable(x, y)));
  }
  for (const c of cast) {
    const actions = c.tasks.concat(c.powers);
    const spots = actions.map(t => t.at);
    check(c.tasks.length && c.tasks.every(t => t.label && t.hint && t.title && t.proof), '任务需要指引和可出示的佐证');
    check(c.powers.every(p => p.text && p.name) && actions.every(t => t.id && t.reward));
    check(new Set(actions.map(t => t.id)).size === actions.length, '个人记录标识重复');
    check(spots.every(site) && new Set(spots).size === spots.length, '个人行动不能互相遮挡');
  }
  check(votes.every(n => Number.isInteger(n) && n > 0 && n < acts.length));
  for (const a of acts) {
    if (a.castCue) {
      const cue=a.castCue;
      check(cast.some(p=>p.id===cue.role && p.name===cue.line[0]) && cue.line[1]);
      check(cue.replace===undefined || (Number.isInteger(cue.replace) && !!a.scene[cue.replace]));
    }
    check(a.title && a.lead && a.question && a.fallback, '缺少本幕引导');
    if (book.callCount) {
      const shared = a.clues.filter(c => !c.unique && !c.observation);
      check(shared.length >= book.callCount && shared.some(c => a.keys.includes(c.id)), '缺少可复查的召集路线');
    }
    check((a.atlas || []).every(n => n.name && n.text && (!n.at || site(n.at))));
    check(a.keys.length && a.keys.every(key => a.clues.some(c => c.id === key)));
    check((a.callNeeds || []).every(key => a.clues.some(c => c.id === key)));
    if (a.traceCall) {
      check(a.clues.some(c => c.id === a.traceCall && c.puzzle));
      check(a.clues.some(c => !c.unique), '备用召集路线需要可复查的痕迹');
    }
    check(new Set(a.clues.map(c => c.at)).size === a.clues.length);
    for (const c of a.clues) {
      check(site(c.at) && c.story);
      if (c.observation) {
        check(!c.item && !c.unique && !c.consumes && !c.puzzle && !c.needs && !a.keys.includes(c.id), '现场观察只能记下所见');
      }
      check(!c.unique || !c.readOpen, '唯一物件不能留在现场供人直读');
      if (c.forRole) check(c.item && cast.slice(0,min).some(p => p.id === c.forRole));
      if (c.sharedSupply) check(c.item && !c.unique && !c.forRole && !c.spentText && !c.needs, '公用耗材须允许每人独立领取');
      if (c.item) check((c.unique || c.sharedSupply) && a.clues.some(t => toolsFor(t).includes(c.id)), '工具必须有本幕用途');
      for (const needed of inputs(c)) {
        check(a.clues.slice(0, a.clues.indexOf(c)).some(x => x.id === needed) ||
          a.rechecks?.some(ref=>ref.id===needed), '证物依赖顺序错误');
        check(c.thoughts?.[needed], '缺少角色内心提示');
        check((c.unique && !c.puzzle) || !clue(needed).unique, '固定痕迹和机关不得依赖独占原件');
      }
      check(inputs(c).filter(key => clue(key).item).length <= 1, '替代工具应与普通前置线索分开');
      if (c.alternatives) {
        const tools = toolsFor(c);
        check(toolFor(c) && !c.consumes && (!c.puzzle || clue(toolFor(c)).sharedSupply) && new Set(tools).size === tools.length &&
          tools.every(key => a.clues.slice(0,a.clues.indexOf(c)).some(t => t.id === key && t.item && !t.spentText)),
        '备用工具应能独立取得且不可消耗');
      }
      if (c.consumes) check(c.consumes === toolFor(c) && clue(c.consumes).spentText && c.unique &&
        a.clues.filter(x => inputs(x).includes(c.consumes)).length === 1, '消耗品用途冲突');
      if (c.puzzle) check(c.puzzle.question && c.puzzle.answer && c.puzzle.explain && !c.readOpen);
    }
  }

  function configure(input, cap) {
    const size = integer(input?.size, min, Math.min(cap, max), '人数');
    for (const flag of ['hideChecked','puzzleHelp','stageTalk','readTalk']) check(input[flag] === undefined || typeof input[flag] === 'boolean');
    check(input.edition === edition, '剧本版本已更新，请重新配局');
    check(typeof input.interim === 'boolean', '幕间投票设置无效');
    const timers = {};
    for (const c of clocks) timers[c.key] = integer(input.clocks?.[c.key], c.min, c.max, c.title);
    return { size, edition, hideChecked:!!input.hideChecked, puzzleHelp:input.puzzleHelp ?? true,
      stageTalk:!!input.stageTalk, readTalk:!!input.readTalk, interim: !!votes.length && input.interim, clocks: timers, roles: cast.slice(0, size).map(occupations) };
  }
  const defaults = size => configure({ size, edition, interim: book.defaultInterim ?? true,
    clocks: Object.fromEntries(clocks.map(c => [c.key, c.seconds])) }, max);
  function schema(cap) {
    return { skills: [], clocks, presets: Array.from({ length: cap - min + 1 }, (_, i) => defaults(min + i)),
      script: { edition, title, acts: acts.length, votes, maps, cast: cast.map(({ id, name, public: bio, job, powers }) =>
        ({ id, name, job, bio, ability: powers.map(p => p.name).join(' · ') })) } };
  }
  function objectives() {
    return [
      { side: '平民', text: '任一轮投出凶手即胜。所有任务均为选做，取得的佐证可以用来解释行踪、保守秘密。' },
      { side: '凶手', text: '躲过全部投票即胜。选做任务提供辩解用的佐证，完成与否不改变阵营胜负。' },
    ];
  }

  function deal(g) {
    const deck = casting.deal(g);
    g.seats.forEach((s, i) => {
      const role = deck[i];
      s.role = { ...role, side: role.skill === book.culprit ? '凶手' : '平民' };
      s.notes = [];
      s.surveyed = [];
    });
    g.data = { evidence: [], reports: [], offers: [], positions: {}, serial: 0 };
  }
  // Every line owns a server deadline and a fresh voice grant. A late or
  // duplicated acknowledgement cannot skip another line, even by the same actor.
  // Cast membership is fixed for a game. Elimination affects the reader,
  // never the line indices in a resumed performance or its transcript.
  function sceneFor(g, chapter) {
    const cue = chapter.castCue;
    if (!cue || !g.seats.some(s => s.role.skill === cue.role)) return chapter.scene;
    const lines = chapter.scene.slice();
    if (cue.replace === undefined) lines.push(cue.line);
    else lines[cue.replace] = cue.line;
    return lines;
  }
  const performance = (g,phase) => phase === 'opening' ? book.opening : sceneFor(g, act(g));
  function cue(g, phase, index, now) {
    const [name,text] = performance(g,phase)[index];
    const actor = g.seats.find(s => s.alive && !s.bot && roleOf(s).name === name);
    g.data.line = index;
    stage(g,phase,now,actor ? lineSeconds : Math.max(7,Math.ceil(text.length/5)),actor?.no ?? 0);
  }
  function opening(g, now) { cue(g,'opening',0,now); }
  function endPerformance(g,now) {
    delete g.data.line;
    if (g.phase === 'opening') stage(g,'read',now,g.options.clocks.read);
    else explore(g,now);
  }
  function nextLine(g,now) {
    const index = (g.data.line ?? 0) + 1;
    if (index < performance(g,g.phase).length) return cue(g,g.phase,index,now);
    endPerformance(g,now);
  }
  function startAct(g, now) {
    g.round++;
    g.data.ousted = 0;
    cue(g,'scene',0,now);
    log(g, act(g).title);
  }
  function landing(g, room, observer) {
    const group = observer ? everyone(g) : living(g);
    const occupied = group.map(s => where(g, s)).filter(p => p?.map === room.id);
    const candidates = [room.start, ...(room.entries || [])];
    return candidates.find(([x, y]) => !occupied.some(p => p.x === x && p.y === y)) || room.start;
  }
  function arrive(g, ghost) {
    if (g.phase !== 'explore') return;
    const [x, y] = landing(g, maps[0], true);
    g.data.positions[ghost.no] = { x, y, map: maps[0].id, face: 'down', step: 0 };
    g.data.serial++;
  }
  function explore(g, now) {
    stage(g, 'explore', now, g.options.clocks.explore);
    g.data.serial = 0;
    delete g.data.gather;
    g.data.positions = {};
    for (const s of g.seats) {
      delete s.challenge;
      delete s.detail;
      delete s.receipt;
      s.emptySites = [];
      const [x, y] = spawns[s.no - 1];
      g.data.positions[s.no] = { x, y, map: maps[0].id, face: 'down', step: 0 };
    }
    for (const ghost of g.ghosts || []) arrive(g, ghost);
  }
  // Keep the same epoch and audio grants while the last searches finish.
  // Further evidence cannot restart the countdown or shorten it.
  function summon(g, now, reason) {
    if (g.data.gather) return;
    extension.clear(g);
    g.data.gather = reason;
    g.until = now + 1000 * (g.options.clocks.grace ?? 30);
    log(g, reason + '，请完成手头的调查');
  }
  function gather(g, now) {
    stage(g, 'gather', now, 6);
    g.data.offers = [];
    for (const s of g.seats) {
      delete s.challenge;
      delete s.detail;
    }
  }
  function discuss(g, now) {
    if (!act(g).keys.every(key => found(g, key))) {
      g.data.reports.push({ round: g.round, text: act(g).fallback });
    }
    log(g, '全员集中讨论');
    stage(g, 'discuss', now, g.options.clocks.discuss);
  }
  function closeAct(g, now) {
    extension.clear(g);
    for (const s of g.seats) {
      delete s.exhibit;
      delete s.mapPoint;
    }
    const final = g.round === acts.length;
    if (!final && (!votes.includes(g.round) || !g.options.interim || living(g).length <= 3)) {
      log(g, !votes.includes(g.round) ? '本幕只讨论，不投票' :
        g.options.interim ? '剩余三人，保留终投席位，跳过幕间投票' : '房规关闭了幕间投票');
      return startAct(g, now);
    }
    stage(g, 'ballot', now, g.options.clocks.ballot);
    // Practice seats never read the private solution to choose a target.
    // Their abstentions let a solo player exercise either outcome.
    for (const s of living(g)) if (s.bot) g.choices[s.no] = 0;
    if (submitted(g)) verdict(g, now);
  }
  function ending(g, now, branch, winner, reason) {
    const actor = killer(g);
    const [title, story] = book.endings[branch];
    g.data.resolution = { title, story, truth: book.truth, culprit: actor.no,
      tasks:progress(actor) };
    finish(g, now, winner, reason);
  }
  function verdict(g, now) {
    voteLog(g, g.round === acts.length ? '最终投票' : '幕间投票');
    const top = leaders(g.choices);
    if (top.length === 1) {
      const seat = seatAt(g, top[0]);
      seat.alive = false;
      g.data.ousted = seat.no;
      log(g, seat.no + ' 号 ' + seat.role.name + ' 出局');
      if (seat === killer(g)) return ending(g, now, 'caught', '平民', seat.role.name + ' 被投出，凶手落网');
    } else log(g, top.length ? '最高票并列，无人出局' : '全员弃票，无人出局');
    if (g.round < acts.length) return stage(g, 'verdict', now, 7);
    const actor = killer(g);
    ending(g, now, progress(actor).every(t => t.done) ? 'perfect' : 'escaped', '凶手', '凶手躲过了最终投票');
  }
  function advance(g, now) {
    switch (g.phase) {
      case 'opening':
      case 'scene': return nextLine(g,now);
      case 'read': return startAct(g, now);
      case 'explore': return g.data.gather ? gather(g, now) : summon(g, now, '探索时间到');
      case 'gather': return discuss(g, now);
      case 'discuss': return closeAct(g, now);
      case 'ballot': return verdict(g, now);
      case 'verdict': return startAct(g, now);
      default: check(false);
    }
  }

  function canCall(g, seat) {
    if (g.phase !== 'explore' || g.data.gather || !seat.alive) return false;
    const chapter = act(g);
    const holds = key => bag.usable(g,seat,key);
    if (book.callCount && chapter.clues.filter(c => !c.observation && holds(c.id)).length < book.callCount) return false;
    const required = chapter.callNeeds || [];
    if (required.every(holds) && (required.some(k=>chapter.keys.includes(k)) || chapter.keys.some(holds))) return true;
    // A second route for cases with split originals. The lock still has to
    // be solved, but no individual has to surrender a find.
    return !!chapter.traceCall && found(g,chapter.traceCall) &&
      chapter.clues.every(c => c.observation || c.unique || holds(c.id));
  }
  function passage(g, seat, cmd) {
    const here = where(g, seat);
    const room = mapOf(here.map);
    const door = doors(room).find(p => onTile(here, p));
    check(door && cmd.step === here.step, '请先走到门口');
    const dest = mapOf(door.to);
    const back = doors(dest).find(d => d.to === room.id);
    const dx = back.x < 4 ? 1 : back.x >= dest.tiles[0].length - 4 ? -1 : 0;
    const dy = dx ? 0 : back.y < dest.tiles.length / 2 ? 1 : -1;
    // Walk through the matching threshold, spreading arrivals along its inside edge.
    const spots = [1,2,3].flatMap(depth => [0,-1,1,-2,2].map(side => ({
      x:back.x + dx * depth + dy * side, y:back.y + dy * depth + dx * side,
    }))).filter(p => dest.tiles[p.y]?.[p.x] === '.' && !dest.places.some(q => onTile(q,p)));
    const others = seat.ghost ? everyone(g) : living(g);
    const arrival = spots.find(p => !others.some(s => where(g,s).map === dest.id && onTile(p,where(g,s)))) || spots[0];
    check(arrival);
    Object.assign(here,arrival);
    here.map = dest.id;
    here.face = dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
    here.step++;
    g.data.serial++;
    bag.cancel(g,seat.no);
    delete seat.challenge;
    delete seat.detail;
  }
  function missing(g, seat, next) {
    if (!next || opened(g,next)) return;
    const key = inputs(next).find(id => clue(id).item ? !usableTools(g,seat,next).length : !bag.usable(g,seat,id));
    if (!key) return;
    // A visible trace isn't the original, a survey or a completed lock.
    const lead = next.glance ? next.glance + ' ' : '';
    const input = clue(key).item && toolsFor(next).map(clue).find(t => t.forRole && bag.owned(g,seat,t.id));
    if (input) {
      const specialist = cast.find(p => p.id === input.forRole);
      const backup = clue(key).sharedSupply ? next.thoughts[key] : '';
      return roleOf(seat).voice + lead + '这东西在我手里也使不好。得找' + specialist.name + '当面接过去试试。' + backup;
    }
    if (!next.alternatives && clue(key).unique && seat.emptySites?.includes(clue(key).at)) {
      return roleOf(seat).voice + lead + '刚才那处已经空了。问问同伴有没有人收着，或许能一起查。';
    }
    return roleOf(seat).voice + lead + next.thoughts[key];
  }

  // Entering, examining and claiming are separate decisions. No room log.
  function inspect(g, seat, now, cmd, place) {
    const here = where(g, seat);
    const profile = roleOf(seat);
    const personal = profile.tasks.find(t => t.at === place.id);
    const power = profile.powers.find(p => p.at === place.id);
    const current = investigations[g.round-1].get(place.id);
    if (cmd.action === 'inspect') {
      if (!seat.detail) {
        const spent = !!(current?.unique && found(g,current.id) && !bag.owned(g,seat,current.id));
        const quiet = !current && !personal && !power;
        const recalled = !current && seat.notes?.some(n => n.at === place.id);
        // Knowing the contents of a closed object does not open it again.
        const resume = current?.puzzle && seat.challenge === current.id && !exposed(g,current) &&
          (!toolFor(current) || usableTools(g,seat,current).includes(seat.challengeTool));
        if (!resume) delete seat.challenge;
        const open = !!(quiet || recalled || resume || exposed(g,current) || (current?.observation && checked(seat,current)));
        seat.detail = { at:place.id, step:here.step, open, spent, quiet, panorama:cmd.at !== undefined };
      }
      return;
    }
    check(seat.detail?.step === here.step && seat.detail.at === place.id && cmd.at === place.id, '请先查看此处的近景');
    if (cmd.action === 'arrange') return bag.arrange(g,seat,cmd);
    if (cmd.action === 'uncover') {
      check(!seat.detail.open, '已经翻开了');
      seat.detail.open = true;
      // A private examination in another chapter can use a different part of
      // the illustration. Don't describe the public clue's action to bystanders.
      return { personalOnly:!current && !(power?.previewOpen || personal?.previewOpen) };
    }
    if (cmd.action === 'personal' || cmd.action === 'power') {
      const action = cmd.action === 'personal' ? personal : power;
      check(action, '此处不能执行该行动');
      // An independent target (e.g. the duty tag) may be examined without
      // uncovering the shared prop (e.g. the door seal) at the same tile.
      check(seat.detail.open || (current && !action.previewOpen), '请先找到画面中的物件');
      return bag.remember(g,seat,action);
    }
    check(seat.detail.open, '请先找到画面中的物件');
    const action = interaction(g,seat,current);
    check(action, '这里已经没有新的发现');
    check(cmd.action === action || cmd.action === 'solve', '现场已变化，请重新查看');
    const hint = missing(g,seat,current);
    check(!hint, hint);
    const locked = current.puzzle && !exposed(g,current);
    const tool = !exposed(g,current) && toolFor(current);
    const selected = cmd.action === 'solve' ? seat.challengeTool : cmd.tool;
    check(tool ? usableTools(g,seat,current).includes(selected) : selected === undefined, '工具已变化，请重新查看近景');
    if (cmd.action === 'solve') {
      check(locked && seat.challenge === current.id && cmd.clue === current.id, '机关已变化，请重新调查');
      check(!seat.retryAt || seat.retryAt <= now, '请稍候再试');
      check(typeof cmd.answer === 'string' && cmd.answer.length <= 24, '答案格式有误');
      if (cmd.answer.normalize('NFKC').trim() !== current.puzzle.answer) {
        seat.retryAt = now + 3000;
        seat.mistakes = (seat.mistakes || 0) + 1;
        return;
      }
    } else if (locked) {
      if (seat.lastLock !== current.id) { seat.mistakes = 0; seat.retryAt = 0; }
      seat.lastLock = current.id;
      seat.challenge = current.id;
      seat.challengeTool = cmd.tool;
      return;
    }
    // A solved lock invalidates every suspended attempt, even if this
    // investigator closes the lock again before the next visit.
    if (locked) for (const s of g.seats) {
      if (s.challenge === current.id) { delete s.challenge; delete s.challengeTool; }
      if (s.lastLock !== current.id) continue;
      delete s.lastLock;
      delete s.retryAt;
      delete s.mistakes;
    }
    if (seat.detail.spent && !seat.emptySites?.includes(place.id)) (seat.emptySites ??= []).push(place.id);
    const direct = action === 'take' && opened(g,current);
    bag.investigate(g,seat,current,action === 'take');
    return { direct };
  }
  function play(g, seat, cmd, now, context) {
    if (cmd.action === 'finishLine' || cmd.action === 'skipLine') {
      check((g.phase === 'opening' || g.phase === 'scene') && !g.pausedAt &&
        g.speaker === seat.no && !seat.bot, '请等到自己的台词');
      return nextLine(g,now);
    }
    if (cmd.action === 'extend' || cmd.action === 'voteTime') return extension.play(g,seat,cmd,now);
    if (cmd.action === 'offer' || cmd.action === 'exchange') return bag.exchange(g,seat,cmd,now,context);
    // Sending a public place id is explicit. A private route, bag entry,
    // custom message or unperformed story note can never be broadcast.
    if (cmd.action === 'pointMap') {
      check(g.phase === 'discuss' && !g.pausedAt && seat.alive && !seat.bot, '只能在讨论中标记地点');
      if (cmd.at === null) { delete seat.mapPoint; return; }
      const spot = site(cmd.at);
      check(spot,'请选择地图上的公开地点');
      seat.mapPoint = spot.id;
      return;
    }
    if (cmd.action === 'exhibit') return bag.exhibit(g,seat,cmd);
    if (g.phase === 'discuss' && cmd.action === 'retractConclusion') {
      check(g.choices[seat.no] === 1, '还没有确认结束讨论');
      delete g.choices[seat.no];
      return;
    }
    if (g.phase === 'read' || g.phase === 'discuss') {
      check(cmd.action === (g.phase === 'read' ? 'seen' : 'conclude'));
      submit(g, seat, 1, [1]);
      if (submitted(g, living(g).filter(s => !s.bot))) advance(g, now);
    } else if (g.phase === 'explore') {
      if (['inspect','uncover','take','confirmSite','personal','power','solve','arrange','leaveSite','gesture'].includes(cmd.action)) {
        const pos = where(g, seat);
        check(cmd.step === pos.step, '位置有变，请重新互动');
        const room = mapOf(pos.map);
        const entering = cmd.action === 'inspect';
        if (entering && seat.detail?.until <= now) activity.clear(seat);
        // Only the initial request can choose a panorama site. All later
        // actions stay bound to that validated site, even while standing on a door.
        const panorama = entering ? cmd.at !== undefined : seat.detail?.panorama;
        if (entering && panorama) {
          check(survey(g,seat).panoramas.includes(room.id), '请先亲自确认本幕这里的所有公共调查点');
        }
        if (entering && !panorama && doors(room).some(p => onTile(pos,p))) {
          check(!seat.detail, '请先退出当前调查');
          return passage(g,seat,cmd);
        }
        const here = panorama
          ? room.places.find(p => p.id === (entering ? cmd.at : seat.detail.at))
          : room.places.find(p => onTile(pos,p));
        check(here, panorama ? '这处调查点不在当前场景' : '请站在调查点上');
        if (entering && seat.detail) {
          check(seat.detail.at === here.id && !!seat.detail.panorama === panorama, '请先退出当前调查');
        }
        activity.checkAccess(g,seat,here,cmd,now);
        if (cmd.action === 'leaveSite') {
          // A player who stays on this tile can resume an unfinished puzzle.
          delete seat.detail;
          return;
        }
        const result = cmd.action === 'gesture' ? undefined : inspect(g,seat,now,cmd,here);
        activity.record(g,seat,here,cmd,now,result);
        return;
      }
      check(cmd.action === 'summon' && canCall(g, seat), '现在还不能发起召集');
      summon(g, now, seat.no + ' 号 · ' + roleOf(seat).name + ' 发起了讨论');
    } else if (g.phase === 'ballot') {
      check(cmd.action === 'choose');
      submit(g, seat, cmd.target, [0, ...numbers(living(g)).filter(n => n !== seat.no)]);
      if (submitted(g)) verdict(g, now);
    } else check(false);
  }

  function move(g, s, cmd, now) {
    const { dx, dy } = cmd;
    const pos = where(g, s);
    check(Number.isInteger(dx) && Number.isInteger(dy) && Math.abs(dx) + Math.abs(dy) === 1);
    check(pos.step === cmd.step, '位置已更新');
    if (pos.last && now < pos.last + 100) {
      throw Object.assign(new GameError('移动太快'), { retryAfterMs: pos.last + 100 - now });
    }
    check(mapOf(pos.map).tiles[pos.y + dy]?.[pos.x + dx] === '.', '这里无法通过');
    pos.x += dx;
    pos.y += dy;
    pos.face = dx < 0 ? 'left' : dx > 0 ? 'right' : dy < 0 ? 'up' : 'down';
    pos.last = now;
    const wasInspecting = !!s.detail;
    activity.clear(s);
    pos.step++;
    g.data.serial++;
    return wasInspecting;
  }
  function motion(g, seat) {
    if (g.phase !== 'explore') return;
    const map = where(g, seat).map;
    const figures = everyone(g).filter(s => (s.ghost || s.alive || s === seat) && where(g, s).map === map).map(s => {
      const { x, y, face, step } = where(g, s);
      return { no: s.no, x, y, face, step, ...(s.ghost && { ghost: true }) };
    });
    return { id: g.id, epoch: g.epoch, map, serial: g.data.serial, figures };
  }
  function openStage(g) {
    return !!g.options.stageTalk && ['opening','scene','gather'].includes(g.phase);
  }
  function audio(g) {
    // A reader's line expires independently of the shared audio session.
    if (openStage(g)) return [{ ...voiceGroup('public',living(g),everyone(g)), continuity:g.phase + '-' + g.round }];
    if (g.phase === 'discuss' || (g.phase === 'read' && g.options.readTalk)) return [voiceGroup('public', living(g), everyone(g))];
    if (g.phase !== 'explore') return [];
    return maps.map(m => {
      const audience = everyone(g).filter(s => where(g, s).map === m.id);
      return { ...voiceGroup('scene', audience.filter(s => s.alive), audience), space: m.id };
    });
  }
  // A panorama records personal fieldwork in this act. Viewing an open
  // object, receiving a copy or completing a private errand cannot unlock it.
  function survey(g,seat) {
    if (g.result) return { panoramas:maps.map(m => m.id) };
    if (!['explore','discuss'].includes(g.phase)) return {};
    const rooms = g.phase === 'explore' ? [mapOf(where(g,seat).map)] : maps;
    const locations = [], confirmed = [], panoramas = [], counts = {};
    for (const m of rooms) {
      const points = act(g).clues.filter(c => site(c.at).map === m.id);
      let done = 0;
      for (const c of points) {
        const visited = seat.ghost ? g.phase === 'explore' || found(g,c.id) : checked(seat,c);
        if (visited) done++;
        if (!seat.ghost && g.phase === 'explore') (visited ? confirmed : locations).push(c.at);
      }
      // Optional catch-up locations are visible on the map. They are not
      // new chapter discoveries and do not gate this chapter's panorama.
      if (!seat.ghost && g.phase === 'explore') for (const ref of act(g).rechecks || []) {
        if (site(ref.at).map === m.id)
          (checked(seat,ref) ? confirmed : locations).push(ref.at);
      }
      if (done === points.length) panoramas.push(m.id);
      if (!seat.ghost && !g.options.hideChecked) counts[m.id] = { done, total:points.length };
    }
    return { panoramas, counts, locations, confirmed };
  }
  // One projection for close-ups, spectators, discussion and the epilogue.
  // Nothing here identifies a finder, the contents or an entered answer.
  function scenery(g,visible,viewer) {
    if (!visible) return;
    const changes = [];
    const shown = at => visible.includes(site(at).map);
    for (const c of clues) {
      if (c.observation || !shown(c.at)) continue;
      if (exposed(g,c)) {
        const entry = g.data.evidence.find(e => e.id === c.id);
        if (entry) changes.push({ at:c.at, round:entry.round });
      } else if (g.phase === 'explore' && investigations[g.round-1].get(c.at)?.id === c.id &&
        (c.previewOpen ?? (!c.puzzle && !c.irreversible)) &&
        (c.privatePreview ? [viewer] : g.seats).some(s => s.detail?.at === c.at && s.detail.open && (c.previewBeforeTools || !missing(g,s,c)))) {
        changes.push({ at:c.at, round:investigations[g.round-1].get(c.at).sourceRound ?? g.round, preview:true });
      }
    }
    for (const s of g.seats) {
      const profile = roleOf(s);
      for (const t of [...profile.tasks, ...profile.powers]) {
        if (!(t.disturbs || t.previewOpen) || !shown(t.at)) continue;
        const note = s.notes?.find(n => n.at === t.at);
        if (note && t.disturbs) changes.push({ at:t.at, round:note.round, secondary:true });
        // A physical action can be visible without publishing the private finding.
        if (!note && t.previewOpen && g.phase === 'explore' && s.detail?.at === t.at && s.detail.open) {
          changes.push({ at:t.at, round:g.round, secondary:true, preview:true });
        }
      }
    }
    return changes;
  }
  function project(g, seat) {
    if (g.phase === 'lobby' || g.phase === 'countdown') return seat.ghost ? {} : casting.view(g,seat);
    if (!seat.role && !seat.ghost) return {};
    if (g.phase === 'opening') return { drama: { lines: book.opening, line:g.data.line } };
    const chapter = act(g);
    const profile = seat.ghost ? null : roleOf(seat);
    const detail = g.phase === 'explore' && seat.detail;
    const current = detail && investigations[g.round-1].get(detail.at);
    const action = interaction(g,seat,current);
    const focused = action ? current : undefined;
    const puzzle = focused?.puzzle && !exposed(g,focused) && seat.challenge === focused.id &&
      (!toolFor(focused) || usableTools(g,seat,focused).includes(seat.challengeTool)) ? focused : undefined;
    const hint = detail?.open ? missing(g,seat,focused) : undefined;
    function lead(action) {
      const spot = site(action.at);
      const done = bag.completed(seat,action);
      return { at:spot.id, place:mapOf(spot.map).title + ' · ' + spot.name,
        done, reward:done ? action.reward : undefined };
    }
    const tools = detail?.open && !hint && focused && !exposed(g,focused) ? usableTools(g,seat,focused) : [];
    const inventory = bag.project(g,seat);
    const fieldwork = survey(g,seat);
    const atlas = ['explore','discuss','end'].includes(g.phase) ? acts.slice(0,g.round).flatMap((a,i) =>
      (a.atlas || []).map(({ name, text, at }) => ({ round:i+1, name, text, at }))) : undefined;
    const visible = g.phase === 'explore' ? [where(g,seat).map] : fieldwork.panoramas;
    return {
      role: seat.role, choice: g.choices[seat.no],
      targets: g.phase === 'ballot' && seat.alive ? numbers(living(g)).filter(n => n !== seat.no) : [],
      drama: {
        title: chapter?.title,
        question: g.phase === 'explore' ? chapter.lead : g.phase === 'discuss' ? chapter.question : undefined,
        lines: g.phase === 'scene' ? sceneFor(g,chapter) : undefined, line:g.data.line,
        recap: [
          { title: '序幕', lines: book.opening },
          ...acts.slice(0, g.phase === 'scene' ? g.round - 1 : g.round).map(a => ({ title: a.title, lines: sceneFor(g,a) })),
        ],
        profile: profile ? { impressions:g.seats.filter(p => p !== seat).map(p => ({
          no:p.no, character:p.role.skill, text:relations[profile.id][p.role.skill],
        })), story: profile.story, headings: profile.headings, timeline: profile.timeline, secret: profile.secret, question: profile.question,
          tasks:profile.tasks.map(t => ({ ...lead(t), label:t.label, hint:t.hint, title:bag.completed(seat,t) ? t.title : undefined })),
          powers:profile.powers.map(p => ({ ...lead(p), name:p.name, text:p.text })) } : undefined,
        detail: detail ? { at: detail.at, step: detail.step, open: detail.open, panorama:detail.panorama || undefined,
          tool:tools[0], tools:tools.length ? tools : undefined,
          action, review:detail.decision?.review ? detail.decision.serial : undefined,
          revisit:revisit(seat,current,inventory.evidence), quiet:detail.quiet, spent:detail.spent, needs:hint,
          exposed:!!(action === 'take' && opened(g,focused)), lock:!!focused?.puzzle && !exposed(g,focused) && !hint } : undefined,
        challenge: puzzle && !hint ? { id: puzzle.id, at: puzzle.at, question: puzzle.puzzle.question,
          digits: puzzle.puzzle.answer.length, mistakes: seat.mistakes,
          materials: inputs(puzzle).map(key=>key===toolFor(puzzle)?seat.challengeTool:key),
          hint: seat.mistakes >= 2 ? puzzle.puzzle.hint : undefined,
          solution: seat.mistakes >= 3 && g.options.puzzleHelp ?
            { answer:puzzle.puzzle.answer, steps:puzzle.puzzle.explain } : undefined } : undefined,
        gathering: g.phase === 'explore' ? g.data.gather : g.phase === 'gather' ? book.gathering : undefined,
        players: g.seats.map(s => ({ no: s.no, character: s.role.skill,
          map: g.phase === 'explore' ? where(g, s).map : undefined })),
        extension: extension.project(g,seat),
        concluded: g.phase === 'discuss' ? numbers(living(g).filter(s => !s.bot && g.choices[s.no] === 1)) : undefined,
        atlas, ...fieldwork,
        pointers:g.phase === 'discuss' ? living(g).filter(s => site(s.mapPoint))
          .map(s => ({ no:s.no, at:s.mapPoint })) : undefined,
        activities:activity.activities(g,seat), scenery:scenery(g,visible,seat), ...inventory, reports:g.data.reports,
        collected:inventory.evidence.filter(e => e.key && e.round === g.round).length,
        call: canCall(g, seat), resolution: g.result ? g.data.resolution : undefined,
      },
    };
  }

  return { id, title, min, max, defaults, configure, schema, objectives, deal, opening, advance, play, audio,
    project, motion, move, passage, arrive, watchLimit: 6, skills: sides.map(side => ({ side })),
    endPerformance, openStage, lobby:casting.lobby, pendingSwap:casting.pending, resetLobby:casting.reset,
    restore(g) { bag.restore(g); g.seats.forEach(activity.clear); },
    disconnect(g,no) {
      casting.release(g,no);
      if (['lobby','countdown'].includes(g.phase)) {
        const seat = seatAt(g,no);
        if (seat) delete seat.pick;
      }
      const player = seatAt(g,no);
      if (player) delete player.mapPoint;
      activity.clear(player);
      bag.disconnect(g,no);
    },
    nextWake:g => Math.min(extension.nextWake(g),bag.nextWake(g),activity.nextWake(g), ...(g.data.swaps || []).map(t => t.until)),
    expire(g,now) {
      if (g.data.swaps) g.data.swaps = g.data.swaps.filter(t => t.until > now);
      extension.expire(g,now);
      activity.expire(g,now);
      bag.expire(g,now);
    },
    accepts: g => g.options.edition === edition,
    reveal: g => g.seats.map(s => ({ no: s.no, role: s.role })),
  };
}

module.exports = { createMystery };
