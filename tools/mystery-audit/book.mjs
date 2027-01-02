import assert from 'node:assert/strict';
import { design, scenes, portraits, props, emblems } from './descriptions.mjs';
import { personalIcons, personalChanges } from './personal.mjs';
import { routes } from './reasoning.mjs';
import { doors } from './replay.mjs';

export const link = (title,url)=>'['+title+']('+url+')';
const mono = value=>'`'+value+'`';
const xy = p=> '('+(Array.isArray(p)?p:[p.x,p.y]).join(', ')+')';
const cell = x=>String(x ?? '—').replaceAll('|','\\|').replaceAll('\n','<br>');
export function table(headers,rows) {
  return [headers,headers.map(()=>'---'),...rows].map(row=>'| '+row.map(cell).join(' | ')+' |').join('\n');
}
export const anchor=id=>'<a id="'+id+'"></a>';
const pair = (name,text)=>'**'+name+'**　'+text;
const list = values=>values.length ? values.join('、') : '无';
const doorsOf = map=>doors(map).map((d,i)=>({...d,code:'D'+(i+1)}));
const spotText = ([x,y,w,h,title,markerX])=>title+'　'+mono([x,y,w,h].join(', '))+
  (markerX===undefined?'':'，提示图标对准画面横向 '+markerX+'% 处');
const reversible=c=>!c.observation&&!c.unique&&!c.irreversible&&!c.consumes;
const preview=c=>!c.observation && (c.previewOpen ?? (!c.puzzle&&!c.irreversible));
export const needs=c=>[].concat(c.needs||[]);
const kind=c=>c.observation?'个人观察，可分别记录':(c.unique?'唯一':'通用')+(c.item?'工具':'证据');
const names = {cover:'保密任务',task:'个人任务',power:'角色专长',insight:'角色专长'};
const types = {caught:'任意轮唯一最高票投出凶手',escaped:'终投后凶手仍在场，至少一项凶手任务未完成',
  perfect:'终投后凶手仍在场，凶手的所有任务都已完成'};
function grid(m) {
  const spots = [...m.places.map((p,i)=>({...p,code:'P'+(i+1)})),...doorsOf(m)];
  if (m.body) spots.push({...m.body,code:'XX'});
  const pad = n=>String(n).padStart(2,'0');
  const row = [...m.tiles[0]].map((_,x)=>pad(x)).join(' ');
  const body = m.tiles.map((r,y)=>pad(y)+' '+[...r].map((c,x)=>{
    const hit=spots.filter(p=>p.x===x && p.y===y);
    assert.ok(hit.length<=1,m.id+' 同格标志重叠');
    return hit[0]?.code || (c==='.'?'..':'##');
  }).join(' '));
  return '   '+row+'\n'+body.join('\n');
}

