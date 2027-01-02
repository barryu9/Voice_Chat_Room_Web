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

// Extra ellipses also feed the Markdown dossier and the bounds check.
const detailMasks: Record<string,Patch> = {
  poleTop:[12,25,6,25], poleHook:[17,52,7,32],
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
  'screen:3':[1,[52,88.75,18,11.25]],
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
  'clock:1':[0,0,0,13], 'screen:3':[0,0,0,6.5], 'tray:3':[0,0,3,0],
  'cabinet:2':[0,4,0,0], 'wardrobe:3':[0,4,0,0], 'pit:1':[0,0,0,2],
};
// These are fixed parts of the set. They carry no clue text, and are also
// present in the spectator's view and in the magnifier.
function DeskDetails({ room }: {room:string}) {
  if (room!=='foyer' && room!=='hall') return null;
  return <svg className="dr-desk-details" viewBox="0 0 640 360" preserveAspectRatio="none">
    {room==='foyer' ? <>
      <g transform="translate(225 73) rotate(4)">
        <path d="M0 0H19V15L17 14L14 15L11 14L7 15L4 14L0 15Z" fill="#b89565" stroke="#503923" />
        <path d="M3 4H15M4 7H13M4 10H9" stroke="#664333" strokeWidth=".8"/>
        <circle cx="10" cy="1" r="1.4" fill="#e1af56"/>
      </g>
      <g transform="translate(220 164) rotate(-4)" stroke="#483127" strokeWidth=".8">
        <rect width="22" height="34" rx="1" fill="#72452a"/>
        <rect x="2" y="3" width="18" height="27" fill="#9b876f"/>
        <path d="M3 3H18V24L14 28H3Z" fill="#b59d75"/>
        <path d="M4 8H16M4 11H16M4 14H16M4 17H16M4 20H16M8 7V24" stroke="#72563c" strokeWidth=".4"/>
        <path d="M6 1H9V-1H13V1H16V5H6Z" fill="#725e44" stroke="#352821"/>
        <path d="M7 2H15" stroke="#e6b46d"/>
      </g>
      <g transform="translate(182 258) rotate(-8)" stroke="#64402b" strokeWidth=".7">
        <path d="M0 0H26V18H0Z" fill="#d1b582"/>
        <path d="M4 4H19M4 7H15M4 10H21M4 13H10" />
        <circle cx="19" cy="12" r="3.5" stroke="#a14624" fill="none"/>
      </g>
    </> : <>
      <g transform="translate(420 312) rotate(-14)" stroke="#130d0b">
        <rect width="32" height="12" fill="#4b2316"/>
        <path d="M0 1.5H32M0 10.5H32" stroke="#c6976d" strokeDasharray="1.1 1.4" />
        <path d="M1 3H31V9H1Z" fill="#271210"/>
        <path d="M11 3V9M21 3V9" stroke="#6b4130"/>
      </g>
      <g transform="translate(586 250) rotate(8)">
        <path d="M-1 6L28 3L31 34L1 36Z" fill="#24181b" stroke="#633435"/>
        <rect width="25" height="29" fill="#b28670" stroke="#502922"/>
        <rect x="2" y="2" width="21" height="20" fill="#372325"/>
        <path d="M3 17L13 6L22 9V20H3Z" fill="#573733"/>
        <path d="M4 19L17 9" stroke="#907263"/>
      </g>
    </>}
  </svg>;
}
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
type Prop = [slot:number, x:number, y:number, width:number, height:number, tilt:number];
const loose: Record<string, Prop> = {
  'bed:3':       [0, 15.5,53, 8,7.4,-10],
  'wardrobe:2':  [1, 87,16, 6,11,-14],
  'privy:3':     [2, 61,39, 4.3,6.8,-16],
  'sabre:2':     [4, 6,84, 6,14,-20],
  'books:3':     [5, 71,77, 10,12,-9],
  'ink:2':       [7, 70,86, 10,13,-8],
  'projector:2': [8, 10,70, 9,11,-9],
  'safelight:3': [9, 91,65, 9,18,0],
  'desk:2':      [10, 71,70, 11,12,-6],
  'desk:3':      [11, 71,74, 14,16,-7],
  'ticket:1':    [12, 19,86, 11,11,12],
};
// These marks stay with the room until the investigator restores the site.
const attached: Record<string, Prop> = {
  'laundry:3': [14, 84,64, 10,10,7],
  'ticket:3':  [5, 15.5,48, 9,14,0],
};
function ObjectLayer({ name, prop:[slot,x,y,width,height,tilt] }: { name:string; prop:Prop }) {
  return <span className="dr-scene-object" data-region={name} style={{
    left:x+'%', top:y+'%', width:width+'%', height:height+'%',
    transform:'translate(-50%,-50%) rotate('+tilt+'deg)',
    backgroundPosition:(slot%4*100/3)+'% '+(Math.floor(slot/4)*100/3)+'%',
  }} />;
}

