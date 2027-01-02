import { useEffect, useState } from 'react';
import { Check, Clapperboard, Eye, Film, MessagesSquare, Undo2 } from 'lucide-react';
import { ReaderPrompt } from './ReaderPrompt';
import type { BoardProps, GameSpec, TableController } from '../types';
import { SeatTile } from '../shared/SeatTile';
import { Emblem, Timer } from '../shared/Primitives';
import { Casting } from './Casting';
import { Bubble } from './Bag';
import { CaseFinal, CaseRules, CastPage, Curtain, Evidence, Journal, ScriptPages } from './Journal';
import { Extension } from './Extension';
import { Explore } from './Explore';
import { CaseAtlas } from './CaseAtlas';
import { manual } from './manual';
import { innManual } from './innManual';
import { campusManual } from './campusManual';
import './mystery.css';
import './campus.css';

type Props = { table: TableController };

function Cast({ table }: Props) {
  return <div className="dr-seats" data-size={table.game.options.size}>
    {Array.from({ length: table.game.options.size }, (_, i) => {
      const card = <SeatTile table={table} no={i + 1} key={i} />;
      if (table.game.phase !== 'discuss') return card;
      const shown = table.game.me.drama?.shown?.find(e => e.no === i+1);
      return <div className="dr-witness" key={i}>{card}
        {shown && <Bubble table={table} no={i+1} key={shown.id} />}
      </div>;
    })}
  </div>;
}

function Screening({ table }: Props) {
  const { game } = table;
  const { lines = [], line:index = 0 } = game.me.drama!;
  const shot = game.kind === 'campus'
    ? game.phase === 'opening' ? ['night','hall','bust','bust','bust','bust','bust','well','night'][index]
      : ['well','hall','night'][game.round - 1]
    : game.phase === 'opening' && index < 2 ? 'night' : 'booth';
  const cast = game.schema?.script?.cast ?? [];
  const actors = cast.filter(c => lines.some(([speaker]) => speaker === c.name));
  const current = actors.find(c => c.name === lines[index]?.[0]);
  return <section className="dr-screen" data-shot={shot} data-speaking={!!current}>
    <div className="dr-stamp"><Film />{game.me.drama?.title ?? (game.kind === 'campus' ? '序幕 · 海城大学' : game.kind === 'inn' ? '序幕 · 凉城' : '序幕 · 玉兰影院')}{game.options.stageTalk && ' · 自由开麦'}</div>
    {current && <div className="dr-actors" aria-hidden>
      {actors.map(c => <span key={c.id} data-speaking={current === c}><Emblem spec={table.spec} skill={c.id} /></span>)}
    </div>}
    <div className="dr-caption" data-reading-line={!!current}>
      <div role="status" key={game.epoch}><h2>{lines[index]?.[0]}</h2><p>{lines[index]?.[1]}</p></div>
      {current && <ReaderPrompt key={game.epoch} table={table} />}
      <div className="dr-film">{lines.map((_, i) => <i key={i} data-on={i <= index} />)}</div>
      <Curtain table={table} />
    </div>
  </section>;
}

function FinishPhase({ table }: Props) {
  const { game, send, busy } = table;
  const alive = game.seats.find(s => s.no === game.me.no)?.alive;
  const read = game.phase === 'read';
  const confirmed = !!game.me.choice;
  const total = game.seats.filter(s => s.alive && !s.bot).length;
  return <div className="gt-actions">
    {!read && <span className="dr-confirmations" role="status" title="全员确认可提前结束，否则讨论到倒计时归零">
      已确认 {game.me.drama?.concluded?.length ?? 0}/{total}
    </span>}
    {!alive ? <span>{game.me.ghost ? '幽灵观战' : '已出局'} · 仅旁听</span> :
      read ? <button className="gt-btn gt-primary" disabled={busy || confirmed} onClick={() => send({ action: 'seen' })}>
        <Check />{confirmed ? '等待其他人' : '我已读完'}
      </button> : <button className={'gt-btn' + (confirmed ? '' : ' gt-primary')} disabled={busy}
        title={confirmed ? '撤销自己的提前结束确认' : '全员确认后提前结束讨论'}
        onClick={() => send({ action: confirmed ? 'retractConclusion' : 'conclude' })}>
        {confirmed ? <><Undo2 />撤销结束</> : <><Check />结束讨论</>}
      </button>}
    {!read && <Extension table={table} />}
    <Timer until={game.until} />
    <Curtain table={table} />
  </div>;
}

