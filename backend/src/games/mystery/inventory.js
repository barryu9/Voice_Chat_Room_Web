const { randomUUID } = require('node:crypto');
const { check, seatAt, isSolo } = require('../rules');

const priorHeadings = {
  mystery: ['迟到的呼救', '楼座的第二个人', '最后一个名字'],
  inn: ['门外第四声', '两座洪家寨', '谁穿了那件衣'],
};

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
    const entry = owned(g,s,id);
    return !!entry && !entry.consumed && (!role || role === s.role.skill);
  }
  function contents(g, s) {
    if (s.ghost) return [];
    return g.data.evidence.filter(e => holder(e) === s.no).map(e => {
      const c = clue(e.id);
      // Keep a notebook entry so a spent material cannot be picked up again,
      // handed to someone else, or mistaken for a second usable object.
      if (e.consumed) return { id:c.id, at:c.at, title:c.title + '（已用完）', text:c.spentText,
        item:false, key:false, record:true, round:e.round, story:c.story };
      const forRole = roleFor(g,c);
      const text = !forRole && c.substitute ? c.text + c.substitute : c.text;
      return { id:c.id, at:c.at, title:c.title, text, item:!!c.item, unique:!!c.unique, round:e.round,
        key:book.acts[e.round - 1].keys.includes(c.id), forRole, story:c.story };
    }).concat(s.notes || []);
  }
  function nextSerial(s) {
    s.serial = (s.serial ?? s.receipt?.serial ?? 0) + 1;
    return s.serial;
  }
  function notify(s, id, from) {
    s.receipt = { id, from, serial:nextSerial(s) };
  }
  const noteId = (s, action) => roleOf(s).id + '-' + action.id;
  const completed = (s, action) => !!s.notes?.some(n => n.id === noteId(s,action));
  // The exhibit contains only the extract. The motive and the rest of the
  // owner's recollection stay in the private story, including after restore.
  function noteFor(s,action,round) {
    return { id:noteId(s,action), at:action.at, round, record:true, item:false, key:false,
      title:action.title || action.name, text:action.proof || action.reward,
      story:action.proof ? action.reward : roleOf(s).reflection, proof:!!action.proof };
  }
  function remember(g,s,action) {
    check(action && !completed(s,action),'这里没有新的个人发现');
    const note = noteFor(s,action,g.round);
    (s.notes ??= []).push(note);
    notify(s,note.id);
  }
  const involved = (o, no) => o.from === no || o.to === no;
  const current = (g, no) => g.data.offers?.find(o => involved(o,no));
  function cancel(g, no) {
    if (!current(g,no)) return false;
    g.data.offers = g.data.offers.filter(o => !involved(o,no));
    return true;
  }
  function consume(g, s, id) {
    check(usable(g,s,id), '这件物品已经用完');
    owned(g,s,id).consumed = true;
    const offer = current(g,s.no);
    if (offer?.from === s.no && offer.id === id) cancel(g,s.no);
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
    check(entry && !entry.consumed && holder(entry) === giver.no, '这件物品不在你的背包里');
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
      delete s.detail.spent;
    }
    // Receiving a record does not change the physical lock or count as a visit.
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
      { ...s.receipt, arrange:s.detail?.decision?.serial === s.receipt.serial,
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
  // The choice belongs to one completed interaction, not to possession
  // of a clue. Moving away, disconnecting or expiring the lease revokes it.
  const reversible = c => !c.observation && !c.unique && !c.irreversible && !c.consumes;
  function investigate(g,s,c,acquire) {
    if (acquire) {
      if (c.consumes) consume(g,s,c.consumes);
      g.data.evidence.push({ round:c.sourceRound ?? g.round, id:c.id, by:s.no, owner:s.no });
      notify(s,c.id);
    }
    if (!s.surveyed.includes(c.id)) s.surveyed.push(c.id);
    s.detail.completed = true;
    // Looking at the body records personal notes without touching the scene.
    if (c.observation) return;
    // Leaving traces is the safe default even if the player drops out.
    (g.data.traces ??= {})[c.id] = true;
    if (reversible(c)) {
      const serial = acquire ? s.receipt.serial : nextSerial(s);
      s.detail.decision = { id:c.id, serial, review:!acquire };
    }
  }
  function arrange(g,s,cmd) {
    const choice = s.detail?.decision;
    const c = choice && clue(choice.id);
    check(c && reversible(c) && c.at === cmd.at && choice.serial === cmd.serial &&
      typeof cmd.leaveOpen === 'boolean', '现场已经发生变化');
    g.data.traces[c.id] = cmd.leaveOpen;
    delete s.detail.decision;
    if (!cmd.leaveOpen) {
      s.detail.open = false;
      delete s.detail.completed;
    }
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
    delete g.data.lastFind;
    // Old editions could copy some originals. Preserve the first pickup's
    // current owner and every genuine observation, including shared traces.
    if (g.data.evidence) {
      const originals = new Set();
      g.data.evidence = g.data.evidence.filter(entry => {
        if (!clue(entry.id)?.unique) return true;
        if (originals.has(entry.id)) return false;
        originals.add(entry.id);
        return true;
      });
      for (const e of g.data.evidence) {
        const c = clue(e.id);
        // An absent flag in a legacy snapshot means the find was left in place.
        // A destroyed object can never be reset, even by an older save.
        if (c && !c.observation) {
          const traces = g.data.traces ??= {};
          if (!reversible(c) || traces[c.id] == null) traces[c.id] = true;
        }
        const material = c?.consumes;
        if (material) {
          const source = g.data.evidence.find(v => v.id === material);
          if (source) source.consumed = true;
        }
      }
    }
    const headings = new Map((priorHeadings[book.id] || []).map((title,i) => {
      const prefix = '第' + (i+1) + '轮 · ';
      return [prefix + title, prefix + book.acts[i].title];
    }));
    for (const key of ['log','record']) {
      g[key] = g[key].filter(line => !/号发现了|补充证词 ·/.test(line)).map(line => headings.get(line) ?? line);
    }
    for (const report of g.data.reports || []) report.text = book.acts[report.round-1].fallback;
    for (const s of g.seats) {
      if (!s.role) continue;
      // A shared copy retains the original investigator in "by".
      s.surveyed ??= [...new Set((g.data.evidence || []).filter(e => e.by === s.no).map(e => e.id))];
      const person = roleOf(s);
      const prev = s.notes || [];
      const flags = { task:s.taskDone, cover:s.requiredDone && !s.bot, power:s.powerUsed };
      const legacy = person.id + '-required';
      const renamed = person.id + '-cover';
      if (s.exhibit === legacy) s.exhibit = renamed;
      if (s.receipt?.id === legacy) s.receipt.id = renamed;
      const notes = new Map();
      const actions = person.tasks.concat(person.powers);
      for (const saved of prev) {
        const id = saved.id === legacy ? renamed : saved.id;
        const action = actions.find(a => noteId(s,a) === id);
        if (action) notes.set(id,noteFor(s,action,saved.round));
      }
      for (const action of actions) {
        const id = noteId(s,action);
        if (flags[action.id] && !notes.has(id)) notes.set(id,noteFor(s,action,g.round));
      }
      s.notes = [...notes.values()];
      delete s.taskDone;
      delete s.requiredDone;
      delete s.powerUsed;
    }
  }
  return { owned, completed, usable, reversible, investigate, arrange, remember, project, exchange, exhibit, cancel, disconnect, nextWake, expire, restore };
}

module.exports = { inventory };