function EquipmentChart() {
  return <svg className="dr-buckle-diagram" data-region="clock:2" viewBox="0 0 100 70">
    <path fill="#ddbd82" d="M1 2L98 0 100 64 94 63 90 68 2 70Z" />
    <circle fill="#8a3015" cx="50" cy="6" r="4" />
    <g stroke="#4d2a18" fill="none" strokeWidth="3">
      <path d="M7 19H92M7 57H92M49 22V54M14 26H38V50H14ZM59 50L72 26 86 50Z" />
      <path d="M26 26V38M72 26V38" />
    </g>
  </svg>;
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
      if (patch) changes.add(paint(patch));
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
    <DeskDetails room={room} />
    {room === 'lodge' && <svg className="dr-duty-tag" viewBox="0 0 24 48">
      <path d="M15 4Q4 -2 11 11L13 22L17 13Q21 3 13 2" stroke="#c98544" strokeWidth="1.7" fill="none"/>
      <g transform="rotate(-8 13 20)">
        <path d="M7 16H18L21 21V46H4V21Z" fill="#ae7139" stroke="#422311" strokeWidth="1.5"/>
        <circle cx="12" cy="20" r="2.2" fill="#512619"/>
        <path d="M13 15L12 20" stroke="#cea866" strokeWidth="1.5"/>
        <path d="M7 24H17M9 28H16M7 31H17M7 35H13" stroke="#5e3520" strokeWidth="1.3"/>
        <rect x="11" y="37" width="6" height="6" stroke="#842813" fill="none" strokeWidth="1.3"/>
      </g>
    </svg>}
    {room === 'lodge' && <svg className="dr-offerings" viewBox="0 0 110 30">
      {[0,38,76].map((x,i)=><g key={x} transform={'translate('+x+' 3)'}>
        <ellipse cx="16" cy="22" rx="16" ry="3" fill="#211315" />
        <path d="M1 5Q3 20 11 19V22H21V19Q29 19 31 5" fill="#d6bb92" stroke="#533d2a" strokeWidth="2"/>
        <ellipse cx="16" cy="5" rx="14" ry="4.5" fill={i===2?'#ad8c64':'#703a20'} stroke="#f5deae" strokeWidth="2" />
        <path d="M4 11Q16 15 28 11" fill="none" stroke="#324362" strokeWidth="2"/>
      </g>)}
    </svg>}
    {room === 'hall' && <svg className="dr-tin-seal" data-clean={examinedSeal} viewBox="0 0 100 50">
      <path d="M1 22L98 23" stroke="#a79880" strokeWidth="2"/>
      <path d="M33 6L69 5L68 43L32 43Z" fill="#a66e39"/>
      <path d="M49 4L58 6L67 13L71 22L66 36L57 43L42 43L31 34L28 20L35 9Z" fill="#8b251c" stroke="#491713" strokeWidth="2"/>
      <circle cx="50" cy="23" r="13" fill="#7c1e17" stroke="#cd5b32" strokeWidth="2"/>
      <path d="M43 15H57V31H43ZM43 23H57M50 15V31" stroke="#c55831" fill="none" strokeWidth="2"/>
      {!examinedSeal && <path d="M6 13H94V34H6Z" fill="#ac9d84" opacity=".52"/>}
    </svg>}
    {room === 'foyer' && <LobbyClock />}
    {room === 'foyer' && watch !== 'taken' && <Watch faceUp={watch === 'dial'} />}
    {raised && <span className="dr-bed-fold" data-region="bed" />}
    {chart && <EquipmentChart />}
    {[...props].map(([name,prop]) => <ObjectLayer key={name} name={name} prop={prop} />)}
    <div className="dr-lamplight" style={{ left:light[0] + '%', top:light[1] + '%' }} />
    {room === 'yard' && <div className="dr-showers" />}
    {room === 'hall' && <div className="dr-project" />}
    {Array.from({ length:15 }, (_, i) => <i key={i} style={{
      left:(i * 37 % 98) + '%', top:(i * 23 % 86 + 10) + '%', animationDelay:-i * .84 + 's' }} />)}
  </div>;
}
