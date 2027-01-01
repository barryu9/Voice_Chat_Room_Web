import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Hand, LockKeyhole, MessageCircle, Package, Send } from 'lucide-react';
import { Sigil, Lanterns } from './Items';
import { clueSound } from './effects';
import { gamePoint } from '../../../utils/gameViewport';
import { useGameStore } from '../../../stores/gameStore';
import { DialogBox, Emblem, Timer } from '../shared/Primitives';
import type { TableController } from '../types';
import type { Exhibit, Possession } from '../../../types/mystery';
import './bag.css';

type Props = { table: TableController };
function portal(node: React.ReactNode) {
  return createPortal(node,document.querySelector('main.gt') ?? document.body);
}
function who(table: TableController, no: number) {
  const { game } = table;
  const skill = game.me.drama?.players?.find(p => p.no === no)?.character;
  return no + ' 号 · ' + (game.schema?.script?.cast.find(c => c.id === skill)?.name ?? '');
}

function Card({ item }: { item: Exhibit }) {
  return <section className="dr-clue-card" data-clue={item.id}>
    <Sigil id={item.id} />
    <div><small>第 {item.round} 幕</small><h3>{item.title}</h3><p>{item.text}</p></div>
    {item.id === 'bells' && <Lanterns />}
  </section>;
}

function Give({ table, item, close }: Props & { item: Possession; close: () => void }) {
  const { game, send, busy } = table;
  const figures = useGameStore(s => s.motion?.figures);
  const candidates = game.me.drama!.players!.filter(p => p.no !== game.me.no &&
    (!item.forRole || p.character === item.forRole));
  if (!candidates.length) return null;
  return <details className="dr-give">
    <summary><Send />{item.unique ? '递交物件' : '分享线索'}</summary>
    <p>{item.unique ? '对方接过后，物品才会转手。' : '分享后双方都保留这条线索。'}</p>
    <div>{candidates.map(({ no }) => {
      const player = game.seats.find(s => s.no === no)!;
      const target = figures?.find(p => p.no === no);
      const why = !player.alive ? '已出局' : player.bot ? '练习席' : !player.online ? '已离线' :
        !target ? '不在同一场景' : '';
      return <button key={no} className="gt-btn" disabled={busy || !!why || !!game.me.drama?.offer}
        title={why || '向' + who(table,no) + '递出' + item.title} data-give={no}
        onClick={async () => { if (await send({ action:'offer', clue:item.id, target:no })) close(); }}>
        {who(table,no)}{why && <small>{why}</small>}
      </button>;
    })}</div>
  </details>;
}

function Arrangement({ leaveOpen, setOpen }: { leaveOpen:boolean; setOpen:(open:boolean) => void }) {
  return <div className="dr-arrange" role="group" aria-label="现场处理">
    <button onClick={() => setOpen(true)} aria-pressed={leaveOpen} aria-label="保留痕迹" title="留下调查痕迹，有些物件可直接查阅">保留痕迹</button>
    <button onClick={() => setOpen(false)} aria-pressed={!leaveOpen} aria-label="恢复原样" title="同场景的人可能会注意到你的动作">恢复原样</button>
  </div>;
}

// A second visit has its own single-use decision. It never creates a bag entry.
function ReviewDialog({ table, serial }: Props & { serial:number }) {
  const { game, busy, send } = table;
  const { at, step, revisit } = game.me.drama!.detail!;
  const [leaveOpen,setOpen] = useState(true);
  function finish() {
    if (!busy) void send({ action:'arrange', at, step, serial, leaveOpen });
  }
  return portal(<DialogBox title="现场已确认" close={finish} variant="dr-transfer">
    <p>{revisit}</p>
    <Arrangement leaveOpen={leaveOpen} setOpen={setOpen} />
    <div className="gt-actions">
      <button className="gt-btn gt-primary" disabled={busy} onClick={finish}>完成复查</button>
    </div>
  </DialogBox>);
}

