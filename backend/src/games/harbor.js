// Harbor's ship manifests, secret signals and two-person cabins are local
// to this game. Only generic speaker/listener sets reach the media layer.
const {
  check, integer, sample, living, seatAt, numbers, stage, log, finish, targets, settleSkill, submit, submitted,
  leaders, voteLog, voiceGroup, speech,
} = require('./rules');

const skills = [
  { id: 'smuggle', title: '走私者', side: '走私团', text: '与同伴商定一人。若其今晚收到情报，情报会失真。平票则不干扰。' },
  { id: 'beacon', title: '灯塔员', side: '港务局', editable: true, text: '得知所选席位左右两位存活邻座中走私者的人数，可能被干扰。' },
  { id: 'customs', title: '稽查员', side: '港务局', editable: true, text: '查明一名其他船员的阵营，可能被干扰。' },
  { id: 'sailor', title: '水手', side: '港务局', text: '密谈、提名、表决。在最后航次前找出所有走私者。' },
];
const clocks = [
  { key: 'watch', title: '夜间值守', seconds: 30, min: 10, max: 120 },
  { key: 'port', title: '甲板交流', seconds: 90, min: 15, max: 300 },
  { key: 'turn', title: '提名与答辩', seconds: 30, min: 10, max: 120 },
  { key: 'vote', title: '每次投票', seconds: 20, min: 8, max: 90 },
];

function composition(size) {
  const smuggle = size < 7 ? 1 : size < 10 ? 2 : 3;
  return { smuggle, beacon: 1, customs: 1, sailor: size - smuggle - 2 };
}

function validate(options, input) {
  const agents = options.roles.reduce((n, r) => n + (r.skill === 'smuggle' ? r.count : 0), 0);
  check(agents && agents * 2 < options.size, '走私者至少一人，且须少于总人数的一半');
  options.extraVoyages = integer(input.extraVoyages ?? 2, 1, 3, '额外航次');
  options.voyages = agents + options.extraVoyages;
}

function smuggler(s) { return s.role.skill === 'smuggle'; }

function objectives(options) {
  return [
    { side: '港务局', text: '最迟在第 ' + options.voyages + ' 航次结束时让全部走私者离船。最后一航次查获最后一人仍算获胜。' },
    { side: '走私团', text: '在船人数占到全部在船者的至少一半，或第 ' + options.voyages + ' 航次结束后仍有走私者在船。满足任一项即获胜。' },
  ];
}

function eligible(game, seat) {
  if (!seat.alive) return [];
  if (game.phase === 'watch') {
    if (seat.role.skill === 'sailor') return [];
    const ids = targets(game, seat, s => !smuggler(seat) || !smuggler(s));
    return ids.length ? [0, ...ids] : [];
  }
  if (game.phase === 'nominate') return [0, ...numbers(living(game).filter(s => s !== seat))];
  if (game.phase === 'verdict') return [0, 1];
  return [];
}

function ballot(game, now, phase) {
  stage(game, phase, now, game.options.clocks.vote);
  for (const seat of living(game)) {
    if (!seat.bot) continue;
    if (phase === 'verdict') {
      game.choices[seat.no] = seat.no === game.data.nominee ? 0 : sample([0, 1, 1]);
    } else game.choices[seat.no] = sample(eligible(game, seat).slice(1)) || 0;
  }
  if (submitted(game)) advance(game, now);
}

function start(game, now) {
  game.round++;
  game.data = { cabins: [], requests: [], nominee: 0 };
  stage(game, 'watch', now, game.options.clocks.watch);
  for (const seat of living(game)) {
    if (!seat.bot) continue;
    const candidates = eligible(game, seat).slice(1);
    if (candidates.length) game.choices[seat.no] = sample(candidates);
  }
}

function dock(game, now) {
  const crew = living(game);
  const interference = {};
  for (const seat of crew) {
    const n = settleSkill(game, seat);
    if (n && smuggler(seat)) interference[seat.no] = n;
  }
  const top = leaders(interference);
  const marked = top.length === 1 ? top[0] : 0;
  if (marked) game.record.push('第' + game.round + '夜 · ' + marked + ' 号的情报受到干扰');
  for (const seat of crew) {
    const n = game.choices[seat.no];
    if (!n || smuggler(seat)) continue;
    const misled = marked === seat.no;
    const prefix = '航次 ' + game.round + ' · ' + n + ' 号';
    if (seat.role.skill === 'beacon') {
      const i = crew.findIndex(s => s.no === n);
      const neighbors = [crew[(i + crew.length - 1) % crew.length], crew[(i + 1) % crew.length]];
      const count = neighbors.filter(smuggler).length;
      const report = misled ? sample([0, 1, 2].filter(v => v !== count)) : count;
      seat.notes.push(prefix + '两侧存活邻座中有 ' + report + ' 名走私者');
    } else {
      const side = smuggler(seatAt(game, n)) !== misled ? '走私团' : '港务局';
      seat.notes.push(prefix + '属于' + side);
    }
  }
  log(game, '船只入港，开放甲板与双人密谈');
  stage(game, 'port', now, game.options.clocks.port);
}

function publishResult(game, now) {
  const yes = Object.values(game.choices).filter(Boolean).length;
  const total = living(game).length;
  const nominee = seatAt(game, game.data.nominee);
  voteLog(game, '唱票', n => n ? '赞成' : '反对');
  if (yes * 2 > total) {
    nominee.alive = false;
    log(game, yes + '/' + total + ' 票通过，' + nominee.no + ' 号离船，阵营为' + nominee.role.side);
  } else log(game, yes + '/' + total + ' 票未过半，无人离船');
  settleVoyage(game, now);
}

