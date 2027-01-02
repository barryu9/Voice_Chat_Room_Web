import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Eye, Ghost, Image as ImageIcon, LockKeyhole, LocateFixed, Maximize2, WandSparkles, X } from 'lucide-react';
import { ArrowDown, ArrowUp, BookOpen, Fingerprint, Flag, Footprints, Headphones, KeyRound, MapPin, Megaphone, Radio, Sparkles, Users } from 'lucide-react';
import type { CaseMap, Figure, Motion, Point } from '../../../types/mystery';
import type { TableController } from '../types';
import { gamePoint } from '../../../utils/gameViewport';
import { useGameStore } from '../../../stores/gameStore';
import { useRoomStore } from '../../../stores/roomStore';
import { Emblem, Timer } from '../shared/Primitives';
import { Illustration, SceneView, panoramaHint } from './Illustration';
import { showToast } from '../../common/Toast';
import { Extension } from './Extension';
import { MenuButton } from './PlayMenu';
import { ActivityFeed } from './Activity';
import { Deliveries } from './Bag';
import { Evidence, Curtain } from './Journal';
import { same, useWalk } from './useWalk';
import { drawFigure } from './sprites';
import { CaseAtlas } from './CaseAtlas';
import { Itinerary, leads, pathTo } from './Itinerary';
import type { Tracking } from './Itinerary';
import { MapFloor, at } from './MapFloor';

type Props = { table: TableController };

// Move the whole board, including hit areas, in the same coordinate system.
// At walls the camera stops so no screen space is spent looking off the map.
function mapView(map:CaseMap, focus?:Point) {
  const cols = map.tiles[0].length, rows = map.tiles.length;
  const ratio = cols/rows;
  const aspectRatio = cols + '/' + rows;
  if (!focus) return { aspectRatio, width:'min(100cqw, '+(100*ratio)+'cqh)' };
  const offset = (value:number, size:number, unit:string) =>
    'clamp(100'+unit+' - 100%, 50'+unit+' - '+((value+.5)*100/size)+'%, 0px)';
  return {
    aspectRatio,
    width:'max(100cqw, '+(100*ratio)+'cqh, '+cols+' * clamp(42px, 14cqh, 64px))',
    transform:'translate3d('+offset(focus.x,cols,'cqw')+', '+offset(focus.y,rows,'cqh')+', 0)',
  };
}

function FigureToken({ table, figure, map, shift, stacked }: Props & {
  figure: Figure; map: CaseMap; shift: number; stacked: boolean;
}) {
  const { game } = table;
  const who = game.me.drama?.players?.find(p => p.no === figure.no)?.character;
  const actor = game.schema?.script?.cast.find(c => c.id === who);
  const seat = game.seats.find(s => s.no === figure.no);
  const speaking = useRoomStore(s => !!seat && s.activeSpeakers.has(seat.userId));
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current && who) drawFigure(canvas.current, who, figure);
  }, [who, figure.face, figure.step]);
  if (figure.ghost) return <span className="dr-spirit" data-self={figure.no === game.me.no}
    style={at(figure, map, shift)} data-no={figure.no} aria-label="观战幽灵"><Ghost /></span>;
  return <span className="dr-person" style={{ ...at(figure, map, shift), zIndex: 4 + figure.y }}
    data-edge={figure.x < 4 ? 'left' : figure.x >= map.tiles[0].length - 4 ? 'right' : ''}
    data-high={figure.y <= 3} data-near-roof={figure.y <= 6}
    data-drop={seat?.alive && seat.online && !seat.bot && figure.no !== game.me.no ? figure.no : undefined}
    data-no={figure.no} data-self={figure.no === game.me.no} data-live={speaking} data-out={!seat?.alive} data-stacked={stacked}>
    <ActivityFeed table={table} no={figure.no} />
    <canvas ref={canvas} width={16} height={24} aria-hidden />
      <span>{speaking && <Radio />}{figure.no}<b> · {actor?.name}</b></span>
  </span>;
}

