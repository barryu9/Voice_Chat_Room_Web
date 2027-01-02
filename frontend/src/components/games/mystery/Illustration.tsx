import { useEffect, useState } from 'react';
import type { PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCheck, Eye, Fingerprint, Hand, Image as ImageIcon, KeyRound, Lightbulb,
  LockKeyhole, Mic, MicOff, MousePointer2, ScanEye, Search, WandSparkles } from 'lucide-react';
import { gamePoint } from '../../../utils/gameViewport';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useGameStore } from '../../../stores/gameStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { requestMicrophone } from '../../../services/microphoneService';
import type { TableController } from '../types';
import { showToast } from '../../common/Toast';
import { DialogBox, Emblem, Timer, Tool } from '../shared/Primitives';
import { Evidence, ScriptPages } from './Journal';
import { powerSpots, roleSpots, sceneSite } from './inspection';
import type { Spot } from './inspection';
import { useInspectionView } from './useInspectionView';
import { eyes, Painting, plate, position, sceneArt } from './Perspective';
import { Lanterns, Sigil } from './Items';
import { clueSound, gesture, investigationSound } from './effects';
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
  fromPanorama?: boolean;
  title: string;
  close: () => void;
}

export function panoramaHint(table:TableController,room:string) {
  const counts = table.game.me.drama?.counts?.[room];
  const progress = counts ? '本幕已确认 ' + counts.done + '/' + counts.total + '。' : '';
  if (table.game.me.ghost) return '本幕调查结束后，复盘可看所有场景。';
  return progress + (table.game.phase === 'explore'
    ? '亲自查完这里的公共调查点即可看全景。收到的线索和空位也要点一下确认。'
    : '还没查完这里的公共调查点，复盘时可看所有全景。');
}

export function MicSwitch({ table }: { table: TableController }) {
  const muted = useMediaStore(s => s.isMicMuted);
  const restricted = useMediaStore(s => s.amIServerMuted);
  const ptt = useMediaStore(s => s.pushToTalk);
  if (!table.voice.connected) return null;
  const blocked = restricted || !table.game.audio.grant;
  const area = table.game.phase === 'discuss' ? '讨论' : '同场景';
  const hint = blocked ? '当前无法发言' : ptt ? '按住说话模式' : area + (muted ? '开麦' : '静音');
  return <Tool title={hint} active={!muted} disabled={blocked || ptt}
    onClick={() => void requestMicrophone(!muted)}>{muted ? <MicOff /> : <Mic />}</Tool>;
}

// The body has a separate close-up painting. Anchor its entrance to the doorway
// or seats in the room, not to the hand or clothing in the close-up.
const bodyAnchors: Record<string,[number,number]> = { mengBody:[74,31], songBody:[54,53] };

function PanoramaSpots({ table, room, inspect, select }: {
  table:TableController; room:string; inspect:boolean; select:(at:string)=>void;
}) {
  const { game } = table;
  const map = game.schema?.script?.maps.find(m => m.id === room);
  const drama = game.me.drama!;
  const motion = useGameStore(s => s.motion);
  const self = motion?.map === room && motion.figures.find(f => f.no === game.me.no);
  return <>{map?.places.map((p,i) => {
    const site = sceneSite(p.id,game.round);
    const changed = drama.scenery?.some(e => !e.secondary && e.at === p.id && e.round === game.round);
    const lock = inspect && drama.activities?.find(a => a.at === p.id && a.current);
    const ability = inspect && drama.profile?.powers.find(a => a.at === p.id && (game.options.hideChecked || !a.done));
    const task = inspect && drama.profile?.tasks.find(t => t.at === p.id && (game.options.hideChecked || !t.done));
    // With no public object in this act, use the actor's actual area of interest.
    const personal = (ability || task) && !drama.confirmed?.includes(p.id) &&
      (roleSpots[game.me.role!.skill + ':' + p.id] ?? (ability ? powerSpots[p.id] : undefined) ?? site.secondary);
    const [x,y] = bodyAnchors[p.id] ?? (personal || (changed ? site.end : site.start));
    const label = p.name + (lock ? ' · ' + lock.no + ' 号正在调查' : ability ? ' · ' + ability.name : task ? ' · 个人任务' : '');
    return <button key={p.id} type="button" className="dr-scene-pin" data-panorama-site={p.id}
      style={{left:x+'%',top:y+'%'}} data-busy={!!lock} data-personal={!!(ability || task)}
      data-above={y>65} data-side={x<18 ? 'left' : x>82 ? 'right' : undefined}
      title={label} aria-label={(inspect ? '全景调查' : '全景查看') + label}
      disabled={inspect && (table.busy || !self)}
      onClick={() => {
        if (!inspect) return select(p.id);
        if (lock) return showToast(label + '，请稍等');
        if (self) void table.send({action:'inspect',at:p.id,step:self.step});
      }}>
      {lock ? <LockKeyhole /> : i+1}
      {!lock && (ability ? <WandSparkles /> : task ? <KeyRound /> : null)}
      <span>{label}</span>
    </button>;
  })}</>;
}

