import type { GameAction } from '../../../types/game';
import { sendGameAction } from '../../../services/gameService';
import { useGameStore } from '../../../stores/gameStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { useSoundStore } from '../../../stores/soundStore';

const clips = new Map<string, HTMLAudioElement>();
export function clueSound(name:'inspect'|'discover') {
  if (document.hidden || useMediaStore.getState().isAllMuted || !useSoundStore.getState().enabled.tableAlert) return;
  let clip = clips.get(name);
  if (!clip) {
    clip = new Audio('/sounds/case-' + name + '.wav');
    clips.set(name,clip);
  }
  clip.volume = name === 'inspect' ? .32 : .55;
  clip.currentTime = 0;
  void clip.play().catch(() => { /* A click can unlock later sounds. */ });
}

// Gestures are optional. Never occupy the pending slot for an actual investigation.
let lastSignal = -Infinity;
export function gesture(code:Extract<GameAction,{action:'gesture'}>['gesture']) {
  const {view} = useGameStore.getState();
  const detail = view?.me.drama?.detail;
  if (!view || !detail || performance.now()-lastSignal < 415) return;
  lastSignal = performance.now();
  void sendGameAction(view,{ action:'gesture', gesture:code, at:detail.at, step:detail.step })
    .catch(() => { /* The player may have left the illustration already. */ });
}
