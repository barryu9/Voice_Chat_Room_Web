import { measureMic } from '../utils/micCalibration';
import { useCallback, useEffect, useRef, useState } from 'react';
import { playSample, recordSample, PreviewError, type PreviewSettings } from '../services/previewService';
import { useMediaStore } from '../stores/mediaStore';

export function useVoicePreview() {
  const connected = useMediaStore(s => s.isVoiceConnected);
  const [countdown, setCountdown] = useState(0);
  const [recording, setRecording] = useState(false);
  const [deviceNoise, setDeviceNoise] = useState(false);
  const [calibration, setCalibration] = useState<ReturnType<typeof measureMic>>(null);
  const [hasRecorded, setHasRecorded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const buffer = useRef<Awaited<ReturnType<typeof recordSample>> | null>(null);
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
    setDeviceNoise(false);
    setHasRecorded(false);
    setCalibration(null);
    setError('');
  }, [stop]);
  useEffect(() => {
    reset();
    return cancel;
  }, [connected, cancel, reset]);

  const record = useCallback(async (calibrate = false) => {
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
      if (calibrate) setCalibration(measureMic(sample.buffer.getChannelData(0), sample.buffer.sampleRate,
        useMediaStore.getState().autoGainControlEnabled));
      setDeviceNoise(sample.deviceNoise);
      setHasRecorded(true);
      return true;
    } catch {
      if (!controller.signal.aborted) setError('录音失败，请检查麦克风权限和浏览器支持情况');
      return false;
    } finally {
      if (active.current === controller) stop();
    }
  }, [reset, stop]);

  const play = useCallback(async (settings: PreviewSettings) => {
    if (!buffer.current || active.current) return;
    const controller = active.current = new AbortController();
    setPlaying(true);
    setError('');
    try {
      await playSample(buffer.current, settings, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof PreviewError ? error.message : '播放失败，请重试');
    } finally {
      if (active.current === controller) stop();
    }
  }, [stop]);

  return { calibration, countdown, recording, playing, hasRecorded, deviceNoise, error, record, play, reset, stop };
}
