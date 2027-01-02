import type { GameKind } from '../../types/game';
import type { GameSpec } from './types';
import { moon } from './moon/MoonBoard';
import { harbor } from './harbor/HarborBoard';
import { campus, inn, mystery } from './mystery/MysteryBoard';

export const games: Record<GameKind, GameSpec> = { moon, harbor, mystery, inn, campus };
