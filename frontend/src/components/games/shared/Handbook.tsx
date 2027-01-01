import { StoryText } from '../mystery/StoryText';
import { useRef, useState } from 'react';
import { BookOpen, BookText, Compass, Search, UserRoundSearch, X } from 'lucide-react';
import { gameCatalog } from '../../../utils/gameCatalog';
import type { Role, Skill } from '../../../types/game';
import type { TableController, Chapter } from '../types';
import { limits } from './PrivateCard';
import { Emblem, Timer, Tool } from './Primitives';
import './handbook.css';

const sections = [
  { id: 'play', title: '玩法', Icon: Compass },
  { id: 'roles', title: '图鉴', Icon: UserRoundSearch },
  { id: 'story', title: '故事', Icon: BookText },
  { id: 'wiki', title: 'Wiki', Icon: Search },
] as const;
export type Section = typeof sections[number]['id'];

const essentials: Chapter[] = [
  ['换座、开局与练习', '点击空席后确认换座。配局前确认真人都入座，再补齐练习席。练习席会按规则自动行动或弃权，不会语音发言。仅剩一名真人且其他全是练习席时，可以不用麦克风，也能快进每个阶段。'],
  ['发言与自动开麦', '语音接入时默认静音。允许发言时可点麦克风，或静音时按住 V。开启“自动开麦”后，获得本局发言权时会开始发送声音。手动静音、断线或离开双人密谈会取消自动开麦。锁定阶段无法说话。'],
  ['私人标注与身份牌', '点其他玩家的问号或右键座位可标注职业和备注。再次点标记可修改。仅保存在当前标签页，下一局清空。点自己的身份牌能查看个人线索，长按可速览。屏幕共享会让其他人看到你的界面。'],
  ['键盘操作', '用 1 到 9 快选座位，方向键切换全部可选目标，Enter 确认，Esc 取消。H 打开或收起手册。聚焦身份牌时按住空格速览。输入文字或打开弹窗时，游戏快捷键暂停。'],
  ['提交后还能修改吗？', '确认前可以改选或取消。确认后立即锁定，不可撤回。倒计时结束以服务器为准。未提交行动按跳过处理，普通投票视为弃票，离船表决视为反对。'],
  ['断线如何回座？', '短暂断网会自动重连。刷新时请用原标签页，重新进入同一张桌。加密房仍需要入场权限。还有人在线时计时继续，离线发言席最多等待 10 秒，及时回来可以用完原来的发言时间。全员掉线会暂停并保留两分钟。最后一人主动离桌会结束本局。清除站点数据或关闭标签页可能无法回座。'],
  ['桌主能知道其他人的阵营吗？', '桌主只负责开局前配局，发牌和结算由服务器执行。完整阵营在终局公开。临时聊天和表情在游戏桌关闭。复盘不记录语音、密谈内容和私人标注。'],
];

function Objectives({ table }: { table: TableController }) {
  return <section className="gt-chapter gt-goals">
    <h3>阵营胜利条件</h3>
    {table.game.round > 0 && table.spec.progress && <p><b>{table.spec.progress(table.game)}</b></p>}
    {table.game.objectives.map(({ side, text }) => <p key={side}><b>{side}</b>{text}</p>)}
  </section>;
}