function ItemDialog({ table, item, close, fresh = false }: Props & {
  item: Possession; close: () => void; fresh?: boolean;
}) {
  const { game, busy, send } = table;
  const drama = game.me.drama!;
  const active = !!game.seats.find(s => s.no === game.me.no)?.alive;
  const presenting = drama.shown?.find(c => c.no === game.me.no);
  const visible = item.id === presenting?.id;
  const from = fresh && drama.receipt?.from;
  const [leaveOpen,setOpen] = useState(true);
  const arrange = fresh && drama.receipt?.arrange && drama.detail;
  useEffect(() => { if (fresh) clueSound('discover'); }, [fresh]);
  async function store() {
    if (arrange && drama.receipt && !await send({action:'arrange',step:arrange.step,at:arrange.at,
      serial:drama.receipt.serial,leaveOpen})) return;
    close();
  }
  const title = from ? (item.unique ? '接过物件 · 来自' : '收到线索 · 来自') + who(table,from) : fresh ? item.proof ? '选做完成 · 获得佐证' : item.record ? '个人发现' : item.item ? '获得道具' : '获得线索' : '我的背包';
  const user = game.schema?.script?.cast.find(c => c.id === item.forRole);
  return portal(<DialogBox title={title} close={arrange ? () => { if (!busy) void store(); } : close} variant={'dr-item' + (fresh ? ' dr-discovery' : '')}>
    <Card item={item} />
    {item.proof && <p className="dr-owner">讨论时可出示上方佐证 · 下方心声仅自己可见</p>}
    {item.key && item.round === game.round && game.phase === 'explore' &&
      <p className="dr-owner">本幕关键证物</p>}
    <div className="dr-reflect">
      <Emblem spec={table.spec} skill={game.me.role!.skill} />
      <p><b>{game.me.role!.name} · 心声</b>{item.story}</p>
    </div>
    {user && <div className="dr-owner"><LockKeyhole />仅{user.name}可使用
      {game.me.role?.skill !== user.id && ' · 在同场景内递交'}</div>}
    {arrange && <Arrangement leaveOpen={leaveOpen} setOpen={setOpen} />}
    {fresh && drama.receipt?.irreversible && <p className="dr-owner">{drama.receipt.irreversible}</p>}
    {item.unique && <p className="dr-owner">唯一物件 · 递交后自己不留副本</p>}
    {!item.record && !item.unique && <p className="dr-owner">现场痕迹 · 可复查，分享后双方保留</p>}
    {!fresh && active && !item.record && game.phase === 'explore' && <Give table={table} item={item} close={close} />}
    <div className="gt-actions">
      {active && game.phase === 'discuss' && <button className="gt-btn gt-primary" disabled={busy}
        onClick={async () => { if (await send({ action:'exhibit',clue:visible ? null : item.id })) close(); }}>
        {visible ? <EyeOff /> : <Eye />}{visible ? '收起出示' : presenting ? '替换出示' : '向全桌出示'}
      </button>}
      <button className={'gt-btn' + (fresh ? ' gt-primary' : '')} disabled={!!arrange && busy} onClick={store}>
        {fresh ? '收进背包' : '返回'}
      </button>
    </div>
  </DialogBox>);
}

