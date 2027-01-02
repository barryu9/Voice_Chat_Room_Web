import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, DoorOpen, Image, LockKeyhole, Map, MapPin, X } from 'lucide-react';
import { useModalDialog } from '../../../hooks/useModalDialog';
import type { CaseMap } from '../../../types/mystery';
import type { TableController } from '../types';
import { showToast } from '../../common/Toast';
import { Timer, Tool } from '../shared/Primitives';
import { MicSwitch, SceneView, panoramaHint } from './Illustration';
import { at, MapFloor } from './MapFloor';
import { Itinerary, pathTo } from './Itinerary';
import type { Tracking } from './Itinerary';
import './atlas.css';

type Props = { table:TableController; tracking?:Tracking & { here:CaseMap } };
type Navigate = (room?: CaseMap, place?: string) => void;

// Each book places its rooms on the plan. Links and hotspots come directly
// from the movement grid, without any player or investigation data.
const doors = (room:CaseMap) => [room.door,...(room.exits ?? [])];
const ratio = (map:CaseMap) => map.tiles[0].length + '/' + map.tiles.length;

// The campus exits are offset from the centre of each wall. Use layout
// dimensions so the same coordinates work when the phone UI is rotated.
function campusRoute(from:CaseMap, to:CaseMap, size:number[]) {
  const [width,height]=size;
  function endpoint(map:CaseMap, destination:string) {
    const door=doors(map).find(d=>d.to===destination)!;
    const [x,y]=map.chart;
    return [x+width*((door.x+.5)/map.tiles[0].length-.5),
      y+height*((door.y+.5)/map.tiles.length-.5)];
  }
  const [x,y]=endpoint(from,to.id), [u,v]=endpoint(to,from.id);
  return from.chart[1]===to.chart[1]
    ? `M ${x} ${y} H ${(x+u)/2} V ${v} H ${u}`
    : `M ${x} ${y} V ${(y+v)/2} H ${u} V ${v}`;
}