function navigationHint(mobile:boolean) {
  return mobile ? '单指拖动 · 双指缩放' : '滚轮缩放 · 按住左键拖动';
}

export function SceneView({ table, room, title, close, focus, fromPanorama }: Props) {
  const { game } = table;
  const ghost = game.me.ghost;
  const panorama = !focus;
  const art = sceneArt(table,room,focus);
  const [study, select] = useState<string>();
  const subject = study && game.schema?.script?.maps.find(m=>m.id===room)?.places.find(p=>p.id===study);
  const discussion = game.phase === 'discuss';
  const inspect = panorama && game.phase === 'explore' && !ghost && !!game.me.drama?.panoramas?.includes(room) &&
    game.seats.some(s => s.no === game.me.no && s.alive);
  const shot = focus && sceneSite(focus,game.round);
  const changed = game.me.drama?.scenery?.some(e => !e.secondary && e.at === focus && e.round === game.round);
  const modal = useModalDialog(close);
  const view = useInspectionView(1.2,shot ? [changed ? shot.end : shot.start] : [],focus ?? 'panorama',true);
  const back = fromPanorama ? '全景' : '地图';
  return createPortal(<div ref={modal} className="dr-closeup dr-spectate" data-panorama={panorama} tabIndex={-1} role="dialog"
    aria-label={title + (panorama ? '插画全景' : '旁观插画')} aria-modal="true" style={{ backgroundImage:'url("' + plate(art) + '")' }}>
    <header>
      <button className="dr-back" title={'返回' + back + ' (Esc)'} aria-label={'返回' + back} onClick={close}><ArrowLeft />{back}</button>
      <h2>{title} · {panorama ? '插画全景' : '旁观'}</h2>
      <div className="dr-close-tools">
        {!ghost && <MicSwitch table={table} />}
        {view.controls}
        {!game.me.drama?.gathering && <Timer until={game.until} />}
      </div>
    </header>
    <div className="dr-viewport"><div className="dr-frame" ref={view.surface} {...view.handlers}>
      <div className="dr-camera" data-adjusted={view.adjusted} style={view.style}>
        <Painting art={art} room={room} table={table} />
        {panorama && <PanoramaSpots table={table} room={room} inspect={inspect} select={select} />}
      </div>
      {inspect && <ActivityFeed table={table} />}
    </div></div>
    <footer>{inspect ? <><MousePointer2 />点标记调查</> : <><Eye />{ghost ? '幽灵视角' : '只读观景'}{panorama && ' · 点标记查看'}</>}
      {' · ' + navigationHint(table.mobile)}
      {discussion && ' · 集中讨论'}
    </footer>
    {subject && <SceneView table={table} room={room} title={title+' · '+subject.name} focus={subject.id} fromPanorama close={() => select(undefined)} />}
  </div>, document.querySelector('main.gt') ?? document.body);
}

