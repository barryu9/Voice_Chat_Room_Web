import type { Patch, Spot } from './inspection';
import { lights, sceneSite } from './inspection';
import type { TableController } from '../types';

const images = import.meta.glob<string>('../assets/inspect-*.webp',
  { eager: true, query: '?url', import: 'default' });
export function plate(room: string, open = false) {
  return images['../assets/inspect-' + room + (open ? '-open' : '') + '.webp'];
}

// Each character has a focal length, an accent and a visual way of noticing detail.
interface Eye { name: string; zoom: number; color: string; path: string; note: string }
export const eyes: Record<string, Eye> = {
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

export function position([x,y,w,h]: Spot) {
  return { left:x + '%', top:y + '%', width:w + '%', height:h + '%' };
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

function paint([x,y,w,h]: Patch) {
  return 'radial-gradient(ellipse ' + w + '% ' + h + '% at ' + x + '% ' + y + '%, black 69%, transparent 100%)';
}
// The main artwork is always a before/after pair. Only objects with a
// separate, empty third state use tiles from this shared four-column sheet.
const clearedTiles: Record<string,[number,Patch]> = {
  'clock:1':[0,[40.5,89,14,24]],
  'screen:3':[1,[52,92,18,14.5]],
  'tray:3':[2,[84,84,19,15]],
  'cabinet:2':[3,[42,29,15,33]],
  'kitchen:3':[4,[34,65,9,10]],
  'drawer:3':[5,[56,71,14,12]],
  'laundry:2':[6,[83,78,9,9]],
  'cage':[7,[76,31,8,8]],
  'scroll:2':[8,[45,86,10,11]],
  'wardrobe:3':[9,[78,25,11,29]],
  'pillow:2':[10,[18.5,38,14,11]],
  'mud:3':[11,[48,82,9,12]],
  'shed:3':[12,[90,72,6,6]],
  'pit:1':[13,[80,92,10,10]],
};
function Cutout({ name }: { name:string }) {
  const [slot,[x,y,rx,ry]] = clearedTiles[name];
  return <span className="dr-cleared" data-region={name} style={{
    left:(x-rx)+'%', top:(y-ry)+'%', width:2*rx+'%', height:2*ry+'%',
    backgroundPosition:(slot%4*100/3)+'% '+(Math.floor(slot/4)*100/3)+'%',
  }} />;
}

export function sceneArt(table: TableController, room: string, focus?: string) {
  const body = table.game.schema?.script?.maps.find(m => m.id === room)?.body;
  return body && body.at === focus ? body.at : room;
}

export function Painting({ room, table, art }: { room: string; table: TableController; art: string }) {
  const game = table.game;
  const drama = game.me.drama!;
  if (art !== room) return <div className="dr-paint" data-act={game.round} data-study={art} aria-hidden>
    <img src={plate(art)} alt="" draggable={false} />
  </div>;
  const light = lights[room];
  const changes = new Set<string>();
  const empty = new Set<string>();
  const places = game.schema?.script?.maps.find(m => m.id === room)?.places;
  for (const { at, round, preview, secondary } of drama.scenery ?? []) {
    if (!places?.some(p => p.id === at)) continue;
    if (secondary) {
      if (at === 'clock') changes.add(paint([48,74,10,8]));
      if (at === 'cage') empty.add(at);
      if (at === 'stairs') changes.add(paint([59,72,12,12]));
      continue;
    }
    const key = at + ':' + round;
    const cleared = !preview && clearedTiles[key];
    if (cleared) empty.add(key);
    // The key and the copper seal only appear in the intermediate view.
    // The open cupboard and the lit screen persist around the empty area.
    if (!preview && (key === 'ticket:2' || key === 'ink:2')) continue;
    if (!cleared || at === 'screen') {
      const patch = sceneSite(at,round).patch;
      if (patch) changes.add(paint(patch));
    }
    if (at === 'well' && !preview) changes.add(paint([15,50,9,36]));
    if (key === 'desk:2') changes.add(paint([92,36,9,14]));
  }
  const mask = [...changes].join(',');
  return <div className="dr-paint" data-act={game.round} aria-hidden>
    <img src={plate(room)} alt="" draggable={false} />
    <img className="dr-altered" src={plate(room, true)} alt="" draggable={false}
      style={{ maskImage:mask || 'none', visibility:mask ? 'visible' : 'hidden' }} />
    {[...empty].map(name => <Cutout key={name} name={name} />)}
    <div className="dr-lamplight" style={{ left:light[0] + '%', top:light[1] + '%' }} />
    {room === 'yard' && <div className="dr-showers" />}
    {room === 'hall' && <div className="dr-project" />}
    {Array.from({ length:15 }, (_, i) => <i key={i} style={{
      left:(i * 37 % 98) + '%', top:(i * 23 % 86 + 10) + '%', animationDelay:-i * .84 + 's' }} />)}
  </div>;
}
