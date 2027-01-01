import { create } from 'zustand';
import type { GameView } from '../types/game';

interface GameStore {
  view: GameView | null;
  receivedAt: number;
  automatic: boolean;
  setAutomatic: (enabled: boolean) => void;
  accept: (view: GameView) => void;
  clear: () => void;
}

export const useGameStore = create<GameStore>(set => ({
  view: null, receivedAt: 0, automatic: false,
  setAutomatic: automatic => set({ automatic }),
  accept: incoming => set(({ view, automatic }) => {
    const same = view?.roomId === incoming.roomId && view.id === incoming.id;
    // Never take a microphone from a private conversation straight back
    // onto the open deck. Require a fresh choice after a change in audience.
    const leavingCabin = view?.audio.mode === 'pair' && incoming.audio.mode !== 'pair';
    return {
      view: { ...incoming, schema: incoming.schema ?? (same ? view.schema : undefined) },
      receivedAt: performance.now(),
      automatic: same && automatic && !leavingCabin && incoming.phase !== 'end',
    };
  }),
  clear: () => set({ view: null, receivedAt: 0, automatic: false }),
}));
