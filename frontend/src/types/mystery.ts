export type Point = { x: number; y: number };
export type Figure = Point & { no: number; ghost?: boolean; face: 'left' | 'right' | 'down' | 'up'; step: number };
export interface Motion {
  id: string;
  epoch: number;
  map: string;
  serial: number;
  figures: Figure[];
}
export interface CaseMap {
  id: string;
  chart: [number,number];
  body?: Point & { at: string; name: string; location: string };
  title: string;
  tiles: string[];
  places: (Point & { id: string; name: string })[];
  door: Point & { to: string };
  exits?: (Point & { to: string })[];
}
export interface Character {
  ability?: string;
  id: string;
  name: string;
  job: string;
  bio: string;
}
export interface ScriptInfo {
  votes: number[];
  edition: string;
  title: string;
  acts: number;
  maps: CaseMap[];
  cast: Character[];
}
export interface Task {
  at: string;
  place: string;
  label: string;
  hint: string;
  title?: string;
  done: boolean;
  reward?: string;
}
export interface Exhibit {
  id: string;
  title: string;
  text: string;
  round: number;
}
export interface Possession extends Exhibit {
  at: string;
  story: string;
  item: boolean;
  key: boolean;
  record?: boolean;
  proof?: boolean;
  unique?: boolean;
  forRole?: string;
}
export interface CaseView {
  gathering?: string;
  concluded?: number[];
  extension?: {
    seconds:number; after?:number; result?:{ text:string; until:number };
    vote?:{ token:string; from:number; until:number; total:number; need:number; yes:number; choice?:'yes'|'no' };
  };
  detail?: { at: string; step: number; panorama?: boolean; open: boolean; action?: 'take' | 'confirmSite'; review?:number;
    revisit?: string; needs?: string; tool?:string; tools?:string[]; spent?: boolean; quiet?: boolean; exposed?: boolean; lock: boolean };
  confirmed?: string[];
  counts?: Record<string,{ done:number; total:number }>;
  pointers?: { no:number; at:string }[];
  atlas?: { round: number; name: string; text: string; at?: string }[];
  panoramas?: string[];
  scenery?: { at: string; round: number; preview?: boolean; secondary?:boolean }[];
  receipt?: { arrange?: boolean; irreversible?: string; id: string; serial: number; from?: number };
  activities?: { no:number; at:string; text:string; when:number; current:boolean; emphasis?:boolean; spot?:'start'|'end' }[];
  offer?: { shared:boolean; title: string; token: string; from: number; to: number; until: number };
  shown?: (Exhibit & { no: number })[];
  challenge?: { id: string; at: string; question: string; digits: number; materials: string[]; mistakes: number; hint?: string; solution?: { answer:string; steps:string } };
  title?: string;
  question?: string;
  lines?: [string, string][];
  recap?: { title: string; lines: [string, string][] }[];
  line?: number;
  profile?: {
    impressions:{no:number; character:string; text:string}[];
    powers: { at: string; name: string; text: string; place: string; done:boolean; reward?: string }[];
    story: string;
    headings?: Record<number, string>;
    timeline: [string, string][];
    secret: string;
    question: string;
    tasks: Task[];
  };
  players?: { no: number; character: string; map?: string }[];
  locations?: string[];
  evidence?: Possession[];
  reports?: { round: number; text: string }[];
  collected?: number;
  call?: boolean;
  resolution?: {
    title: string; story: string; truth: string[]; culprit: number;
    tasks?: { label:string; done:boolean }[];
  };
}
