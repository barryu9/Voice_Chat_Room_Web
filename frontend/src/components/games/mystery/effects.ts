import type { GameAction } from '../../../types/game';
import { sendGameAction } from '../../../services/gameService';
import { useGameStore } from '../../../stores/gameStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { useSoundStore } from '../../../stores/soundStore';

const clips = new Map<string, HTMLAudioElement>();
type Cue = 'campus-paper' | 'campus-leaves' | 'campus-latch' | 'campus-glass' | 'campus-gate'
  | 'inspect' | 'discover' | 'boards' | 'rope' | 'gong' | 'tape' | 'receiver' | 'cone';
export function investigationSound(at:string, round:number, kind:string, role:string): Cue {
  if (at.startsWith('cp')) {
    if (['cpDesk','cpKit','cpWindow'].includes(at)) return 'campus-glass';
    if (['cpLocker','cpStall','cpDrawer','cpSink','cpTank'].includes(at)) return 'campus-latch';
    if (['cpGrass','cpPit','cpPath','cpTree','cpWell'].includes(at)) return 'campus-leaves';
    return 'campus-paper';
  }
  if (kind==='power') {
    if (at==='rail') return 'boards';
    if (at==='well') return 'rope';
    if (at==='screen' && role==='singer') return 'cone';
    if (at==='desk') return 'receiver';
  }
  if (kind==='personal' && at==='projector' && role==='singer') return 'tape';
  if (kind==='uncover') {
    if (round===1 && at==='gong') return 'gong';
    if (at==='desk') return round===1 ? 'receiver' : 'tape';
  }
  return 'inspect';
}
export function clueSound(name:Cue) {
  if (document.hidden || useMediaStore.getState().isAllMuted || !useSoundStore.getState().enabled.tableAlert) return;
  let clip = clips.get(name);
  if (!clip) {
    clip = new Audio('/sounds/case-' + name + '.wav');
    clips.set(name,clip);
  }
  clip.volume = name === 'discover' ? .55 : name === 'inspect' ? .32 : .25;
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
