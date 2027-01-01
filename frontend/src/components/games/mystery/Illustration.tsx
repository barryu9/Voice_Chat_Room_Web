import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCheck, Eye, Fingerprint, Hand, KeyRound, Lightbulb,
  LockKeyhole, Mic, MicOff, MousePointer2, ScanEye, Search, WandSparkles } from 'lucide-react';
import { gamePoint } from '../../../utils/gameViewport';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useMediaStore } from '../../../stores/mediaStore';
import { requestMicrophone } from '../../../services/microphoneService';
import type { TableController } from '../types';
import { DialogBox, Emblem, Timer, Tool } from '../shared/Primitives';
import { Evidence, ScriptPages } from './Journal';
import { sceneSite } from './inspection';
import type { Spot } from './inspection';
import { useInspectionView } from './useInspectionView';
import { eyes, Painting, plate, position } from './Perspective';
import { Lanterns, Sigil } from './Items';
import { clueSound, gesture } from './effects';
import { Extension } from './Extension';
import { ActivityFeed } from './Activity';
import { Lock } from './Lock';
import './illustration.css';

type Action = 'uncover' | 'take' | 'personal' | 'power';
type Message = { title: string; text: string };
interface Props {
  table: TableController;
  room: string;
  focus?: string;
  title: string;
  close: () => void;
}

function MicSwitch({ table }: { table: TableController }) {
  const muted = useMediaStore(s => s.isMicMuted);
  const restricted = useMediaStore(s => s.amIServerMuted);
  const ptt = useMediaStore(s => s.pushToTalk);
  if (!table.voice.connected) return null;
  const blocked = restricted || !table.game.audio.grant;
  const hint = blocked ? '当前无法发言' : ptt ? '按住说话模式' : muted ? '同场景开麦' : '同场景静音';
  return <Tool title={hint} active={!muted} disabled={blocked || ptt}
    onClick={() => void requestMicrophone(!muted)}>{muted ? <MicOff /> : <Mic />}</Tool>;
}

export function SpectatorView({ table, room, title, close, focus }: Props) {
  const shot = focus && sceneSite(focus,table.game.round);
  const changed = table.game.me.drama?.scenery?.some(e => e.at === focus && e.round === table.game.round);
  const modal = useModalDialog(close);
  const view = useInspectionView(table.mobile,1.2,shot ? [changed ? shot.end : shot.start] : [],focus ?? 'panorama');
  return createPortal(<div ref={modal} className="dr-closeup dr-spectate" tabIndex={-1} role="dialog"
    aria-label={title + '旁观插画'} aria-modal="true" style={{ backgroundImage:'url("' + plate(room) + '")' }}>
    <header>
      <button className="dr-back" title="返回地图 (Esc)" aria-label="返回地图" onClick={close}><ArrowLeft />地图</button>
      <h2>{title} · 旁观</h2>
      {view.controls}
      <Timer until={table.game.until} />
    </header>
    <div className="dr-viewport"><div className="dr-frame" ref={view.surface} {...(table.mobile ? view.handlers : {})}>
      <div className="dr-camera" data-adjusted={view.adjusted} style={view.style}>
        <Painting room={room} table={table} pending={false} found={false} />
      </div>
    </div></div>
    <footer><Eye />幽灵视角 · {table.mobile && '单指拖动，双指缩放 · '}{table.game.me.drama?.gathering ? '即将集合' : '同场景旁听'}</footer>
  </div>, document.querySelector('main.gt') ?? document.body);
}

