const {
  check, integer, sample, living, seatAt, numbers, stage, log, finish, targets, settleSkill, submit, submitted,
  leaders, voteLog, voiceGroup, speech,
} = require('./rules');

const skills = [
  { id: 'hunt', title: '影狼', side: '影狼', text: '夜间与同伴密谈，共同选一位非同伴袭击。平票时不袭击。' },
  { id: 'see', title: '侦察员', side: '居民', editable: true, text: '查验一位其他玩家，天亮后私下获知其阵营。' },
  { id: 'guard', title: '守卫', side: '居民', editable: true, unique: true, text: '守护一位其他玩家，抵消当夜的袭击。' },
  { id: 'track', title: '巡夜人', side: '居民', editable: true, text: '跟踪一位其他玩家，获知对方今晚是否选择过行动目标。' },
  { id: 'rest', title: '居民', side: '居民', text: '根据发言、投票和公开结果找出影狼。' },
];
const clocks = [
  { key: 'night', title: '夜间行动', seconds: 45, min: 10, max: 180 },
  { key: 'turn', title: '每席发言', seconds: 60, min: 10, max: 240 },
  { key: 'vote', title: '投票', seconds: 20, min: 8, max: 90 },
];

function composition(size) {
  const hunt = size < 9 ? 2 : size < 12 ? 3 : 4;
  return { hunt, see: 1, guard: 1, rest: size - hunt - 2 };
}

function validate(options, input) {
  const wolves = options.roles.reduce((n, r) => n + (r.skill === 'hunt' ? r.count : 0), 0);
  check(wolves && wolves * 2 < options.size, '影狼至少一人，且须少于总人数的一半');
  options.runoff = input.runoff ?? true;
  options.farewell = input.farewell ?? false;
  options.drawAfter = integer(input.drawAfter ?? 3, 2, 5, '平局所需轮数');
  check(typeof options.runoff === 'boolean' && typeof options.farewell === 'boolean', '平票或遗言设置无效');
}

function isWolf(s) { return s.role.skill === 'hunt'; }

function objectives(options) {
  return [
    { side: '居民', text: '让所有影狼出局。只要最后一名影狼被放逐，居民阵营立即获胜。' },
    { side: '影狼', text: '使存活影狼人数达到或超过其余存活人数。占到一半即获胜。' },
    { side: '平局', text: '连续 ' + (options.drawAfter ?? 3) + ' 个完整昼夜无人出局。任一玩家出局都会重新计数。' },
  ];
}

function eligible(game, seat) {
  if (!seat.alive) return [];
  if (game.phase === 'night') {
    if (seat.role.skill === 'rest') return [];
    const ids = targets(game, seat, other => !isWolf(seat) || !isWolf(other));
    return ids.length ? [0, ...ids] : [];
  }
  if (['vote', 'runoff'].includes(game.phase)) {
    const list = game.phase === 'vote' ? numbers(living(game)) : game.data.tied;
    return [0, ...list.filter(n => n !== seat.no)];
  }
  return [];
}

function botChoices(game) {
  for (const seat of living(game)) {
    if (!seat.bot) continue;
    const options = eligible(game, seat).filter(n => n > 0);
    if (options.length) game.choices[seat.no] = sample(options);
    else if (game.phase !== 'night') game.choices[seat.no] = 0;
  }
}

function victory(game, now) {
  const alive = living(game);
  const wolves = alive.filter(isWolf);
  if (wolves.length === 0) finish(game, now, '居民', '最后一名影狼已出局');
  else if (wolves.length * 2 >= alive.length) finish(game, now, '影狼', '影狼人数已达到其余存活人数');
  return !!game.result;
}

function night(game, now) {
  game.data.firstCount = living(game).length;
  game.data.tied = [];
  game.data.ousted = 0;
  game.round++;
  stage(game, 'night', now, game.options.clocks.night);
  botChoices(game);
}