export function Bag({ table }: Props) {
  const { game } = table;
  const [picked, pick] = useState<string>();
  const start = useRef<{x:number; y:number; id:number}>();
  const moved = useRef(false);
  const [drag, setDrag] = useState<{x:number; y:number; item:Possession; target?:number}>();
  const onMap = game.phase === 'explore' && !game.me.drama?.detail &&
    !!game.seats.find(s => s.no === game.me.no)?.alive;
  const over = (x:number,y:number) => Number(document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop) || undefined;
  function finish() {
    start.current = undefined;
    setDrag(undefined);
  }
  useEffect(() => {
    window.addEventListener('blur',finish);
    return () => window.removeEventListener('blur',finish);
  },[]);
  const drama = game.me.drama!;
  const list = drama.evidence || [];
  const item = list.find(e => e.id === picked);
  const displayed = drama.shown?.find(s => s.no === game.me.no);
  const kind = (e:Possession) => e.proof ? '任务佐证' : e.record ? '个人记录' : e.unique ? '唯一原件，递交后转手' : '现场痕迹，分享后双方保留';
  if (game.me.ghost) return null;
  return <div className="dr-bag">
    <h4><Package />我的背包 · {list.length}</h4>
    <small>{game.phase === 'discuss' ? '选一件出示，或保留在包里。' :
      onMap ? '拖给同场景的人 · 原件转手，痕迹共享' : '仅你可见'}</small>
    <div className="dr-slots">
      {[...list].reverse().map(e => <button key={e.id} data-slot={e.id} title={e.title + ' · ' + kind(e)}
        data-shown={displayed?.id === e.id} data-kind={e.record ? 'note' : e.item ? 'tool' : 'clue'}
        data-transfer={onMap && !e.record}
        onPointerDown={event => {
          moved.current = false;
          if (!event.isPrimary || !onMap || e.record || event.button !== 0 || table.busy) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = {x:event.clientX, y:event.clientY, id:event.pointerId};
        }}
        onPointerMove={event => {
          const from = start.current;
          if (!from || from.id !== event.pointerId) return;
          const x = event.clientX, y = event.clientY;
          if (!moved.current && Math.hypot(x-from.x,y-from.y) < 7) return;
          moved.current = true;
          const pos = gamePoint(event.currentTarget.closest('main.gt')!,x,y);
          setDrag({ x:pos.x, y:pos.y, item:e, target:over(x,y) });
        }}
        onPointerUp={event => {
          if (start.current?.id !== event.pointerId) return;
          if (moved.current) {
            const target = over(event.clientX,event.clientY);
            if (target) void table.send({ action:'offer', clue:e.id, target });
          }
          finish();
        }}
        onPointerCancel={finish} onLostPointerCapture={finish}
        onClick={event => { if (event.detail === 0 || !moved.current) pick(e.id); }}>
        <Sigil id={e.id} /><span>{e.title}</span>
        {!e.record && <b className="dr-kind" data-unique={e.unique} aria-hidden>{e.unique ? '原件' : '痕迹'}</b>}
        {e.forRole && <LockKeyhole aria-label="角色专用" />}
        {displayed?.id === e.id && <Eye aria-label="正在出示" />}
      </button>)}
    </div>
    {drag && portal(<div className="dr-drag" style={{ left:drag.x,top:drag.y }}>
      <Sigil id={drag.item.id}/><span>{drag.target ? (drag.item.unique ? '递交给' : '分享给') + who(table,drag.target) : '拖到人物或头像上'}</span>
    </div>)}
    {drag && <div className="dr-portraits">
      {drama.players?.map(p => {
        const seat = game.seats.find(s => s.no === p.no)!;
        if (!seat.alive || !seat.online || seat.bot || p.no === game.me.no ||
          p.map !== drama.players?.find(q => q.no === game.me.no)?.map) return null;
        return <div key={p.no} data-drop={p.no}><Emblem spec={table.spec} skill={p.character}/>{who(table,p.no)}</div>;
      })}
    </div>}
    {item && <ItemDialog table={table} item={item} close={() => pick(undefined)} />}
  </div>;
}

export function Deliveries({ table }: Props) {
  const { game, busy, send } = table;
  const { evidence, receipt, offer, detail } = game.me.drama!;
  const [read, dismiss] = useState<number>();
  const item = receipt && read !== receipt.serial && evidence?.find(e => e.id === receipt.id);
  // Finish reading the discovery before accepting a second receipt.
  if (item && receipt) return <ItemDialog key={receipt.serial} table={table} item={item} fresh
    close={() => dismiss(receipt.serial)} />;
  if (detail?.review) return <ReviewDialog key={detail.review} table={table} serial={detail.review} />;
  if (offer) {
    const receiving = game.me.no === offer.to;
    const refuse = () => { if (!busy) void send({ action:'exchange', token:offer.token, decision:receiving ? 'decline' : 'cancel' }); };
    const name = who(table,receiving ? offer.from : offer.to);
    return portal(<DialogBox title={receiving ? offer.shared ? '有人向你分享线索' : '有人向你递来一件物品' : '等待对方接过'} close={refuse} variant="dr-transfer">
      <h3><Hand />{offer.title}</h3>
      <p>{offer.shared ? '分享完成后，双方各保留一份。' : '接过后，唯一物件将转移到接收者的背包。'}</p>
      <p>{receiving ? '来自' : '交给'}{name}　<Timer until={offer.until} /></p>
      <div className="gt-actions">
        <button className="gt-btn" disabled={busy} onClick={refuse}>{receiving ? '婉拒' : '取消递交'}</button>
        {receiving && <button className="gt-btn gt-primary" disabled={busy}
          onClick={() => send({ action:'exchange', token:offer.token, decision:'accept' })}>接过</button>}
      </div>
    </DialogBox>);
  }
  return null;
}

export function Bubble({ table, no }: Props & { no: number }) {
  const [opened, show] = useState(false);
  const item = table.game.me.drama?.shown?.find(s => s.no === no);
  if (!item) return null;
  const title = who(table,no) + ' 出示的线索';
  return <>
    <button className="dr-bubble" data-display={no} title={title + ' · ' + item.title} onClick={() => show(true)}>
      <MessageCircle /><span>{item.title}</span>
    </button>
    {opened && portal(<DialogBox title={title} close={() => show(false)} variant="dr-item">
      <Card item={item} />
    </DialogBox>)}
  </>;
}
