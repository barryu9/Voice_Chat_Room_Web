import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { design, scenes, portraits, props, emblems } from './descriptions.mjs';
import { personalIcons, personalChanges } from './personal.mjs';
import { needs, table } from './book.mjs';

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function listFiles(folder,base='') {
  return readdirSync(join(folder,base),{withFileTypes:true}).flatMap(e=>{
    const key=base+e.name;
    return e.isDirectory()?listFiles(folder,key+'/'):[key];
  }).sort();
}
const unique=(ids,label)=>assert.equal(ids.length,new Set(ids).size,label);
function inside([x,y,rx,ry],id) {
  assert.ok(rx>0 && ry>0 && x>=rx && x+rx<=100 && y>=ry && y+ry<=100,id+' 画幅越界 '+[x,y,rx,ry]);
}
function panelBounds([left,top,right,bottom],id) {
  assert.ok(0<=left && left<right && right<=100 && 0<=top && top<bottom && bottom<=100,id+' 直边裁切越界');
}
function polygonBounds(points,id) {
  assert.ok(points.length>=3,id+' 缺少裁切顶点');
  for (const [x,y] of points) assert.ok(x>=0 && x<=100 && y>=0 && y<=100,id+' 裁切顶点越界');
}

// Also check the printed coordinates. In particular, a clearance described
// in prose is not part of the site's regular before/after mask.
export function checkBounds(markdown, name) {
  let tableKind, ellipses=0, rectangles=0, panels=0, overlays=0;
  for (const [index,line] of markdown.split('\n').entries()) {
    const location=name+':'+(index+1);
    if (!line.startsWith('|')) tableKind=undefined;
    if (line.startsWith('| 幕 | 专属点击区')) { tableKind='personal'; continue; }
    if (line.startsWith('| 幕 | 开始点击')) { tableKind='site'; continue; }
    if (tableKind && !line.startsWith('| ---')) {
      const row=Array.from(line.matchAll(/\x60([^\x60]*)\x60/g),m=>m[1]);
      const clicks=tableKind==='personal'?1:2;
      const hasMask=tableKind==='site' && !line.includes('无椭圆蒙版');
      assert.equal(row.length,clicks+Number(hasMask),location+' 点击区或蒙版缺失');
      row.forEach((tuple,i)=>{
        const values=tuple.split(',').map(Number);
        assert.equal(values.length,4,location);
        const [x,y,w,h]=values;
        if (i<clicks) {
          inside([x,y,w/2,h/2],location);
          rectangles++;
        } else {
          inside(values,location);
          ellipses++;
        }
      });
    }
    if (/^\*\*(独立图层|画面变化)\*\*/.test(line)) {
      if (line.includes('展开层按直边裁切')) {
        const bounds=line.match(/左 ([\d.-]+)%，上 ([\d.-]+)%，右 ([\d.-]+)%，下 ([\d.-]+)%/);
        assert.ok(bounds,location+' 缺少裁切坐标');
        panelBounds(bounds.slice(1).map(Number),location);
        panels++;
      }
      if (line.includes('按顺时针依次连接')) {
        const points=Array.from(line.matchAll(/([\d.-]+)% \/ ([\d.-]+)%/g),m=>m.slice(1).map(Number));
        polygonBounds(points,location);
        overlays++;
      }
      for (const [,tuple] of line.matchAll(/\(([^()]+)\)/g)) {
        const values=tuple.split(',').map(Number);
        if (values.length===2) continue; // separate prop center and size pairs
        assert.equal(values.length,4,location);
        inside(values,location);
        ellipses++;
      }
    }
  }
  assert.ok(ellipses && rectangles,name+' 找不到插画坐标');
  return {ellipses,rectangles,panels,overlays};
}

