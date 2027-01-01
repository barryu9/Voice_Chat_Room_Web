import type { Patch, Spot } from './inspection';
import { rooms, sceneSite } from './inspection';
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

export function camera(zoom: number, targets: Spot[]) {
  function offset(axis: 0 | 1) {
    const lo = Math.min(...targets.map(s => s[axis]));
    const hi = Math.max(...targets.map(s => s[axis]));
    const shift = (lo + hi) / 2 * zoom - 50;
    return Math.max(0, Math.min(100 * (zoom - 1), lo * zoom - 7, Math.max(hi * zoom - 93, shift)));
  }
  // Keep every active hit area reachable even for sites spanning the whole desk.
  const spread = (axis: 0 | 1) => Math.max(...targets.map(s => s[axis])) - Math.min(...targets.map(s => s[axis]));
  zoom = Math.min(zoom, 86 / Math.max(1, spread(0), spread(1)));
  const left = offset(0);
  const top = offset(1);
  return {
    style: { width:100 * zoom + '%', height:100 * zoom + '%', left:-left + '%', top:-top + '%' },
    visible([x,y]: Spot) {
      return x * zoom - left >= 5 && x * zoom - left <= 95 && y * zoom - top >= 8 && y * zoom - top <= 92;
    },
  };
}

function paint([x,y,w,h]: Patch) {
  return 'radial-gradient(ellipse ' + w + '% ' + h + '% at ' + x + '% ' + y + '%, black 69%, transparent 100%)';
}
export function Painting({ room, table, pending, found }: {
  room: string; table: TableController; pending: boolean; found: boolean;
}) {
  const game = table.game;
  const drama = game.me.drama!;
  const { light } = rooms[room];
  const changes = new Set<string>();
  function apply(id: string, round: number, taken: boolean) {
    const patch = sceneSite(id, round).patch;
    if (patch) changes.add(paint(patch));
    if (id === 'well' && taken) {
      // The pole runs diagonally. Only remove it after it has been collected.
      for (let i = 0; i < 15; i++) changes.add(paint([10 + i * .71,11 + i * 4.2,3.2,6]));
    }
    if (id === 'screen' && taken) changes.add(paint([52,90,12,10]));
    if (id === 'desk' && round === 2) changes.add(paint([92,36,9,14]));
  }
  const places = game.schema?.script?.maps.find(m => m.id === room)?.places;
  const changesInRoom = drama.scenery ?? drama.evidence?.filter(e => !e.record) ?? [];
  for (const e of changesInRoom) {
    if (places?.some(p => p.id === e.at)) apply(e.at, e.round, true);
  }
  // Open only the object that was touched. A shared plate may also contain
  // the solved states of other objects, including those in future acts.
  const detail = drama.detail;
  if (detail?.open && !detail.spent && !detail.quiet && !detail.needs && !found && (!detail.lock || detail.at === 'wardrobe')) {
    const site = sceneSite(detail.at, game.round);
    if ((!site.tool || !pending) && (pending || !site.secondary)) apply(detail.at, game.round, false);
  }
  if (drama.profile?.tasks.some(t => t.done && t.at === 'clock') && room === 'foyer') changes.add(paint([48,74,10,8]));
  if (drama.profile?.tasks.some(t => t.done && t.at === 'stairs') && room === 'hall') changes.add(paint([59,72,12,12]));
  if (drama.profile?.tasks.some(t => t.done && t.at === 'tray') && room === 'hall') changes.add(paint([83,84,14,13]));
  const mask = [...changes].join(',');
  return <div className="dr-paint" data-act={game.round} aria-hidden>
    <img src={plate(room)} alt="" draggable={false} />
    <img className="dr-altered" key={mask} src={plate(room, true)} alt="" draggable={false}
      style={{ maskImage:mask || 'none', visibility:mask ? 'visible' : 'hidden' }} />
    <div className="dr-lamplight" style={{ left:light[0] + '%', top:light[1] + '%' }} />
    {room === 'yard' && <div className="dr-showers" />}
    {room === 'hall' && <div className="dr-project" />}
    {Array.from({ length:15 }, (_, i) => <i key={i} style={{
      left:(i * 37 % 98) + '%', top:(i * 23 % 86 + 10) + '%', animationDelay:-i * .84 + 's' }} />)}
  </div>;
}
