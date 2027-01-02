import type { Patch, Spot } from './inspection';
import { lights, sceneSite } from './inspection';
import { LobbyClock, Watch } from './Timepieces';
import type { TableController } from '../types';

const images = import.meta.glob<string>('../assets/inspect-*.webp',
  { eager: true, query: '?url', import: 'default' });
export function plate(room: string, open = false) {
  return images['../assets/inspect-' + room + (open ? '-open' : '') + '.webp'];
}

// Each character has a focal length, an accent and a visual way of noticing detail.
interface Eye { name: string; zoom: number; color: string; path: string; note: string }
export const eyes: Record<string, Eye> = {
  "liChuan": {"name":"认人","note":"别听他们瞎编，先核对谁长什么样、平时干啥习惯。","color":"#ffca7a","zoom":1.38,"path":"M6 51Q51 1 94 51Q53 99 6 51M50 33a17 17 0 1 1-1 0"},
  "wangMian": {"name":"验剂","note":"别凭感觉瞎猜，东西沾了什么成分，拿生物室的法子测一测就明白。","color":"#a1dff2","zoom":1.38,"path":"M35 10H65M42 10V41L14 86H86L58 41V10M31 60H69"},
  "zhaoYue": {"name":"估重","note":"别光听嘴说，看看石头有多重、拖痕往哪儿走，力气和时间骗不了人。","color":"#99c2ff","zoom":1.38,"path":"M12 32H88M50 16V80M23 82H77M25 32L9 60H41ZM75 32L59 60H91Z"},
  "linXia": {"name":"辨妆","note":"女孩子身上的小细节最容易骗人，先分清哪点是日常妆，哪点真能认出人。","color":"#ffbbcf","zoom":1.38,"path":"M14 74Q43 47 88 12Q65 53 38 78L14 86Z"},
  "haoNing": {"name":"查痕","note":"别光听人嘴上怎么吹，顺着泥地上的印子看，脚往哪儿迈骗不了人。","color":"#a0e4bd","zoom":1.38,"path":"M29 15Q57 0 48 43L26 49Q16 26 29 15M28 58L45 55L47 68L32 72ZM61 40Q85 21 86 59L66 65ZM69 73L86 69L88 81L73 87Z"},
  brother: { name:'刃光', zoom:1.24, color:'#ffda92', path:'M7 73Q25 20 92 21Q38 24 7 73M18 80L43 67',
    note:'斜着光看，磕碰的痕迹最瞒不过我。' },
  hostess: { name:'勾稽', zoom:1.34, color:'#ffb999', path:'M12 9H88V91H12ZM78 9V91M12 22H88M12 79H88M18 17L21 20L28 11',
    note:'凡是经手过的东西，总该有个凭据。' },
  porter: { name:'听瓦', zoom:1.13, color:'#a6ebea', path:'M27 25Q6 50 27 75M18 16Q-11 50 18 84M73 25Q94 50 73 75M82 16Q111 50 82 84',
    note:'屏住气，留神每一声回响。' },
  fighter: { name:'辨势', zoom:1.29, color:'#f5beed', path:'M14 71Q65 85 94 14M6 77Q56 99 91 42M82 22L94 14L91 29',
    note:'我看的是力道从哪里来，又往哪里去。' },
  projection: { name:'逐帧', zoom:1.19, color:'#ffe4a8', path:'M8 7H92M8 93H92M16 15H26M45 15H55M74 15H84M16 85H26M45 85H55M74 85H84',
    note:'把这一刻停住，再看画面的边角。' },
  press: { name:'取景', zoom:1.35, color:'#a2ebf1', path:'M8 31V8H31M69 8H92V31M92 69V92H69M31 92H8V69M45 50H55M50 45V55',
    note:'取景框里，细节比人说的话更可靠。' },
  tickets: { name:'校票', zoom:1.23, color:'#ffc9dc', path:'M11 10H89V41Q72 50 89 59V90H11V59Q28 50 11 41ZM70 16V28M70 37V49M70 58V70M70 76V84',
    note:'我每天对着几百张票，最先看缺口和折痕。' },
  repair: { name:'勘验', zoom:1.32, color:'#c6e6a6', path:'M8 21V9H92V21M21 9V16M31 9V16M41 9V16M51 9V21M61 9V16M71 9V16M81 9V16M8 77V91H92V77',
    note:'顺着接缝看，拆过的总能找着痕迹。' },
  singer: { name:'辨声', zoom:1.12, color:'#f0bdff', path:'M4 50H10L13 27L18 77L22 35L25 61L29 50H37M63 50H72L75 40L80 65L84 24L88 72L92 50H96',
    note:'闭上眼，把近处的杂音一层层剥掉。' },
  keeper: { name:'巡更', zoom:1.17, color:'#ffe09e', path:'M9 50A41 41 0 1 1 91 50A41 41 0 1 1 9 50M50 9V19M9 50H19M50 91V81M91 50H81',
    note:'守夜这些年，先查的总是门锁和时间。' },
};