function settleVoyage(game, now) {
  if (!living(game).some(smuggler)) return finish(game, now, '港务局', '全部走私者已被查获');
  if (game.round >= game.options.voyages) return finish(game, now, '走私团', '最后一船已离港，仍有走私者在船上');
  if (living(game).filter(smuggler).length * 2 >= living(game).length) {
    return finish(game, now, '走私团', '走私团已控制半数或以上席位');
  }
  stage(game, 'bulletin', now, 6);
}

function advance(game, now) {
  switch (game.phase) {
    case 'watch': return dock(game, now);
    case 'port':
      game.data.cabins = [];
      game.data.requests = [];
      return ballot(game, now, 'nominate');
    case 'nominate': {
      const top = leaders(game.choices);
      voteLog(game, '提名');
      if (!top.length) {
        log(game, '无人被提名');
        return settleVoyage(game, now);
      }
      const rank = n => (n - game.round + game.seats.length) % game.seats.length;
      const nominee = top.sort((a, b) => rank(a) - rank(b))[0];
      const proposer = living(game).find(s => game.choices[s.no] === nominee);
      game.data.nominee = nominee;
      log(game, proposer.no + ' 号发起对 ' + nominee + ' 号的质询');
      return speech(game, 'case', now, proposer.no, game.options.clocks.turn);
    }
    case 'case': return speech(game, 'defend', now, game.data.nominee, game.options.clocks.turn);
    case 'defend': return ballot(game, now, 'verdict');
    case 'verdict': return publishResult(game, now);
    case 'bulletin': return start(game, now);
    default: throw new Error('Unknown harbor stage');
  }
}

function cabin(game, n) {
  return game.data.cabins?.find(pair => pair.includes(n));
}

function requested(game, n) {
  return game.data.requests?.find(r => r.from === n || r.to === n);
}

function removeCabin(game, n) {
  if (game.phase !== 'port') return;
  game.data.cabins = game.data.cabins.filter(pair => !pair.includes(n));
  game.data.requests = game.data.requests.filter(r => r.from !== n && r.to !== n);
}

function portAction(game, seat, cmd, now, context) {
  const n = seat.no;
  check(seat.alive && !seat.bot, '离船后不能发起密谈');
  if (cmd.action === 'dock') {
    check(cabin(game, n) || requested(game, n), '密谈已结束');
    removeCabin(game, n);
    return;
  }
  const r = requested(game, n);
  const dest = cmd.action === 'accept' ? r?.from : cmd.target;
  const other = seatAt(game, dest);
  check(other?.alive && !other.bot && dest !== n && !cabin(game, n) && !cabin(game, dest), '对方现在无法密谈');
  check(context.voice.has(seat.userId) && context.voice.has(other.userId), '双方需先加入语音');
  check(!context.muted.has(seat.userId) && !context.muted.has(other.userId), '禁言期间不能密谈');
  if (cmd.action === 'invite') {
    check(!r && !requested(game, dest), '已有待处理的邀请');
    check((seat.lastInvite || 0) + 4000 <= now, '请稍后再发邀请');
    check((other.declined?.[n] || 0) <= now, '对方已暂时拒绝邀请');
    seat.lastInvite = now;
    game.data.requests.push({ from: n, to: dest, expires: Math.min(now + 15000, game.until) });
  } else {
    check(cmd.action === 'accept' && r?.to === n && r.expires > now && r.from === cmd.target, '邀请已失效');
    removeCabin(game, n);
    game.data.cabins.push([n, dest]);
  }
}

function play(game, seat, cmd, now, context) {
  if (game.phase === 'port') {
    if (cmd.action === 'dock') {
      const request = requested(game, seat.no);
      if (request?.to === seat.no) {
        seat.declined ??= {};
        seat.declined[request.from] = now + 60000;
      }
    }
    return portAction(game, seat, cmd, now, context);
  }
  check(cmd.action === 'choose');
  submit(game, seat, cmd.target, eligible(game, seat));
  if (game.phase !== 'watch' && submitted(game)) advance(game, now);
}

function audio(game) {
  if (game.phase === 'watch') return [voiceGroup('team', living(game).filter(smuggler))];
  if (game.phase !== 'port') return [];
  const deck = game.seats.filter(s => !cabin(game, s.no));
  const pairs = game.data.cabins.map(pair => voiceGroup('pair', pair.map(n => seatAt(game, n))));
  return [voiceGroup('public', deck.filter(s => s.alive), deck), ...pairs];
}

function view(game, seat) {
  const friends = smuggler(seat) ? game.seats.filter(s => s !== seat && smuggler(s)) : [];
  const partner = cabin(game, seat.no)?.find(n => n !== seat.no);
  const proposals = {};
  if (game.phase === 'watch' && smuggler(seat) && seat.alive) {
    for (const s of friends) if (s.alive && game.choices[s.no] !== undefined) proposals[s.no] = game.choices[s.no];
  }
  return {
    targets: eligible(game, seat), allies: numbers(friends), proposals, nominee: game.data.nominee || 0,
    request: requested(game, seat.no), partner,
  };
}

function nextWake(game) {
  return game.phase === 'port' ? Math.min(...game.data.requests.map(r => r.expires)) : Infinity;
}

function expire(game, now) {
  game.data.requests = game.data.requests.filter(r => r.expires > now);
}

module.exports = {
  id: 'harbor', title: '雾港议会', min: 5, max: 12, skills, clocks, composition, validate, start, advance, play,
  audio, view, objectives, nextWake, expire, disconnect: removeCabin,
};