export function auditText({book:b,replay,relations,readings},ui,text) {
  const roles=b.cast;
  const alphabet = ui.manuals[b.id];
  const sites=b.maps.flatMap(m=>m.places.map(p=>p.id));
  const clues=b.acts.flatMap(a=>a.clues);
  const actions=roles.flatMap(p=>[...p.tasks,...p.powers].map(a=>({...a,key:p.id+'-'+a.id})));
  const lines=[...b.opening,...b.acts.flatMap(a=>a.castCue?[...a.scene,a.castCue.line]:a.scene)];
  const expected=[...clues.map(c=>c.id),...actions.map(a=>a.key)];
  unique(sites,'duplicate site');unique(expected,'duplicate clue or action');
  assert.deepEqual(Object.keys(replay.frames).sort(),expected.sort());
  assert.ok(roles.slice(0,b.min).some(p=>p.id===b.culprit));
  assert.deepEqual(Object.keys(b.endings).sort(),['caught','escaped','perfect']);
  let count=0;
  function present(...values) {
    for (const v of values.flat(Infinity)) {
      if (v===undefined) continue;
      assert.equal(typeof v,'string');
      for (const word of v.split('\n').filter(Boolean)) {
        assert.ok(text.includes(word)||text.includes(word.replaceAll('|','\\|')),b.id+' 缺少原文 '+word.slice(0,55));
        count++;
      }
    }
  }
  present(b.title,b.truth,b.gathering,Object.values(b.endings),lines,alphabet.story,alphabet.play,
    alphabet.wiki,Object.values(ui.glossary[b.id]));
  for(const p of roles) {
    assert.equal(Object.keys(relations[p.id]).length,roles.length-1);
    assert.ok(portraits[p.id] && emblems[p.id],p.id);
    const eye=ui.eyes[p.id];
    present(portraits[p.id],emblems[p.id],eye.name,eye.note,eye.color,p.name,p.job,p.public,p.story,p.secret,p.question,p.timeline,p.voice,p.reflection,
      Object.values(p.headings||{}),Object.values(relations[p.id]));
  }
  for(const a of actions) {
    assert.ok(sites.includes(a.at));
    assert.ok(personalIcons[a.key],a.key);
    if (a.disturbs || a.previewOpen) assert.ok(personalChanges[a.key],a.key);
    present(personalIcons[a.key],personalChanges[a.key],a.label,a.hint,a.name,a.text,a.title,a.reward,a.proof,readings.privateVisits[a.key]);
  }
  for (const [k,patch] of Object.entries(ui.detailMasks)) inside(patch,k);
  for (const [k,patch] of Object.entries(ui.campusFinds)) inside(patch,k);
  for (const [k,bounds] of Object.entries(ui.campusPanels)) panelBounds(bounds,k);
  for (const [k,points] of Object.entries(ui.campusOverlays)) {
    assert.ok(ui.campusPanels[k],k+' 缺少主图层');
    polygonBounds(points,k);
  }
  for (const [k,[,patch]] of Object.entries(ui.clearedTiles)) inside(patch,k);
  for(const m of b.maps) {
    assert.ok(scenes[m.id] && (!m.body||scenes[m.body.at]),m.id);
    present(scenes[m.id],scenes[m.body?.at],m.title,m.tiles,m.body?.name,m.body?.location);
    for (const p of m.places) {
      present(p.name);
      b.acts.forEach((a,i)=>{
        const s=ui.sites[p.id+':'+(i+1)]||ui.sites[p.id];
        assert.ok(s,p.id);
        present(s.thought,s.follow,s.start[4],s.end[4]);
        if (s.patch) inside(s.patch,p.id);
        const extras=roles.map(r=>ui.roleSpots[r.id+':'+p.id]);
        if (a.clues.some(c=>c.at===p.id) || a.rechecks?.some(c=>c.at===p.id)) {
          for(const r of roles) {
            const task=[...r.tasks,...r.powers].find(t=>t.at===p.id);
            if (!task) continue;
            const [cx,cy,cw,ch,label]=ui.roleSpots[r.id+':'+p.id]||
              (task.name&&ui.powerSpots[p.id])||s.secondary||s.end;
            present(label,ui.roleMovements[r.id+':'+p.id]);
            for (const [x,y,w,h] of b.id==='campus' ? [s.start,s.end] : [s.end]) {
              assert.ok(Math.abs(x-cx)>=(w+cw)/2 || Math.abs(y-cy)>=(h+ch)/2,
                r.id+' 在第 '+(i+1)+' 幕的私人调查和主调查点击范围重叠 '+p.id+' '+x+','+y);
            }
          }
        }
        for(const [x,y,w,h] of [s.start,s.end,s.secondary,ui.powerSpots[p.id],...extras].filter(Boolean)) {
          inside([x,y,w/2,h/2],p.id);
          assert.ok(w>=10 && h>=10,p.id+' 点击区太小');
          if (b.id==='campus') {
            const margin=Math.min(x-w/2,100-x-w/2,y-h/2,100-y-h/2);
            assert.ok(margin>=3,p.id+' 第 '+(i+1)+' 幕点击区离边缘不足 3%');
          }
        }
      });
    }
  }
  for (const a of b.acts) {
    present(a.title,a.lead,a.question,a.fallback);
    for(const t of a.atlas) {
      assert.ok(!t.at||sites.includes(t.at));
      present(t.name,t.text);
    }
    const ids=a.clues.map(c=>c.id);
    for (const key of [...a.keys,...a.callNeeds||[],a.traceCall].filter(Boolean)) assert.ok(ids.includes(key),key);
    for (const c of a.clues) {
      assert.ok(sites.includes(c.at) && readings.memories[c.id],c.id);
      if(c.unique) assert.ok(readings.absent[c.id],c.id);
      assert.equal(props[c.id]?.length,2,c.id);
      present(props[c.id],c.title,c.story,c.text,c.irreversible,c.substitute,c.glance,c.spentText,readings.memories[c.id],
        readings.absent[c.id],Object.values(c.thoughts||{}),Object.values(c.puzzle||{}));
      for (const k of [...needs(c),...(c.alternatives||[])])
        assert.ok((a.rechecks||[]).some(ref=>ref.id===k) || (ids.includes(k) && ids.indexOf(k)<ids.indexOf(c.id)),c.id+' requires '+k);
      if (c.forRole) assert.ok(roles.some(p=>p.id===c.forRole));
    }
  }
  present(Object.values(design[b.id]));
  for (const c of clues) {
    const trace=replay.frames[c.id];
    const atSite=v=>v.at===c.at && v.round===trace.round && !v.secondary;
    assert.equal(trace.after.some(atSite),!c.observation,c.id+' 取证后现场');
    const preview=!c.observation && (c.previewOpen ?? (!c.puzzle&&!c.irreversible));
    assert.equal(trace.preview.some(v=>atSite(v) && v.preview),preview,c.id+' 展开预览');
  }
  for(const a of actions){
    const trace=replay.frames[a.key];
    const secondary=v=>v.at===a.at && v.secondary;
    assert.equal(trace.preview.some(v=>secondary(v) && v.preview),!!a.previewOpen,a.key);
    const wasOpen=trace.before.some(secondary);
    assert.equal(trace.after.some(secondary),wasOpen||!!a.disturbs,a.key);
  }
  for (const [key,record] of Object.entries(replay.records)) {
    assert.ok(record.title && record.text,key);
    present(record.title,record.text,record.revisit);
  }
  assert.equal(text.split('**实走示例**').length-1,expected.length);
  assert.equal(text.split('**背包图标**').length-1,expected.length);
  assert.ok(!/\b(undefined|NaN|\[object Object\])\b/.test(text));
  const geometry=checkBounds(text,b.id);
  if (b.id==='campus') {
    assert.equal(geometry.panels,Object.keys(ui.campusPanels).length);
    assert.equal(geometry.overlays,Object.keys(ui.campusOverlays).length);
    assert.ok(!text.includes('。。'),'校园稿有重复句号');
  }
  assert.ok(geometry.rectangles>=sites.length*2+actions.length*b.acts.length);
  return {title:b.title,...geometry,files:b.maps.length,sites:sites.length,roles:roles.length,lines:lines.length,actions:actions.length,
    clues:clues.length,unique:clues.filter(c=>c.unique).length,tools:clues.filter(c=>c.item).length,
    observations:clues.filter(c=>c.observation).length,puzzles:clues.filter(c=>c.puzzle).length,
    links:roles.length*(roles.length-1),frames:expected.length,count};
}