// A wide touch zone can extend into free space without moving its marker off the prop.
export function position([x,y,w,h,,markerX=x]: Spot) {
  return { left:x + '%', top:y + '%', width:w + '%', height:h + '%',
    '--marker-x': (50 + (markerX-x)*100/w) + '%' };
}

// A distant second step gets a new shot. Simultaneous actions share a shot.
export function framing(targets: Spot[]) {
  const axis = (i:0|1) => {
    const dim = i === 0 ? 2 : 3;
    const lo = Math.max(0,Math.min(...targets.map(s => s[i] - s[dim]/2)));
    const hi = Math.min(100,Math.max(...targets.map(s => s[i] + s[dim]/2)));
    return { center:(lo+hi)/2, size:hi-lo };
  };
  return { x:axis(0), y:axis(1) };
}

export function camera(zoom: number, targets: Spot[]) {
  const {x,y} = framing(targets);
  const scale = Math.max(1,Math.min(2.28*zoom,79/Math.max(x.size,y.size)));
  const offset = (center:number) => -Math.min(100*(scale-1),Math.max(0,center*scale-50)) + '%';
  return { width:100*scale+'%', height:100*scale+'%', left:offset(x.center), top:offset(y.center) };
}

// Extra ellipses also feed the Markdown dossier and the bounds check.
const detailMasks: Record<string,Patch> = {
  poleTop:[12,25,6,25], poleHook:[17,52,7,32],
  bookSpine:[70,70,6,11], bookCorner:[80,83,7.4,10],
  receiver:[91,36,9,14],
  clock:[48,74,10,8], cage:[76,31,8,9], blade:[15,71,14,8],
};
function paint([x,y,w,h]: Patch, solid = 69) {
  return 'radial-gradient(ellipse ' + w + '% ' + h + '% at ' + x + '% ' + y + '%, black ' + solid + '%, transparent 100%)';
}
// The main artwork is always a before/after pair. Only objects with a
// separate, empty third state use tiles from this shared four-column sheet.
const clearedTiles: Record<string,[number,Patch]> = {
  'clock:1':[0,[40.5,82.5,14,17.5]],
  'screen:3':[1,[52,88,22,12]],
  'tray:3':[2,[82.5,84,17.5,15]],
  'cabinet:2':[3,[42,31,15,31]],
  'kitchen:3':[4,[34,65,9,10]],
  'drawer:3':[5,[56,71,14,12]],
  'laundry:2':[6,[83,78,9,9]],
  'cage':[7,[76,31,8,8]],
  'scroll:2':[8,[45,86,10,11]],
  'wardrobe:3':[9,[78,27,11,27]],
  'pillow:2':[10,[18.5,38,14,11]],
  'mud:3':[11,[48,82,9,12]],
  'shed:3':[12,[90,72,6,6]],
  'pit:1':[13,[80,91,10,9]],
};
// The atlas has padded edge pixels. Sample only the visible section at
// the original scale, otherwise clipping the box also stretches the wood grain.
const gutters: Record<string, [number,number,number,number]> = {
  'clock:1':[0,0,0,13], 'tray:3':[0,0,3,0],
  'cabinet:2':[0,4,0,0], 'wardrobe:3':[0,4,0,0], 'pit:1':[0,0,0,2],
};
function Cutout({ name }: { name:string }) {
  const [slot,[x,y,rx,ry]] = clearedTiles[name];
  const [l,t,r,b]=gutters[name] ?? [0,0,0,0];
  const width=2*rx+l+r, height=2*ry+t+b;
  const px=(slot%4*width+l)/(4*width-2*rx)*100;
  const py=(Math.floor(slot/4)*height+t)/(4*height-2*ry)*100;
  return <span className="dr-cleared" data-region={name} style={{
    left:(x-rx)+'%', top:(y-ry)+'%', width:2*rx+'%', height:2*ry+'%',
    backgroundSize:(200*width/rx)+'% '+(200*height/ry)+'%',
    backgroundPosition:px+'% '+py+'%',
  }} />;
}

