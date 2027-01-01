const { randomUUID } = require('node:crypto');
const { check, GameError, integer, isSolo, seatAt, stage, voiceGroup } = require('./rules');
const { getPack, capacityFor } = require('./catalog');

function createTable(kind, maxUsers) {
  const pack = getPack(kind);
  const capacity = capacityFor(kind, maxUsers);
  return {
    version: 1, kind, capacity, options: pack.defaults(Math.min(8, capacity)),
    id: randomUUID(), epoch: 0, phase: 'lobby', round: 0, speaker: 0, until: 0,
    seats: [], owner: '', log: [], record: [], choices: {}, data: {}, result: null,
  };
}

function member(game, userId) {
  return game.seats.find(s => !s.bot && s.userId === userId);
}

// Observers never occupy a player seat, own the table, affect readiness,
// count towards a vote or receive a role. Only motion and projection use this lookup.
function participant(game, userId) {
  return member(game, userId) || game.ghosts?.find(s => s.userId === userId);
}

function observe(game, conn) {
  const pack = getPack(game.kind);
  check(pack.watchLimit && !participant(game, conn.userId), '无法切换至观战席');
  const ghosts = game.ghosts ??= [];
  check(ghosts.length < pack.watchLimit, '观战席已满');
  let no = -1;
  while (ghosts.some(s => s.no === no)) no--;
  const ghost = { no, userId: conn.userId, nickname: conn.nickname, ghost: true };
  ghosts.push(ghost);
  pack.arrive(game, ghost);
  return ghost;
}

function occupied(game) {
  return game.seats.filter(s => !s.bot);
}

function active(game) {
  return !['lobby', 'end'].includes(game.phase);
}

function makeSeat(no, userId, nickname, bot = false) {
  return { no, userId, nickname, bot, ready: bot, alive: true };
}

function enter(game, conn, previous, preferred) {
  if (previous) {
    if (game.owner === previous.userId) game.owner = conn.userId;
    previous.userId = conn.userId;
    if (!active(game)) previous.nickname = conn.nickname;
    return previous;
  }
  check(game.phase === 'lobby', '对局已开始，只允许原玩家回座');
  // Only a new table's first player can bring their last accepted house rules.
  // Rejoining, changing owners, spectating and rematches preserve the live table.
  if (!game.owner && !game.seats.length && preferred?.kind === game.kind && preferred.options) {
    try {
      game.options = getPack(game.kind).configure(preferred.options, game.capacity);
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      // A smaller room or an updated script can invalidate saved settings.
    }
  }
  check(game.seats.length < game.options.size, '游戏桌座位已满');
  let n = 1;
  while (seatAt(game, n)) n++;
  const seat = makeSeat(n, conn.userId, conn.nickname);
  if (!game.owner) game.owner = conn.userId;
  game.seats.push(seat);
  game.seats.sort((a, b) => a.no - b.no);
  return seat;
}

function refreshLobby(game, now) {
  for (const seat of occupied(game)) seat.ready = false;
  stage(game, 'lobby', now, 0);
}

function rematch(game, remaining) {
  const fresh = createTable(game.kind, game.capacity);
  fresh.options = game.options;
  fresh.seats = remaining.map(s => makeSeat(s.no, s.userId, s.nickname, s.bot));
  fresh.owner = member(fresh, game.owner)?.userId || occupied(fresh)[0]?.userId || '';
  Object.assign(game, fresh);
}

function departure(game, userId, now, context, leave) {
  const seat = member(game, userId);
  if (!seat) return;
  getPack(game.kind).disconnect?.(game, seat.no);
  if (game.phase === 'countdown') refreshLobby(game, now);
  if (game.phase === 'lobby') {
    seat.ready = false;
    if (leave) {
      game.seats = game.seats.filter(s => s !== seat);
      if (game.owner === userId) game.owner = occupied(game)[0]?.userId || '';
      if (!game.owner) Object.assign(game, createTable(game.kind, game.capacity));
    }
  } else if (game.phase === 'end' && leave) {
    const remaining = game.seats.filter(s => s.bot || context.online.has(s.userId));
    const people = remaining.filter(s => !s.bot);
    if (!people.length) Object.assign(game, createTable(game.kind, game.capacity));
    else if (people.every(s => s.again)) rematch(game, remaining);
  }
}