export function verification(cases) {
  const routes={caught:'投出凶手',escaped:'零调查',perfect:'全任务',withheld:'藏证复查'};
  return ['## 自动核验与重演记录',
    '生成时逐项查找正文原文，核验地图连通性、门的双向关系、所有起点及落点候选、场景调查格、物品与角色引用、前置顺序、谜题和结局、插画坐标、文字素材描述与调查前后的现场状态。文本核对数按字段及非空文本行计，同文可以重复计数。',
    table(['剧本','地图','格位','角色','单向印象','演出行','主调查','唯一','工具','遗体记录','机关','个人行动','实走节点','文本核对'],
      cases.map(({stats:s})=>[s.title,s.files,s.sites,s.roles,s.links,s.lines,s.clues,s.unique,s.tools,s.observations,s.puzzles,s.actions,s.frames,s.count])),
    '再按导出稿中的坐标逐行验算。椭圆检查中心加减半径，点击区检查中心加减宽高的一半。共用一行的多幕坐标只计一次。任一边超出画幅，导出就会报错。',
    '直边裁切逐一核对左右和上下边界。多边形核对每个顶点。校园的首次点击、第二次点击和补查位置分别与同角色的专属区域比对。',
    table(['剧本','椭圆蒙版与净空区域','矩形点击区','直边裁切','多边形裁切','越界'],
      cases.map(({stats:s})=>[s.title,s.ellipses,s.rectangles,s.panels,s.overlays,0])),
    '工具、唯一性和遗体记录是主调查的不同属性列，不能再与主调查相加。格位按整部剧本去重。下表每行都创建一张临时游戏桌，以模拟时钟控制超时，用正常指令选角、准备、走格、调查、投票和推进时间。没有连接线上服务或读取任何实际玩家存档。',
    table(['剧本','人数','幕间','路线','实际投票幕','首查及个人行动数','召集者（逐幕）','补发提示数','胜方','服务器结局'],
      cases.flatMap(({book,replay})=>replay.reports.map(r=>[book.title,r.size,r.interim?'开':'关',routes[r.route],r.votes.join('、'),
        r.actions,r.trace.map(v=>book.cast.find(p=>p.id===v.caller)?.name||'到时').join(' → ')||'均到时',r.fallback,r.winner,r.title]))),
    '落网路径在首次允许的表决投出凶手。零调查路径一直不取证。全任务路径先完成所有个人行动，再按各幕顺序走格取证，能主动召集就召集。除落网外，其他路径均全员弃票。逐局核对服务端的结局标题与胜方。',
    '### 藏证复查明细',
    '每幕由凶手和所需的专长角色完成首查并解开机关，所有原件留在首查者手里或按剧情消耗。无人做选做任务、递交或出示。另选一位没有参与本幕首查的平民，亲自复核固定痕迹、遗体和空位。每次确认空位都检查背包没有多出原件，复查者的视图没有出现原件正文。该平民须主动召集成功，进入讨论时核对个人全景。复查次数单列在下表。',
    table(['剧本','人数','幕间投票','幕次','复查并召集','复查痕迹与遗体','确认空位','解锁全景'],
      cases.flatMap(({book,replay})=>replay.reports.filter(r=>r.route==='withheld').flatMap(r=>
        r.trace.map(t=>[book.title,r.size,r.interim?'开':'关',t.round,book.cast.find(p=>p.id===t.caller).name,
          t.shared,t.empty,t.panoramas+' / '+book.maps.length])))),
    '解锁时回放使用剧本配置的正确答案。玩家是否能从现场推出密码、藏证后还能否认出凶手、画面是否自然，都需要另做人工试玩。',
    '**核验边界**　记录依据导出时工作区的剧本数据、前端呈现和服务端规则。素材外观由人工描述，坐标及交互状态另从定义与对局提取。文本命中检查不证明视觉一致性或推理难度。回放没有穷举每种走位、并发、故意隐瞒或断线顺序。自由发言和临场笔记由玩家产生。建议另测的情形不计入已通过的回放。'].join('\n\n');
}

