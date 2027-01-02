import type { GameKind } from '../types/game';

// Lightweight metadata for the lobby and room creation forms. The actual
// boards, manuals and role illustrations are loaded only after entering.
export const gameCatalog = {
  moon: { name: '月隐村', min: 6, max: 12, hook: '夜探 · 轮流发言 · 放逐' },
  harbor: { name: '雾港议会', min: 5, max: 12, hook: '情报 · 双人密谈 · 表决' },
  mystery: { name: '雨夜末场', min: 4, max: 6, hook: '剧本杀 · 新手 · 实景搜证' },
  inn: { name: '江湖客栈', min: 4, max: 4, hook: '剧本杀 · 进阶 · 江湖悬案' },
  campus: { name: '校园七大不可思议', min: 5, max: 5, hook: '剧本杀 · 中等 · 中元夜探校' },
} satisfies Record<GameKind, { name: string; min: number; max: number; hook: string }>;

export const gameKinds = Object.keys(gameCatalog) as GameKind[];