function Reading({ table }: Props) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const hide = () => { if (document.hidden) setVisible(false); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  return <section className="dr-reader" data-open={visible}>
    <div className="dr-paper">
      {visible ? <ScriptPages table={table} /> : <div className="dr-envelope">
        <Clapperboard /><h2>第 {table.game.me.no} 席的剧本</h2>
        <p>{table.game.options.readTalk ? '读本期间可自由开麦，留意麦克风状态。' : '读本期间闭麦。'}请关闭屏幕共享。</p>
        <button className="gt-btn gt-primary" onClick={() => setVisible(true)}><Eye />拆开剧本</button>
      </div>}
      {visible ? <FinishPhase table={table} /> : <Timer until={table.game.until} />}
    </div>
  </section>;
}

function Board({ table, center }: BoardProps) {
  const { game } = table;
  const school = game.kind === 'campus';
  const inn = game.kind === 'inn';
  switch (game.phase) {
    case 'opening':
    case 'scene': return <Screening table={table} />;
    case 'gather':
    case 'read':
      if (!game.me.ghost && game.phase === 'read') return <Reading table={table} />;
      return <section className="dr-screen dr-gather">
        <div className="dr-caption">
          <div className="dr-stamp"><Film />{game.phase === 'gather' ? '收幕 · 全员集合' + (game.options.stageTalk ? ' · 自由开麦' : '') : '幽灵观战 · 等待开场'}</div>
          <p>{game.me.drama?.gathering ?? '玩家正在阅读私人剧本。第一幕演出后，你可以自由穿行，接入语音后能听到同场景的对话。'}</p>
          <Timer until={game.until} /><Curtain table={table} />
        </div>
      </section>;
    case 'explore': return <Explore table={table} />;
    case 'lobby':
    case 'countdown': return <div className="dr-lobby">
      <div className="dr-marquee">
        <div className="dr-stamp"><Film />{school ? '海城大学 · 2012' : inn ? '凉城 · 1170' : '玉兰影院 · 1998'}</div>
        <h2>{game.schema?.script?.title}</h2>
        {school ? <p>六个人翻墙进了学校。<br />午夜点名时，谁多了，谁又不见了？</p> : inn ? <p>一夜封门，五人饮酒。<br />酒醒时，只剩四人说书。</p> :
          <p>一卷胶片，少了八十四秒。<br />一个人，没能等到散场。</p>}
        <small>剧本杀　 /　 {school ? '5 人　 /　 中等　 /　 45–60 分钟' : inn ? '4 人　 /　 进阶' : '4–6 人　 /　 新手'}</small>
        <Casting table={table} />
      </div>
      <div className="dr-ticket"><Cast table={table} />{center}</div>
    </div>;
    default: return <div className="dr-council">
      <div className="dr-paper dr-debate">
        <div className="dr-stamp"><MessagesSquare />{game.me.drama?.title}</div>
        <Cast table={table} />
        {game.phase === 'discuss' ? <><h2>{table.status}</h2><FinishPhase table={table} /></> : center}
      </div>
      <aside className="dr-paper dr-dossier" tabIndex={0}>
        {(game.phase === 'discuss' || game.result) && <CaseAtlas table={table} />}
        {(game.me.drama?.resolution || game.me.drama?.question) &&
          <h3>{game.me.drama.resolution?.title || game.me.drama.question}</h3>}
        {game.me.drama?.resolution && <p>{game.me.drama.resolution.story}</p>}
        <Evidence table={table} />
      </aside>
    </div>;
  }
}

export const mystery: GameSpec = {
  Board, Rules: CaseRules, Almanac: CastPage, Identity: Journal, Verdict: CaseFinal,
  icons: { projection: 0, press: 1, tickets: 2, repair: 3, singer: 4, keeper: 5 },
  columns: 3, manual,
  phases: {
    opening: '序幕', read: '独立读本', scene: '剧情演出', explore: '自由探索', discuss: '集中讨论',
    ballot: '投票指认', verdict: '表决结果', gather: '全员集合',
  },
  dark: () => true,
  roundName: g => g.round ? '第 ' + g.round + ' 幕' : '剧本杀',
  guide: g => g.phase === 'verdict' ? g.log[g.log.length - 1] ?? '无人出局'
    : g.phase === 'ballot' ? (g.round === g.schema?.script?.acts ? '最终投票' : '幕间投票') + ' · 选择嫌疑人，再确认指认'
    : g.me.drama?.question || g.me.drama?.title || '读本后进入第一幕',
  targets: g => g.phase === 'ballot' && g.me.targets?.length
    ? { seats: g.me.targets, verb: '指认', skip: '弃票' } : undefined,
  options: o => (o.interim ? '幕间投票' : '仅终投') + ' · 读本 ' + o.clocks.read + ' 秒',
};

export const inn: GameSpec = {
  ...mystery, columns: 2, icons: { brother: 0, hostess: 1, porter: 2, fighter: 3 }, manual: innManual,
};

export const campus: GameSpec = {
  ...mystery, columns: 5, manual: campusManual,
  icons: { liChuan: 0, wangMian: 1, zhaoYue: 2, linXia: 3, haoNing: 4 },
};