function WalkMap({ table, map, motion, alive, track, marked }: Props & Tracking & { map: CaseMap; motion: Motion; alive: boolean }) {
  const { game } = table;
  const drama = game.me.drama!;
  const ghost = !!game.me.ghost;
  const [show, toggle] = useState(() => {
    try { return localStorage.getItem('vc_show_ghosts') !== 'off'; } catch { return true; }
  });
  const [dismissed, dismiss] = useState<number>();
  const [watching, watch] = useState<string>();
  const [overview, setOverview] = useState(false);
  const [moved, setMoved] = useState(false);
  const { goal, go:walk, enabled } = useWalk(table, map, alive || ghost, p => {
    if (ghost) {
      const spot = map.places.find(site => same(site,p));
      if (spot) watch(spot.id);
    } else dismiss(undefined);
  });
  const go:typeof walk = (p,inspect) => {
    setOverview(false);
    setMoved(true);
    walk(p,inspect);
  };
  const self = motion.figures.find(p => p.no === game.me.no);
  const focus = table.mobile && !overview && (alive || ghost) ? self : undefined;
  const doors = [map.door, ...(map.exits || [])];
  const roomName = (id: string) => game.schema?.script?.maps.find(m => m.id === id)?.title;
  const route = pathTo(game.schema!.script!.maps,map,marked);
  const lead = leads(drama.profile).find(t => t.at === marked);
  const task = (id: string) => drama.profile?.tasks.some(t => t.at === id && !t.done);
  const points = map.places;
  const hidden = game.options.hideChecked;
  const panoramic = ghost || drama.panoramas?.includes(map.id);
  const hint = panoramaHint(table,map.id);
  const preview = () => panoramic ? watch('panorama') : showToast(hint);
  const near = self && points.find(p => same(p, self));
  const doorway = self && doors.find(p => same(self, p));
  const figures = motion.figures.filter(f => !f.ghost || show || ghost);
  const detail = drama.detail;
  const current = detail?.panorama ? points.find(p => p.id === detail.at) : near;
  const closeUp = alive && !ghost && self && current && detail?.step === self.step &&
    detail.at === current.id && (detail.panorama || dismissed !== self.step);
  return <div className="dr-stage">
    <div className="dr-room-head">
      {table.mobile && <MenuButton table={table} />}
      <h2><MapPin />{map.title}</h2>
      <CaseAtlas table={table} tracking={{ here:map, marked, track }} />
      <button type="button" className="dr-panorama-button" data-unlocked={hidden ? undefined : panoramic}
        title={panoramic || hidden ? '查看插画全景' : hint} aria-label={ghost ? '查看场景插画' : '查看插画全景'}
        onClick={preview}>
        {panoramic || hidden ? <ImageIcon /> : <LockKeyhole />}<b>全景</b>
      </button>
      <span><Headphones />{ghost ? '幽灵 · 仅旁听' : alive ? '同场景互听' : '已出局 · 仅旁听'}</span>
      {!ghost && <button type="button" className="dr-visible" aria-pressed={show} title={show ? '隐藏观战幽灵' : '显示观战幽灵'}
        aria-label={(show ? '隐藏' : '显示') + '观战幽灵，当前 ' + game.watching + ' 人'}
        onClick={() => {
          toggle(!show);
          try { localStorage.setItem('vc_show_ghosts', show ? 'off' : 'on'); } catch { /* memory only */ }
        }}><Ghost />{game.watching}</button>}
      {table.mobile && (alive || ghost) && <button type="button" className="dr-view-mode"
        aria-label={overview ? '跟随角色' : '查看全图'} title={overview ? '跟随角色' : '查看全图'}
        onClick={() => setOverview(!overview)}>
        {overview ? <><LocateFixed />跟随</> : <><Maximize2 />全图</>}
      </button>}
      {table.mobile && alive && drama.call && <button className="dr-call" disabled={table.busy}
        onClick={() => table.send({action:'summon'})}><Megaphone />召集讨论</button>}
      {!closeUp && <Extension table={table} />}
      {!drama.gathering && <Timer until={game.until} />}
    </div>
    <div className="dr-port" data-follow={!!focus}>
      <div className="dr-map" data-map={map.id} style={mapView(map,focus)}>
        <MapFloor map={map} inn={game.kind === 'inn'} className="dr-floor" aria-label={map.title + (table.mobile ?
          '探索地图，轻点地面移动，轻点标记自动前往' : '探索地图，可用 WASD 或方向键移动')}
          onClick={e => {
            const point = gamePoint(e.currentTarget,e.clientX,e.clientY);
            const x = Math.floor(point.x * map.tiles[0].length / point.width);
            const y = Math.floor(point.y * map.tiles.length / point.height);
            const body = map.body;
            const examine = body && x === body.x && y === body.y && points.find(p => p.id === body.at);
            if (examine) go(examine, true);
            else go({ x, y });
          }} />
        {goal && <i className="dr-destination" style={at(goal, map)}><Footprints /></i>}
        {points.map(p => {
          if (ghost) return <button key={p.id} className="dr-hot dr-observe" data-watch={p.id}
            title={'旁观' + p.name} aria-label={'旁观' + p.name} style={at(p,map)}
            disabled={!enabled} onClick={() => go(p,true)}><Eye /><span>{p.name}</span></button>;
          const privateTask = hidden ? drama.profile?.tasks.some(t => t.at === p.id) : task(p.id);
          const common = hidden || drama.locations?.includes(p.id);
          const power = drama.profile?.powers.find(v => v.at === p.id);
          const ability = power && (hidden || !power.done);
          const checked = !hidden && !privateTask && !common && !ability &&
            (!!drama.confirmed?.includes(p.id) || !!drama.profile?.tasks.some(t => t.at === p.id && t.done) || !!power?.done);
          const quiet = !hidden && !checked && !privateTask && !common && !ability;
          const lock = drama.activities?.find(a => a.at === p.id);
          const label = (lock ? lock.no+' 号正在调查 · ' : '') + (checked ? '回看' : map.body?.at === p.id ? '' : '调查') + p.name + (privateTask ? ' · 个人任务' : '') + (ability ? ' · ' + power?.name : '');
          return <button key={p.id} className="dr-hot" data-at={p.id}
            data-busy={!!lock} data-checked={checked} data-quiet={quiet} data-task={privateTask} data-common={common} data-low={p.y >= map.tiles.length - 4}
            data-route={route?.target === p} data-power={!!ability} title={label} aria-label={label} disabled={!enabled} style={at(p, map)}
            onClick={() => go(p, true)}>
            {quiet ? <Eye /> : checked ? <Check /> : ability ? <WandSparkles /> : privateTask ? <KeyRound /> : <Sparkles />}
            <span>{game.kind==='campus' ? p.name.split(' · ').pop() : p.name}</span>
          </button>;
        })}
        {doors.map(door => <button key={door.to} className="dr-hot dr-door" data-route={route?.target === door} style={at(door, map)} disabled={!enabled}
          title={'前往' + roomName(door.to) + '并切换语音'} aria-label={'前往' + roomName(door.to)}
          onClick={() => go(door, true)}>
          {door.x < 4 ? <ArrowLeft /> : door.x > map.tiles[0].length - 5 ? <ArrowRight /> :
            door.y < map.tiles.length / 2 ? <ArrowUp /> : <ArrowDown />}<span>{roomName(door.to)}</span>
        </button>)}
        {figures.map(p => {
          const group = figures.filter(f => same(f, p) && !!f.ghost === !!p.ghost);
          const sharesTile = p.ghost && figures.some(f => !f.ghost && same(f, p));
          const shift = (group.indexOf(p) - (group.length - 1) / 2) * Math.min(.9, 2.8 / group.length) +
            (sharesTile ? .7 : 0);
          const stacked = figures.some(f => !f.ghost && f !== p && f.y === p.y && Math.abs(f.x - p.x) < 2);
          return <FigureToken key={p.no} table={table} map={map} figure={p} shift={shift} stacked={stacked} />;
        })}
      </div>
    </div>
    {panoramic && watching && <SceneView table={table} room={map.id} title={map.title} focus={watching === 'panorama' ? undefined : watching} close={() => watch(undefined)} />}
    {closeUp && <Illustration key={current.id + ':' + self.step} table={table} room={map.id}
      title={map.title + ' · ' + current.name} close={async (panorama = false) => {
        if (!await table.send({action:'leaveSite',at:current.id,step:self.step})) return;
        dismiss(self.step);
        if (panorama) preview();
      }} />}
    <div className="dr-hints">{(alive || ghost) && <>
      {route && lead && <div className="dr-path">
        <button disabled={!enabled} title={lead.hint} onClick={() => go(route.target,true)}>
          <lead.Icon /><b>{lead.label}</b><Footprints />{route.label}
        </button>
        <button title="取消追踪" aria-label="取消追踪" onClick={() => track()}><X /></button>
      </div>}
      {!table.mobile && !route && <span><kbd>W A S D</kbd> 移动</span>}
      <button type="button" disabled={!near && !doorway} onClick={() => go(undefined, true)}>
        {!table.mobile && <kbd>E</kbd>} {doorway ? '前往' + roomName(doorway.to) : near ? (ghost ? '旁观' : '调查') + near.name : ghost ? '穿门' : '互动'}</button>
      {route ? null : table.mobile ? (!moved || overview) && <span>{overview ? '点标记自动前往 · 点跟随返回' :
        '点地面移动 · 点标记' + (ghost ? '旁观' : '调查') + ' · 全图找路'}</span> :
        <span>{near ? '进入插画近景' : '点击标记自动前往'}</span>}
    </>}
      <Curtain table={table} />
    </div>
  </div>;
}