function Overview({ table, navigate, tracking }: Props & { navigate:Navigate }) {
  const { game } = table;
  const maps = game.schema!.script!.maps;
  const chart=useRef<HTMLDivElement>(null);
  const [scale,setScale]=useState([0,0]);
  const campus=game.kind==='campus';
  useLayoutEffect(()=>{
    const root=chart.current, mini=root?.querySelector<HTMLButtonElement>('.dr-mini');
    if (!campus || !root || !mini) return;
    const measure=()=>{
      if (root.clientWidth && root.clientHeight)
        setScale([100*mini.clientWidth/root.clientWidth,100*mini.clientHeight/root.clientHeight]);
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(mini);
    return ()=>observer.disconnect();
  },[campus]);
  const notes = game.me.drama?.atlas ?? [];
  const pointers = game.me.drama?.pointers ?? [];
  const inn = game.kind === 'inn';
  const profile = game.me.drama?.profile;
  const route = tracking && pathTo(maps,tracking.here,tracking.marked);
  const edge = (from:string,to:string) => !!route?.rooms.some((id,i,all) => id === from && all[i+1] === to);
  const alive = game.seats.some(s => s.no === game.me.no && s.alive);
  return <>
    <div ref={chart} className="dr-chart" data-count={maps.length}>
      <svg className="dr-routes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {maps.flatMap(m => doors(m).filter(d => m.id < d.to).map(d => {
          const target=maps.find(next => next.id === d.to)!;
          if (campus) return <path key={m.id+d.to} fill="none" d={campusRoute(m,target,scale)}
            data-path={edge(m.id,d.to) || edge(d.to,m.id)} vectorEffect="non-scaling-stroke" />;
          const [x1,y1] = m.chart, [x2,y2] = target.chart;
          return <line key={m.id+d.to} data-path={edge(m.id,d.to) || edge(d.to,m.id)} x1={x1} y1={y1} x2={x2} y2={y2} vectorEffect="non-scaling-stroke" />;
        }))}
      </svg>
      {maps.map(m => {
        const [x,y] = m.chart;
        return <button key={m.id} className="dr-mini" data-here={m.id === tracking?.here.id}
          data-target={route?.rooms[route.rooms.length - 1] === m.id} onClick={() => navigate(m)}
          title={'查看' + m.title + '平面图'} aria-label={'查看' + m.title + '平面图'}
          style={{ left:x+'%', top:y+'%', aspectRatio:ratio(m) }}>
          <MapFloor map={m} inn={inn} aria-hidden />
          {m.id === tracking?.here.id && <em>我在这里</em>}
          {pointers.some(pin => m.places.some(p => p.id === pin.at)) && <em>有人指向</em>}
          <b>{m.title}<ArrowUpRight /></b>
        </button>;
      })}
    </div>
    <div className="dr-atlas-index" tabIndex={0} aria-label="已揭晓的地点">
      {tracking && profile && alive && <Itinerary profile={profile} {...tracking} />}
      {!!pointers.length && <section className="dr-point-list" aria-label="同桌所指">
        <h4>同桌所指</h4>
        {pointers.map(pin => {
          const room = maps.find(m => m.places.some(p => p.id === pin.at))!;
          const spot = room.places.find(p => p.id === pin.at)!;
          return <button key={pin.no} onClick={() => navigate(room,pin.at)}>
            <MapPin />{pin.no} 号 · {room.title} · {spot.name}
          </button>;
        })}
      </section>}
      {game.phase === 'discuss' && !pointers.length && alive && <p className="dr-map-tip">选择房间，再选地点，可以指给全桌看。</p>}
      <h3><MapPin />剧情地点</h3>
      {Array.from({ length:game.round },(_,i) => game.round-i).map(round =>
        <section key={round}>
          <h4>第 {round} 幕</h4>
          {notes.filter(n => n.round === round).map(n => {
            const room = maps.find(m => m.places.some(p => p.id === n.at));
            return <div className="dr-entry" key={n.name}>
              {room ? <button onClick={() => navigate(room,n.at)}
                title={'在' + room.title + '上定位'}>{n.name}<ArrowUpRight /></button>
                : <b>{n.name}</b>}
              <p>{n.text}</p>
            </div>;
          })}
        </section>
      )}
    </div>
  </>;
}

function RoomPlan({ table, room, initial, navigate, preview, tracking }: Props & {
  room:CaseMap; initial?:string; navigate:Navigate; preview:()=>void;
}) {
  const { game } = table;
  const [selected, select] = useState(initial);
  const remote = tracking && tracking.here.id !== room.id;
  const ready = !remote && (game.me.drama?.panoramas?.includes(room.id) || !!(tracking && game.me.ghost));
  const labelBelow = (p:CaseMap['places'][number]) => p.y < 4 || (room.body &&
    Math.abs(p.x-room.body.x) <= 2 && p.y > room.body.y && p.y-room.body.y <= 3);
  const hint = panoramaHint(table,room.id);
  const locked = !ready && !game.options.hideChecked;
  const pointers = game.me.drama?.pointers ?? [];
  const mine = pointers.find(p => p.no === game.me.no);
  const canPoint = game.phase === 'discuss' && game.seats.some(s => s.no === game.me.no && s.alive);
  const routes = doors(room).map(d => game.schema!.script!.maps.find(m => m.id === d.to)!);
  return <>
    <div className="dr-chart">
      <div className="dr-blueprint" style={{aspectRatio:ratio(room)}}>
        <MapFloor map={room} inn={game.kind === 'inn'} aria-label={room.title + '平面图'} />
        {room.places.map((p,i) => <button key={p.id} style={at(p,room)}
          className="dr-pin" data-pointed={pointers.some(pin => pin.at === p.id)} title={p.name} aria-label={'标记' + p.name}
          aria-pressed={selected === p.id} onClick={() => select(p.id)}>
          {i+1}{selected === p.id && <b data-bottom={labelBelow(p)}>{p.name}</b>}
        </button>)}
      </div>
    </div>
    <div className="dr-atlas-index" tabIndex={0} aria-label={room.title + '地点索引'}>
      <div className="dr-plan-title">
        <h3>{room.title}</h3>
        {!remote && <button className="dr-panorama-button" data-unlocked={game.options.hideChecked ? undefined : ready}
          title={locked ? hint : '查看插画全景'} aria-label="查看插画全景"
          onClick={() => ready ? preview() : showToast(hint)}>
          {locked ? <LockKeyhole /> : <Image />}插画全景
        </button>}
      </div>
      {room.body && <p className="dr-body-note">{room.body.name}的遗体 · {room.body.location}</p>}
      <nav className="dr-site-list" aria-label="场景位置">
        {room.places.map((p,i) => <button key={p.id} aria-pressed={selected === p.id}
          onClick={() => select(p.id)}><b>{i+1}</b>{p.name}</button>)}
      </nav>
      {canPoint && selected && <button type="button" className="dr-share-point" disabled={table.busy}
        aria-pressed={mine?.at === selected}
        onClick={() => table.send({action:'pointMap',at:mine?.at === selected ? null : selected})}>
        <MapPin />{mine?.at === selected ? '撤回地点' : '指给全桌看'} · {room.places.find(p => p.id === selected)?.name}
      </button>}
      <h4>相通房间</h4>
      <nav className="dr-map-links" aria-label="相通房间">
        {routes.map(m => <button key={m.id} onClick={() => navigate(m)} title={'查看' + m.title + '平面图'}>
          <DoorOpen />{m.title}
        </button>)}
      </nav>
    </div>
  </>;
}

