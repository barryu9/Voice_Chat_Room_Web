// Rehearse using the same command validators as real seats. Do not edit game state
// to put a prop in a bag, unlock a site, teleport or select an ending.
import assert from 'node:assert/strict';
import engine from '../../backend/src/games/engine.js';

export function walkPath(room, from, to) {
  const seen = new Set();
  const queue = [[from.x,from.y,[]]];
  for (const [x,y,steps] of queue) {
    const key = x + ',' + y;
    if (seen.has(key) || room.tiles[y]?.[x] !== '.') continue;
    if (x === to.x && y === to.y) return steps;
    seen.add(key);
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) queue.push([x+dx,y+dy,steps.concat({dx,dy})]);
  }
  throw new Error('地图上走不到 ' + room.id + ' / ' + to.x + ',' + to.y);
}
export const doors = m => [m.door,...(m.exits || [])];
function visitRoom(maps, from, to) {
  const seen = new Set();
  const queue = [[from,[]]];
  for (const [id,path] of queue) {
    if (id === to) return path;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const door of doors(maps.find(m=>m.id===id))) queue.push([door.to,path.concat(door)]);
  }
  throw new Error('门路不通 ' + from + ' / ' + to);
}
export function validateMap(book) {
  for (const map of book.maps) {
    const [x,y] = map.start;
    assert.ok(map.tiles.every(row=>row.length===map.tiles[0].length));
    for (const point of [...map.places,...doors(map)]) walkPath(map,{x,y},point);
    for (const [sx,sy] of [...(map.entries || []),...(map===book.maps[0]?book.spawns:[])]) walkPath(map,{x,y},{x:sx,y:sy});
    for (const d of doors(map)) assert.ok(doors(book.maps.find(m=>m.id===d.to)).some(p=>p.to===map.id));
    for (const start of book.maps) visitRoom(book.maps,start.id,map.id);
  }
}

