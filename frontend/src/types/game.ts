// Server projections only. Never put the private deck, raw tickets or other
// players' decisions in these types or in the UI's shared game state.
export type GameKind = 'moon' | 'harbor';

export interface TableSummary {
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

export type AudioScope = 'public' | 'team' | 'pair' | 'floor' | 'listen' | 'locked';

export interface GameView {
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
  | { action: 'configure'; options: GameOptions }
  | { action: 'ready'; ready: boolean }
  | { action: 'move' | 'choose' | 'invite' | 'accept'; target: number }
  | { action: 'fill' | 'seen' | 'fast' | 'again' | 'pass' | 'dock' };
