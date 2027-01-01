import { Check, TimerReset, Timer, X } from 'lucide-react';
import { Timer as Clock } from '../shared/Primitives';
import type { TableController } from '../types';
import './extension.css';

export function Extension({ table }: {table:TableController}) {
  const { game, send, busy } = table;
  const extension = game.me.drama?.extension;
  if (!extension || game.me.ghost || !game.seats.find(p => p.no === game.me.no)?.alive) return null;
  const { vote, after, seconds, result } = extension;
  const minutes = seconds / 60;
  const decide = (accept:boolean) => vote && send({ action:'voteTime', token:vote.token, accept });
  const info = after ? '加时申请冷却中，全桌共用 2 分钟冷却' :
    '申请加时 ' + minutes + ' 分钟。申请人计一票，存活玩家过半同意即通过。全桌冷却 2 分钟。';
  return <div className="dr-extend">
    {vote ? <div className="dr-time-vote" role="group" aria-label="加时表决">
      <div role="status">{vote.from} 号申请加时 {minutes} 分钟 <Clock until={vote.until} /></div>
      <div>
        <b title={'共 '+vote.total+' 人，过半需 '+vote.need+' 票'}>同意 {vote.yes} / {vote.need} 票</b>
        {vote.choice ? <em>{vote.choice === 'yes' ? '已同意' : '已拒绝'}</em> : <>
          <button type="button" title="同意加时" aria-label="同意加时" disabled={busy} onClick={() => decide(true)}><Check />同意</button>
          <button type="button" title="拒绝加时" aria-label="拒绝加时" disabled={busy} onClick={() => decide(false)}><X />拒绝</button>
        </>}
      </div>
    </div> : result ? <div role="status" className="dr-time-result">{result.text}</div> : null}
    <button className="dr-time-button" type="button" title={info} aria-label={after ? '加时申请冷却中' : '申请加时'}
      disabled={busy || !!after} onClick={() => send({action:'extend'})}>
      {after ? <><TimerReset />{!vote && <Clock until={after} />}</> : <><Timer /><b>加时</b></>}
    </button>
  </div>;
}
