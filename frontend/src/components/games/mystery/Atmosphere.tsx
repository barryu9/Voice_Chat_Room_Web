import { useEffect, useRef, useState } from 'react';
import { Music, Music2 } from 'lucide-react';
import { useMediaStore } from '../../../stores/mediaStore';
import type { GameView } from '../../../types/game';
import { clueSound } from './effects';
import { Tool } from '../shared/Primitives';

const key = 'vc_mystery_music';

export function Atmosphere({ game }: { game: GameView }) {
  const [enabled, set] = useState(() => {
    try { return localStorage.getItem(key) !== 'off'; } catch { return true; }
  });
  const silent = useMediaStore(s => s.isAllMuted);
  const ref = useRef<HTMLAudioElement>(null);
  const muted = !enabled || silent || ['discuss','end','lobby','countdown'].includes(game.phase);
  const gate = game.kind === 'campus' && (game.phase === 'gather' ||
    (game.phase === 'opening' && game.me.drama?.line === 2));
  const played = useRef(false);
  useEffect(() => {
    if (gate && !played.current && !muted) clueSound('campus-gate');
    played.current = gate;
  },[gate,muted]);
  const low = game.phase === 'explore' || !!game.speaker;
  useEffect(() => {
    const track = ref.current!;
    function sync() {
      if (muted || document.hidden) track.pause();
      else if (track.paused) {
        track.volume = low ? .07 : .22;
        void track.play().catch(() => { /* Browsers can require a gesture after reconnecting. */ });
      } else track.volume = low ? .07 : .22;
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('pointerdown', sync);
    document.addEventListener('keydown', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.removeEventListener('pointerdown', sync);
      document.removeEventListener('keydown', sync);
      track.pause();
    };
  }, [muted, low]);
  return <>
    <audio ref={ref} loop preload="none" src={'/sounds/mystery-' + (game.kind === 'mystery' ? 'rain' : game.kind) + '.mp3'} />
    <Tool title={enabled ? '关闭背景音乐' : '开启背景音乐'} active={enabled} onClick={() => {
      try { localStorage.setItem(key, enabled ? 'off' : 'on'); } catch { /* session only */ }
      set(!enabled);
    }}>{enabled ? <Music /> : <Music2 />}</Tool>
  </>;
}
