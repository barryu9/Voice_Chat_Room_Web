import assert from 'node:assert/strict';
import { anchor, link, table } from './book.mjs';
import { portraits, scenes, props, emblems, design } from './descriptions.mjs';
import { personalIcons, personalChanges } from './personal.mjs';

const raw = name=>'art/originals/'+name+'.webp';
const picture = (label,path,kind='',spot)=>({label,path,kind,spot});
const escape = x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

// Keep the replay order, including returns to a previous image after taking
// an item. A separate body close-up must never replace the whole room.
export function sceneSequence(map,room,frames) {
  const views=[picture('初始全景',room.initial,'scene')];
  const steps=[['before','查看前'],['preview','调查中'],['after','完成后']];
  for (const [i,end] of room.rounds.entries()) {
    const act='第 '+(i+1)+' 幕';
    for (const f of Object.values(frames)) {
      if (f.room!==map.id || f.round!==i+1 || f.at===map.body?.at) continue;
      const place=map.places.find(p=>p.id===f.at);
      for (const [step,state] of steps) {
        if (views.at(-1).path!==f[step]) views.push(picture(act+' · '+place.name+' · '+state,f[step],'scene'));
      }
    }
    views.push(picture(act+' · 幕末全景',end,'scene'));
  }
  return views;
}
const originalNames = {
  'campus-cast':'海城大学五人立绘','campus-stage':'校园四幕场景','items-campus':'校园证物','items-campus-notes':'校园个人行动','item-campus-phone':'王勉的手机记录',
  'inn-night':'客栈夜景','cinema-night':'影院外景','cinema-booth':'放映间',
  'inn-cast':'客栈人物立绘','cinema-cast':'影院人物立绘','items-cinema':'影院道具、人物记录及三廊灯样',
  'items-inn':'客栈道具','items-relics':'证物与个人记录','items-casework':'补充证物与专长记录',
  'item-hospital-letter':'医院担保书','inspect-bed-fold':'床幔掀起后的局部','inspect-clockwork':'表背、钟面和指针',
  'inspect-cutouts':'证物取走后的空位','inspect-details':'交班签、封蜡、领用图、票据和照片等',
  'inspect-offerings':'客堂供桌局部','inspect-props':'独立道具与留痕','inspect-wristwatch':'断表底图',
};

