import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import catalog from '../../backend/src/games/catalog.js';
import inn from '../../backend/src/games/mystery/inn.js';
import rain from '../../backend/src/games/mystery/rain.js';
import relations from '../../backend/src/games/mystery/relations.js';
import readings from '../../backend/src/games/mystery/revisits.js';

import { presentation, root } from './read.mjs';
import { rehearse } from './replay.mjs';
import { chapterFile, anchor, table, link } from './book.mjs';
import { auditText, digest, verification, verifyFiles } from './verify.mjs';

const dest=join(root,'mystery-audit');
const ui=presentation();
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n').trim();
const docs={};
function include(name,...parts) {
  assert.ok(!Object.hasOwn(docs,name));
  docs[name]=parts.join('\n\n').trim()+'\n';
}
const cases=[inn,rain].map(book=>{
  const pack=catalog.getPack(book.id);
  const replay=rehearse(book,pack);
  const current={book,pack,replay,relations,readings};
  current.text=chapterFile(current,ui);
  current.stats=auditText(current,ui,current.text);
  return current;
});
const paths=cases.reduce((n,c)=>n+c.replay.reports.length,0);
const rules=[anchor('rules'),source('rules.md'),'### 近景自主动作对照',
  table(['动作名','同场可见文字'],Object.entries(ui.gestures))].join('\n\n');
const warning='> **全剧透，限作者和审计人阅读。** 包含凶手、私密读本、机关答案及所有结局。不要作为玩家手册直接发给同桌。';
const intro='创作标准 v1.0 · 纯文字稿。网格、插画、图标和声音均用文字或符号说明。以导出时本地项目中的剧本为准。署名对白与证物保留原文，素材描述、推理参考和实走记录属于编审说明。英文编号仅作交叉核对。';
const checks=items=>anchor('checks')+'\n\n'+verification(items);
const nav=items=>[...items.map(c=>link('《'+c.book.title+'》','#'+c.book.id+'-book')),
  link('全局流程与判定','#rules'),link('自动核验与重演','#checks')].join('　·　');
function volume(name,title,items){
  include(name,'# '+title,warning,intro,nav(items),...items.map(c=>c.text),rules,checks(items));
}
include('standard.md',source('standard.md'));
include('template.md',source('template.md'));
include('rules.md','# 两部剧本的共用规则',rules);
include('revision.md',source('revision.md'));
include('checks.md','# 剧本杀审计 · 生成核对报告',warning,checks(cases));
for(const c of cases) volume(c.book.id+'.md','《'+c.book.title+'》剧本与玩法审计稿',[c]);
volume('full.md','剧本杀全本 · 江湖客栈与雨夜末场',cases);
include('README.md','# 剧本杀 · 创作与审计资料',warning,
  '全部文件都是 UTF-8 Markdown。只有文档之间和文内的跳转，没有外部素材依赖。两份分册和合订本都内含适用的规则与回放结果，单独转交其中一本也可以读完。',
  table(['要做的事','从这里读'],[
    ['给助手一份新故事','[创作与交付标准 v1.0](standard.md)　[可自由删改的空白模板](template.md)'],
    ['审查某一本','[江湖客栈 · 4 人](inn.md)　[雨夜末场 · 4 至 6 人](mystery.md)'],
    ['离线阅读全部玩法','[两本合订本](full.md)'],
    ['核对这轮审计怎么改的','[审计修改记录](revision.md)'],
    ['单查规则或测试','[共用规则](rules.md)　[核对报告](checks.md)'],
  ]),
  '## 建议的审读路线',
  '1. 从角色故事查时间线、他人印象和任务动机。点击调查地点，核对该幕的点击顺序、画面与旁观文字。\n2. 从调查格反查证物。留意首次取得、旁人复查、使用耗尽和重新整理之间的差异。再沿后续用途检查机关或召集条件。\n3. 从真相与结局回看推理依据。把关键原件假设为已被凶手拿走，核对替代信息和超时路线。最后查看实走结果和未覆盖的情形。',
  '## 数据范围',
  table(['剧本','本地版本','角色','幕数','地点格','主调查','个人行动','引擎回放'],
    cases.map(({book:b,stats:s,replay:r})=>[b.title,b.edition,s.roles,b.acts.length,s.sites,s.clues,s.actions,r.reports.length])),
  '共 '+paths+' 局本地引擎回放。剧本版本号沿用项目配置。下表对生成后各文件的实际字节计算 SHA-256，便于第三方确认拿到的是同一份稿件。换行转换会改变校验值。',
  table(['文件','字节','SHA-256'],Object.entries(docs).map(([name,text])=>[
    link(name,name),Buffer.byteLength(text),'`'+digest(text)+'`'])),
  '## 重新导出',
  '在已有前端依赖的项目根目录执行 `npm run export:mystery`，Windows PowerShell 可执行 `cmd /c "npm run export:mystery"`。命令读取本地剧本与界面定义，运行临时对局，重建 `mystery-audit` 目录里的同名稿。请先复制模板再开始写。实际素材的外观描述、推断和共用规则属于编审内容，游戏改版后也要复查这些文字。',
  '新稿可以直接交给助手。无需提供导出工具、运行程序或严格复制这些表格。');
mkdirSync(dest,{recursive:true});
for (const [name,text] of Object.entries(docs)) writeFileSync(join(dest,name),text,'utf8');
const refs=verifyFiles(dest);
console.table(cases.map(c=>c.stats));
console.log(Object.keys(docs).length+' 份 Markdown，'+paths+' 次回放，'+refs+' 处文内或文件间跳转通过核验。');
