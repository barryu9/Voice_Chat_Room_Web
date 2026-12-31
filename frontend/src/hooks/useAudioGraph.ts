import { preferences } from '../utils/preferences';
import { useCallback, useState, useEffect } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { setMicGain, setMicMute, setNoiseGateThreshold, getAudioLevel } from '../services/audioService';
import { loadMicGain } from '../utils/audioPreferences';

export function useAudioGraph() {
  const isVoiceConnected = useMediaStore(s => s.isVoiceConnected);
  const muted = useMediaStore(s => s.isMicMuted);
  const threshold = useMediaStore(s => s.noiseGateThreshold);
  const audioLevel = useMediaStore(s => s.myAudioLevel);
  const [gain, setGain] = useState(loadMicGain);

  const updateGain = useCallback((value: number) => {
    setGain(value);
    setMicGain(value);
    preferences.setItem('vc_gain', String(value));
  }, []);

  const setMuted = useCallback((value: boolean) => {
    setMicMute(value);
    useMediaStore.getState().setMicMuted(value);
    preferences.setItem('vc_muted', String(value));
  }, []);
  const toggleMute = useCallback(() => {
    const value = !useMediaStore.getState().isMicMuted;
    setMuted(value);
    return value;
  }, [setMuted]);
  const forceMute = useCallback(() => setMuted(true), [setMuted]);

  const updateThreshold = useCallback((value: number) => {
    setNoiseGateThreshold(value);
    useMediaStore.getState().setNoiseGateThreshold(value);
    preferences.setItem('vc_threshold', String(value));
  }, []);

  useEffect(() => {
    if (!isVoiceConnected) return;
    // Rendering the meter is independent of gain control and the audio thread.
    const timer = window.setInterval(() => {
      if (!document.hidden) useMediaStore.getState().setMyAudioLevel(getAudioLevel());
    }, 100);
    return () => window.clearInterval(timer);
  }, [isVoiceConnected]);

  return { gain, muted, threshold, audioLevel, updateGain, toggleMute, forceMute, updateThreshold };
}