function catalog(cases,ui,art) {
  const groups=[];
  function group(id,title,summary) {
    const items=[];
    groups.push({id,title,summary,items});
    return (id,title,note,images,source,record)=>items.push({id,title,note,images,source,record});
  }
  const originals={...originalNames};
  for (const {book:b,replay,stats} of cases) {
    const {id,title,cast,maps}=b;
    const a=art.books[id];
    const ref=key=>id+'.md#'+id+'-'+key;
    const short=id==='mystery'?'cinema':id;
    const role=who=>cast.find(p=>p.id===who);
    const people=group(id+'-roles',title+' · 人物',design[id].look+' 行走图从左到右是下、左、上、右，从上到下是站立和两种迈步姿势。');
    people(id+'-cast','立绘原图','检查发型、衣色和同一排人物的裁切边界。',[picture('整张图集',raw(short+'-cast'))],ref('roles'));
    for(const p of cast) {
      const r=a.roles[p.id];
      people(id+'-role-'+p.id,p.name+' · '+p.job,portraits[p.id]+' 视角标记为'+emblems[p.id]+'。',
        [picture('立绘',r.portrait),picture('四向行走',r.sprite,'pixel'),picture(ui.eyes[p.id].name,r.mark,'small')],ref('role-'+p.id));
    }

    const wide=group(id+'-scenes',title+' · 全景复查','按满员回放的调查顺序切换同一机位。先看整幅，再点击大图看细节。相邻画面没变化时只列一次，每幕末尾保留全景。遗体近景单列在主调查里。');
    const plans=group(id+'-maps',title+' · 地图和插画','编号对应文字稿的 P 调查格。打开后的原图包含多个备用状态，游戏只显示当前变化的局部。请与合成全景对照。');
    plans(id+'-overview','全局地图','先核对房间之间的通路，再检查每个入口的落点。',[picture('案情地图',a.overview)],ref('maps'));
    for (const m of maps) {
      const r=a.rooms[m.id];
      wide(id+'-scene-'+m.id,m.title,'看物件跟周围家具的大小是否相称，取走后还有没有残影，开合时会不会带动旁边的物件。',
        sceneSequence(m,r,a.frames),ref('map-'+m.id));
      const name='inspect-'+m.id;
      originals[name]=m.title+'底图';
      originals[name+'-open']=m.title+'变化图';
      const images=[picture('像素底图',r.map,'floor'),picture('调查点编号',r.plan),picture('初始全景',r.initial),
        picture('绘制底图',raw(name)),picture('变化图层',raw(name+'-open'))];
      if (id==='campus') {
        originals[name+'-search']=m.title+'搜查时的局部素材';
        images.push(picture('搜查状态',raw(name+'-search')));
      }
      if (m.body) {
        const body='inspect-'+m.body.at;
        originals[body]=m.body.name+'的遗体近景';
        images.push(picture(originals[body],raw(body)));
      }
      plans(id+'-map-'+m.id,m.title,scenes[m.id]+(m.body?' '+scenes[m.body.at]:'')+'　'+
        m.places.map((p,i)=>'P'+(i+1)+' '+p.name).join('　'),images,ref('map-'+m.id));
    }

    const stage=group(id+'-stage',title+' · 演出','逐句检查字幕、出场角色、说话人的亮度和背景。按不同人数分开展示有台词变化的幕。采用字幕演出，不包含玩家的麦克风操作。');
    stage(id+'-backdrop','演出背景',design[id].wide+' '+design[id].close,
      id==='campus' ? [picture('校园、校长像、枯井、走廊',raw('campus-stage'))] : [picture('夜景',raw(short+'-night')),...(id==='inn'?[]:[picture('放映间',raw('cinema-booth'))])],ref('config'));
    for(const [i,row] of a.stages.entries()) {
      const key=row.round?'act-'+row.round:'opening';
      const caption=row.round?'第 '+row.round+' 幕 · '+b.acts[row.round-1].title:'序幕';
      const n=row.min===row.max?row.min:row.min+'–'+row.max;
      stage(id+'-'+key+(a.stages[i-1]?.round===row.round?'-variant':''),caption+' · '+n+' 人',
        row.pictures.length+' 句，按游戏中的播放顺序排列。',row.pictures.map((p,j)=>picture((j+1)+' · '+p.speaker,p.path)),ref(key));
    }
    if (id==='inn') {
      const hint=group('inn-hints','江湖客栈 · 机关','核对玩家未读凭据、读到数字和收齐材料时，提示是否提前泄露答案。');
      const h=a.hints;
      hint('inn-lanterns','灯笼的方向、纹样和编号','遮住数字，先看三盏灯能不能分清。',[
        picture('东 · 日纹',h['east-lantern'],'small'),picture('南 · 花纹',h['south-lantern'],'small'),picture('西 · 月纹',h['west-lantern'],'small'),
        picture('未见编号',h['lantern-patterns']),picture('已见编号',h['lantern-numbers'])],ref('clue-bells'));
      hint('inn-threads','针脚与读序','检查玩家只看见部分线索时能否得到恰当提示。',
        [picture('衣样',h.loom),picture('盆壁',h.laundry),picture('合看',h.wardrobe)],ref('clue-register'));
    }

    const primary=group(id+'-clues',title+' · 主调查','按幕次列出。先看画面能判断什么，再对照背包和证物正文。');
    const personal=group(id+'-actions',title+' · 个人行动','按角色列出。本次回放在第一幕执行各项个人行动。只增加个人记录时，三张现场图可以相同。');
    const actions=cast.flatMap(p=>[...p.tasks,...p.powers].map(t=>({...t,key:p.id+'-'+t.id})));
    const keys=[...b.acts.flatMap(a=>a.clues.map(c=>c.id)),...actions.map(a=>a.key)];
    assert.deepEqual(Object.keys(a.frames).sort(),keys.slice().sort(),title+' 美术条目与剧情不符');
    assert.equal(keys.length,stats.clues+stats.actions);
    for (const key of keys) {
      const f=a.frames[key], act=actions.find(t=>t.key===key);
      const m=maps.find(m=>m.id===f.room), index=m.places.findIndex(p=>p.id===f.at);
      const site=ui.sites[f.at+':'+f.round]??ui.sites[f.at];
      const spot=ui.roleSpots[f.role+':'+f.at]||(act?.name&&ui.powerSpots[f.at])||site.secondary||site.end;
      const [icon,change]=props[key]??[personalIcons[key],personalChanges[key]??'此项只增加个人记录。'];
      const jump=(act?'action-':'clue-')+key;
      const itemTitle=(act?role(f.role).name:'第 '+f.round+' 幕')+' · '+replay.records[key].title;
      const where=m.title+' P'+(index+1)+' '+m.places[index].name;
      f.title=replay.records[key].title;
      f.text=ref(jump);
      f.target=act?spot:site.end;
      const alternate=f.entry==='personal' && (site.secondary||ui.roleSpots[f.role+':'+f.at]);
      f.start=['open','button'].includes(f.entry)?f.target:alternate?spot:site.start;
      const first=f.entry==='button'?'独立按钮对应部位':f.entry==='open'?'直接查看':'进入现场';
      const imageSource='art/originals/'+f.texture.source;
      assert.ok(art.originals.some(o=>o.path===imageSource),imageSource);
      (act?personal:primary)(id+'-'+jump,itemTitle,where+'　'+change+'　背包中显示'+(icon.endsWith('。')?icon:icon+'。'),[
        picture(first,f.before,'view',f.start),picture('展开或直查',f.preview,'view',f.target),
        picture('完成后',f.after,'view'),picture('背包图标',f.icon,'item'),
      ],ref(jump),replay.records[key]);
    }
  }

  const marks=group('controls','幽灵与界面图标','包含剧本杀与共用房间组件引用的 Lucide 图标，按名称排序。部分图标只在特定操作时出现。');
  marks('spirits','观战幽灵','左边是本人视角，右边是别人看到的幽灵。',[picture('幽灵标记',art.ghost)]);
  marks('symbols','操作、地图与状态图标','图标名可在素材清单里查找。',art.controls.map((p,i)=>picture('图标表 '+(i+1),p)),'art/lucide-license.txt');
  const assets=group('originals','美术原件','原文件按项目中的文件名保存，未重新压缩。图集可能保留备用格。原画和游戏画面有差异时，先核对上层物件及蒙版。');
  for (const file of art.originals) {
    const name=file.path.split('/').pop();
    const base=name.split('.')[0];
    assets('raw-'+base,originals[base]??name,name+'　'+file.size.join(' × '),[picture('打开原件',file.path)]);
  }
  return groups;
}