function play(book, pack, size, route, interim) {
  const g = engine.createTable(book.id,size);
  const context = {online:new Set(),voice:new Set(),muted:new Set()};
  const seats = book.cast.slice(0,size);
  const uid = i=>'audit-'+i;
  let now = 10000;
  const act = (i,action,fields={})=>engine.act(g,uid(i),{id:g.id,epoch:g.epoch,action,...fields},now,context);
  const me = i=>engine.project(g,uid(i),context).me.drama;
  const seat = id=>seats.findIndex(p=>p.id===id)+1;
  const trace = [], frames = {}, records = {}, votes = [];
  const full = route === 'perfect';
  const withheld = route === 'withheld';
  const timeout = ()=>{ assert.ok(g.until>now,g.phase); engine.tick(g,now=g.until,context); };
  function through(phase) {
    let count=0;
    do { timeout(); assert.ok(++count<100); } while(g.phase===phase);
  }
  seats.forEach((p,i)=>{
    context.online.add(uid(i+1)); context.voice.add(uid(i+1));
    engine.enter(g,{userId:uid(i+1),nickname:'席'+(i+1)});
  });
  act(1,'configure',{options:{...pack.defaults(size),interim}});
  seats.forEach((c,i)=>act(i+1,'cast',{character:c.id}));
  seats.forEach((c,i)=>act(i+1,'ready',{ready:true}));
  assert.equal(g.phase,'countdown'); timeout();
  assert.equal(g.phase,'opening'); through('opening');
  assert.equal(g.phase,'read'); seats.forEach((_,i)=>act(i+1,'seen'));
  function approach(i,at,independent=false) {
    const position = ()=>g.data.positions[i];
    const room = ()=>book.maps.find(m=>m.id===position().map);
    const enter = ()=>act(i,'inspect',{step:position().step});
    function walk(point) {
      for (const change of walkPath(room(),position(),point)) {
        engine.move(g,uid(i),{...change,step:position().step,id:g.id,epoch:g.epoch},now+=110,context);
      }
    }
    const dest = book.maps.find(m=>m.places.some(p=>p.id===at));
    for (const door of visitRoom(book.maps,room().id,dest.id)) { walk(door); enter(); }
    walk(dest.places.find(p=>p.id===at)); enter();
    const target = {at,step:position().step};
    const before = me(i).scenery;
    const {open,action} = me(i).detail;
    const entry = open ? 'open' : independent && action ? 'button' : action ? 'public' : 'personal';
    if (entry==='public' || entry==='personal') act(i,'uncover',target);
    return {target,before,entry,preview:me(i).scenery};
  }
  function record(key,i,stage) {
    const result = me(i);
    const item = result.evidence.find(e=>e.id===key);
    assert.ok(item,key);
    frames[key] = {entry:stage.entry,before:stage.before,preview:stage.preview,after:result.scenery,at:stage.target.at,round:g.round,role:seats[i-1].id};
    records[key] = {revisit:result.detail.revisit, title:item.title, text:item.text};
    act(i,'leaveSite',stage.target);
  }
  // A second player walks the same sites without anyone showing or handing
  // over an original. Only the first pass contributes art frames.
  function revisit(chapter) {
    const reader = seats.find(p=>p.id!==book.culprit && chapter.clues.every(c=>frames[c.id].role!==p.id));
    const label = book.title+' '+size+' 人第 '+g.round+' 幕';
    assert.ok(reader,label+' 藏证回放需要安排一位未参与本幕首查的平民');
    const i = seat(reader.id);
    let empty = 0;
    for (const c of chapter.clues) {
      const {target} = approach(i,c.at);
      const before = me(i);
      const where = label+' '+reader.name+' 复查 '+c.id;
      assert.ok(before.locations.includes(c.at),where+' 尚未亲自确认');
      assert.equal(before.detail.action,c.unique?'confirmSite':'take',where);
      assert.ok(!before.detail.needs && !before.detail.lock && !before.detail.tool,where);
      act(i,before.detail.action,target);
      const after = me(i);
      assert.ok(after.confirmed.includes(c.at) && !after.challenge,where);
      if (c.unique) {
        assert.ok(before.detail.spent && before.detail.revisit,where+' 缺少空位描述');
        assert.deepEqual(after.evidence,before.evidence,where+' 空位重复发物');
        assert.equal(after.detail.review,undefined,where);
        for (const view of [before,after]) {
          assert.ok(!view.evidence.some(e=>e.id===c.id),where+' 收到了原件');
          assert.ok(!JSON.stringify(view).includes(c.text),where+' 泄露了原件正文');
        }
        empty++;
      } else {
        assert.ok(after.evidence.some(e=>e.id===c.id),where+' 缺少个人记录');
      }
      act(i,'leaveSite',target);
    }
    assert.ok(me(i).call,label+' 复查者不能在没有原件时召集讨论');
    return {caller:reader.id,empty,shared:chapter.clues.length-empty};
  }
  for (const chapter of book.acts) {
    assert.equal(g.phase,'scene'); through('scene');
    assert.equal(g.phase,'explore');
    if (full || withheld) {
      if (full && g.round===1) seats.forEach((p,idx)=>{
        for (const a of [...p.tasks,...p.powers]) {
          const stage = approach(idx+1,a.at,!a.previewOpen);
          act(idx+1,a.name?'power':'personal',stage.target);
          record(p.id+'-'+a.id,idx+1,stage);
        }
      });
      for (const c of chapter.clues) {
        // Keep a newly made tool with the player who just used the material.
        const tool = [].concat(c.needs || []).map(id=>chapter.clues.find(t=>t.id===id)).find(t=>t?.item);
        const i = seat(c.forRole || tool?.forRole || frames[tool?.id]?.role) || (withheld ? seat(book.culprit) : 1);
        const stage = approach(i,c.at);
        const detail = me(i).detail;
        assert.equal(detail.needs,undefined,c.id);
        act(i,'take',{...stage.target,tool:detail.tool});
        if (c.puzzle) act(i,'solve',{...stage.target,clue:c.id,answer:c.puzzle.answer});
        record(c.id,i,stage);
      }
      const check = withheld ? revisit(chapter) : {caller:g.seats.find(s=>me(s.no).call)?.role.skill || null};
      if (check.caller) act(seat(check.caller),'summon');
      trace.push({round:g.round,...check});
    }
    through('explore');
    assert.equal(g.phase,'gather'); timeout();
    assert.equal(g.phase,'discuss');
    const fallback = me(1).reports.some(r=>r.round===g.round);
    assert.equal(fallback,!full && !withheld);
    if (withheld) {
      const check = trace.at(-1);
      const discussion = me(seat(check.caller));
      assert.deepEqual(discussion.shown,[]);
      assert.deepEqual(discussion.panoramas,book.maps.map(m=>m.id));
      check.panoramas = discussion.panoramas.length;
    }
    through('discuss');
    if (g.phase==='ballot') {
      const target = route==='caught' ? seat(book.culprit) : 0;
      votes.push(g.round);
      for (const s of g.seats) if (s.alive) act(s.no,'choose',{target:s.no===target ? 0 : target});
      if (g.phase==='verdict') timeout();
    }
    if (g.phase==='end') break;
  }
  assert.equal(g.phase,'end');
  const resolution = me(1).resolution;
  assert.equal(resolution.title,book.endings[withheld?'escaped':route][0]);
  assert.equal(g.result.winner,route==='caught'?'平民':'凶手');
  return {frames,records,report:{size,route,interim,votes,trace,winner:g.result.winner,
    title:resolution.title,round:g.round,actions:Object.keys(frames).length, fallback:me(1).reports.length}};
}

export function rehearse(book,pack) {
  validateMap(book);
  const reports = [];
  let samples;
  for (let size=book.min; size<=book.max; size++) {
    for (const interim of book.votes.length?[true,false]:[false]) {
      for (const route of ['caught','escaped','perfect','withheld']) {
        const result = play(book,pack,size,route,interim);
        reports.push(result.report);
        if (size===book.max && route==='perfect') samples ??= result;
      }
    }
  }
  return {reports,frames:samples.frames,records:samples.records};
}
