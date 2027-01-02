// Server projections only. Never put the private deck, raw tickets or other
// players' decisions in these types or in the UI's shared game state.
import type { CaseView, ScriptInfo, Motion } from './mystery';
export type GameKind = 'moon' | 'harbor' | 'mystery' | 'inn' | 'campus';

export interface TableSummary {
  watchLimit?: number;
  watching?: number;
  kind: GameKind;
  size: number;
  taken: number;
  practice: boolean;
  status: 'open' | 'playing' | 'end';
}

export interface Skill {
  id: string;
  title: string;
  side: string;
  text: string;
  editable?: boolean;
  unique?: boolean;
}

export interface Role {
  skill: string;
  name: string;
  side: string;
  count: number;
  limit: number;
  unique: boolean;
}

export interface GameOptions {
  edition?: string;
  interim?: boolean;
  hideChecked?: boolean;
  puzzleHelp?: boolean;
  stageTalk?: boolean;
  readTalk?: boolean;
  size: number;
  roles: Role[];
  clocks: Record<string, number>;
  runoff?: boolean;
  farewell?: boolean;
  drawAfter?: number;
  extraVoyages?: number;
  voyages?: number;
}

export interface GameSchema {
  script?: ScriptInfo;
  skills: Skill[];
  clocks: { key: string; title: string; seconds: number; min: number; max: number }[];
  presets: GameOptions[];
}

export interface Seat {
  no: number;
  nickname: string;
  userId: string;
  bot: boolean;
  alive: boolean;
  ready: boolean;
  online: boolean;
  voice: boolean;
}

export interface PersonalView {
  ghost?: boolean;
  drama?: CaseView;
  casting?: { choices:{no:number; character:string}[]; swap?:{from:number; to:number; until:number; token:string} };
  no: number;
  role?: Role;
  used?: number;
  notes?: string[];
  choice?: number;
  targets?: number[];
  allies?: number[];
  proposals?: Record<number, number>;
  tied?: number[];
  ousted?: number;
  stale?: number;
  nominee?: number;
  request?: { from: number; to: number; expires: number };
  partner?: number;
}

export type AudioScope = 'public' | 'team' | 'pair' | 'floor' | 'listen' | 'locked' | 'scene';

export interface GameView {
  watching?: number;
  motion?: Motion;
  kind: GameKind;
  id: string;
  epoch: number;
  roomId: string;
  phase: string;
  round: number;
  until: number;
  now: number;
  options: GameOptions;
  schema?: GameSchema;
  speaker: number;
  owner: number;
  seats: Seat[];
  me: PersonalView;
  log: string[];
  solo: boolean;
  objectives: { side: string; text: string }[];
  audio: { mode: AudioScope; grant?: string };
  result: null | { winner: string; reason: string; roles: { no: number; role: Role }[]; record: string[] };
}

export type GameAction =
  | { action:'finishLine'|'skipLine' }
  | { action:'extend' }
  | { action:'voteTime'; token:string; accept:boolean }
  | { action:'cast'; character:string | null }
  | { action:'swap'; target:number }
  | { action:'replySwap'; token:string; accept:boolean }
  | { action:'arrange'; at:string; step:number; serial:number; leaveOpen:boolean }
  | { action: 'passage'; step: number }
  | { action: 'inspect'; step: number; at?: string }
  | { action:'gesture'; at:string; step:number; gesture:'lens'|'tool'|'reread'|'dial'|'book'|'adjust'|'tryLock'|'putAway'|'stow' }
  | { action: 'leaveSite' | 'uncover' | 'take' | 'confirmSite' | 'personal' | 'power'; at: string; step: number; tool?: string }
  | { action: 'solve'; at: string; step: number; clue: string; answer: string }
  | { action: 'offer'; clue: string; target: number }
  | { action: 'exchange'; token: string; decision: 'accept' | 'decline' | 'cancel' }
  | { action: 'pointMap'; at: string | null }
  | { action: 'exhibit'; clue: string | null }
  | { action: 'summon' | 'conclude' | 'retractConclusion' }
  | { action: 'configure'; options: GameOptions }
  | { action: 'ready'; ready: boolean }
  | { action: 'move' | 'choose' | 'invite' | 'accept'; target: number }
  | { action: 'fill' | 'seen' | 'fast' | 'again' | 'pass' | 'dock' };