function Roster({ table }: Props) {
  const { game, spec } = table;
  const script = game.schema?.script;
  return <div className="dr-roster">
    {game.me.drama?.players?.map(p => {
      const seat = game.seats.find(s => s.no === p.no);
      const marker = table.marks[p.no];
      const me = game.me.no === p.no;
      const state = !seat?.alive ? '已出局' : !seat.online ? '暂离' : script?.maps.find(m => m.id === p.map)?.title;
      return <button key={p.no} disabled={me || game.me.ghost} title={me ? '自己' : game.me.ghost ? state : '标注 ' + p.no + ' 号'}
        onClick={() => table.mark(p.no)}>
        <Emblem spec={spec} skill={p.character} />
        <span>{p.no} · {script?.cast.find(c => c.id === p.character)?.name} {me && '（我）'}<small>{seat?.nickname} · {state}</small></span>
        {!me && !game.me.ghost && <b><Flag />{marker?.role || marker?.note}</b>}
      </button>;
    })}
  </div>;
}

function Inspector({ table, alive, track, marked }: Props & Tracking & { alive: boolean }) {
  const { game, busy, send, open } = table;
  const drama = game.me.drama!;
  const [tab, select] = useState(table.dialog === 'bag' ? 1 : table.dialog === 'roster' ? 2 : 0);
  const recent = drama.evidence?.[drama.evidence.length - 1];
  return <aside className="dr-paper dr-inspector">
    <div className="dr-stamp">{drama.gathering || '第 ' + game.round + ' 幕 · ' + drama.title}
      {table.mobile && <button title="收起调查面板" aria-label="收起调查面板" onClick={() => open(null)}><X /></button>}
    </div>
    <nav aria-label="调查面板">
      {([['调查', MapPin], [game.me.ghost ? '演出' : '背包', Fingerprint], ['在场', Users]] as const).map(([text, Icon], i) =>
        <button key={text} onClick={() => select(i)} aria-pressed={i === tab}>
          <Icon />{text}{i === 1 && !!recent && <b>{drama.evidence?.length}</b>}
        </button>)}
    </nav>
    <div className="dr-pages" key={tab} tabIndex={0}>
      {tab === 0 && <>
        <h3>{drama.question}</h3>
        {!game.me.ghost && <h4><Sparkles />随身关键证物　{drama.collected}</h4>}
        <p>{game.me.ghost ? '点眼睛看场景插画，接入语音旁听同场景的玩家。' :
          drama.gathering ? drama.gathering + '，缓冲期间仍可搜证和递交。' :
          game.kind !== 'inn' ? '本幕持有两条可用发现，其中至少一条关键证物，即可召集。个人记录不计入。' :
          '原件先到先得。机关解开后，查齐本幕固定痕迹也能召集。'}</p>
        {drama.profile && <Itinerary profile={drama.profile} marked={marked} track={track} inactive={!alive} />}
      </>}
      {tab === 1 && <Evidence table={table} />}
      {tab === 2 && <Roster table={table} />}
    </div>
    {!table.mobile && <div className="gt-actions">
      {!game.me.ghost && <button className="gt-btn" onClick={() => open('identity')}><BookOpen />查阅剧本</button>}
      {alive && drama.call && <button className="gt-btn gt-primary" disabled={busy} title={'向全桌署名发起讨论，'+game.options.clocks.grace+' 秒后集合'}
        onClick={() => send({ action: 'summon' })}><Megaphone />召集讨论</button>}
    </div>}
  </aside>;
}