export function Illustration({ table, room, title, close }: Props) {
  const modal = useModalDialog(close);
  const { game } = table;
  const drama = game.me.drama!;
  const role = game.me.role!;
  const eye = eyes[role.skill];
  const { at, step, open, needs, lock, exposed, quiet, revisit } = drama.detail!;
  const site = sceneSite(at, game.round);
  const [hints, toggle] = useState(false);
  const [lens, magnify] = useState(false);
  const [journal, read] = useState(false);
  const [equipped, equip] = useState(false);
  const [aside, show] = useState<Message>();
  const [mode, view] = useState<Action>();
  const [folded, fold] = useState(false);
  const [feedback, flash] = useState<{ spot:Spot; serial:number; text:string }>();
  function respond(spot:Spot,text:string) {
    clueSound('inspect');
    flash(last => ({ spot, text, serial:(last?.serial ?? 0)+1 }));
  }
  const [hovered, hover] = useState<string>();
  const drag = useRef<{ x: number; y: number; moved: boolean }>();
  const pending = !!drama.locations?.includes(at);
  const found = drama.evidence?.find(c => !c.record && c.at === at && c.round === game.round);
  const power = drama.profile?.power?.at === at ? drama.profile.power : undefined;
  const task = drama.profile?.tasks.find(t => t.at === at);
  const privateAction = power ? 'power' : 'personal';
  const personal = power || task;
  const extra = site.secondary ?? site.end;
  const tool = open && pending && !exposed && !needs && site.tool ? drama.evidence?.find(c => c.id === site.tool) : undefined;
  const primary = !open ? site.start : site.end;
  const awaiting = open && !needs && pending;
  const hasPrivate = !!personal && !personal.reward;
  const stop = open && !pending && !hasPrivate;
  const privateOnly = !!personal && !pending && !found && !drama.detail?.spent;
  const reviewSpot = privateOnly ? extra : site.end;
  const active = stop ? reviewSpot : open && !awaiting && hasPrivate ? extra : primary;
  const shot = useInspectionView(table.mobile,eye.zoom,open && awaiting && hasPrivate ? [primary,extra] : [active],
    at + '-' + (open ? stop ? 'review' : 'inspect' : 'start'));
  const { surface, style:frame } = shot;
  const taskName = power?.name || task?.label || '';
  const insight = !pending && !found && personal ? (power?.text ?? taskName) : site.follow;
  const voice = game.schema?.script?.cast.find(c => c.id === role.skill)?.name || role.name;
  const text = quiet ? site.thought + ' 眼下看不出别的端倪。' :
    exposed && pending ? '像是有人翻到这里便停下了。顺着痕迹直接读一读。' : !open ? site.thought : drama.detail?.spent && !hasPrivate ? '这里被人翻过，只剩下一点旧痕。' : needs || insight;
  const readingPrivate = personal?.reward && (mode === privateAction || (!pending && !found));
  const again = revisit || personal?.reward || found?.story || text;
  const message = aside ?? (open && !mode && revisit ? { title:voice + ' · 重访' + title.split(' · ').pop(), text:revisit }
    : readingPrivate ? { title: '仅自己可见 · ' + taskName, text: personal.reward! }
    : found ? { title:found.title + '　·　已入背包', text:found.text }
    : { title: voice + '　·　' + eye.name, text });
  const painting = <Painting room={room} table={table} pending={pending} found={!!found} />;
  function aim(x: number, y: number) {
    const el = surface.current;
    if (!el) return;
    const point = gamePoint(el,x,y);
    el.style.setProperty('--mx', point.x * 100 / point.width + '%');
    el.style.setProperty('--my', point.y * 100 / point.height + '%');
  }
  function follow(e: PointerEvent) {
    if (e.pointerType === 'touch' && !lens) return;
    if (drag.current && e.buttons && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 8) {
      drag.current.moved = true;
    }
    aim(e.clientX,e.clientY);
  }
  function action(kind: Action, dropped = false) {
    if (table.busy) return;
    show(undefined);
    hover(undefined);
    if (kind === 'take' && tool && !equipped && !dropped) {
      respond(site.end,'试试手边的物件');
      show({ title: '需要工具', text: '先选中「' + tool.title + '」，也可以把它直接拖到物件上。' });
      return;
    }
    const spot = kind === 'uncover' ? site.start : kind === 'take' ? site.end : extra;
    respond(spot,spot[4]);
    view(kind);
    if (kind === 'take') {
      fold(false);
      if (drama.challenge) { gesture('tryLock'); return; }
    }
    void table.send({ action:kind, step, at });
  }
  function target(kind: Action, spot: Spot) {
    const personalTarget = kind === 'power' || kind === 'personal';
    const label = exposed && kind === 'take' ? '直接查阅' : personalTarget ? (power ? '施展' : '个人任务 · ') + taskName + ' · ' + spot[4] : spot[4];
    const Icon = kind === 'power' ? WandSparkles : kind === 'personal' ? KeyRound :
      kind === 'uncover' ? Hand : lock ? LockKeyhole : Fingerprint;
    return <button key={kind} className="dr-hit" data-detail-action={kind} data-private={personalTarget}
      aria-label={label} title={label} disabled={table.busy} style={position(spot)}
      onMouseEnter={() => hover(label)} onMouseLeave={() => hover(undefined)}
      onFocus={e => {
        hover(label);
        if (lens && e.currentTarget.matches(':focus-visible')) {
          const box = e.currentTarget.getBoundingClientRect();
          aim(box.left + box.width / 2, box.top + box.height / 2);
        }
      }} onBlur={() => hover(undefined)}
      onDragOver={e => { if (tool && kind === 'take') e.preventDefault(); }}
      onDrop={e => {
        e.preventDefault();
        if (kind === 'take' && tool && e.dataTransfer.getData('text/plain') === tool.id) action(kind, true);
      }}
      onClick={() => action(kind)}>
      <i /><span><Icon /></span>
    </button>;
  }
  const challengeOpen = drama.challenge && !folded;
  const note = hovered || (needs && !hasPrivate ? '再想一想' : open && hasPrivate && !awaiting ? taskName :
      hints ? active[4] : open ? '点击细节调查' : '点击画中物件');
  return createPortal(<div ref={modal} className="dr-closeup" tabIndex={-1} role="dialog" aria-modal="true"
    aria-label={title + '近景调查'} data-hints={hints} data-role={role.skill} data-open={open}
    style={{ backgroundImage:'url("' + plate(room) + '")' }}>
    <header>
      <button className="dr-back" title="返回地图 (Esc)" aria-label="返回地图" onClick={close}>
        <ArrowLeft /><span>地图</span><kbd>Esc</kbd>
      </button>
      <h2>{title}</h2>
      <div className="dr-close-tools">
        <Extension table={table} />
        {drama.gathering && <strong>即将集合</strong>}<Timer until={game.until} />
        <MicSwitch table={table} />
        <Tool title={table.mobile ? '随身资料' : '查看我的背包'} onClick={() => { gesture('book'); read(true); }}><Fingerprint /></Tool>
        {table.mobile ? shot.controls : <Tool title={lens ? '收起放大镜' : '开启放大镜'} active={lens} onClick={() => { gesture(lens ? 'stow' : 'lens'); magnify(!lens); }}><Search /></Tool>}
        <button className="dr-hint-toggle" title={hints ? '收起角色视角提示' : '显示可交互位置和角色视角提示'}
          aria-pressed={hints} onClick={() => { if (!hints) { gesture('adjust'); shot.reset(); } toggle(!hints); show(undefined); }}>
          <Lightbulb />提示
        </button>
      </div>
    </header>
    <div className="dr-viewport">
      <div className="dr-frame" ref={surface} data-lens={lens && !table.mobile} {...(table.mobile ? shot.handlers : {
        onPointerMove:follow,
        onPointerDown(e) {
          drag.current = { x:e.clientX, y:e.clientY, moved:false };
          follow(e);
        },
        onClickCapture(e) {
          if (lens && drag.current?.moved && e.detail) e.stopPropagation();
        },
      })}>
        <div className="dr-camera" data-adjusted={shot.adjusted} style={{ ...frame, color:eye.color }}>
          {painting}
          {!stop && (!needs || hasPrivate) && <svg className="dr-trace" viewBox="0 0 100 100" aria-hidden
            style={position(active)}><path d={eye.path} /></svg>}
          {!open && target('uncover', site.start)}
          {awaiting && target('take', site.end)}
          {open && hasPrivate && target(privateAction, extra)}
          {stop && <button className="dr-hit dr-recheck" aria-label="再次检视" title="再次检视" style={position(reviewSpot)}
            onClick={() => {
              const reminder = found ? '复查 · ' + found.title : personal?.reward ? '回想 · ' + taskName : '再看一眼';
              respond(reviewSpot,reminder); gesture('reread');
              show({ title:reminder, text:again });
            }}><span><Eye /></span></button>}
          {feedback && <div key={feedback.serial} className="dr-ripple" style={position(feedback.spot)} />}
        </div>
        <div className="dr-glass" aria-hidden />
        {game.round === 1 && open && (at === 'gong' || at === 'lamp' || (at === 'palm' && !needs)) &&
          <div className="dr-study"><Lanterns numbered={at === 'gong' || !!drama.evidence?.some(e => e.id === 'bells')} /></div>}
        <ActivityFeed table={table} />
        {feedback && <div key={feedback.serial} role="status" className="dr-feedback">{feedback.text}</div>}
        {table.mobile && !shot.adjusted && !hints && !open && <span className="dr-pan-help">单指拖动 · 双指缩放</span>}
        {!table.mobile && lens && <div className="dr-loupe" aria-hidden>
          <div style={frame}>{painting}</div>
        </div>}
      </div>
    </div>
    <footer>
      <div className="dr-voice">
        <button className="dr-eye" title={'角色视角 · ' + voice + '的' + eye.name}
          aria-label={'查看' + voice + '的观察特点'} onClick={() => show({ title:voice + ' · ' + eye.name, text:eye.note })}>
          <Emblem spec={table.spec} skill={role.skill} />
        </button>
        <div aria-live="polite">
          <h3 style={{ color:eye.color }}>{message.title}</h3>
          <p>{message.text}</p>
        </div>
      </div>
      <div className="dr-detail-options">
        {tool && <button className="dr-equipment" draggable data-tool={tool.id} aria-pressed={equipped}
          title={'选择或拖动' + tool.title} onDragStart={e => e.dataTransfer.setData('text/plain',tool.id)}
          onClick={() => { gesture(equipped ? 'putAway' : 'tool'); respond(site.end,equipped ? '已收起' : '已选中' + tool.title); equip(!equipped); show(undefined); }}>
          <Sigil id={tool.id} />{tool.title}
        </button>}
        {aside && <button title="回到现场提示" onClick={() => show(undefined)}><ArrowLeft />继续调查</button>}
        {!aside && !!personal?.reward && found && <button title="切换现场证物和个人发现"
          onClick={() => view(readingPrivate ? 'take' : privateAction)}><Eye />{readingPrivate ? '现场证物' : '个人发现'}</button>}
        {!aside && stop && <button title="完成调查并返回地图" onClick={close}><CheckCheck />完成调查</button>}
        {!aside && !stop && !tool && <span className="dr-focus">
          {hints ? <ScanEye /> : table.mobile ? <Hand /> : <MousePointer2 />}{note}
        </span>}
      </div>
    </footer>
    {journal && <DialogBox title="随身记录" close={() => read(false)} variant={table.mobile ? 'dr-book' : ''}>
      {table.mobile ? <ScriptPages table={table} initial={3} /> : <Evidence table={table} />}
    </DialogBox>}
    {challengeOpen && <Lock table={table} close={() => fold(true)} />}
  </div>, document.querySelector('main.gt') ?? document.body);
}