function dawn(game, now) {
  const alive = living(game);
  const saved = new Set();
  const votes = {};
  for (const s of alive) {
    const choice = settleSkill(game, s);
    if (s.role.skill === 'guard' && choice) saved.add(choice);
    if (isWolf(s) && choice) votes[s.no] = choice;
  }
  const winners = leaders(votes);
  const hit = winners.length === 1 && !saved.has(winners[0]) ? winners[0] : 0;
  if (hit) {
    seatAt(game, hit).alive = false;
    game.data.stale = 0;
  }
  for (const s of living(game)) {
    const n = game.choices[s.no];
    if (!n) continue;
    const prefix = '第' + game.round + '夜 · ' + n + ' 号';
    if (s.role.skill === 'see') s.notes.push(prefix + '属于' + seatAt(game, n).role.side + '阵营');
    if (s.role.skill === 'track') s.notes.push(prefix + (game.choices[n] ? '选择过行动目标' : '未选择行动目标'));
  }
  log(game, hit ? '昨夜 ' + hit + ' 号出局' : '昨夜无人出局');
  if (!victory(game, now)) stage(game, 'dawn', now, 5);
}

function openVote(game, now, phase) {
  stage(game, phase, now, game.options.clocks.vote);
  botChoices(game);
  if (submitted(game)) countVotes(game, now);
}

function nextTurn(game, now, plea) {
  const order = plea ? game.data.tied : numbers(living(game));
  const next = order.find(n => n > game.speaker);
  if (!next) return openVote(game, now, plea ? 'runoff' : 'vote');
  speech(game, plea ? 'plea' : 'speech', now, next, plea ? Math.min(20, game.options.clocks.turn) : game.options.clocks.turn);
}

function countVotes(game, now) {
  const top = leaders(game.choices);
  const first = game.phase === 'vote';
  voteLog(game, first ? '首轮投票' : '复投');
  if (top.length > 1 && first && game.options.runoff) {
    game.data.tied = top;
    log(game, top.join('、') + ' 号平票，依次申辩');
    nextTurn(game, now, true);
    return;
  }
  if (top.length === 1) {
    const seat = seatAt(game, top[0]);
    seat.alive = false;
    game.data.stale = 0;
    game.data.ousted = seat.no;
    log(game, seat.no + ' 号被放逐');
    if (victory(game, now)) return;
    if (game.options.farewell) return speech(game, 'farewell', now, seat.no, Math.min(30, game.options.clocks.turn));
  } else {
    log(game, top.length ? '平票，未放逐任何人' : '全员弃票，未放逐任何人');
    if (game.data.firstCount === living(game).length) {
      game.data.stale = (game.data.stale || 0) + 1;
      if (game.data.stale >= (game.options.drawAfter ?? 3)) {
        return finish(game, now, '平局', '连续 ' + game.data.stale + ' 个昼夜无人出局');
      }
    }
  }
  stage(game, 'outcome', now, 5);
}

function advance(game, now) {
  switch (game.phase) {
    case 'night': return dawn(game, now);
    case 'dawn':
    case 'speech': return nextTurn(game, now, false);
    case 'plea': return nextTurn(game, now, true);
    case 'farewell': return stage(game, 'outcome', now, 4);
    case 'vote':
    case 'runoff': return countVotes(game, now);
    case 'outcome': return night(game, now);
    default: throw new Error('Unknown moon stage');
  }
}

function play(game, seat, cmd, now) {
  check(cmd.action === 'choose');
  submit(game, seat, cmd.target, eligible(game, seat));
  if (game.phase === 'night') return 'private';
  if (submitted(game)) countVotes(game, now);
  else return 'private';
}

function audio(game) {
  if (game.phase === 'night') return [voiceGroup('team', living(game).filter(isWolf))];
  return [];
}

function view(game, seat) {
  const friends = isWolf(seat) ? game.seats.filter(s => s !== seat && isWolf(s)) : [];
  const proposals = {};
  if (game.phase === 'night' && isWolf(seat) && seat.alive) {
    for (const s of friends) if (s.alive && game.choices[s.no] !== undefined) proposals[s.no] = game.choices[s.no];
  }
  return {
    targets: eligible(game, seat), allies: numbers(friends), proposals,
    tied: game.data.tied || [], ousted: game.data.ousted || 0, stale: game.data.stale || 0,
  };
}

module.exports = {
  id: 'moon', title: '月隐村', min: 6, max: 12, skills, clocks, composition, validate,
  start: night, advance, play, audio, view, objectives,
};
