import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Drama, Shuffle } from 'lucide-react';
import { DialogBox, Emblem, Timer } from '../shared/Primitives';
import type { TableController } from '../types';

export function Casting({ table }: {table:TableController}) {
  const { game, spec, send, busy } = table;
  const [open,set] = useState(false);
  const casting = game.me.casting;
  if (!casting || game.phase !== 'lobby') return null;
  const {choices,swap} = casting;
  const cast = game.schema!.script!.cast.slice(0,game.options.size);
  const role = (no:number) => cast.find(c => choices.some(p => p.no === no && p.character === c.id));
  const mine = role(game.me.no);
  const incoming = swap?.to === game.me.no;
  const other = game.seats.find(s => s.no === (incoming ? swap?.from : swap?.to));
  const peer = other && role(other.no);
  const close = () => set(false);
  const reply = (accept:boolean) => {
    if (swap && !busy) void send({action:'replySwap',token:swap.token,accept}).then(ok => { if (ok) close(); });
  };
  return <>
    <button className="gt-btn dr-pick" title="先到先选，也可以和已选角的玩家商量交换" onClick={() => set(true)}>
      <Drama />{mine ? mine.name+' · 换角' : '选角 · 当前随机'}
    </button>
    {(swap || open) && createPortal(swap && peer && mine && other ?
      <DialogBox title={incoming ? '有人想和你换角' : '等待对方确认'} close={() => reply(false)} variant="dr-trade">
        <div className="dr-exchange">
          <div><Emblem spec={spec} skill={mine.id}/><strong>{mine.name}</strong>我</div>
          <ArrowLeftRight />
          <div><Emblem spec={spec} skill={peer.id}/><strong>{peer.name}</strong>{other.no} 号 · {other.nickname}</div>
        </div>
        <p>交换后双方需要重新准备。<Timer until={swap.until} /></p>
        <div className="gt-actions">
          <button disabled={busy} className="gt-btn" onClick={() => reply(false)}>{incoming ? '婉拒' : '取消请求'}</button>
          {incoming && <button disabled={busy} className="gt-btn gt-primary" onClick={() => reply(true)}>同意换角</button>}
        </div>
      </DialogBox> :
      <DialogBox title="选择角色" close={close} variant="dr-casting">
        <p>先到先选。开局时从剩余角色中随机分配。先选一个角色，就能向别人提出交换。</p>
        <div className="dr-choices">
          {cast.map(c => {
            const owner = game.seats.find(s => s.no === choices.find(p => p.character === c.id)?.no);
            const me = mine?.id === c.id;
            return <button key={c.id} data-cast={c.id} aria-pressed={me} title={c.bio}
              disabled={busy || !!owner && (!mine || me || !owner.online)}
              onClick={async () => {
                if (await send(owner ? {action:'swap',target:owner.no} : {action:'cast',character:c.id})) close();
              }}>
              <Emblem spec={spec} skill={c.id}/>
              <div><strong>{c.name}</strong> <small>{c.job}</small>
              <span>{me ? '我的角色' : owner ? (mine ? '请求交换 · ' : '') + owner.no + ' 号 ' + owner.nickname : '选这个角色'}</span></div>
            </button>;
          })}
        </div>
        <button className="gt-btn" disabled={!mine || busy} onClick={async () => {
          if (await send({action:'cast',character:null})) close();
        }}><Shuffle />{mine ? '改为随机' : '已选随机'}</button>
      </DialogBox>,document.querySelector('main.gt') ?? document.body)}
  </>;
}
