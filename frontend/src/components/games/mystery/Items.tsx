import meng from '../assets/inspect-mengBody.webp';
import song from '../assets/inspect-songBody.webp';
import relics from '../assets/items-relics.webp';
import campusItems from '../assets/items-campus.webp';
import campusNotes from '../assets/items-campus-notes.webp';
import campusPhone from '../assets/item-campus-phone.webp';
import inn from '../assets/items-inn.webp';
import cinema from '../assets/items-cinema.webp';
import foyer from '../assets/inspect-foyer.webp';
import hall from '../assets/inspect-hall.webp';
import developed from '../assets/inspect-hall-open.webp';
import props from '../assets/inspect-props.webp';
import casework from '../assets/items-casework.webp';
import hospitalLetter from '../assets/item-hospital-letter.webp';
import { Watch } from './Timepieces';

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
  'call','lamp','photo','shift',null,'projection-task',
  null,null,'repair-task','repair-required','singer-task','keeper-task',
  'hostess-task','hostess-power','porter-task','porter-power','porter-required','fighter-task',
  'fighter-power','east-lantern','south-lantern','west-lantern','sparrow',null,
];

// Correspondence between the scene artwork and the four-column supplements.
// A note uses the image of the record or technique it describes.
const relicSlots:Record<string,number> = {
  gem:0, sword:1, pin:2, doses:6, shift:8,
  'projection-cover':14, 'projection-power':10,
  'press-power':11,
  'tickets-cover':12, 'tickets-insight':12,
  'repair-insight':9,
  'singer-cover':12, 'singer-insight':9,
  'keeper-power':3,
  'hostess-cover':15, 'hostess-insight':5,
  'fighter-insight':4,
};
const aliases:Record<string,string> = {
  'porter-cover':'porter-required', 'repair-cover':'repair-required',
};
const propSlots: Record<string,number> = {
  tip:2, scabbard:4, portrait:7, service:8, lamp:9, call:10, stub:12, labels:14,
};

const audited: Record<string, number> = {
  plum:0, scrap:1, register:2, 'brother-insight':3,
  'porter-insight':4, lamps:5, stitches:6, 'keeper-task':7,
  'keeper-insight':9, 'keeper-cover':10,
  'press-insight':12, 'singer-power':13, 'repair-power':14,
};
// Reuse the illustration players just saw when they inspect their evidence.
const detailArt: Record<string,string> = {
  'fighter-cover':'dr-duty-tag',
  'press-cover':'dr-locker-stub', 'tickets-power':'dr-clipboard', 'tickets-task':'dr-refund',
  'projection-insight':'dr-film-strip', 'press-task':'dr-instant-print',
  duty:'dr-roster', rack:'dr-buckle-diagram',
};
const observations: Record<string, [string,string]> = {
  mengGrip:[meng,'9% 88%'], mengPouch:[meng,'51% 68%'], mengSeam:[meng,'90% 48%'],
  songStrap:[song,'30% 98%'], songSleeve:[song,'29% 50%'], songLapel:[song,'79% 41%'],
};
const campusMain: string[] = ["bodySmile","campusWatch","sinkBlood","guardLog","wellStone","campusMap","bodyBack","beethovenNote","pitDummy","forestTrack","waterBottle","toiletLid","noteTorn","lockerList","bodyPocket","chloroformCloth","hallucinogenDrop","wellPowder","testKit","cottonSwab","powderMatch","marriageContract"];
const campusPrivate: string[] = ["liChuan-cover","liChuan-task","liChuan-power","liChuan-insight","wangMian-cover","wangMian-task","wangMian-power","wangMian-insight","zhaoYue-cover","zhaoYue-task","zhaoYue-power","zhaoYue-insight","linXia-cover","linXia-task","linXia-power","linXia-insight","haoNing-cover","haoNing-task","haoNing-power","haoNing-insight"];
export function Sigil({ id }: {id:string}) {
  if (id === 'wangMian-insight') return <span className="dr-sigil cp-icon" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + campusPhone + '")', backgroundSize:'contain', backgroundPosition:'center',
  }} />;
  const note = campusPrivate.indexOf(id);
  const indexCampus = note < 0 ? campusMain.indexOf(id) : note;
  if (indexCampus >= 0) {
    const cols = note < 0 ? 6 : 5;
    return <span className="dr-sigil cp-icon" data-art={id} aria-hidden style={{
      backgroundImage:'url("' + (note < 0 ? campusItems : campusNotes) + '")',
      backgroundSize:cols * 100 + '% 400%',
      backgroundPosition:indexCampus % cols * 100 / (cols-1) + '% ' + Math.floor(indexCampus / cols)*100/3 + '%',
    }} />;
  }
  if (id === 'watch') return <span className="dr-sigil" aria-hidden data-art={id}><Watch /></span>;
  if (id === 'brother-cover') return <span className="dr-sigil dr-cup-note" aria-hidden data-art={id} />;
  if (detailArt[id]) return <span className={'dr-sigil dr-painted ' + detailArt[id]} aria-hidden data-art={id} />;
  if (id === 'letter') return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + hospitalLetter + '")', backgroundSize:'contain', backgroundPosition:'center',
    backgroundColor:'#211b1c',
  }} />;
  const revised=audited[id];
  if (typeof revised==='number') return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + casework + '")', backgroundSize:'400% 400%',
    backgroundPosition:(revised%4*100/3)+'% '+(Math.floor(revised/4)*100/3)+'%',
  }} />;
  const study = observations[id];
  if (study) return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + study[0] + '")', backgroundSize:'560% auto', backgroundPosition:study[1],
  }} />;
  const index = propSlots[id] ?? relicSlots[id];
  if (typeof index === 'number') return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + (id in propSlots ? props : relics) + '")', backgroundSize:'400% 400%',
    backgroundPosition:(index%4*100/3)+'% '+(Math.floor(index/4)*100/3)+'%',
  }} />;
  if (id === 'photo') return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + developed + '")', backgroundSize:'830% auto', backgroundPosition:'86.4% 93%',
  }} />;
  if (id === 'impact' || id === 'snag') return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + (id === 'snag' ? hall : foyer) + '")', backgroundSize:'545% auto',
    backgroundPosition:id === 'snag' ? '91% 7%' : '97% 30%',
  }} />;
  const slot = innItems.indexOf(id);
  const other = cinemaItems.indexOf(aliases[id] ?? id);
  const cell = slot >= 0 ? slot : other >= 0 ? other : 29;
  return <span className="dr-sigil" aria-hidden data-art={id} style={{
    backgroundImage:'url("' + (slot >= 0 ? inn : cinema) + '")',
    backgroundPosition:((cell%6)*20)+'% '+(Math.floor(cell/6)*25)+'%',
  }} />;
}

export function ThreadStudy({ at }: { at:string }) {
  return <div className="dr-thread-study">
    {at !== 'laundry' && <span>衣样　<b>×</b> 黄一　<strong>━</strong> 白二　<em>╱</em> 青三</span>}
    {at !== 'loom' && <span>贴腕 → 向外　<strong>━　━</strong>　<b>×</b></span>}
  </div>;
}

export function Lanterns({ numbered = true }: { numbered?:boolean }) {
  return <div className="dr-lanterns" aria-label="三廊灯样">
    {([['east','东 · 日纹','6'],['south','南 · 花纹','2'],['west','西 · 月纹','9']] as const).map(([name,label,digit]) =>
      <div key={name}><Sigil id={name+'-lantern'} /><span>{label}{numbered && <b>{digit}</b>}</span></div>)}
  </div>;
}
