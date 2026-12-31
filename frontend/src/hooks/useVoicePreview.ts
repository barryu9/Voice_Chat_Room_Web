import { useCallback, useEffect, useRef, useState } from 'react';
import { playSample, recordSample } from '../services/previewService';
import { useMediaStore } from '../stores/mediaStore';

export function useVoicePreview() {
  const connected = useMediaStore(s => s.isVoiceConnected);
  const [countdown, setCountdown] = useState(0);
  const [recording, setRecording] = useState(false);
  const [hasRecorded, setHasRecorded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const buffer = useRef<AudioBuffer | null>(null);
  const active = useRef<AbortController | null>(null);
  const timer = useRef<number>();

  const cancel = useCallback(() => {
    window.clearInterval(timer.current);
    active.current?.abort();
    active.current = null;
  }, []);
  const stop = useCallback(() => {
    cancel();
    setRecording(false);
    setCountdown(0);
    setPlaying(false);
  }, [cancel]);
  const reset = useCallback(() => {
    stop();
    buffer.current = null;
    setHasRecorded(false);
    setError('');
  }, [stop]);
  useEffect(() => {
    reset();
    return cancel;
  }, [connected, cancel, reset]);

  const record = useCallback(async () => {
    if (active.current) return false;
    reset();
    const controller = active.current = new AbortController();
    setRecording(true);
    try {
      const sample = await recordSample(controller.signal, () => {
        setCountdown(5);
        timer.current = window.setInterval(() => setCountdown(s => Math.max(1, s - 1)), 1000);
      });
      if (controller.signal.aborted) return false;
      buffer.current = sample;
      setHasRecorded(true);
      return true;
    } catch {
      if (!controller.signal.aborted) setError('录音失败，请检查麦克风权限和浏览器支持情况');
      return false;
    } finally {
      if (active.current === controller) stop();
    }
  }, [reset, stop]);

  const play = useCallback(async (preset?: string, gain = 1) => {
    if (!buffer.current || active.current) return;
    const controller = active.current = new AbortController();
    setPlaying(true);
    setError('');
    try {
      await playSample(buffer.current, gain, preset, controller.signal);
    } catch {
      if (!controller.signal.aborted) setError('播放失败，请重试');
    } finally {
      if (active.current === controller) stop();
    }
  }, [stop]);

  return { countdown, recording, playing, hasRecorded, error, record, play, reset, stop };
}
