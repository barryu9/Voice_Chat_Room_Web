import { useState } from 'react';
import { Check, ChevronRight, CircleCheck, Eye, FastForward, Flag, Mic, RotateCcw, SkipForward, UserRoundPlus, UsersRound, X } from 'lucide-react';
import type { TableController } from '../types';
import { Timer, Tool } from './Primitives';

function Waiting({ table }: { table: TableController }) {
  const { game, send, busy, open, voice, share } = table;
  const { options, seats, me, solo, owner } = game;
  const ready = seats.find(s => s.no === me.no)?.ready;
  const joining = !solo && !voice.connected;
  const bots = seats.some(s => s.bot);
  const free = options.size - seats.length;
  const locked = game.phase === 'countdown';
  const waiting = seats.filter(s => !s.ready).length;
  const text = locked ? '全员已准备' : free ? '还差 ' + free + ' 人' : waiting + ' 人未准备';
  return <>
    <div className="gt-progress">
      <UsersRound size={16} />{seats.length} / {options.size}
      <span className="gt-dot" />{text}
    </div>
    <div className="gt-actions">
      {joining ? <button className="gt-btn gt-primary" disabled={busy || voice.connecting || voice.reconnecting} onClick={voice.join}>
        <Mic />{voice.reconnecting || voice.connecting ? '连接中' : '加入语音'}</button>
        : <button className="gt-btn gt-primary" disabled={busy}
          onClick={() => send({ action: 'ready', ready: !ready })}>
          {ready ? <X /> : <Check />}{ready ? '取消准备' : solo ? '开始练习' : '准备就绪'}</button>}
      {!locked && free > 0 && <Tool title="邀请朋友" onClick={share}><UserRoundPlus /></Tool>}
      {!locked && owner === me.no && (bots || free > 0) &&
        <button className="gt-btn gt-light" onClick={() => send({ action: 'fill' })} disabled={busy}>
          {bots ? '移除练习席' : seats.length === 1 ? '单人练习' : '补齐练习席'}</button>}
    </div>
    {!locked && <button className="gt-rule-link" onClick={() => open('rules')}>
      {options.size} 人局 · {owner === me.no ? '调整房规' : '查看房规'} <ChevronRight size={14} />
    </button>}
  </>;
}

function Selected({ table }: { table: TableController }) {
  const { mode, game, send, busy, selected, select, confirm } = table;
  if (!mode) return null;
  const target = game.seats.find(s => s.no === selected);
  const verb = mode.verb;
  const choice = mode.binary && selected !== undefined ? mode.binary[selected] : selected + ' 号';
  if (selected !== undefined) return <>
    {!mode.binary && <div className="gt-pick">{selected} 号{target && ' · ' + target.nickname}</div>}
    <div className="gt-actions">
      <button className="gt-btn gt-primary" disabled={busy} onClick={confirm}>
        <Check />确认{mode.binary ? choice : verb}
      </button>
      <Tool title="取消选择" onClick={() => select(selected)}><X /></Tool>
    </div>
  </>;
  return <div className="gt-actions">
    {mode.binary?.map((label, i) => <button className={'gt-btn gt-target ' + (i ? 'gt-primary' : '')}
      key={label} disabled={busy} onClick={() => select(i)}>{i ? <Check /> : <X />}{label}</button>)}
    {mode.skip && <button className="gt-btn gt-light" disabled={busy}
      onClick={() => send({ action: 'choose', target: 0 })}><SkipForward />{mode.skip}</button>}
  </div>;
}

function Decision({ table }: { table: TableController }) {
  const { game, busy, open, send, guide, spec, mode } = table;
  const mine = game.seats.find(s => s.no === game.me.no);
  const [read, setRead] = useState(false);
  const done = game.me.choice !== undefined;
  if (game.me.ghost) return game.result
    ? <button className="gt-btn gt-primary" onClick={() => open('complete')}><Flag />复盘</button>
    : <p>幽灵观战 · 可接入语音旁听，复盘时可开麦</p>;
  if (game.phase === 'lobby' && table.selected !== undefined) return <Selected table={table} />;
  if (['lobby', 'countdown'].includes(game.phase)) return <Waiting table={table} />;
  if (game.result) return <>
    <p>{game.result.reason}</p>
    <div className="gt-actions">
      <button className="gt-btn gt-light" onClick={() => open('complete')}><Flag />复盘</button>
      <button className="gt-btn gt-primary" disabled={busy || mine?.ready} onClick={() => send({ action: 'again' })}>
        <RotateCcw />{mine?.ready ? '等待其他人' : '再来一局'}</button>
    </div>
  </>;
  if (game.phase === 'reveal') return done ? <p>已确认，等待其他玩家。</p> : <>
    <p>身份牌仅自己可见，请勿共享屏幕。</p>
    <div className="gt-actions">
      <button className="gt-btn gt-primary" onClick={() => { setRead(true); open('identity'); }}><Eye />查看身份</button>
      {read && <button className="gt-btn" disabled={busy} onClick={() => send({ action: 'seen' })}>知道了</button>}
    </div>
  </>;
  if (!mine?.alive && game.speaker !== game.me.no) return <p>你已出局，可以旁听公开发言，继续记录推理。</p>;
  if (done) {
    const value = game.me.choice!;
    const text = spec.targets(game)?.binary?.[value] ?? (value ? value + ' 号' : '未选人');
    return <p className="gt-confirmed"><CircleCheck />已提交 · {text}</p>;
  }
  const Special = spec.SpecialAction;
  return <>
    <p className="gt-guidance">{guide}</p>
    {game.speaker === game.me.no && <div className="gt-actions">
      <button className="gt-btn gt-primary" disabled={busy} onClick={() => send({ action: 'pass' })}><SkipForward />过麦</button>
    </div>}
    {mode && <Selected table={table} />}
    {Special && !table.selected && <Special table={table} />}
  </>;
}

export function TurnPanel({ table }: { table: TableController }) {
  const { game, spec, status, busy, send } = table;
  const title = game.result ? game.result.winner + (game.result.winner === '平局' ? '' : '胜利') : status;
  return <section className="gt-turn" aria-label="本轮行动">
    <div className="gt-turn-title">
      <h1 aria-live="polite">{title}</h1>
      <Timer until={game.until} />
    </div>
    <Decision key={game.epoch} table={table} />
    {game.solo && game.until > 0 && <button className="gt-fast" disabled={busy}
      onClick={() => send({ action: 'fast' })} title="仅限单人练习，立即结算当前阶段">
      <FastForward />快进</button>}
    <span className="sr-only">{spec.roundName(game)}</span>
  </section>;
}