// Portable items sit above the opened furniture only while in view. Anchor
// them to the plate so the loupe, overview and other players see the same pose.
// Every source cell is square. Size it once in scene-width units. Only objects
// resting on a receding surface get explicit foreshortening, before rotation.
type Prop = [slot:number | 'roster', x:number, y:number, width:number, tilt:number, depth?:number];
const loose: Record<string, Prop> = {
  'bed:3':       [0, 15.5,53, 6.4,-9,.8],
  'wardrobe:2':  [1, 87,16, 5.6,-14],
  'privy:3':     [2, 60.8,38.7, 2.9,8],
  'drawer:3':    [3, 55.8,69.3, 11.9,-4,.77],
  'sabre:2':     [4, 6,84, 6.6,-14],
  'books:3':     [5, 70.9,77, 8.4,-8,.8],
  'ink:2':       [7, 69.65,86.2, 6.25,-5,.8],
  'projector:2': [8, 9,77.8, 7.45,8],
  'safelight:3': [9, 87.05,55.8, 9.5,6],
  'desk:2':      [10, 70.1,70, 9.3,-4,.78],
  'desk:3':      [11, 71.8,74.8, 12.3,-3,.79],
  'ticket:1':    [12, 19,86, 7.7,13,.76],
};
// These marks stay with the room until the investigator restores the site.
const attached: Record<string, Prop> = {
  'laundry:3': [14, 83.9,64.5, 7.9,1],
  'ticket:3':  ['roster', 15.5,47.3, 7.8,0],
};
function ObjectLayer({ name, prop:[slot,x,y,width,tilt,depth=1] }: { name:string; prop:Prop }) {
  const roster = slot === 'roster';
  return <span className={roster ? 'dr-scene-object dr-painted dr-roster' : 'dr-scene-object'} data-region={name} style={{
    left:x+'%', top:y+'%', width:width+'%',
    transform:roster ? undefined : 'translate(-50%,-50%) rotate('+tilt+'deg) scaleY('+depth+')',
    backgroundPosition:roster ? undefined : (slot%4*100/3)+'% '+(Math.floor(slot/4)*100/3)+'%',
  }} />;
}

export function sceneArt(table: TableController, room: string, focus?: string) {
  const body = table.game.schema?.script?.maps.find(m => m.id === room)?.body;
  return body && body.at === focus ? body.at : room;
}