export function Explore({ table }: Props) {
  const { game } = table;
  const motion = useGameStore(s => s.motion);
  const [target, setTarget] = useState<string>();
  const marked = leads(game.me.drama?.profile).find(t => !t.done && t.at === target)?.at;
  const track = (next?:string) => {
    setTarget(next);
    if (table.mobile && table.dialog) table.open(null);
  };
  const map = game.schema?.script?.maps.find(m => m.id === motion?.map);
  const alive = !!game.seats.find(s => s.no === game.me.no)?.alive;
  const summons = game.me.drama?.gathering;
  return <>{summons && createPortal(
    <div className="dr-summons" aria-live="polite">
      <Megaphone /><b>即将集合</b><span>{summons}</span>
      <span aria-live="off"><Timer until={game.until} /></span>
      <small>倒计时内仍可搜证和递交</small>
    </div>, document.querySelector('main.gt') ?? document.body)}
    {!map || !motion ? <p role="status">正在同步场景…</p> : <div className="dr-explore">
    <WalkMap track={track} marked={marked} key={map.id} table={table} motion={motion} map={map} alive={alive} />
    {(!table.mobile || ['bag','roster','investigation'].includes(table.dialog ?? '')) &&
      <Inspector track={track} marked={marked} key={table.mobile ? table.dialog : 'sidebar'} table={table} alive={alive} />}
    {!game.me.ghost && <Deliveries table={table} />}
  </div>}</>;
}