export function chapterFile({book:b,pack,replay,relations,readings},ui) {
  const {id,cast,maps,acts}=b;
  const out=[];
  const add=(...lines)=>out.push(...lines);
  const jump=(name,k)=>link(name,'#'+id+'-'+k);
  const head=(depth,name,k)=>add(anchor(id+'-'+k),'#'.repeat(depth)+' '+name);
  const gallery=(key,title='查看对应画面')=>link(title,'art.html#'+id+'-'+key);
  const style=design[id];
  const role=(skill)=>jump(cast.find(p=>p.id===skill).name,'role-'+skill);
  const chapters=acts.map((a,i)=>({ ...a,n:i+1,clues:a.clues.map(c=>({...c,n:i+1})) }));
  const clues=chapters.flatMap(a=>a.clues);
  const byId=k=>clues.find(c=>c.id===k);
  const clue=k=>jump(byId(k).title,'clue-'+k);
  const places=maps.flatMap(m=>m.places.map((p,i)=>({...p,map:m,code:'P'+(i+1)})));
  const site=k=>places.find(p=>p.id===k);
  const pos=k=>jump(site(k).map.title+' '+site(k).code+' '+site(k).name,'site-'+k);
  const actions=cast.flatMap(p=>[...p.tasks,...p.powers].map(t=>({...t,owner:p.id,key:p.id+'-'+t.id})));
  const personal=t=>jump(t.label||t.name,'action-'+t.key);
  const chapter=n=>jump('第 '+n+' 幕','act-'+n);
  const art=(k,n)=>ui.sites[k+':'+n]??ui.sites[k];
  const manual=ui.manuals[id];
  const {clocks}=pack.schema(b.max);
  const cinema=id==='mystery';
  const columns=id==='campus'?5:cinema?3:2;
  const entry = (name,body)=>{add('#### '+name,body);};
  function record(key) {
    const frame=replay.frames[key];
    add(gallery((byId(key)?'clue-':'action-')+key,'并排核对进入、展开、完成和背包图标'));
    const [icon,change]=props[key]||[personalIcons[key],personalChanges[key]||'专属行动只增加个人记录。现场若有其他变化，按同地点的主调查或其他角色行动处理。'];
    assert.ok(icon && change,key+' 缺少文字素材说明');
    const state = items=>items.filter(e=>e.at===frame.at)
      .map(e=>'第'+e.round+'幕'+(e.secondary?'专属':'主调查')+(e.preview?'预览':'留痕')).join('、')||'原状';
    const states=[frame.before,frame.preview,frame.after].map(state);
    const patch=personalChanges[key] && ui.detailMasks[frame.at];
    const cleared=ui.clearedTiles[frame.at]?.[1];
    const area=!patch?'':cleared?'预览范围 '+xy(patch)+'，空位范围 '+xy(cleared)+'。':'局部范围 '+xy(patch)+'。';
    add(pair('背包图标',icon.endsWith('。')?icon:icon+'。'),pair('画面变化',change+area),
      pair('实走示例',chapter(frame.round)+' · '+role(frame.role)+' · '+pos(frame.at)+'　'+
      (states.every(s=>s===states[0])?'三步均为'+states[0]:states.join(' → '))));
  }
  function lines(rows) {
    add(table(['行','发言者或字幕','完整台词','读秒','背景'],rows.map(([name,text],i)=>{
      const p=cast.find(p=>p.name===name);
      const sec=Math.max(7,Math.ceil(text.length/5));
      const night=rows===b.opening && i<2;
      return [i+1,p?role(p.id):name,text,p?'本人 25 秒，代播 '+sec+' 秒':sec+' 秒',
        id==='campus' ? (rows===b.opening ? ['校园','走廊','校长像','校长像','校长像','校长像','校长像','枯井','校园'][i] :
          ['枯井','走廊','校园'][acts.findIndex(a=>a.scene===rows)]) : night?'夜景':cinema?'放映间':'夜景局部'];
    })));
  }

  head(2,'《'+b.title+'》','book');
  add('> **全剧透**　'+mono(id)+' · '+mono(b.edition)+' · '+(b.max===b.min?b.min:b.min+'–'+b.max)+' 人 · '+
    acts.length+' 幕 · '+maps.length+' 地图 · '+places.length+' 调查格 · '+clues.length+' 条分幕记录 · '+actions.length+' 项个人行动',
    ['开局','故事','角色','地图','序幕',...acts.map((_,i)=>'第 '+(i+1)+' 幕'),'真相与结局','图鉴与词条'].map((title,i)=>
      jump(title,['config','story','roles','maps','opening',...chapters.map(a=>'act-'+a.n),'truth','manual'][i])).join('　·　'),
    '除特别标出的补查外，主调查只能在条目指定的幕中进行。个人行动从首幕起就可做。实走示例记录满员局中调查格的三次现场状态，依次为进入近景、展开后、行动成功后。原状指这个调查点没有额外变化。开过其他物件的场景可能仍有旧痕。参阅[全局流程与判定](#rules)。');

  head(3,'开局、人数与房规','config');
  add(table(['玩家席','可用角色','默认幕间表决'],pack.schema(b.max).presets.map(opt=>[
    opt.size,opt.roles.map(r=>role(r.skill)).join('、'),opt.interim?'第 '+b.votes.join('、')+' 幕可投':'只终投'])),
    table(['设置','字段','默认秒数','最短','最长'],clocks.map(t=>[t.title,mono(t.key),t.seconds,t.min,t.max])),
    '观战上限 '+pack.watchLimit+' 席。初始显示调查完成标记，开启谜题帮助，演出和读本自由发言默认关闭。各人数的实际角色见上表。',
    ...pack.objectives().map(o=>pair(o.side,o.text)),
    pair('美术风格',style.look),pair('序幕夜景',style.wide),pair(cinema?'放映间':'夜景局部',style.close),
    pair('环境音乐',style.sound));
  head(3,manual.title+' · 公开背景','story');
  for (const row of manual.story) entry(...row);
  head(3,'角色剧本、时间线和个人行动','roles');
  add(
    table(['图集序号','角色','职业','阵营','启用人数','任务和专长'],cast.map((p,i)=>[i,role(p.id),p.job,p.id===b.culprit?'凶手':'平民',
      Math.max(i+1,b.min)+' 人起',actions.filter(a=>a.owner===p.id).map(personal).join('、')])),
    '角色序号从 0 开始。地图小人保留立绘的发型、衣色与随身物件，四个朝向依次为下、左、上、右。个人印象只对实际入座的其他角色显示。下文保留所有人数版本的人际关系。背包中的同款图标只说明共用画法，不代表两条记录属于同一物件。');
  add(gallery('roles','查看人物立绘、行走图和视角标记'));
  for (const [i,p] of cast.entries()) {
    head(4,p.name+' · '+p.job+' · '+(p.id===b.culprit?'凶手':'平民'),'role-'+p.id);
    const eye=ui.eyes[p.id];
    add(gallery('role-'+p.id,'核对'+p.name+'的立绘与四向小人'),pair('立绘与地图辨识',portraits[p.id]),
      pair('公开身份',p.public),
      pair('视角',eye.name+' · 取景倍率 '+eye.zoom+' · '+eye.note),
      pair('视角标记',emblems[p.id]+'，强调色 '+mono(eye.color)+'。'),
      pair('提示语气',p.voice),pair('个人反思',p.reflection),
      pair('角色编号',mono(p.id)+' · 立绘第 '+(Math.floor(i/columns)+1)+' 行第 '+(i%columns+1)+' 列'),
      '##### 个人剧本');
    p.story.split('\n').forEach((line,k)=>{if(p.headings?.[k]) add('**'+p.headings[k]+'**'); if(line) add(line);});
    add(pair('我的秘密',p.secret),pair('我想问的事',p.question),
      table(['时间','我的经历'],p.timeline),
      table(['对方','我对这个人的看法'],Object.entries(relations[p.id]).map(([k,v])=>[role(k),v])));
    for(const a of actions.filter(a=>a.owner===p.id)) {
      head(5,names[a.id]+' · '+(a.label||a.name),'action-'+a.key);
      const isPower=!!a.name;
      add(mono(a.key)+'　'+pos(a.at)+' · 任一探索幕 · 仅限'+role(p.id)+' · 全局一次 · 选做',
        pair('触发',mono(isPower?'power':'personal')+'　'+(a.hint||a.text)),
        pair('同场可见动作',ui.roleMovements[p.id+':'+a.at]||(isPower?ui.powerMovements[a.at]||ui.special[a.at]||'仔细比对细微痕迹':ui.special[a.at]||'俯身检查物件背面')),
        pair('私人反馈',a.reward),
        pair('可以出示的记录','《'+(a.title||a.name)+'》　'+(a.proof||a.reward)),
        pair('重访',readings.privateVisits[a.key]||a.proof||a.reward),
        pair('现场变化',(a.previewOpen?'展开时同场可见。':'')+(a.disturbs?'完成后保留物件变动。':'不永久更改公用场景。')+
          (isPower?'不计入结局任务数。':p.id===b.culprit?'计入凶手全任务结局。':'不影响阵营结算。')));
      const viewpoints = chapters.map(({n})=>{
        const s=art(a.at,n);
        return [n,spotText(ui.roleSpots[p.id+':'+a.at]||(isPower&&ui.powerSpots[a.at])||s.secondary||s.end)];
      });
      add(table(['幕','专属点击区，中心 x、y、宽、高均为整图百分比'],viewpoints));
      record(a.key);
    }
  }

  head(3,'地图、场景连接与调查点索引','maps');
  add(gallery('overview','查看全局地图与各场景'));
  add('左上角是 (0, 0)，向右为 x 正方向，向下为 y 正方向。P 表示可调查格，D 表示门，数字在本图内编号。原始网格的每个字符占一格，句点可走，井号为外墙，其余标记为场景障碍。示意图中双井号是障碍，双点是通路，XX 表示遗体。遗体与观察者站立格分开列出，是否能走以原始网格为准。',pair('格子外观',style.tiles),
    table(['场景','全局图位置 %','尺寸','调查格数','门'],maps.map(m=>[jump(m.title,'map-'+m.id),xy(m.chart),m.tiles[0].length+' × '+m.tiles.length,
      m.places.length,doors(m).map(d=>jump(maps.find(p=>p.id===d.to).title,'map-'+d.to)).join('、')])),
    pair('每幕玩家出生点',maps[0].title+'　'+b.spawns.map((v,i)=> (i+1)+' 号 '+xy(v)).join('　')),
    '插画坐标和网格坐标分开记录。点击区依次为中心 x、中心 y、宽、高，单位为整张插画的百分比。蒙版后两个数是横纵半径。专属动作若有自己的位置，以角色条目为准。未配置当幕主证据时，即使有通用插画坐标也不能凭空取物。');
  for (const m of maps) {
    head(4,m.title+' · '+m.id,'map-'+m.id);
    add(gallery('map-'+m.id,'核对像素地图、调查点、全景和原始图层'),pair('场景画面',scenes[m.id]),
      pair('起点和候选位',list([m.start,...(m.entries||[])].map(xy))),
      pair('光源中心',xy(ui.lights[m.id])+'，按画面百分比定位。'),
      table(['门','坐标','目标','对面门'],doorsOf(m).map(d=>{
        const other=maps.find(k=>k.id===d.to), back=doorsOf(other).find(t=>t.to===m.id);
        return [d.code,xy(d),jump(other.title,'map-'+d.to),back.code+' '+xy(back)];
      })));
    if (m.body) add(pair('遗体',m.body.name+' · '+m.body.location+' '+xy(m.body)+'　调查格 '+pos(m.body.at)+' '+xy(site(m.body.at))+
      '　'+scenes[m.body.at]));
    add('**位置示意**','```text\n'+grid(m)+'\n```','**原始网格**','```text\n'+m.tiles.join('\n')+'\n```',
      table(['编号','地点','格坐标',...chapters.map(a=>'第 '+a.n+' 幕'),'个人行动'],places.filter(s=>s.map===m).map(s=>
        [s.code,jump(s.name,'site-'+s.id),xy(s),...chapters.map(a=>list([...a.clues,...a.rechecks||[]].filter(c=>c.at===s.id).map(c=>clue(c.id)))),
          list(actions.filter(t=>t.at===s.id).map(t=>role(t.owner)+' · '+personal(t)))])));
    for(const s of places.filter(p=>p.map===m)) {
      head(5,s.code+' · '+s.name+' '+xy(s)+' · '+s.id,'site-'+s.id);
      const groups=new Map();
      for(const a of chapters) {
        const definition=art(s.id,a.n);
        assert.ok(definition,s.id);
        if (!groups.has(definition)) groups.set(definition,[]);
        groups.get(definition).push(a.n);
      }
      add(pair('同场可见动作','俯身察看'+(ui.focus[s.id]||s.name)),table(['幕','开始点击','下一处点击','通用蒙版'],[...groups].map(([v,rounds])=>
        [rounds.join('、'),spotText(v.start),spotText(v.end),v.patch?mono(v.patch.join(', ')):'无椭圆蒙版'])),
        ...[...groups].map(([v,rounds])=>pair('第 '+rounds.join('、')+' 幕的初看与追问',v.thought+'　→　'+v.follow)),
        '主调查　'+list(clues.filter(c=>c.at===s.id).map(c=>chapter(c.n)+' '+clue(c.id)))+'　／　专属　'+
        list(actions.filter(a=>a.at===s.id).map(a=>role(a.owner)+' '+personal(a))));
    }
  }

  head(3,'序幕 · 逐句演出','opening');
  add('真人朗读时限与无人代播时限分别列出。下表的系统行不点名开麦，点名行按该局的角色、存活与练习席情况决定朗读者。序幕结束后进入独立读本。');
  add(gallery('opening','查看序幕逐句演出'));
  lines(b.opening);
  add(pair('集合过场',b.gathering));
  const inputs=c=>{
    const parts=needs(c).map(k=>byId(k).item&&c.alternatives?.length?'（'+[k,...c.alternatives].map(clue).join(' 或 ')+'）':clue(k));
    return parts.length?parts.join(' 且 '):'无前置';
  };
  for (const a of chapters) {
    head(3,'第 '+a.n+' 幕 · '+a.title,'act-'+a.n);
    add(pair('探索目标',a.lead),pair('讨论推荐问题',a.question),'#### 集中演出');
    add(gallery('act-'+a.n,'查看本幕逐句演出'));
    lines(a.scene);
    if (a.castCue) {
      const {role:skill,replace,line}=a.castCue;
      const size=cast.findIndex(p=>p.id===skill)+1;
      add('**人数变体**　'+size+' 人及以上时，'+role(skill)+'的以下台词'+
        (replace===undefined?'追加在本幕演出末尾':'替换上表第 '+(replace+1)+' 行')+'。其余人数按上表演出。演出记录保留实际版本。');
      add(gallery('act-'+a.n+'-variant','查看人数变化后的演出'));
      lines([line]);
    }
    add('#### 本幕新增的全局地图说明',
      table(['地点或事件','定位','解锁内容'],a.atlas.map(t=>[t.name,t.at?pos(t.at):'仅背景',t.text])),
      '#### 调查顺序与依赖',
      '下表顺序是一条可验证的调查路线。无依赖的行动可以并行。标为关键的条目会影响讨论提示，不能据此推断每条都必须由同一人持有。',
      table(['编号','证据','调查格','性质','前置逻辑','关键'],a.clues.map(c=>[mono(c.id),clue(c.id),pos(c.at),kind(c),
        inputs(c),a.keys.includes(c.id)?'是':'否'])));
    if (a.rechecks?.length) add(pair('补查旧记录',a.rechecks.map(r=>pos(r.at)+' → '+clue(r.id)).join('、')+
      '。仍记在首发幕，只补本人的旧记录，不增加本幕召集数。'));
    const common=a.clues.filter(c=>!c.observation&&!c.unique);
    const call=[...(b.callCount?['本人可用的本幕非遗体主调查记录至少 '+b.callCount+' 条']:[]),
      ...(a.callNeeds||[]).map(k=>'本人可用 '+clue(k)),
      ...((a.callNeeds||[]).some(k=>a.keys.includes(k))?[]:['本人至少能使用以下一条（'+a.keys.map(clue).join(' 或 ')+'）'])];
    add('#### 集合、讨论与转场',
      pair('正常召集',call.join('，且')+'。'),
      pair('分散取证时',a.traceCall?'全桌已经找到 '+clue(a.traceCall)+'，且本人可用全部当幕非唯一、非遗体主调查记录（'+
        common.map(c=>clue(c.id)).join('、')+'），也能召集。':'没有另设分散取证的召集路径。仍可等待探索期满。'),
      pair('超时与缺证', '探索到时进入相同缓冲。进入讨论时若全桌缺少 '+a.keys.map(clue).join('、')+' 中任意一条，补发下句。'),
      '> '+a.fallback,
      pair('讨论结束',a.n===acts.length?'强制终投。投出凶手走落网结局，其他情况按凶手任务完成度结算。':
        (b.votes.includes(a.n)?'桌主允许且仍有至少 4 人存活时进行幕间投票。抓到凶手立即结局，其余表决结果展示 7 秒。':'本幕不投票。')+
        '只要尚未结束，就进入'+chapter(a.n+1)+'。'));
    for (const c of a.clues) {
      head(4,c.title+' · '+c.id,'clue-'+c.id);
      const cfg=art(c.at,a.n);
      const k=c.at+':'+a.n;
      const dependencies=clues.filter(x=>needs(x).includes(c.id)||x.alternatives?.includes(c.id));
      const callUses=[a.keys.includes(c.id)&&'关键组',a.callNeeds?.includes(c.id)&&'召集指定持有',
        a.traceCall===c.id&&'分散路径的已发现条件',a.traceCall&&!c.unique&&!c.observation&&'分散路径的本人持有组',
        b.callCount&&!c.observation&&'可计入本幕数量'].filter(Boolean);
      add(
        pair('定位',chapter(c.n)+' · '+pos(c.at)+' '+xy(site(c.at))+' · '+kind(c)),
        pair('条件',inputs(c)+'。'+(c.forRole?'限定使用者为'+role(c.forRole)+'，其他人可以先取得再递交。':'')+
          (c.substitute?'允许替代时追加说明「'+c.substitute+'」':'')+(c.consumes?'成功时消耗 '+clue(c.consumes)+'。':'')),
        pair('后续用途',list([...dependencies.map(d=>(d.alternatives?.includes(c.id)?'备选解法 → ':'前置 → ')+clue(d.id)),...callUses])+
          '。'+(c.item?'可作为工具。':'可以在讨论中出示。')),
        pair('现场规则',(c.observation?'仅记入个人观察，场景不变。':(reversible(c)?'默认留痕，可恢复。':'留下不可恢复的变化。')+
          (c.unique?'原件已取走后，旁人只能确认空位。':c.readOpen||c.puzzle?'留下痕迹时，其他人可直读。':'复查仍检查条件。'))+
          (c.irreversible||'')),
        pair('插画触发',(preview(c)?'展开'+(c.previewBeforeTools?'外层时就预览，仍须满足条件才能取证。':'并满足条件时预览。'):'展开时不切换主调查图层。')+
          '点击顺序为「'+cfg.start[4]+'」→「'+cfg.end[4]+'」。'),
        pair('调查剧情',c.story),pair('证物正文',c.text),pair('本人重访',readings.memories[c.id]));
      if (c.unique) add(pair('原件已不在时',readings.absent[c.id]));
      if (c.glance) add(pair('缺合用工具时仅本人看见的痕迹，不能据此取得物品',c.glance));
      if (c.spentText) add(pair('耗尽后',c.spentText));
      if(c.thoughts) add(table(['缺少的条件','角色语气后接的提示'],Object.entries(c.thoughts).map(([id,t])=>[clue(id),t])));
      if (c.puzzle) {
        const p=c.puzzle;
        add('##### 机关 · '+p.answer.length+' 位',pair('题面',p.question),pair('两次失败后的提示',p.hint),
          pair('答案',mono(p.answer)),pair('完整推导',p.explain));
        if(c.id==='timer') add('灯样按东、南、西顺序显示日纹 6、花纹 2、月纹 9。图样按廊位排列，输入顺序按点灯记录推理。');
      }
      const layers=[];
      if (ui.campusFinds[k]) layers.push('近景搜查蒙版 '+xy(ui.campusFinds[k])+
        (c.unique?'，只有展开时可见，原件移走即隐藏':'，保留痕迹时也可见'));
      if (ui.campusPanels[k]) {
        const [left,top,right,bottom]=ui.campusPanels[k];
        layers.push('展开层按直边裁切，左 '+left+'%，上 '+top+'%，右 '+right+'%，下 '+bottom+'%');
      }
      if (ui.campusOverlays[k]) layers.push('比对卡沿纸边单独裁切，按顺时针依次连接 '+
        ui.campusOverlays[k].map(([x,y])=>x+'% / '+y+'%').join('、')+'，保留后面的分类卡和柜门');
      if (c.id==='marriageContract') layers.push('取走纸张后，一号柜内只留下侧袋敞开的画具袋');
      if (c.at==='cpStall'||c.at==='cpTank') layers.push('两处共用一扇门，分别显示地砖上的铝箔和水箱边的纸角');
      if (c.privatePreview) layers.push('搜查时只有操作人看清细节，拿走原件后旁人看不到上面的数字');
      for(const [name,data] of [['展开时的物件',ui.loose[k]],['持续可见的物件',ui.attached[k]]]) {
        if (!data) continue;
        const [,x,y,w,angle,depth=1]=data;
        // Scene coordinates are percentages of a 1672 × 941 painting. The source cell is square.
        const h=Number((w*1672/941*depth).toFixed(2));
        layers.push(name+'中心 '+xy([x,y])+'，旋转前宽高 '+xy([w,h])+'，旋转 '+angle+'°'+
          (depth===1?'，保持原比例':'，按桌面视角把高度收至原来的 '+Math.round(depth*100)+'%'));
      }
      if (ui.clearedTiles[k]) layers.push('净空区域 '+xy(ui.clearedTiles[k][1]));
      if (c.id==='hook') layers.push('长竿净空区域 '+xy(ui.detailMasks.poleTop)+' 和 '+xy(ui.detailMasks.poleHook));
      if (c.id==='timer') layers.push('漆匣的蒙版从半径的 96% 处开始渐隐，盖子要挡住后面的长凳，右边的蓝皮账簿保持原样');
      if (c.id==='pawn') layers.push('翻页时补上书脊 '+xy(ui.detailMasks.bookSpine)+' 和右下书角 '+xy(ui.detailMasks.bookCorner)+'，三处蒙版都从半径的 96% 处开始渐隐，左边漆匣的开合不受影响');
      if (c.id==='impact') layers.push('听筒移到桌面时，机座同步净空 '+xy(ui.detailMasks.receiver));
      if (layers.length) add(pair('独立图层',layers.join('。')+'。'));
      record(c.id);
    }
  }

  head(3,'案件真相与所有结局','truth');
  add(pair('凶手',role(b.culprit)+' · '+mono(b.culprit)),...b.truth.map((v,i)=>(i+1)+'. '+v),
    pair('判定全任务完成所需的记录',list(actions.filter(a=>a.owner===b.culprit&&!a.name).map(personal))));
  for(const [key,[title,story]] of Object.entries(b.endings)) {
    assert.ok(types[key]);
    head(4,title+' · '+key,'ending-'+key);
    add(pair('触发',types[key]+'。'+(key==='caught'?'平民获胜。':'凶手获胜。')),story);
  }
  add('#### 审稿参考 · 从结论反查证据',
    '下表由审稿人整理，方便交叉查证。表中列的是可能互相印证的材料，取得顺序、强制条件与结局仍按各条目判定。人物可拒绝出示私有记录，未入座角色的专长也不能默认存在。',
    table(['问题','可查的材料','可补充的个人行动','怎样串起来','推断边界'],
      routes[id].map(([q,items,extra,inference,limit])=>[q,items.map(clue).join('、'),
        list(extra.map(k=>{const task=actions.find(a=>a.key===k);return role(task.owner)+' · '+personal(task);})),inference,limit])),
    pair('建议另测的情形',style.test));
  head(3,'游戏说明、图鉴与词条','manual');
  add('这里保留玩家能读到的原文。可与前面的实际判定、角色公开身份及专长逐项核对。');
  add('#### 玩法说明');
  for(const [name,text] of manual.play) add(pair(name,text));
  add('#### Wiki',table(['条目','解释'],manual.wiki),'#### 正文下划线词条',
    '遇到重叠词条时优先匹配较长名称。角色名自动补入公开职业与简介。',
    table(['名称','说明'],Object.entries({...ui.glossary[id],...Object.fromEntries(cast.map(p=>[p.name,p.job+'。'+p.public]))})));
  return out.join('\n\n');
}