// All links, including thumbnails, must still resolve after unzipping offline.
export function verifyFiles(folder) {
  const names=new Set(listFiles(folder));
  const refs=new Map(), linked=new Set();
  let count=0;
  for (const name of names) {
    const file=join(folder,name);
    assert.ok(statSync(file).size>0,name);
    if (!name.endsWith('.md') && name!=='art.html') {
      assert.match(name,/^(?:art\.json|SHA256SUMS\.txt|art\/lucide-license\.txt|art\/[\w/-]+\.(?:jpg|png|webp))$/,name);
      continue;
    }
    const html=name==='art.html';
    const text=readFileSync(file,'utf8').replace(/^`{3,}[^\n]*\n[\s\S]*?^`{3,}\s*$/gm,'');
    assert.doesNotMatch(text,/https?:\/\/|<(?:script|audio|video|iframe)\b|\burl\s*\(/i,name);
    if (!html) assert.doesNotMatch(text,/<img\b/i,name);
    if (text.includes('| 幕 | 开始点击') || text.includes('| 幕 | 专属点击区')) checkBounds(text,name);
    const anchors=Array.from(text.matchAll(/<[^>]+\bid="([^"]+)"/g),m=>m[1]);
    unique(anchors,name+' duplicate anchor');
    const urls=Array.from(text.matchAll(html?/\b(?:href|src)="([^"]+)"/g:/\]\(([^)\n]+)\)/g),m=>m[1]);
    refs.set(name,{urls,anchors:new Set(anchors)});
  }
  for (const [name,{urls}] of refs) for (const url of urls) {
    const [path,id]=url.split('#');
    assert.ok(names.has(path||name),name+' → '+url);
    if (id) assert.ok(refs.get(path||name)?.anchors.has(id),name+' → '+url);
    linked.add(path);
    count++;
  }
  for (const name of names) if (name.startsWith('art/')) {
    assert.ok(linked.has(name),'没有链接到美术文件 '+name);
  }
  return count;
}