function fullAndReady(game, context) {
  return game.seats.length === game.options.size && occupied(game).length > 0 &&
    occupied(game).every(seat => seat.ready && context.online.has(seat.userId) &&
      (isSolo(game) || context.voice.has(seat.userId)));
}

function configure(game, seat, cmd, now) {
  check(game.owner === seat.userId, '只有桌主可以修改房规');
  const options = getPack(game.kind).configure(cmd.options, game.capacity);
  const people = occupied(game);
  check(options.size >= people.length, '座位数不能少于已入座玩家');
  if (people.some(s => s.no > options.size)) people.forEach((s, i) => { s.no = i + 1; });
  game.seats = people;
  game.options = options;
  getPack(game.kind).resetLobby?.(game);
  refreshLobby(game, now);
}

function toggleBots(game, seat, now) {
  check(game.owner === seat.userId, '只有桌主可以调整练习席');
  const people = occupied(game);
  if (game.seats.length > people.length) game.seats = people;
  else {
    check(people.length < game.options.size, '所有座位已坐满');
    for (let n = 1; n <= game.options.size; n++) {
      if (!seatAt(game, n)) game.seats.push(makeSeat(n, 'bot-' + n, '旅人' + n, true));
    }
    game.seats.sort((a, b) => a.no - b.no);
  }
  refreshLobby(game, now);
}

function nextWake(game) {
  const extra = getPack(game.kind).nextWake?.(game) ?? Infinity;
  return Math.min(extra, game.until || Infinity);
}

function advance(game, now, context) {
  const pack = getPack(game.kind);
  if (game.phase === 'countdown') {
    if (!fullAndReady(game, context)) return refreshLobby(game, now);
    pack.deal(game);
    if (pack.opening) return pack.opening(game, now);
    return stage(game, 'reveal', now, 15);
  }
  if (game.phase === 'reveal') return pack.start(game, now);
  check(active(game));
  pack.advance(game, now);
}

function tick(game, now, context) {
  if (game.until && game.until <= now) return advance(game, now, context);
  const pack = getPack(game.kind);
  if (pack.nextWake?.(game) <= now) pack.expire(game, now);
}

