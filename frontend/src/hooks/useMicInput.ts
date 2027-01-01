import { useCallback, useEffect, useRef, useState } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { useUserStore } from '../stores/userStore';
import { getMicTrack, replaceMicInput, resumeAudioContext, refreshCaptureProcessing } from '../services/audioService';
import { useGameStore } from '../stores/gameStore';
import { requestMicrophone } from '../services/microphoneService';
import { setAllSinkIds } from '../services/remoteAudioService';
import { showToast } from '../components/common/Toast';
import { getAudioInputConstraints, getUserAudioStream } from '../services/captureService';
import { useDevices } from './useDevices';

export function useMicInput() {
  const devices = useDevices();
  const { enumerate, selectedInput, selectedOutput, setSelectedInput, setSelectedOutput } = devices;
  const connected = useMediaStore(s => s.isVoiceConnected);
  const echoCancellationEnabled = useMediaStore(s => s.echoCancellationEnabled);
  const [echoTransiting, setEchoTransiting] = useState(false);
  const busy = useRef(false);

  const changeInput = useCallback(async (deviceId: string, echo?: boolean) => {
    const old = getMicTrack();
    if (!old) return !useMediaStore.getState().isVoiceConnected;
    if (busy.current) return false;
    busy.current = true;
    try {
      if (echo != null && old.readyState === 'live') {
        try {
          await old.applyConstraints(getAudioInputConstraints(deviceId || undefined, { echoCancellation: echo }));
          if (old !== getMicTrack()) return false;
          const actual = old.getSettings().echoCancellation;
          if (actual === echo) return true;
        } catch {
          // Some capture backends only apply AEC on a fresh source.
        }
      }
      if (old !== getMicTrack()) return false;
      const stream = await getUserAudioStream(deviceId || undefined, { echoCancellation: echo });
      if (old !== getMicTrack()) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      const actual = stream.getAudioTracks()[0]?.getSettings().echoCancellation;
      if (echo != null && actual != null && echo !== actual) {
        stream.getTracks().forEach(track => track.stop());
        throw new Error('设备不支持此回声消除设置');
      }
      if (useGameStore.getState().view) void requestMicrophone(true);
      return await replaceMicInput(stream, old);
    } finally {
      busy.current = false;
    }
  }, []);

  const handleDeviceChange = useCallback(async (deviceId: string) => {
    try {
      if (await changeInput(deviceId)) setSelectedInput(deviceId);
    } catch {
      showToast('麦克风切换失败，请检查设备', 'error');
    }
  }, [changeInput, setSelectedInput]);

  const setEcho = useCallback(async (next: boolean) => {
    if (busy.current) return false;
    if (next === useMediaStore.getState().echoCancellationEnabled) return true;
    setEchoTransiting(true);
    try {
      if (await changeInput(selectedInput, next)) {
        useMediaStore.getState().setEchoCancellationEnabled(next);
        await refreshCaptureProcessing();
        return true;
      }
    } catch {
      showToast('回声消除切换失败，请检查设备支持情况', 'error');
    } finally {
      setEchoTransiting(false);
    }
    return false;
  }, [changeInput, selectedInput]);

  const handleEchoCancellationToggle = useCallback(() => {
    void setEcho(!echoCancellationEnabled);
  }, [setEcho, echoCancellationEnabled]);

  const handleOutputChange = useCallback(async (deviceId: string) => {
    try {
      await setAllSinkIds(deviceId);
      setSelectedOutput(deviceId);
    } catch {
      await setAllSinkIds(selectedOutput).catch(() => {});
      showToast('扬声器切换失败，请检查设备', 'error');
    }
  }, [selectedOutput, setSelectedOutput]);

  useEffect(() => {
    if (!connected) return;
    void enumerate();
    const actual = getMicTrack()?.getSettings().echoCancellation;
    if (typeof actual === 'boolean' && actual !== useMediaStore.getState().echoCancellationEnabled) {
      useMediaStore.getState().setEchoCancellationEnabled(actual);
      showToast('回声消除设置已按设备支持情况调整', 'warning');
    }
  }, [connected, enumerate]);

  useEffect(() => {
    if (!connected) return;
    let stopped = false;
    let mutedSince = 0;
    const recover = async () => {
      if (useUserStore.getState().connectionState !== 'connected') return;
      try {
        await resumeAudioContext();
        if (stopped) return;
        const track = getMicTrack();
        if (!track) return;
        if (!track.muted || !track.enabled) {
          mutedSince = 0;
          await refreshCaptureProcessing(true);
          if (stopped || track !== getMicTrack()) return;
        } else if (!mutedSince) mutedSince = Date.now();
        // Inspect the actual capture device. A healthy hidden tab needs no
        // periodic microphone restart, and a short OS interruption can recover.
        if (track.readyState === 'ended' || (mutedSince && Date.now() - mutedSince >= 3000)) {
          await changeInput(selectedInput);
          mutedSince = 0;
        }
      } catch (error) {
        console.warn('[Audio] Microphone recovery failed', error);
      }
    };
    // devicechange can fire before the new profile is fully applied.
    let settle = 0;
    const routeChanged = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(recover, 350);
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', routeChanged);
    const timer = window.setInterval(recover, 5000);
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('focus', recover);
    window.addEventListener('pageshow', recover);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(settle);
      navigator.mediaDevices?.removeEventListener?.('devicechange', routeChanged);
      document.removeEventListener('visibilitychange', recover);
      window.removeEventListener('focus', recover);
      window.removeEventListener('pageshow', recover);
    };
  }, [connected, selectedInput, changeInput]);

  return { ...devices, setEcho, echoCancellationEnabled, echoTransiting, handleDeviceChange, handleOutputChange, handleEchoCancellationToggle };
}
