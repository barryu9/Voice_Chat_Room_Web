import inn from '../assets/items-inn.webp';
import cinema from '../assets/items-cinema.webp';

// Both hand-painted sheets have six columns and five rows.
const innItems = [
  'bells','lamps','threshold','timer','hook','lime',
  'scrap','wound','shut','tablets','routes','dispatch',
  'doses','portrait','contract','scabbard','cloth','gem',
  'stitches','labels','register','clay','print','heel',
  'tip','plum','pawn','sword','brother-task','brother-power',
];
const cinemaItems = [
  'track','watch','stub','key','ledger','door',
  'call','lamp','photo','shift','letter','projection-task',
  'press-task','tickets-task','repair-task','repair-required','singer-task','keeper-task',
  'hostess-task','hostess-power','porter-task','porter-power','porter-required','fighter-task',
  'fighter-power','east-lantern','south-lantern','west-lantern','sparrow','inspect',
];

export function Sigil({ id }: {id:string}) {
  const slot = innItems.indexOf(id);
  const other = cinemaItems.indexOf(id);
  const cell = slot >= 0 ? slot : other >= 0 ? other : 29;
  return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + (slot >= 0 ? inn : cinema) + '")',
    backgroundPosition:((cell%6)*20)+'% '+(Math.floor(cell/6)*25)+'%',
  }} />;
}

export function Lanterns({ numbered = true }: { numbered?:boolean }) {
  return <div className="dr-lanterns" aria-label="三廊灯样">
    {([['east','东 · 日纹','6'],['south','南 · 花纹','2'],['west','西 · 月纹','9']] as const).map(([name,label,digit]) =>
      <div key={name}><Sigil id={name+'-lantern'} /><span>{label}{numbered && <b>{digit}</b>}</span></div>)}
  </div>;
}