function act(game, userId, cmd, now, context) {
  const seat = participant(game, userId);
  check(seat && context.online.has(userId), '你不在这张桌上');
  check(cmd.id === game.id && cmd.epoch === game.epoch && (!game.until || now < game.until),
    '阶段已变化，请按当前提示操作');
  if (seat.ghost) {
    check(game.phase === 'explore' && !game.pausedAt && cmd.action === 'passage', '观战席只能移动和穿门');
    return getPack(game.kind).passage(game, seat, cmd);
  }
  if (cmd.action === 'ready') {
    check(['lobby', 'countdown'].includes(game.phase) && typeof cmd.ready === 'boolean');
    check(!cmd.ready || isSolo(game) || context.voice.has(userId), '请先加入语音，单人练习可直接准备');
    check(!cmd.ready || !getPack(game.kind).pendingSwap?.(game,seat.no),'请先回应换角请求');
    seat.ready = cmd.ready;
    if (!cmd.ready && game.phase === 'countdown') stage(game, 'lobby', now, 0);
    if (game.phase === 'lobby' && fullAndReady(game, context)) stage(game, 'countdown', now, 3);
    return;
  }
  if (game.phase === 'lobby') {
    if (cmd.action === 'configure') return configure(game, seat, cmd, now);
    if (cmd.action === 'fill') return toggleBots(game, seat, now);
    const pack = getPack(game.kind);
    if (pack.lobby && cmd.action !== 'move') return pack.lobby(game,seat,cmd,now,context);
    check(cmd.action === 'move' && !pack.pendingSwap?.(game,seat.no));
    const n = integer(cmd.target, 1, game.options.size, '座号');
    check(!seatAt(game, n), '这个座位已经有人了');
    seat.no = n;
    seat.ready = false;
    game.seats.sort((a, b) => a.no - b.no);
    return;
  }
  if (game.phase === 'end') {
    check(cmd.action === 'again');
    seat.again = true;
    const remaining = game.seats.filter(s => s.bot || context.online.has(s.userId));
    if (remaining.every(s => s.bot || s.again)) rematch(game, remaining);
    return;
  }
  if (cmd.action === 'fast') {
    check(isSolo(game), '只有单人练习可以快进');
    const pack = getPack(game.kind);
    if (pack.endPerformance && ['opening','scene'].includes(game.phase)) return pack.endPerformance(game,now);
    return advance(game, now, context);
  }
  if (game.phase === 'reveal') {
    check(cmd.action === 'seen');
    game.choices[seat.no] = 1;
    if (occupied(game).every(s => game.choices[s.no])) advance(game, now, context);
    return;
  }
  if (cmd.action === 'pass') {
    check(game.speaker === seat.no, '还未轮到你的席位');
    return advance(game, now, context);
  }
  check(game.phase !== 'countdown' && seat.alive);
  getPack(game.kind).play(game, seat, cmd, now, context);
}

// Walking is independent of action receipts. A client may only request one
// cardinal step from the last acknowledged position in its current act.
function move(game, userId, cmd, now, context) {
  const seat = participant(game, userId);
  const pack = getPack(game.kind);
  check(pack.move && (seat?.alive || seat?.ghost) && context.online.has(userId) &&
    game.phase === 'explore' && cmd.id === game.id && cmd.epoch === game.epoch &&
    !game.pausedAt && now < game.until, '现在不能移动');
  return pack.move(game, seat, cmd, now);
}

function audioGroups(game) {
  if (!active(game)) {
    const everyone = game.seats.concat(game.ghosts || []);
    return [voiceGroup('public', game.phase === 'end' ? everyone : game.seats, everyone)];
  }
  const pack = getPack(game.kind);
  if (game.speaker && !pack.openStage?.(game)) return [voiceGroup('floor', [seatAt(game, game.speaker)], game.seats.concat(game.ghosts || []))];
  if (['countdown', 'reveal'].includes(game.phase)) return [];
  return pack.audio(game);
}

// Deliberately allow-list all fields crossing the trust boundary. The table
// owner and staff receive exactly the same projection as any other player.
function project(game, userId, context) {
  const me = participant(game, userId);
  if (!me) return null;
  const pack = getPack(game.kind);
  return {
    kind: game.kind, id: game.id, epoch: game.epoch, phase: game.phase, round: game.round,
    until: game.until, options: game.options, speaker: game.speaker, owner: member(game, game.owner)?.no,
    seats: game.seats.map(s => ({
      no: s.no, userId: s.userId, nickname: s.nickname, bot: s.bot, alive: s.alive,
      ready: game.phase === 'end' ? !!s.again : s.ready,
      online: s.bot || context.online.has(s.userId), voice: !s.bot && context.voice.has(s.userId),
    })),
    me: { no: me.no, ...(me.ghost && { ghost: true }), ...pack.project(game, me) },
    ...(pack.watchLimit && { watching: game.ghosts?.length || 0 }),
    log: game.log.slice(-36), solo: !me.ghost && isSolo(game), objectives: pack.objectives(game.options),
    result: game.result && { ...game.result, roles: pack.reveal(game), record: game.record },
  };
}

module.exports = {
  createTable, member, participant, observe, occupied, active, enter, departure, nextWake, tick, act, move, audioGroups, project,
};