const guidance='以下为满员对局的静态画面。进入、展开、完成取自同一路线，其他调查可能已经留下痕迹。相同画面共用文件。现场保留整幅插画，方便检查相邻物件。勾选后可对照调查位置。若从独立按钮直接调查，标记指向物件，按钮本身在画面外。图像不包含所有复原顺序、动态效果或玩家界面。';
const tag=(path,label)=>'<a href="'+escape(path)+'">'+escape(label)+'</a>';
function figure({label,path,kind,spot},sizes) {
  const [width,height]=sizes[path];
  assert.ok(width>0 && height>0,path);
  let box='';
  if (spot) {
    const [x,y,w,h]=spot;
    box='<i title="'+escape(spot[4])+'" style="left:'+(x-w/2)+'%;top:'+(y-h/2)+'%;width:'+w+'%;height:'+h+'%"></i>';
  }
  return '<a class="picture '+kind+'" href="'+escape(path)+'" target="_blank" rel="noopener"><span><img loading="lazy" width="'+width+'" height="'+height+'" src="'+escape(path)+'" alt="'+escape(label)+'">'+box+'</span><b>'+escape(label)+'</b></a>';
}

// Keep review notes separate from the generated results. An exported
// screenshot is a reference for the reviewer, never a completed inspection.
export function sceneReview(cases,art) {
  const out=['# 逐幕看图与试玩记录',
    '> 仅供审稿人使用，含剧情线索。请先另存一份再填写，重新导出会覆盖模板。给新玩家只发单独的[空白试玩单](playtest.md)。',
    '填写日期、版本、人数、角色、设备和浏览器。每项从“未测”改为“通过”“待修改”或“不适用”，留下截图或复现步骤。模拟触控和手机实测分开记。自动回放见[核验报告](checks.md)。',
    '1. 先看整幅合成图，从初始画面切到对应幕末。再看各调查点的前后状态与背包图。核对物件大小、光影、支撑、文字和旁边的遮挡。',
    '2. 回到游戏，挑相邻两件东西分别操作、换顺序操作，再试取空、复原和旁人复查。画册只走了一种顺序，个人行动按首幕回放，其他顺序和后续幕次需要进游戏另试。',
    '3. 带着游戏界面试鼠标缩放、拖动和点选，再用手机横屏和竖握试一遍。问旁人看到哪种动作，核对秘密是否仍由本人掌握。'];
  for (const {book:b} of cases) {
    const rooms=art.books[b.id].rooms;
    const picture=(text,key)=>link(text,'art.html#'+b.id+'-'+key);
    out.push('## '+b.title+' · '+b.edition,
      table(['幕次','全景回放','本幕末图','主调查与背包对照','整图和相邻物件','桌面','模拟触控','真机','记录'],
        b.acts.flatMap((act,i)=>b.maps.map(m=>{
          const clues=act.clues.filter(c=>m.places.some(p=>p.id===c.at));
          return [link('第 '+(i+1)+' 幕',b.id+'.md#'+b.id+'-act-'+(i+1)),picture(m.title,'scene-'+m.id),
            link('看整图',rooms[m.id].rounds[i]),clues.map(c=>picture(c.title,'clue-'+c.id)).join('　')||'无主调查',
            '未测','未测','未测','未测',''];
        }))),
      table(['角色','个人任务与专长画面','缺条件提示与私人奖励','旁人视角','记录'],
        b.cast.map(p=>[picture(p.name,'role-'+p.id),
          [...p.tasks,...p.powers].map(a=>picture(a.label||a.name,'action-'+p.id+'-'+a.id)).join('　'),'未测','未测',''])));
  }
  return out.join('\n\n')+'\n';
}