function Atlas({ table, close, tracking }: Props & { close:()=>void }) {
  const modal = useModalDialog(close);
  const [location, locate] = useState<{ room?:CaseMap; place?:string }>({});
  const [panorama, preview] = useState(false);
  const { game } = table;
  const { room, place } = location;
  const local = tracking && { ...tracking, track:(id?:string) => { tracking.track(id); close(); } };
  const navigate:Navigate = (room,place) => locate({room,place});
  return createPortal(<div className="gt-shade" onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="gt-box dr-atlas" ref={modal} role="dialog" aria-modal="true" aria-label={tracking ? '全局地图' : '案情地图'} tabIndex={-1}>
      <div className="gt-box-heading">
        {room ? <button className="dr-atlas-back" onClick={() => navigate()}><ArrowLeft />总览</button> : <Map />}
        <h2>{room?.title ?? game.schema!.script!.title} <small>第 {game.round} 幕</small></h2>
        <Timer until={game.until} />
        {!game.me.ghost && <MicSwitch table={table} />}
        <Tool title="关闭地图" onClick={close}><X /></Tool>
      </div>
      <div className="dr-atlas-body">
        {room ? <RoomPlan tracking={local} key={room.id} table={table} room={room} initial={place}
          navigate={navigate} preview={() => preview(true)} /> : <Overview tracking={local} table={table} navigate={navigate} />}
      </div>
      {room && panorama && <SceneView table={table} room={room.id} title={room.title} close={() => preview(false)} />}
    </div>
  </div>,document.querySelector('main.gt') ?? document.body);
}

export function CaseAtlas({ table, tracking }: Props) {
  const [open, toggle] = useState(false);
  const points = table.game.me.drama?.pointers ?? [];
  return <>
    <button className="dr-atlas-trigger" aria-label={tracking ? '全局地图' : '案情地图'}
      title={tracking ? '全局地图 · 查看通路和追踪目标' : '查看场景、通路和剧情地点'} aria-haspopup="dialog" onClick={() => toggle(true)}>
      <Map />{tracking ? <b>全局地图</b> : <>案情地图{!!points.length && <small>{points.map(p => p.no).join('、')} 号指了地点</small>}<ArrowUpRight /></>}
    </button>
    {open && <Atlas tracking={tracking} table={table} close={() => toggle(false)} />}
  </>;
}