export function Illustration({ table, room, title, close: leave }: Omit<Props,'close'> & {
  close: (panorama?: boolean) => void;
}) {
  const close = () => leave();
  const modal = useModalDialog(close);
  const { game } = table;
  const drama = game.me.drama!;
  const role = game.me.role!;
  const eye = eyes[role.skill];
  const { at, step, open, needs, lock, exposed, quiet, revisit } = drama.detail!;
  const site = sceneSite(at, game.round);
  const art = sceneArt(table,room,at);
  const fromPanorama = !!drama.detail?.panorama;
  const back = fromPanorama ? '全景' : '地图';
  const [hints, toggle] = useState(fromPanorama);
  const [lens, magnify] = useState(false);
  const [journal, read] = useState(false);
  const [equipped, equip] = useState<string>();
  const [aside, show] = useState<Message>();
  const [mode, view] = useState<Action>();
  const [folded, fold] = useState(false);
  const [feedback, flash] = useState<{ spot:Spot; serial:number; text:string }>();
  function respond(spot:Spot,text:string,kind?:Action) {
    clueSound(kind ? investigationSound(at,game.round,kind,role.skill) : 'inspect');
    flash(last => ({ spot, text, serial:(last?.serial ?? 0)+1 }));
  }
  const [hovered, hover] = useState<string>();
  const pending = !!drama.detail?.action;
  const confirm = drama.detail?.action === 'confirmSite';
  const revisitLabel = drama.detail?.spent ? '确认空位' : drama.confirmed?.includes(at) ? '重新调查' : '确认现场';
  const found = drama.evidence?.find(c => !c.record && c.at === at && c.round === game.round);
  const power = drama.profile?.powers.find(p => p.at === at);
  const task = drama.profile?.tasks.find(t => t.at === at);
  const privateAction = power ? 'power' : 'personal';
  const personal = power || task;
  const extra = roleSpots[role.skill + ':' + at] ?? (power ? powerSpots[at] : undefined) ?? site.secondary ?? site.end;
  const tools = drama.evidence?.filter(c => c.item && drama.detail?.tools?.includes(c.id)) ?? [];
  const selected = tools.find(t => t.id === equipped);
  useEffect(() => { if (!selected) equip(undefined); }, [selected]);
  const privateOnly = !!personal && !pending && !found && !drama.detail?.spent;
  const start: Spot = privateOnly && (site.secondary || roleSpots[role.skill + ':' + at])
    ? extra
    : site.start;
  const primary = !open ? start : site.end;
  const awaiting = open && !needs && pending;
  const hasPrivate = !!personal && !personal.reward;
  const stop = open && !pending && !hasPrivate;
  const reviewSpot = privateOnly ? extra : site.end;
  const active = stop ? reviewSpot : open && !awaiting && hasPrivate ? extra : primary;
  const panoramic = drama.panoramas?.includes(room);
  const shot = useInspectionView(eye.zoom,open && awaiting && hasPrivate ? [primary,extra] : [active],
    at + '-' + (open ? stop ? 'review' : 'inspect' : 'start'), panoramic);
  const { surface, style:frame } = shot;
  const taskName = power?.name || task?.label || '';
  const insight = !pending && !found && personal ? (power?.text ?? task?.hint ?? taskName) : site.follow;
  const voice = game.schema?.script?.cast.find(c => c.id === role.skill)?.name || role.name;
  const text = quiet ? '我沿着边角又仔细看了一遍。这一趟没发现什么新东西。' :
    privateOnly && start === extra ? insight :
    exposed && pending ? '像是有人翻到这里便停下了。顺着痕迹直接读一读。' : !open ? site.thought : drama.detail?.spent && !hasPrivate ? '这里被人翻过，只剩下一点旧痕。' : needs || insight;
  const readingPrivate = personal?.reward && (mode === privateAction || (!pending && !found));
  const again = revisit || personal?.reward || found?.story || text;
  const message = aside ?? (confirm && !open ? { title:voice + ' · 重新查看', text:site.thought }
    : confirm && (needs || lock) ? { title:voice + ' · 机关已复位', text:needs ?? site.follow }
    : open && (!mode || (mode === 'take' && !pending)) && revisit ? { title:voice + ' · 重访' + title.split(' · ').pop(), text:revisit }
    : readingPrivate ? { title: '仅自己可见 · ' + taskName, text: personal.reward! }
    : found ? { title:found.title + '　·　已入背包', text:found.text }
    : { title: voice + '　·　' + eye.name, text });
  const painting = <Painting art={art} room={room} table={table} />;
  function aim(x: number, y: number) {
    const el = surface.current;
    if (!el) return;
    const point = gamePoint(el,x,y);
    el.style.setProperty('--mx', point.x * 100 / point.width + '%');
    el.style.setProperty('--my', point.y * 100 / point.height + '%');
  }
  function follow(e: PointerEvent<HTMLDivElement>) {
    shot.handlers.onPointerMove(e);
    if (e.pointerType !== 'touch' || lens) aim(e.clientX,e.clientY);
  }
  function action(kind: Action, dropped?: string) {
    if (table.busy) return;
    show(undefined);
    hover(undefined);
    const tool = dropped ? tools.find(t => t.id === dropped) : selected;
    if (kind === 'take' && tools.length && !tool) {
      respond(site.end,'试试手边的物件');
      show({ title: '需要工具', text: '先选中' + tools.map(t => '「' + t.title + '」').join('或') + '，也可以直接拖到物件上。' });
      return;
    }
    const spot = kind === 'uncover' ? start : kind === 'take' ? site.end : extra;
    respond(spot,kind === 'power' || kind === 'personal' ? taskName :
      kind === 'take' && !lock && confirm ? '现场已确认' : kind === 'take' && exposed ? '查阅现场' : spot[4],kind);
    view(kind);
    if (kind === 'take') {
      fold(false);
      if (drama.challenge) { gesture('tryLock'); return; }
    }
    void table.send({ action:kind === 'take' && confirm ? 'confirmSite' : kind, step, at, ...(kind === 'take' && tool && { tool:tool.id }) });
  }
  function target(kind: Action, spot: Spot) {
    const personalTarget = kind === 'power' || kind === 'personal';
    const verify = confirm && kind === 'take';
    const label = verify && !lock ? revisitLabel : exposed && kind === 'take' ? '直接查阅' : personalTarget ? taskName + ' · ' + extra[4] : spot[4];
    const Icon = kind === 'power' ? WandSparkles : kind === 'personal' ? KeyRound :
      kind === 'uncover' ? Hand : lock ? LockKeyhole : verify ? Eye : Fingerprint;
    return <button key={kind} className={'dr-hit' + (verify && !lock ? ' dr-verify' : '')} data-detail-action={verify ? 'confirmSite' : kind} data-private={personalTarget}
      aria-label={label} title={label} disabled={table.busy} style={position(spot)}
      onMouseEnter={() => hover(label)} onMouseLeave={() => hover(undefined)}
      onFocus={e => {
        hover(label);
        if (lens && e.currentTarget.matches(':focus-visible')) {
          const box = e.currentTarget.getBoundingClientRect();
          aim(box.left + box.width / 2, box.top + box.height / 2);
        }
      }} onBlur={() => hover(undefined)}
      onDragOver={e => { if (tools.length && kind === 'take') e.preventDefault(); }}
      onDrop={e => {
        e.preventDefault();
        const id = e.dataTransfer.getData('text/plain');
        if (kind === 'take' && tools.some(t => t.id === id)) action(kind,id);
      }}
      onClick={() => action(kind)}>
      <i /><span><Icon /></span>
    </button>;
  }
  const challengeOpen = drama.challenge && !folded;
  const note = hovered || (needs && !hasPrivate ? '再想一想' : open && hasPrivate && !awaiting ? taskName :
      awaiting && confirm && !lock ? revisitLabel : hints ? active[4] : open ? '点击细节调查' : '点击画中物件');
  return createPortal(<div ref={modal} className="dr-closeup" data-from-panorama={fromPanorama} tabIndex={-1} role="dialog" aria-modal="true"
    aria-label={title + '近景调查'} data-hints={hints} data-role={role.skill} data-open={open}
    style={{ backgroundImage:'url("' + plate(art) + '")' }}>
    <header>
      <button className="dr-back" title={'返回' + back + ' (Esc)'} aria-label={'返回' + back} onClick={close}>
        <ArrowLeft /><span>{back}</span><kbd>Esc</kbd>
      </button>
      <h2>{title}</h2>
      <div className="dr-close-tools">
        <Extension table={table} />
        {!drama.gathering && <Timer until={game.until} />}
        <MicSwitch table={table} />
        <Tool title={table.mobile ? '随身资料' : '查看我的背包'} onClick={() => { gesture('book'); read(true); }}><Fingerprint /></Tool>
        {panoramic && !fromPanorama && <Tool title="退出调查并查看全景" disabled={table.busy} onClick={() => leave(true)}><ImageIcon /></Tool>}
        {shot.controls}
        {!table.mobile && <Tool title={lens ? '收起放大镜' : '开启放大镜'} active={lens} onClick={() => { gesture(lens ? 'stow' : 'lens'); magnify(!lens); }}><Search /></Tool>}
        <button className="dr-hint-toggle" title={hints ? '收起角色视角提示' : '显示可交互位置和角色视角提示'}
          aria-pressed={hints} onClick={() => { if (!hints) { gesture('adjust'); shot.reset(); } toggle(!hints); show(undefined); }}>
          <Lightbulb />提示
        </button>
      </div>
    </header>
    <div className="dr-viewport">
      <div className="dr-frame" ref={surface} data-lens={lens && !table.mobile} {...shot.handlers}
        onPointerMove={follow} onPointerDown={e => {
          shot.handlers.onPointerDown(e);
          if (lens) aim(e.clientX,e.clientY);
        }}>
        <div className="dr-camera" data-adjusted={shot.adjusted} style={{ ...frame, color:eye.color }}>
          {painting}
          {!stop && (!needs || hasPrivate) && <svg className="dr-trace" viewBox="0 0 100 100" aria-hidden
            style={position(active)}><path d={eye.path} /></svg>}
          {!open && target('uncover', start)}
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
        {game.round === 3 && open && (at === 'loom' || at === 'laundry' || (at === 'wardrobe' && !needs &&
          ['stitches','labels'].every(id => drama.evidence?.some(e => e.id === id)))) &&
          <div className="dr-thread-study">
            {at !== 'laundry' && <span>衣样　<b>×</b> 黄一　<strong>━</strong> 白二　<em>╱</em> 青三</span>}
            {at !== 'loom' && <span>贴腕 → 向外　<strong>━　━</strong>　<b>×</b></span>}
          </div>}
        {game.round === 1 && open && (at === 'gong' || at === 'lamp' || (at === 'palm' && !needs)) &&
          <div className="dr-study"><Lanterns numbered={at === 'gong' || !!drama.evidence?.some(e => e.id === 'bells')} /></div>}
        {!open && hasPrivate && pending &&
          <button className="dr-independent" type="button" disabled={table.busy}
            title={'单独' + extra[4] + '，不翻动旁边的物件'} onClick={() => action(privateAction)}>
            {power ? <WandSparkles /> : <KeyRound />}{extra[4]}
          </button>}
        <ActivityFeed table={table} />
        {feedback && <div key={feedback.serial} role="status" className="dr-feedback">{feedback.text}</div>}
        {!shot.adjusted && !hints && !open && <span className="dr-pan-help">{navigationHint(table.mobile)}</span>}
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
        {tools.map(tool => <button key={tool.id} className="dr-equipment" draggable data-tool={tool.id}
          aria-pressed={equipped === tool.id} aria-label={'选择或拖动' + tool.title}
          title={'选择或拖动' + tool.title} onDragStart={e => e.dataTransfer.setData('text/plain',tool.id)}
          onClick={() => {
            const stow = equipped === tool.id;
            gesture(stow ? 'putAway' : 'tool');
            respond(site.end,stow ? '已收起' : '已选中' + tool.title);
            equip(stow ? undefined : tool.id);
            show(undefined);
          }}>
          <Sigil id={tool.id} />{tools.length === 1 ? tool.title : <span className="dr-tool-caption">{tool.title}</span>}
        </button>)}
        {aside && <button title="回到现场提示" onClick={() => show(undefined)}><ArrowLeft />继续调查</button>}
        {!aside && !!personal?.reward && found && <button title="切换现场证物和个人发现"
          onClick={() => view(readingPrivate ? 'take' : privateAction)}><Eye />{readingPrivate ? '现场证物' : '个人发现'}</button>}
        {!aside && stop && <button title={'完成调查并返回' + back} onClick={close}><CheckCheck />完成调查</button>}
        {!aside && !stop && !tools.length && <span className="dr-focus">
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
