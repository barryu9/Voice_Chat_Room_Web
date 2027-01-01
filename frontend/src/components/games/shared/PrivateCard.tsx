import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { BookMarked, Check, Eye, ScrollText } from 'lucide-react';
import type { Role } from '../../../types/game';
import type { TableController } from '../types';
import { DialogBox, Emblem } from './Primitives';

export function limits(role: Role, editable?: boolean) {
  if (!editable) return '';
  return [role.limit ? '每局 ' + role.limit + ' 次' : '不限次数',
    role.unique ? '不能连续选择同一目标' : '可连续选择同一目标'].join(' · ');
}

export function PrivateCard({ table }: { table: TableController }) {
  const { game, spec, open, send, busy } = table;
  const { me } = game;
  const role = me.role;
  if (!role) return null;
  const skill = game.schema?.skills.find(s => s.id === role.skill);
  const close = () => open(null);
  const allies = me.allies ?? [];
  const choices = Object.entries(me.proposals ?? {});
  return <DialogBox title="我的身份" close={close} variant="gt-role-card">
    <div className="gt-role-art"><Emblem spec={spec} skill={role.skill} /></div>
    <h3>{role.name}</h3>
    <div className="gt-allegiance">{role.side} · {me.no} 号席</div>
    <p>{skill?.text}</p>
    <p className="gt-objective">胜利条件 · {game.objectives.find(o => o.side === role.side)?.text}</p>
    {skill?.editable && <p>{limits(role, skill.editable)}{role.limit > 0 && ' · 还剩 ' + (role.limit - (me.used ?? 0)) + ' 次'}</p>}
    {allies.length > 0 && <p>同伴　{allies.map(n => n + ' 号').join('、')}</p>}
    {choices.length > 0 && <p>同伴选择　{choices.map(([n, v]) => n + ' 号 → ' + (v ? v + ' 号' : '跳过')).join('，')}</p>}
    {!!me.notes?.length && <div className="gt-private-notes">
      <h4><BookMarked size={15} />我的线索</h4>
      {me.notes.slice().reverse().map((text, i) => <p key={i}>{text}</p>)}
    </div>}
    <div className="gt-actions">
      {game.phase === 'reveal' && me.choice === undefined
        ? <button type="button" disabled={busy} className="gt-btn gt-primary"
          onClick={async () => { if (await send({ action: 'seen' })) close(); }}><Check />确认身份</button>
        : <button type="button" className="gt-btn gt-primary" onClick={close}>收起身份牌</button>}
    </div>
  </DialogBox>;
}

export function CardTrigger({ table }: { table: TableController }) {
  const { game, spec, open } = table;
  const [peeking, setPeeking] = useState(false);
  const delay = useRef<number>();
  const held = useRef(false);
  function start() {
    held.current = false;
    window.clearTimeout(delay.current);
    delay.current = window.setTimeout(() => {
      held.current = true;
      setPeeking(true);
    }, 250);
  }
  function end() {
    window.clearTimeout(delay.current);
    setPeeking(false);
  }
  useEffect(() => {
    window.addEventListener('blur', end);
    document.addEventListener('visibilitychange', end);
    return () => {
      window.clearTimeout(delay.current);
      window.removeEventListener('blur', end);
      document.removeEventListener('visibilitychange', end);
    };
  }, []);
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start();
  }
  function keyDown(event: KeyboardEvent) {
    if (event.code !== 'Space' || event.repeat) return;
    event.preventDefault();
    held.current = true;
    setPeeking(true);
  }
  const role = game.me.role;
  if (!role) return null;
  return <div className="gt-hand">
    <button type="button" className="gt-btn" title="点击查阅，长按或按住空格速览" aria-label={game.me.drama ? '我的剧本' : '身份牌与线索'}
      onPointerDown={down} onPointerUp={end} onLostPointerCapture={end} onPointerCancel={end}
      onBlur={end} onContextMenu={e => e.preventDefault()} onKeyDown={keyDown} onKeyUp={end}
      onClick={e => { if (!held.current || e.detail === 0) open('identity'); held.current = false; }}>
      <Eye /><span>{game.me.drama ? '剧本' : '身份牌'}</span>{!!game.me.notes?.length && <b aria-hidden="true">{game.me.notes.length}</b>}
    </button>
    {peeking && <aside className="gt-peek"><Emblem spec={spec} skill={role.skill} />
      <strong>{role.name}</strong><span>{role.side}</span></aside>}
  </div>;
}

export function RecordBook({ table, complete }: { table: TableController; complete: boolean }) {
  const { game, marks, spec } = table;
  const result = complete ? game.result : null;
  const lines = result?.record ?? game.log;
  return <DialogBox title={result ? '本局复盘' : '公开记录'} close={() => table.open(null)} variant="gt-record">
    {result && <>
      <h3>{game.me.ghost ? result.winner + '胜利' : result.winner === '平局' ? '本局平局' :
        (result.winner === game.me.role?.side ? '我方获胜' : '我方落败') + ' · ' + result.winner + '胜利'}</h3>
      <p>{result.reason}</p>
      {spec.Verdict && <spec.Verdict table={table} />}
      <div className="gt-roll">
        {result.roles.map(({ no, role }) => <div key={no}>
          <Emblem spec={spec} skill={role.skill} />
          <span>{no} 号 · {role.name}<small>{marks[no]?.role ? '曾标注为' + marks[no].role : role.side}</small></span>
        </div>)}
      </div>
    </>}
    {!lines.length && <p className="gt-sub"><ScrollText />公开结果和投票会在这里显示。</p>}
    <ol>{lines.map((line, i) => <li key={i}>{line}</li>)}</ol>
  </DialogBox>;
}
