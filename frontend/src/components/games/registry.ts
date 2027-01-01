import type { GameKind } from '../../types/game';
import type { GameSpec } from './types';
import { moon } from './moon/MoonBoard';
import { harbor } from './harbor/HarborBoard';

export const games = { moon, harbor } satisfies Record<GameKind, GameSpec>;