// Hard edges sit between objects or along panel joints. Coordinates are
// [left, top, right, bottom] in the same plane as the interaction targets.
const campusPanels: Record<string,[number, number, number, number]> = {
  'cpPath:2':[0,0,33.33,50], 'cpWell:1':[66.67,0,100,50], 'cpPit:2':[0,50,33.33,100],
  'cpGuard:1':[33.33,73,51.25,100], 'cpGuard:3':[51.25,60,66.67,89],
  'cpLocker:3':[33.33,0,42,49], 'cpLocker:2':[58.5,0,66.67,49],
  'cpStall:2':[87.5,54,100,100], 'cpTank:2':[87.5,54,100,100],
  'cpSink:1':[0,0,33.33,50], 'cpKit:3':[89.45,0,100,14.2],
  'cpDesk:3':[67,13.2,78.63,24.7], 'cpBin:3':[78,26,92,49],
  'cpBeethoven:2':[0,50,33.33,100], 'cpWindow:2':[33.33,50,66.67,100],
  'cpStand:3':[66.67,50,100,100],
};
// The glass cabinet behind the card is in a different position on the
// after plate. Reveal just the tilted test card, leaving the code key intact.
const campusOverlays: Record<string,[number,number][]> = {
  'cpDesk:3':[[80.67,14.82],[88.77,14.22],[90.24,22.35],[81.93,22.98]],
};

// Small details from the third plate. The stall and tank share a door,
// but the foil and the paper have independent discovery and reset states.
const campusFinds: Record<string,Patch> = {
  'cpGrass:1':[83,88,10.8,8.5], 'cpGrass:3':[91.2,67.7,8.8,9.6],
  'cpKit:3':[94.8,9.4,5.1,5.8], 'cpLocker:3':[39.1,38.5,2.6,5.6],
  'cpStall:2':[91.8,95.5,1.9,2.5], 'cpTank:2':[95.5,63,2.5,3.4],
};

function CampusPainting({room, table}: {room:string; table:TableController}) {
  const {game} = table;
  const places = game.schema?.script?.maps.find(map => map.id === room)?.places;
  const active = new Set<string>();
  const details: string[] = [];
  for (const { at, round, preview, secondary } of game.me.drama!.scenery ?? []) {
    if (secondary || !places?.some(p => p.id === at)) continue;
    const key = at + ':' + round;
    active.add(key);
    if (campusFinds[key] && (preview || at === 'cpStall' || at === 'cpTank')) {
      details.push(paint(campusFinds[key],96));
    }
  }
  // The common door is drawn only once, and stays open if either clue remains.
  if (active.has('cpStall:2')) active.delete('cpTank:2');
  return <div className="dr-paint" data-act={game.round} aria-hidden>
    <img src={plate(room)} alt="" draggable={false} />
    {Object.entries(campusPanels).map(([key,[left,top,right,bottom]]) => active.has(key) &&
      <img key={key} src={plate(room,true)} alt="" draggable={false} data-panel={key}
        style={{clipPath:`inset(${top}% ${100-right}% ${100-bottom}% ${left}%)`}} />)}
    {Object.entries(campusOverlays).map(([key,points]) => active.has(key) &&
      <img key={key} src={plate(room,true)} alt="" draggable={false}
        style={{clipPath:'polygon('+points.map(([x,y])=>x+'% '+y+'%').join(',')+')'}} />)}
    {details.length > 0 && <img className="dr-altered" alt="" draggable={false}
      src={images['../assets/inspect-'+room+'-search.webp']} style={{maskImage:details.join(',')}} />}
  </div>;
}

