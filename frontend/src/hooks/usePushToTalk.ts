import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { getSocket } from '../services/socketService';
import { setMicMute } from '../services/audioService';
import { EVENTS } from '../utils/constants';
import { preferences } from '../utils/preferences';

// A held key is transient. Never persist an open mic for the next session.
function transmit(muted: boolean) {
  const media = useMediaStore.getState();
  if (!muted && (!media.isVoiceConnected || media.amIServerMuted || !getSocket()?.connected)) return;
  setMicMute(muted);
  media.setMicMuted(muted);
  if (media.isVoiceConnected && getSocket()?.connected) getSocket()?.emit(EVENTS.CLIENT.USER_MUTE_SELF, { muted });
}

export function usePushToTalk() {
  const enabled = useMediaStore(s => s.pushToTalk);
  const available = useMediaStore(s => s.isVoiceConnected && !s.amIServerMuted);
  const held = useRef<string | number | null>(null);
  const release = useCallback(() => {
    if (held.current === null) return;
    held.current = null;
    transmit(true);
  }, []);
  const toggle = useCallback((value: boolean) => {
    held.current = null;
    preferences.setItem('vc_muted', 'true');
    preferences.setItem('vc_ptt', String(value));
    transmit(true);
    useMediaStore.setState({ pushToTalk: value });
  }, []);
  const hold = useCallback((id: string | number) => {
    if (!enabled || !available || held.current !== null || document.hidden || document.querySelector('[aria-modal="true"]')) return;
    held.current = id;
    transmit(false);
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
