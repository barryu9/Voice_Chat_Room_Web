import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import catalog from '../../backend/src/games/catalog.js';
import relations from '../../backend/src/games/mystery/relations.js';
import readings from '../../backend/src/games/mystery/revisits.js';

import { auditBooks, presentation } from './read.mjs';
import { rehearse } from './replay.mjs';
import { chapterFile, anchor, table, link } from './book.mjs';
import { auditText, digest, verification } from './verify.mjs';
import { renderArt } from './render.mjs';
import { gallery } from './gallery.mjs';
import { publish } from './package.mjs';

const ui=presentation();
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n').trim();
const docs={};
function include(name,...parts) {
  assert.ok(!Object.hasOwn(docs,name));
  docs[name]=parts.join('\n\n').trim()+'\n';
}
const cases=auditBooks().map(book=>{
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
const intro='创作标准 v1.1 · 网格、插画、图标和声音均保留文字或符号说明。另附[离线美术画册](art.html)与[美术索引](art.md)。以导出时本地项目中的剧本为准。署名对白与证物保留原文，素材描述、推理参考和实走记录属于编审说明。英文编号仅作交叉核对。';
const checks=items=>anchor('checks')+'\n\n'+verification(items);
const nav=items=>[...items.map(c=>link('《'+c.book.title+'》','#'+c.book.id+'-book')),
  link('全局流程与判定','#rules'),link('自动核验与重演','#checks')].join('　·　');
function volume(name,title,items){
  include(name,'# '+title,warning,intro,nav(items),...items.map(c=>c.text),rules,checks(items));
}
include('standard.md',source('standard.md'));
include('example.md',source('example.md'));
include('review.md',source('review.md'));
include('lessons.md',source('lessons.md'));
include('playtest.md',source('playtest.md'));
include('template.md',source('template.md'));
include('rules.md','# 剧本杀共用规则',rules);
include('revision.md',source('revision.md'));
include('checks.md','# 剧本杀审计 · 生成核对报告',warning,
  paths+' 条重演全部通过。坐标越界 0 处。校园同一调查点的主调查、补查与本人专属点击区重叠 0 处。',
  checks(cases));
for(const c of cases) volume(c.book.id+'.md','《'+c.book.title+'》剧本与玩法审计稿',[c]);
volume('full.md','剧本杀全本 · '+cases.map(c=>c.book.title).join('、'),cases);
await publish(async dest=>{
  const art=await renderArt(cases,dest);
  Object.assign(docs,gallery(cases,ui,art,source('gallery.css')));
  const sum=fn=>Object.values(art.books).reduce((n,b)=>n+fn(b),0);
  const counts=art.originals.length+' 份美术原件、'+sum(b=>Object.keys(b.roles).length)+' 位角色、'+
    sum(b=>Object.keys(b.rooms).length)+' 张场景地图、'+sum(b=>Object.keys(b.frames).length)+' 项现场与背包对照、'+
    sum(b=>b.stages.reduce((n,s)=>n+s.pictures.length,0))+' 张演出画面（含人数变体），另有机关图示、幽灵和 '+art.symbols.length+' 个界面图标。';
  include('README.md','# 剧本杀 · 创作与审计资料',warning,
    '**请完整解压后打开 [art.html](art.html) 看图，或先看 [full.md](full.md) 读剧本。** 全包可离线使用。各分册与合订本均保留原来的文字说明、规则与回放结果。只交创作初稿时可以完全不附素材，制作稿须说明怎样生成和验收。',
    counts,
    table(['要做的事','从这里读'],[
      ['写一个新故事','[创作与交付标准 v1.1](standard.md)　[纯文字示例](example.md)　[含素材制作说明的空白模板](template.md)'],
      ['核对画面','[离线画册](art.html)　[文字索引](art.md)　[机器可读清单](art.json)'],
      ['分开记下人工检查与玩家反馈','[审稿人逐幕记录](scene-review.md)　[单独发给玩家的空白试玩单](playtest.md)'],
      ['交稿前自查或反馈问题','[自查与第三方审计表](review.md)'],
      ['新写或改编前回顾旧案','[两部剧本的创作复盘](lessons.md)'],
      ['审查某一本',cases.map(({book:b})=>link(b.title+' · '+b.min+(b.min===b.max?'':' 至 '+b.max)+' 人',b.id+'.md')).join('　')],
      ['离线阅读全部玩法','[剧本合订本](full.md)'],
      ['核对这轮审计怎么改的','[审计修改记录](revision.md)'],
      ['单查规则或测试','[共用规则](rules.md)　[核对报告](checks.md)'],
    ]),
    '## 建议的审读路线',
    '1. 从角色故事查时间线、他人印象和任务动机。点击调查地点，核对该幕的点击顺序、画面与旁观文字。\n2. 从调查格反查证物。留意首次取得、旁人复查、使用耗尽和重新整理之间的差异。再沿后续用途检查机关或召集条件。\n3. 从真相与结局回看推理依据。把关键原件假设为已被凶手拿走，核对替代信息和超时路线。最后查看实走结果和未覆盖的情形。',
    '4. 从正文的图片链接进入画册。将进入、展开和完成后的现场与背包并排核对。勾选显示点击区检查位置。美术原件在 `art/originals`，其中的变化图层和备用图格不一定整张出现在游戏里。',
    '新作者可以单独使用随导出生成的 `mystery-author-kit.zip`。审计稿中的成品示例见[兄长榻的调查记录](inn.md#inn-clue-sword)，不同人数和专属工具的示例见[暗房红灯](mystery.md#mystery-clue-lamp)。',
    '## 数据范围',
    table(['剧本','本地版本','角色','幕数','地点格','主调查','个人行动','引擎回放'],
      cases.map(({book:b,stats:s,replay:r})=>[b.title,b.edition,s.roles,b.acts.length,s.sites,s.clues,s.actions,r.reports.length])),
    '共 '+paths+' 局本地引擎回放。剧本版本号沿用项目配置。下表列出文档校验值。[全包校验清单](SHA256SUMS.txt) 覆盖除清单自身外的全部文件，包含每张图片。换行转换会改变校验值。',
    table(['文件','字节','SHA-256'],Object.entries(docs).map(([name,text])=>[
      link(name,name),Buffer.byteLength(text),'`'+digest(text)+'`'])),
    '## 重新导出',
    '在已安装根目录、前端和后端依赖，且有本地 Chromium 浏览器及前端开发证书的项目根目录执行 `npm run export:mystery`，Windows PowerShell 可执行 `cmd /c "npm run export:mystery"`。命令读取本地剧本与界面定义，运行临时对局，通过本地浏览器渲染画面，更新 `mystery-audit` 并生成 `mystery-audit.zip` 和 `mystery-author-kit.zip`。Windows 使用系统 tar，其他系统需要 zip 和 unzip。交付时请用新生成的压缩包。请先复制模板再开始写。实际素材的外观描述、推断和共用规则属于编审内容，游戏改版后也要复查这些文字。',
    '新稿可以直接交给助手。无需提供导出工具、运行程序或严格复制这些表格。');
  for (const [name,text] of Object.entries(docs)) writeFileSync(join(dest,name),text,'utf8');
  console.table(cases.map(c=>c.stats));
  console.log(counts+' '+paths+' 次回放。');
});
