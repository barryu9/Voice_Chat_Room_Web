const { randomUUID } = require('node:crypto');
const { check, seatAt, shuffle } = require('../rules');

const pending = (g, n) => g.data.swaps?.find(t => t.from === n || t.to === n);
const release = (g, n) => {
  if (g.data.swaps) g.data.swaps = g.data.swaps.filter(t => t.from !== n && t.to !== n);
};

function lobby(g, s, cmd, now, context) {
  check(g.phase === 'lobby' && !s.bot && !s.ghost);
  const request = pending(g,s.no);
  if (cmd.action === 'cast') {
    check(!request, '请先处理换角请求');
    const role = cmd.character;
    if (role !== null) {
      check(g.options.roles.some(c => c.skill === role), '角色未登场');
      check(!g.seats.some(p => p.pick === role), '已经有人选了这个角色');
    }
    s.pick = role ?? undefined;
    s.ready = false;
    return;
  }
  if (cmd.action === 'swap') {
    const target = seatAt(g,cmd.target);
    check(s.pick && target?.pick && !target.bot && target !== s && context.online.has(target.userId), '双方须在线且已选角');
    check(!request && !pending(g,target.no), '请先等上一次换角结束');
    check(!s.swapAfter || s.swapAfter <= now,'请稍候再询问');
    s.swapAfter = now + 5000;
    s.ready = false;
    (g.data.swaps ??= []).push({ from:s.no, to:target.no, until:now+30000, token:randomUUID() });
    return;
  }
  check(cmd.action === 'replySwap' && request && request.token === cmd.token && now < request.until,'请求已结束');
  if (cmd.accept === true) {
    const other = seatAt(g,request.from);
    check(s.no === request.to && other?.pick && s.pick && context.online.has(other.userId));
    [other.pick,s.pick] = [s.pick,other.pick];
    other.ready = s.ready = false;
  } else check(cmd.accept === false);
  release(g,s.no);
}

function reset(g) {
  delete g.data.swaps;
  for (const p of g.seats) if (!g.options.roles.some(c => c.skill === p.pick)) delete p.pick;
}
function view(g,s) {
  return { casting:{ choices:g.seats.filter(p => p.pick).map(p => ({ no:p.no, character:p.pick })),
    swap:pending(g,s.no) } };
}
function deal(g) {
  const unused = shuffle(g.options.roles.filter(c => !g.seats.some(s => s.pick === c.skill)));
  return g.seats.map(s => {
    const role = g.options.roles.find(c => c.skill === s.pick) ?? unused.pop();
    delete s.pick;
    delete s.swapAfter;
    return role;
  });
}
module.exports = { lobby, view, deal, reset, release, pending };