export function gallery(cases,ui,art,css) {
  const groups=catalog(cases,ui,art);
  const md=['# 剧本杀美术核对目录','> **全剧透，仅供审计。** 解压整个资料包后打开[离线画册](art.html)。保留相对路径即可离线看图。',guidance,
    '也可查阅[逐幕看图与试玩记录](scene-review.md)、[素材清单](art.json)、[自查表](review.md)和[完整文字稿](full.md)。',groups.map(g=>link(g.title,'#'+g.id)).join('　·　')];
  const html=['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>剧本杀 · 美术审计</title><style>'+css+'</style></head><body id="top">',
    '<aside><strong>剧本杀　/　美术审计</strong><nav>'+groups.map(g=>tag('#'+g.id,g.title)).join('')+'</nav>',
    tag('art.md','文字索引')+tag('scene-review.md','逐幕记录')+tag('review.md','审计表')+tag('art.json','素材清单')+'</aside>',
    '<main><header><small>内部审阅　 /　 包含完整剧透</small><h1>从现场到证物</h1><p>'+guidance+'</p><p>点击图片打开大图。用 Ctrl + F 搜索角色、地点、物品或编号。正文链接指向包内 Markdown 文件。</p></header>',
    '<div class="toolbar"><label><input id="areas" type="checkbox">显示调查区域</label>'+tag('#top','回到目录')+'</div>'];
  for (const g of groups) {
    md.push(anchor(g.id),'## '+g.title,g.summary);
    html.push('<section id="'+g.id+'"><h2>'+escape(g.title)+'</h2><p>'+escape(g.summary)+'</p>');
    for (const it of g.items) {
      const ref=it.source?.endsWith('.txt')?'许可说明':'对应正文';
      md.push(anchor(it.id),'### '+it.title,it.note,[link('并排查看','art.html#'+it.id),
        ...it.images.map(i=>link(i.label,i.path)),...(it.source?[link(ref,it.source)]:[])].join('　·　'));
      const count=it.images.length;
      const cls=it.images[0].kind==='scene'?'sequence':it.images[0].kind==='view'?'inspect':count===1?'single':count===2?'pair':'grid';
      const pictures=it.images.map((im,i)=>{
        const shot=figure(im,art.sizes);
        if (cls!=='sequence') return shot;
        const key=it.id+'-'+i;
        return '<input type="radio" name="'+it.id+'" id="'+key+'"'+(i===0?' checked':'')+'>'+
          '<label for="'+key+'">'+escape(im.label)+'</label>'+shot;
      }).join('');
      const check=it.record?'<details><summary>对照背包原文和重访提示</summary><p>'+escape(it.record.text)+
        '</p>'+(it.record.revisit?'<p><b>重访</b>　'+escape(it.record.revisit)+'</p>':'')+'</details>':'';
      html.push('<article id="'+it.id+'"><small>'+escape(it.id)+(it.source?' · '+tag(it.source,ref):'')+'</small><h3>'+
        escape(it.title)+'</h3><p>'+escape(it.note)+'</p><div class="'+cls+'">'+pictures+'</div>'+check+'</article>');
    }
    html.push('</section>');
  }
  html.push('</main></body></html>');
  return {'scene-review.md':sceneReview(cases,art),'art.md':md.join('\n\n')+'\n','art.html':html.join('\n')+'\n','art.json':JSON.stringify(art,null,2)+'\n'};
}
