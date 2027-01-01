import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { useGameStore } from '../stores/gameStore';
import { getSocket } from '../services/socketService';
import { requestMicrophone } from '../services/microphoneService';
import { preferences } from '../utils/preferences';

export function usePushToTalk() {
  const enabled = useMediaStore(s => s.pushToTalk);
  const permitted = useGameStore(s => !s.view || !!s.view.audio.grant);
  const available = useMediaStore(s => s.isVoiceConnected && !s.amIServerMuted) && permitted;
  const held = useRef<string | number | null>(null);
  const release = useCallback(() => {
    if (held.current === null) return;
    held.current = null;
    void requestMicrophone(true);
  }, []);
  const toggle = useCallback((value: boolean) => {
    held.current = null;
    if (!useGameStore.getState().view || value) preferences.setItem('vc_muted', 'true');
    preferences.setItem('vc_ptt', String(value));
    void requestMicrophone(true);
    useMediaStore.setState({ pushToTalk: value });
  }, []);
  const hold = useCallback((id: string | number) => {
    if (!enabled || !available || !getSocket()?.connected || held.current !== null || document.hidden || document.querySelector('[aria-modal="true"]')) return;
    held.current = id;
    void requestMicrophone(false);
  }, [available, enabled]);
  const pointerDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    if (!enabled || !available || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    hold(e.pointerId);
  }, [available, enabled, hold]);
  const pointerUp = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    if (held.current === e.pointerId) release();
  }, [release]);

  useEffect(() => {
    if (!enabled || !available) return;
    const focus = (e: FocusEvent) => {
      if (!(e.target as HTMLElement).hasAttribute?.('data-ptt')) release();
    };
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.closest?.('input,select,textarea,[role="textbox"],[role="dialog"]')) return;
      if (e.code !== 'KeyV' && !(target.hasAttribute?.('data-ptt') && ['Space', 'Enter'].includes(e.code))) return;
      e.preventDefault();
      hold(e.code);
    };
    const up = (e: KeyboardEvent) => { if (e.code === held.current) release(); };
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up, true);
    document.addEventListener('visibilitychange', release);
    document.addEventListener('focusin', focus);
    window.addEventListener('blur', release);
    window.addEventListener('pagehide', release);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up, true);
      document.removeEventListener('visibilitychange', release);
      document.removeEventListener('focusin', focus);
      window.removeEventListener('blur', release);
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [enabled, available, hold, release]);
  return { enabled, toggle, pointerDown, pointerUp };
}
