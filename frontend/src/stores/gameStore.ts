import { create } from 'zustand';
import type { GameView } from '../types/game';
import type { Motion } from '../types/mystery';

interface GameStore {
  view: GameView | null;
  motion: Motion | null;
  move: (motion: Motion) => void;
  receivedAt: number;
  automatic: boolean;
  heldGrant?: string;
  setAutomatic: (enabled: boolean) => void;
  accept: (view: GameView) => void;
  clear: () => void;
}

export const useGameStore = create<GameStore>(set => ({
  view: null, motion: null, receivedAt: 0, automatic: false,
  move: motion => set(state => {
    const last = state.motion;
    return last && last.id === motion.id && last.epoch === motion.epoch &&
      last.map === motion.map && last.serial < motion.serial ? { motion } : state;
  }),
  setAutomatic: automatic => set({ automatic }),
  accept: incoming => set(({ view, automatic, heldGrant }) => {
    const same = view?.roomId === incoming.roomId && view.id === incoming.id;
    // Never take a microphone from a private conversation straight back
    // onto the open deck. Require a fresh choice after a change in audience.
    const leavingCabin = view?.audio.mode === 'pair' && incoming.audio.mode !== 'pair';
    return {
      view: { ...incoming, schema: incoming.schema ?? (same ? view.schema : undefined) },
      motion: incoming.motion ?? null,
      heldGrant: same && heldGrant === incoming.audio.grant ? heldGrant : undefined,
      receivedAt: performance.now(),
      automatic: same && automatic && !leavingCabin && incoming.phase !== 'end',
    };
  }),
  clear: () => set({ view: null, motion: null, receivedAt: 0, automatic: false, heldGrant: undefined }),
}));
