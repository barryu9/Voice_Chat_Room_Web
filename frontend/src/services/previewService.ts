import type { VoiceSettings } from '../utils/customVoice';
import { preferences } from '../utils/preferences';
import { useMediaStore } from '../stores/mediaStore';
import { loadMicGain } from '../utils/audioPreferences';
import { getUserAudioStream } from './captureService';
import { createVoiceEffect } from './voiceChangerService';
import { createNoiseSuppressor, type NoiseStrength } from './rnnoiseService';
import { createVocalEnhancer } from './vocalEnhancerService';
import { connectInputStages, createDynamicsNode, createHighpass, createOutputProtection,
  disposeWorklet, startDynamicsFallback } from './audioStages';
import { getMicTrack, initAudioContext } from './audioService';

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

interface Sample {
  buffer: AudioBuffer;
  deviceNoise: boolean;
  echoCancellation: boolean;
}

export async function recordSample(signal: AbortSignal, onStart: () => void): Promise<Sample> {
  if (typeof MediaRecorder === 'undefined') throw new Error('浏览器不支持录音');
  const ctx = await initAudioContext();
  signal.throwIfAborted();
  // A clone can be stopped without disturbing the microphone feeding the call.
  const current = getMicTrack();
  const stream = current?.readyState === 'live' ? new MediaStream([current.clone()])
    : await getUserAudioStream(preferences.getItem('vc_selected_input') || undefined);
  try {
    signal.throwIfAborted();
    const settings = stream.getAudioTracks()[0].getSettings();
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const blob = await new Promise<Blob>((resolve, reject) => {
      const stop = () => {
        if (recorder.state !== 'inactive') recorder.stop();
        stopTracks(stream);
      };
      const cleanup = () => {
        signal.removeEventListener('abort', cancel);
        window.clearTimeout(timer);
      };
      const cancel = () => {
        cleanup();
        stop();
        reject(signal.reason);
      };
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        cleanup();
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorder.onerror = () => {
        cleanup();
        reject(new Error('录音失败'));
      };
      recorder.start();
      const timer = window.setTimeout(stop, 5000);
      signal.addEventListener('abort', cancel, { once: true });
      onStart();
    });
    signal.throwIfAborted();
    if (!blob.size) throw new Error('未录到声音');
    return {
      buffer: await ctx.decodeAudioData(await blob.arrayBuffer()),
      deviceNoise: settings.noiseSuppression === true,
      echoCancellation: settings.echoCancellation ?? useMediaStore.getState().echoCancellationEnabled,
    };
  } finally {
    stopTracks(stream);
  }
}

export interface PreviewSettings {
  presetId?: string;
  custom?: VoiceSettings;
  gain?: number;
  threshold?: number;
  noise: NoiseStrength | 'off';
}

export class PreviewError extends Error {}

export async function playSample(sample: Sample, options: PreviewSettings, signal: AbortSignal) {
  const ctx = await initAudioContext();
  signal.throwIfAborted();
  const state = useMediaStore.getState();
  const gain = options.gain ?? loadMicGain();
  const source = ctx.createBufferSource();
  const highpass = createHighpass(ctx);
  const volume = ctx.createGain();
  const meter = ctx.createAnalyser();
  const fallback = ctx.createGain();
  const { limiter, safety } = createOutputProtection(ctx);
  const settings = {
    autoGain: state.autoGainControlEnabled, manualGain: gain, threshold: options.threshold ?? state.noiseGateThreshold,
    echoCancellation: sample.echoCancellation, muted: false,
  };
  let timer: number | undefined;
  let tail: number | undefined;
  let dynamics: AudioWorkletNode | null = null;
  let effect: ReturnType<typeof createVoiceEffect> | null = null;
  let suppression: Awaited<ReturnType<typeof createNoiseSuppressor>> | null = null;
  let enhancer: ReturnType<typeof createVocalEnhancer> | null = null;
  let finish: (() => void) | undefined;
  const stop = () => finish?.();

  try {
    source.buffer = sample.buffer;
    volume.gain.value = gain;
    try {
      dynamics = await createDynamicsNode(ctx, settings);
    } catch {
      timer = startDynamicsFallback(ctx, meter, fallback, () => settings);
    }
    signal.throwIfAborted();
    if (options.noise !== 'off' && !sample.deviceNoise) {
      try {
        suppression = await createNoiseSuppressor(ctx, options.noise);
      } catch {
        throw new PreviewError('无法加载降噪，请关闭降噪后重试');
      }
    }
    signal.throwIfAborted();
    if (state.vocalEnhancerEnabled) enhancer = createVocalEnhancer(ctx);
    connectInputStages(source, suppression, enhancer, highpass);
    highpass.connect(meter).connect(dynamics ?? fallback).connect(volume);
    if (options.presetId) {
      effect = createVoiceEffect(ctx, options.presetId, options.custom);
      volume.connect(effect.input);
      effect.output.connect(limiter);
    } else volume.connect(limiter);
    // The sample can reach only the local output, never the producer.
    limiter.connect(safety).connect(ctx.destination);

    await new Promise<void>((resolve, reject) => {
      finish = resolve;
      const fail = () => reject(new PreviewError('试听处理失败，已停止播放'));
      if (suppression) suppression.node.onprocessorerror = fail;
      if (dynamics) dynamics.onprocessorerror = fail;
      source.onended = () => { tail = window.setTimeout(resolve, effect ? 650 : 100); };
      signal.addEventListener('abort', stop, { once: true });
      source.start();
    });
  } finally {
    signal.removeEventListener('abort', stop);
    window.clearInterval(timer);
    window.clearTimeout(tail);
    source.onended = null;
    try { source.stop(); } catch { /* loading cancelled before start */ }
    for (const node of [source, highpass, volume, meter, fallback, limiter, safety]) node.disconnect();
    disposeWorklet(dynamics);
    suppression?.dispose();
    enhancer?.dispose();
    effect?.dispose();
  }
}
