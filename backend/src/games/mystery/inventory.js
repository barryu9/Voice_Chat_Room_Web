const { randomUUID } = require('node:crypto');
const { check, seatAt, isSolo } = require('../rules');

// Common observations are copied. A unique prop changes hands only on acceptance.
function inventory(book, clue, roleOf) {
  const holder = entry => entry.owner ?? entry.by; // snapshots from the first edition
  const owned = (g, s, id) => g.data.evidence.find(e => e.id === id && holder(e) === s.no);
  const roleFor = (g, c) => {
    if (!c.forRole) return;
    const person = g.seats.find(s => s.role.skill === c.forRole);
    // Only authored substitutes can replace an eliminated specialist. An offline player still owns their role.
    if (person && (person.alive || !c.substitute) && !(person.bot && isSolo(g))) return c.forRole;
  };
  function usable(g, s, id) {
    const role = roleFor(g, clue(id));
    return !!owned(g,s,id) && (!role || role === s.role.skill);
  }
  function contents(g, s) {
    if (s.ghost) return [];
    return g.data.evidence.filter(e => holder(e) === s.no).map(e => {
      const c = clue(e.id);
      const forRole = roleFor(g,c);
      const text = !forRole && c.substitute ? c.text + c.substitute : c.text;
      return { id:c.id, at:c.at, title:c.title, text, item:!!c.item, unique:!!c.unique, round:e.round,
        key:book.acts[e.round - 1].keys.includes(c.id), forRole, story:c.story };
    }).concat(s.notes || []);
  }
  function notify(s, id, from) {
    s.receipt = { id, from, serial:(s.receipt?.serial ?? 0) + 1 };
  }
  function remember(g, s, kind, where, title, text) {
    const id = roleOf(s).id + '-' + kind;
    (s.notes ??= []).push({ id, at:where, title, text, round:g.round, record:true,
      item:false, key:false, story:roleOf(s).reflection });
    notify(s,id);
  }
  const involved = (o, no) => o.from === no || o.to === no;
  const current = (g, no) => g.data.offers?.find(o => involved(o,no));
  function cancel(g, no) {
    if (!current(g,no)) return false;
    g.data.offers = g.data.offers.filter(o => !involved(o,no));
    return true;
  }
  function disconnect(g, no) {
    cancel(g,no);
    const s = seatAt(g,no);
    if (s) delete s.exhibit;
  }
  function eligible(g, giver, taker, entry, context) {
    check(giver && taker && giver !== taker && giver.alive && taker.alive &&
      !giver.bot && !taker.bot && context.online.has(giver.userId) && context.online.has(taker.userId),
    '对方暂时无法接收');
    check(g.data.positions[giver.no].map === g.data.positions[taker.no].map,'请先进入同一场景');
    check(entry && holder(entry) === giver.no, '这件物品不在你的背包里');
    check(!owned(g,taker,entry.id),'对方已经有这条记录');
    const role = roleFor(g,clue(entry.id));
    check(!role || role === taker.role.skill,'物件只能交给能使用它的人');
  }
  function exchange(g, s, cmd, now, context) {
    check(g.phase === 'explore' && !g.pausedAt && s.alive && !s.bot);
    const offer = current(g,s.no);
    if (cmd.action === 'offer') {
      const recipient = seatAt(g,cmd.target);
      const entry = owned(g,s,cmd.clue);
      eligible(g,s,recipient,entry,context);
      check(!offer && !current(g,recipient.no),'还有一笔交接没有结束');
      check(!s.offerAfter || s.offerAfter <= now, '请稍候再发起递交');
      s.offerAfter = now + 2500;
      (g.data.offers ??= []).push({ token:randomUUID(), from:s.no, to:recipient.no,
        id:entry.id, until:now + 30000 });
      return;
    }
    check(offer && offer.token === cmd.token && now < offer.until,'交接已结束');
    if (cmd.decision === 'cancel' && s.no === offer.from) return cancel(g,s.no);
    check(s.no === offer.to, '请等待对方接收');
    if (cmd.decision === 'decline') return cancel(g,s.no);
    check(cmd.decision === 'accept');
    const giver = seatAt(g,offer.from);
    const entry = owned(g,giver,offer.id);
    eligible(g,giver,s,entry,context);
    const unique = clue(entry.id).unique;
    if (unique) {
      entry.owner = s.no;
      delete giver.challenge;
    } else {
      g.data.evidence.push({ ...entry, owner:s.no });
    }
    if (unique && entry.round === g.round) {
      (giver.emptySites ??= []).push(clue(entry.id).at);
      s.emptySites = s.emptySites?.filter(at => at !== clue(entry.id).at);
      if (giver.detail?.at === clue(entry.id).at) giver.detail.spent = true;
    }
    if (entry.round === g.round && s.detail?.at === clue(entry.id).at) {
      s.detail.open = true;
      delete s.detail.spent;
    }
    // A fellow investigator can hand over the result of a puzzle while
    // the recipient is still looking at their own copy of the lock.
    if (s.challenge === entry.id) delete s.challenge;
    notify(s,entry.id,giver.no);
    cancel(g,s.no);
  }
  function exhibit(g, s, cmd) {
    check(g.phase === 'discuss' && s.alive && !s.bot);
    if (cmd.clue === null) { delete s.exhibit; return; }
    const item = contents(g,s).find(e => e.id === cmd.clue);
    check(item,'只能出示自己持有的线索');
    s.exhibit = item.id;
  }
  function project(g,s) {
    const evidence = contents(g,s);
    const receipt = g.phase === 'explore' && evidence.some(e => e.id === s.receipt?.id) ?
      { ...s.receipt, arrange:canArrange(g,s),
        irreversible: !s.receipt.from && !s.notes?.some(n=>n.id===s.receipt.id) ? clue(s.receipt.id)?.irreversible : undefined } : undefined;
    const pending = g.phase === 'explore' && current(g,s.no);
    const offer = pending ? { token:pending.token, from:pending.from, to:pending.to, until:pending.until,
      shared:!clue(pending.id).unique,
      title:pending.from === s.no ? clue(pending.id).title : clue(pending.id).unique ? '尚未拆封的物件' : '一条未读的线索' } : undefined;
    const shown = [];
    if (g.phase === 'discuss') {
      for (const person of g.seats) {
        if (!person.exhibit || !person.alive) continue;
        const item = contents(g,person).find(e => e.id === person.exhibit);
        // Never publish the finder's internal monologue or their task status.
        if (item) shown.push({ no:person.no, id:item.id, title:item.title, text:item.text, round:item.round });
      }
    }
    return { evidence, receipt, offer, shown };
  }
  function canArrange(g,s) {
    const receipt = s.receipt;
    return !!(receipt && !receipt.from && s.detail && s.detail.at === clue(receipt.id)?.at &&
      g.data.lastFind?.[receipt.id] === s.no && owned(g,s,receipt.id)?.round === g.round && !clue(receipt.id).unique && !clue(receipt.id).irreversible);
  }
  function arrange(g,s,cmd) {
    check(canArrange(g,s) && s.receipt.serial === cmd.serial && typeof cmd.leaveOpen === 'boolean',
      '现场已经发生变化');
    (g.data.traces ??= {})[s.receipt.id] = cmd.leaveOpen;
    delete g.data.lastFind[s.receipt.id];
  }
  function nextWake(g) {
    return Math.min(Infinity,...(g.data.offers || []).map(o => o.until));
  }
  function expire(g,now) {
    g.data.offers = (g.data.offers || []).filter(o => o.until > now);
  }
  // Old saved games recorded finds in the public log. Restore ownership from
  // the original finder and remove those entries before anyone can rejoin.
  function restore(g) {
    g.data.offers = [];
    delete g.data.swaps;
    for (const key of ['log','record']) {
      g[key] = g[key].filter(line => !/号发现了|补充证词 ·/.test(line));
    }
    for (const report of g.data.reports || []) report.text = book.acts[report.round-1].fallback;
    for (const s of g.seats) {
      if (!s.role || s.notes) continue;
      const person = roleOf(s);
      if (s.taskDone) remember(g,s,'task',...person.task);
      if (s.requiredDone && !s.bot && person.required) remember(g,s,'required',...person.required);
      if (s.powerUsed && person.power) remember(g,s,'power',person.power.at,person.power.name,person.power.reward);
      if (s.notes) delete s.receipt;
    }
  }
  return { owned, usable, arrange, notify, remember, project, exchange, exhibit, cancel, disconnect, nextWake, expire, restore };
}

module.exports = { inventory };