export function Painting({ room, table, art }: { room: string; table: TableController; art: string }) {
  const game = table.game;
  const drama = game.me.drama!;
  if (art !== room) return <div className="dr-paint" data-act={game.round} data-study={art} aria-hidden>
    <img src={plate(art)} alt="" draggable={false} />
  </div>;
  if (room.startsWith('campus')) return <CampusPainting room={room} table={table} />;
  const light = lights[room];
  const changes = new Set<string>();
  const empty = new Set<string>();
  const props = new Map<string,Prop>();
  let raised = false;
  let examinedSeal = false;
  const collapsed = drama.scenery?.some(e=>e.at==='mud' && e.round===3 && !e.preview);
  let chart = false;
  let watch: 'back' | 'dial' | 'taken' = 'back';
  // Cover the intact watch baked into the original plate, including its buckle.
  if (room === 'foyer') empty.add('clock:1');
  const places = game.schema?.script?.maps.find(m => m.id === room)?.places;
  for (const { at, round, preview, secondary } of drama.scenery ?? []) {
    if (!places?.some(p => p.id === at)) continue;
    if (secondary) {
      if (at === 'clock') changes.add(paint(detailMasks.clock));
      if (at === 'cage') {
        if (preview) changes.add(paint(detailMasks.cage));
        else empty.add(at);
      }
      if (at === 'blade') changes.add(paint(detailMasks.blade));
      if (at === 'stairs') examinedSeal=true;
      continue;
    }
    const key = at + ':' + round;
    if (key === 'clock:1') {
      watch = preview ? 'dial' : 'taken';
      continue;
    }
    if (collapsed && key==='mud:1') continue;
    if (key === 'bed:3') raised = true;
    if (key === 'clock:2') chart = true;
    const prop = attached[key] ?? (preview && loose[key]);
    if (prop) props.set(key,prop);
    const cleared = !preview && clearedTiles[key];
    if (cleared) empty.add(key);
    if (!preview && (key === 'ticket:2' || key === 'locker:2')) continue;
    if (!cleared || at === 'screen') {
      const patch = sceneSite(at,round).patch;
      // The open lid and the ledger nearly touch. Keep the transition on
      // the tabletop, outside both silhouettes, even if only one is open.
      if (patch) changes.add(paint(patch, at === 'palm' || at === 'books' ? 96 : undefined));
      if (at === 'books') {
        changes.add(paint(detailMasks.bookSpine,96));
        changes.add(paint(detailMasks.bookCorner,96));
      }
    }
    if (at === 'well' && !preview) {
      // The ends of the diagonal pole lie close to the rim of each ellipse.
      changes.add(paint(detailMasks.poleTop,96));
      changes.add(paint(detailMasks.poleHook,96));
    }
    // Always lift the receiver out of the cradle when it is on the desk.
    if (key === 'desk:1') changes.add(paint(detailMasks.receiver));
  }
  const mask = [...changes].join(',');
  return <div className="dr-paint" data-act={game.round} aria-hidden>
    <img src={plate(room)} alt="" draggable={false} />
    <img className="dr-altered" src={plate(room, true)} alt="" draggable={false}
      style={{ maskImage:mask || 'none', visibility:mask ? 'visible' : 'hidden' }} />
    {[...empty].map(name => <Cutout key={name} name={name} />)}
    {room === 'lodge' && <>
      <span className="dr-offerings" />
      <span className="dr-painted dr-duty-tag" />
    </>}
    {room === 'foyer' && <>
      <span className="dr-painted dr-locker-stub" />
      <span className="dr-painted dr-clipboard" />
      <span className="dr-painted dr-refund" />
      <LobbyClock />
      {watch !== 'taken' && <Watch faceUp={watch === 'dial'} />}
    </>}
    {room === 'hall' && <>
      {!empty.has('screen:3') && <span className="dr-guarantee" data-region="letter" />}
      <span className="dr-painted dr-film-strip" />
      <span className="dr-painted dr-instant-print" />
      <span className="dr-painted dr-tin-seal" data-clean={examinedSeal} />
    </>}
    {raised && <span className="dr-bed-fold" data-region="bed" />}
    {chart && <span className="dr-painted dr-buckle-diagram" data-region="clock:2" />}
    {[...props].map(([name,prop]) => <ObjectLayer key={name} name={name} prop={prop} />)}
    <div className="dr-lamplight" style={{ left:light[0] + '%', top:light[1] + '%' }} />
    {room === 'yard' && <div className="dr-showers" />}
    {room === 'hall' && <div className="dr-project" />}
    {Array.from({ length:15 }, (_, i) => <i key={i} style={{
      left:(i * 37 % 98) + '%', top:(i * 23 % 86 + 10) + '%', animationDelay:-i * .84 + 's' }} />)}
  </div>;
}
