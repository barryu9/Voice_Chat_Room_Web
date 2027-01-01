import type { ComponentType, ReactNode } from 'react';
import type { GameAction, GameOptions, GameView } from '../../types/game';
import type { Channel } from '../../utils/constants';

export interface VoicePanel {
  controls: ReactNode;
  connected: boolean;
  connecting: boolean;
  reconnecting: boolean;
  join: () => void;
  leave: () => void;
  diagnose: () => void;
}

export interface RoomProps {
  game: GameView;
  channel?: Channel;
  voice: VoicePanel;
  onShare: () => void;
  onLeave: () => void;
}

export type Chapter = [title: string, body: string];
export type SkillPage = { story: string; rule: string; example: string; advice: string };
export interface Manual {
  title: string;
  story: Chapter[];
  play: Chapter[];
  wiki: Chapter[];
  roles: Record<string, SkillPage>;
}

export interface TargetMode {
  seats: number[];
  verb: string;
  skip?: string;
  invite?: boolean;
  binary?: [no: string, yes: string];
}

export interface GameSpec {
  Rules?: ComponentType<{ table: TableController }>;
  Identity?: ComponentType<{ table: TableController }>;
  Almanac?: ComponentType<{ table: TableController }>;
  Verdict?: ComponentType<{ table: TableController }>;
  // UI-side public descriptions only. Eligibility and results always come
  // from a projected server snapshot.
  Board: ComponentType<BoardProps>;
  SpecialAction?: ComponentType<{ table: TableController }>;
  phases: Record<string, string>;
  dark: (game: GameView) => boolean;
  guide: (game: GameView) => string;
  targets: (game: GameView) => TargetMode | undefined;
  roundName: (game: GameView) => string;
  progress?: (game: GameView) => string;
  options: (options: GameOptions) => string;
  ExtraRules?: ComponentType<{ options: GameOptions; change: (options: GameOptions) => void }>;
  manual: Manual;
  icons: Record<string, number>;
  columns: number;
}

export type Dialog = 'rules' | 'record' | 'leave' | 'members' | 'identity' | 'mark' | 'complete' | 'menu' | 'bag' | 'roster' | 'investigation';
export type Mark = { role: string; note: string };
export interface TableController {
  game: GameView;
  spec: GameSpec;
  voice: VoicePanel;
  status: string;
  guide: string;
  busy: boolean;
  mode?: TargetMode;
  selected?: number;
  select: (no: number) => void;
  confirm: () => void;
  send: (command: GameAction) => Promise<boolean>;
  mobile: boolean;
  dialog: Dialog | null;
  open: (name: Dialog | null) => void;
  mark: (no: number) => void;
  marks: Record<number, Mark>;
  handbook: () => void;
  share: () => void;
}

export interface BoardProps {
  table: TableController;
  center: ReactNode;
}
