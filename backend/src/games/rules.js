// Pure, synchronous rule helpers. A game never receives a Socket or a Room.
const { randomInt } = require('node:crypto');
const { containsBlockedWord } = require('../utils/blockedWords');

class GameError extends Error {}

function check(condition, message = '此操作当前不可用') {
  if (!condition) throw new GameError(message);
}

function integer(value, min, max, label) {
  check(Number.isInteger(value) && value >= min && value <= max, label + '应为 ' + min + ' 至 ' + max + ' 的整数');
  return value;
}

function sample(list) {
  return list.length ? list[randomInt(list.length)] : undefined;
}

function shuffle(list) {
  const result = list.slice();
  for (let i = result.length - 1; i > 0; --i) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function validateOptions(pack, input, capacity) {
  check(input && typeof input === 'object' && !Array.isArray(input), '房规无效');
  const size = integer(input.size, pack.min, capacity, '人数');
  const clocks = {};
  for (const { key, title, min, max } of pack.clocks) {
    clocks[key] = integer(input.clocks?.[key], min, max, title + '秒数');
  }
  const names = new Set();
  check(Array.isArray(input.roles) && input.roles.length > 0 && input.roles.length <= size, '请为每个座位分配职业');
  const roles = input.roles.map(role => {
    const skill = pack.skills.find(s => s.id === role?.skill);
    check(skill, '未知的职业能力');
    const name = typeof role.name === 'string' && role.name.trim();
    check(name && /^[\p{Script=Han}A-Za-z0-9]{1,8}$/u.test(name) && !containsBlockedWord(name),
      '职业名限定 1 至 8 个汉字、字母或数字，且不能含违规词汇');
    check(name !== '存疑' && !pack.skills.some(s => (s.title === name && s.id !== skill.id) ||
      (s.side === name && s.side !== skill.side)), '职业名不能与其他能力、敌对阵营或标注重名');
    check(!names.has(name), '职业名不能重复，同职业请修改人数');
    names.add(name);
    const count = integer(role.count, 1, size, '职业人数');
    const limit = skill.editable ? integer(role.limit ?? 0, 0, 9, '使用次数') : 0;
    const unique = !!skill.editable && (role.unique ?? !!skill.unique);
    check(typeof unique === 'boolean', '目标限制无效');
    return { name, skill: skill.id, side: skill.side, count, limit, unique };
  });
  check(roles.reduce((n, r) => n + r.count, 0) === size, '职业总人数与座位数不一致');
  const options = { size, clocks, roles };
  pack.validate(options, input);
  return options;
}

function preset(pack, size) {
  const clocks = Object.fromEntries(pack.clocks.map(c => [c.key, c.seconds]));
  const roles = Object.entries(pack.composition(size)).filter(([, n]) => n > 0).map(([skill, count]) => ({
    skill, count, name: pack.skills.find(s => s.id === skill).title,
  }));
  return validateOptions(pack, { size, roles, clocks }, size);
}

function living(game) {
  return game.seats.filter(s => s.alive);
}

function seatAt(game, no) {
  return game.seats.find(s => s.no === no);
}

function numbers(list) {
  return list.map(s => s.no);
}

function isSolo(game) {
  return game.seats.length > 1 && game.seats.filter(s => !s.bot).length === 1;
}

// Every transition invalidates actions made on the old screen, even when the
// next speaker uses the same phase name. No information about private moves
// (e.g. the number of night actions) is encoded in the public epoch.
function stage(game, phase, now, seconds, speaker = 0) {
  game.epoch++;
  game.phase = phase;
  game.speaker = speaker;
  delete game.speakerUntil;
  game.choices = {};
  game.until = seconds ? now + seconds * 1000 : 0;
}

function log(game, message) {
  const line = '第' + game.round + '轮 · ' + message;
  game.log.push(line);
  game.record.push(line);
}

function finish(game, now, winner, reason) {
  game.result = { winner, reason };
  log(game, reason);
  stage(game, 'end', now, 0);
}

function targets(game, seat, filter = () => true) {
  if (!seat.alive || (seat.role.limit && seat.used >= seat.role.limit)) return [];
  return numbers(living(game).filter(other => other !== seat && filter(other) &&
    !(seat.role.unique && seat.lastRound === game.round - 1 && seat.lastTarget === other.no)));
}

function settleSkill(game, seat) {
  const choice = game.choices[seat.no];
  if (choice) {
    seat.used++;
    seat.lastRound = game.round;
    seat.lastTarget = choice;
    game.record.push('第' + game.round + '夜 · ' + seat.no + '号「' + seat.role.name + '」选择了 ' + choice + ' 号');
  }
  return choice;
}

function submit(game, seat, target, options) {
  check(seat.alive && game.choices[seat.no] === undefined, '本阶段已提交或无权操作');
  check(Number.isInteger(target) && options.includes(target), '请选择有效目标');
  game.choices[seat.no] = target;
}

function submitted(game, list = living(game)) {
  return list.every(s => game.choices[s.no] !== undefined);
}

function leaders(choices) {
  const tally = new Map();
  for (const no of Object.values(choices)) {
    if (no) tally.set(no, (tally.get(no) || 0) + 1);
  }
  const high = Math.max(...tally.values());
  return [...tally].filter(([, count]) => count === high).map(([no]) => no).sort((a, b) => a - b);
}

function voteLog(game, label, format = n => n ? n + ' 号' : '弃票') {
  const perSeat = living(game).map(seat => seat.no + '→' + format(game.choices[seat.no] || 0));
  log(game, label + '　' + perSeat.join('　'));
}

function voiceGroup(mode, senders, listeners = senders) {
  return { mode, send: numbers(senders), receive: numbers(listeners) };
}

function speech(game, phase, now, no, seconds) {
  const seat = seatAt(game, no);
  stage(game, phase, now, seat.bot ? 3 : seconds, no);
}

module.exports = {
  GameError, check, integer, sample, shuffle, validateOptions, preset, living, seatAt, numbers, isSolo,
  stage, log, finish, targets, settleSkill, submit, submitted, leaders, voteLog, voiceGroup, speech,
};