function Almanac({ table }: { table: TableController }) {
  const { game, spec } = table;
  const cards = game.schema?.skills.flatMap<{ skill: Skill; role?: Role }>(skill => {
    const roles = game.options.roles.filter(r => r.skill === skill.id);
    return roles.length ? roles.map(role => ({ skill, role })) : [{ skill, role: undefined }];
  });
  return <section className="gt-almanac">
    <Objectives table={table} />
    {spec.Almanac && <spec.Almanac table={table} />}
    {!spec.Almanac && <>
    <h3>职业图鉴</h3>
    <p>按本桌房规显示。点开卡片查看判例与建议。</p>
    {cards?.map(({ skill, role }) => {
      const page = spec.manual.roles[skill.id];
      return <details key={skill.id + '/' + role?.name} className="gt-entry">
        <summary>
          <Emblem spec={spec} skill={skill.id} />
          <div><strong>{role?.name ?? skill.title}</strong>
            <small>{skill.side} · {role ? role.count + ' 人' : '本局未启用'}</small></div>
        </summary>
        <p className="gt-quote">{page.story}</p>
        <h4>{skill.side} · 胜利条件</h4>
        <p>{game.objectives.find(o => o.side === skill.side)?.text}</p>
        <h4>职业能力</h4>
        {role && role.name !== skill.title && <p>基础能力 · {skill.title}</p>}
        <p>{page.rule}</p>
        {role && skill.editable && <p>本桌 · {limits(role, skill.editable)}</p>}
        <h4>判例</h4><p>{page.example}</p>
        <h4>上手建议</h4><p>{page.advice}</p>
      </details>;
    })}
    </>}
  </section>;
}

function Wiki({ table }: { table: TableController }) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/);
  const articles = [...table.spec.manual.wiki, ...essentials].filter(parts =>
    words.every(word => parts.join(' ').toLowerCase().includes(word)));
  return <section className="gt-wiki">
    <label><Search size={17} /><input type="search" placeholder="搜索规则、判例或操作" aria-label="搜索 Wiki"
      value={query} onChange={e => setQuery(e.target.value)} /></label>
    {!articles.length && <p>没有匹配的条目，试试更短的关键词。</p>}
    {articles.map(([title, body]) => <details className="gt-entry" key={title}>
      <summary>{title}</summary><p>{body}</p>
    </details>)}
  </section>;
}

export function Handbook({ table, visible, initial = 'play' }: { table: TableController; visible: boolean; initial?: Section }) {
  const [section, setSection] = useState<Section>(initial);
  const scroll = useRef<HTMLDivElement>(null);
  const { game, status, spec, handbook } = table;
  const book = spec.manual;
  const acting = game.speaker === game.me.no || game.me.request?.to === game.me.no || !!table.mode && game.phase !== 'lobby';
  return <aside className="gt-book" aria-label="游戏手册" hidden={!visible}>
    <header><h2><BookOpen size={19} />{gameCatalog[game.kind].name}手册</h2>
      <Tool title="收起手册" onClick={handbook}><X /></Tool>
    </header>
    <nav aria-label="手册目录">
      {sections.map(({ id, title, Icon }) => <button key={id} type="button" aria-pressed={section === id}
        onClick={() => { setSection(id); scroll.current?.scrollTo(0, 0); }}>
        <Icon size={15} />{title}</button>)}
    </nav>
    <div ref={scroll} className="gt-pages" tabIndex={0}>
      {section === 'play' && <>
        <Objectives table={table} />
        <p className="gt-page-settings">{game.options.size} 人 · {spec.options(game.options)}</p>
        {book.play.map(([title, body], i) => <section key={title} className="gt-step">
          <h3><b>{String(i + 1).padStart(2, '0')}</b>{title}</h3>
          <p>{body}</p>
        </section>)}
        <button className="gt-btn" onClick={() => { setSection('wiki'); scroll.current?.scrollTo(0, 0); }}>更多操作与判例</button>
      </>}
      {section === 'story' && <article className="gt-story">
        <div className="gt-chapter"><small>{gameCatalog[game.kind].name} · 背景故事</small><h3>{book.title}</h3></div>
        {book.story.map(([title, body]) => <section key={title}><h4>{title}</h4><p><StoryText table={table}>{body}</StoryText></p></section>)}
      </article>}
      {section === 'roles' && <Almanac table={table} />}
      {section === 'wiki' && <Wiki table={table} />}
    </div>
    <button type="button" className="gt-now" data-active={acting} onClick={handbook}>
      <span>{acting ? '轮到你了' : status}</span>{visible && <Timer until={game.until} />}<b>返回桌面</b>
    </button>
  </aside>;
}
