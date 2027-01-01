const { randomUUID } = require('node:crypto');
const { check, living, log } = require('../rules');

// The electorate is fixed at proposal time. Reconnecting, changing rooms and
// changing one's microphone state must never change the majority required.
const seconds = 180, windowMs = 30000, cooldown = 120000;
const allowed = g => (g.phase === 'explore' && !g.data.gather) || g.phase === 'discuss';
const voters = g => living(g).filter(s => !s.bot);
function clear(g) {
  delete g.data.timeVote;
  delete g.data.timeResult;
}
function finish(g, now, passed) {
  const text = passed ? '加时通过，已增加 3 分钟' : '加时未通过';
  if (passed) {
    g.until += seconds * 1000;
    // A successful vote to keep talking invalidates early-finish votes.
    if (g.phase === 'discuss') g.choices = {};
  }
  g.data.timeResult = { text, until:now+6000 };
  log(g, text);
  delete g.data.timeVote;
}
function play(g, seat, cmd, now) {
  check(allowed(g) && g.until > now && !g.pausedAt, '当前阶段不能申请加时');
  check(seat.alive && !seat.bot && !seat.ghost);
  const data = g.data;
  if (cmd.action === 'extend') {
    check(!data.timeVote, '已有加时申请');
    check(!data.extendAfter || data.extendAfter <= now, '全桌加时申请冷却中');
    const people = voters(g);
    data.extendAfter = now + cooldown;
    data.timeVote = { token:randomUUID(), from:seat.no, until:Math.min(g.until,now+windowMs),
      total:people.length, need:Math.floor(people.length / 2) + 1, yes:[seat.no], no:[] };
    log(g, seat.no + ' 号发起加时申请');
  } else {
    const v = data.timeVote;
    check(v && cmd.token === v.token && now < v.until, '该申请已结束');
    check(typeof cmd.accept === 'boolean');
    check(!v.yes.includes(seat.no) && !v.no.includes(seat.no), '已经表过态了');
    (cmd.accept ? v.yes : v.no).push(seat.no);
  }
  const v = data.timeVote;
  if (v.yes.length >= v.need) finish(g,now,true);
  else if (v.total-v.no.length < v.need) finish(g,now,false);
}
function project(g,s) {
  if (!allowed(g)) return;
  const v = g.data.timeVote;
  return { seconds, after:g.data.extendAfter, result:g.data.timeResult,
    vote:v && { token:v.token, from:v.from, until:v.until, total:v.total, need:v.need, yes:v.yes.length,
      choice:v.yes.includes(s.no) ? 'yes' : v.no.includes(s.no) ? 'no' : undefined } };
}
function nextWake(g) {
  return Math.min(g.data.timeVote?.until ?? Infinity, g.data.extendAfter ?? Infinity, g.data.timeResult?.until ?? Infinity);
}
function expire(g,now) {
  if (g.data.timeVote?.until <= now) finish(g,now,false);
  if (g.data.timeResult?.until <= now) delete g.data.timeResult;
  if (g.data.extendAfter <= now) delete g.data.extendAfter;
}
module.exports = { play, clear, project, nextWake, expire };
