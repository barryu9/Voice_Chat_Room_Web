import type { GameKind } from '../types/game';

// Lightweight metadata for the lobby and room creation forms. The actual
// boards, manuals and role illustrations are loaded only after entering.
export const gameCatalog = {
  moon: { name: '月隐村', min: 6, max: 12, hook: '夜探 · 轮流发言 · 放逐' },
  harbor: { name: '雾港议会', min: 5, max: 12, hook: '情报 · 双人密谈 · 表决' },
} satisfies Record<GameKind, { name: string; min: number; max: number; hook: string }>;

export const gameKinds = Object.keys(gameCatalog) as GameKind[];
