import { preferences } from '../utils/preferences';
import { useCallback, useState, useEffect } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { setMicGain, setNoiseGateThreshold, getAudioLevel } from '../services/audioService';
import { loadMicGain } from '../utils/audioPreferences';

export function useAudioGraph() {
  const isVoiceConnected = useMediaStore(s => s.isVoiceConnected);
  const native = useMediaStore(s => s.headsetCompatibility);
  const muted = useMediaStore(s => s.isMicMuted);
  const threshold = useMediaStore(s => s.noiseGateThreshold);
  const audioLevel = useMediaStore(s => s.myAudioLevel);
  const [gain, setGain] = useState(loadMicGain);

  const updateGain = useCallback((value: number) => {
    setGain(value);
    setMicGain(value);
    preferences.setItem('vc_gain', String(value));
  }, []);

  const updateThreshold = useCallback((value: number) => {
    setNoiseGateThreshold(value);
    useMediaStore.getState().setNoiseGateThreshold(value);
    preferences.setItem('vc_threshold', String(value));
  }, []);

  useEffect(() => {
    if (!isVoiceConnected) return;
    // Native capture must not open a Web Audio path just to drive a level meter.
    if (native) {
      let stopped = false;
      let timer = 0;
      const poll = async () => {
        const { producer, isMicMuted } = useMediaStore.getState();
        let db = -100;
        if (producer && !producer.closed && !isMicMuted && !document.hidden) {
          try {
            const report = await producer.getStats();
            report.forEach(row => {
              if (row.type === 'media-source' && row.kind === 'audio' &&
                  (!row.trackIdentifier || row.trackIdentifier === producer.track?.id) && row.audioLevel > 0) {
                db = Math.max(-100, Math.min(0, 20 * Math.log10(row.audioLevel)));
              }
            });
          } catch { /* A native meter is optional. */ }
        }
        if (stopped) return;
        const current = useMediaStore.getState();
        current.setMyAudioLevel(!current.isMicMuted && current.producer === producer ? db : -100);
        timer = window.setTimeout(poll, 200);
      };
      void poll();
      return () => { stopped = true; window.clearTimeout(timer); };
    }
    // Rendering the meter is independent of gain control and the audio thread.
    const timer = window.setInterval(() => {
      if (!document.hidden) useMediaStore.getState().setMyAudioLevel(getAudioLevel());
    }, 100);
    return () => window.clearInterval(timer);
  }, [isVoiceConnected, native]);

  return { gain, muted, threshold, audioLevel, updateGain, updateThreshold };
}
