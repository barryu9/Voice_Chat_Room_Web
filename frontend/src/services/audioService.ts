import { preferences } from '../utils/preferences';
import * as Tone from 'tone';
import { useMediaStore } from '../stores/mediaStore';
import { useVoiceChangerStore } from '../stores/voiceChangerStore';
import { boundedNumber, loadMicGain, loadThreshold } from '../utils/audioPreferences';
import { createNoiseSuppressor, type NoiseStrength } from './rnnoiseService';
import { connectVoiceChanger, destroyVoiceChanger, disconnectVoiceChanger } from './voiceChangerService';
import { createVocalEnhancer } from './vocalEnhancerService';
import { rmsDb, type DynamicsSettings } from './voiceDynamics';
import { connectInputStages, createDynamicsNode, createHighpass, createOutputProtection, disposeWorklet, startDynamicsFallback } from './audioStages';
import { cleanupAllRemoteAudio } from './remoteAudioService';

let audioContext: AudioContext | null = null;
let generation = 0;
let micMuted = false;
let manualGain = 1;
let threshold = -45;

function createGraph(ctx: AudioContext, stream: MediaStream) {
  const highpass = createHighpass(ctx);
  const meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  const outputMeter = ctx.createAnalyser();
  outputMeter.fftSize = meter.fftSize;
  const samples = new Float32Array(meter.fftSize);
  const { limiter, safety } = createOutputProtection(ctx);
  const destination = ctx.createMediaStreamDestination();
  destination.channelCount = 1;
  return {
    ctx, stream, source: ctx.createMediaStreamSource(stream), capture: stream.getAudioTracks()[0].getSettings(),
    highpass, meter, outputMeter, samples,
    manual: ctx.createGain(), limiter, safety, destination,
    dynamics: null as AudioWorkletNode | null,
    enhancer: null as ReturnType<typeof createVocalEnhancer> | null,
    suppressor: null as Awaited<ReturnType<typeof createNoiseSuppressor>> | null,
    fallback: ctx.createGain(),
    fallbackTimer: 0,
  };
}

type Graph = ReturnType<typeof createGraph>;
let graph: Graph | null = null;
// A separate, explicit mode. Never fall back to an unprocessed voice on effect failure.
let direct: MediaStream | null = null;

export function getAudioContext() { return audioContext; }

export async function initAudioContext(): Promise<AudioContext> {
  if (!audioContext || audioContext.state === 'closed') {
    try {
      audioContext = new AudioContext({ sampleRate: 48000 });
    } catch {
      audioContext = new AudioContext();
    }
    Tone.setContext(audioContext, true);
    // Live microphone effects need the pitch LFO immediately. Tone's default
    // 100 ms scheduling lead is for sequences and delays the first syllable.
    Tone.getContext().lookAhead = 0;
  }
  const ctx = audioContext;
  await resumeAudioContext();
  return ctx;
}

export async function resumeAudioContext() {
  if (!audioContext || ['running', 'closed'].includes(audioContext.state)) return;
  const ctx = audioContext;
  // Some browsers leave resume() pending until a fresh user gesture.
  let timer: number | undefined;
  try {
    await Promise.race([
      ctx.resume(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('浏览器暂停了音频，请点击加入语音重试')), 5000);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

function dynamicsSettings(g: Graph): DynamicsSettings {
  const state = useMediaStore.getState();
  return {
    autoGain: state.autoGainControlEnabled,
    echoCancellation: g.stream.getAudioTracks()[0]?.getSettings().echoCancellation ?? state.echoCancellationEnabled,
    threshold, manualGain, muted: micMuted,
  };
}

export function updateDynamicsSettings() {
  if (graph?.dynamics) graph.dynamics.port.postMessage(dynamicsSettings(graph));
}

function enableFallback(g: Graph, error: unknown) {
  if (graph !== g || g.fallbackTimer) return;
  console.warn('[Audio] Using analyser fallback for voice dynamics', error);
  disposeWorklet(g.dynamics);
  g.dynamics = null;
  g.fallbackTimer = startDynamicsFallback(g.ctx, g.meter, g.fallback, () => dynamicsSettings(g));
}

async function setupDynamics(g: Graph) {
  const { ctx } = g;
  try {
    const dynamics = await createDynamicsNode(ctx, dynamicsSettings(g));
    if (graph !== g) {
      disposeWorklet(dynamics);
      return;
    }
    g.dynamics = dynamics;
    updateDynamicsSettings();
    g.dynamics.onprocessorerror = error => {
      if (graph !== g) return;
      enableFallback(g, error);
      reconnectAudioGraph();
    };
  } catch (error) {
    enableFallback(g, error);
  }
}

function retireSuppressor(g: Graph) {
  g.suppressor?.dispose();
  g.suppressor = null;
}

async function syncSuppression(g: Graph): Promise<boolean> {
  const state = useMediaStore.getState();
  const native = g.stream.getAudioTracks()[0]?.getSettings().noiseSuppression === true;
  if (native || !state.noiseSuppressionEnabled) {
    retireSuppressor(g);
    state.setNoiseStatus(native ? 'device' : 'idle');
    return true;
  }
  if (g.suppressor) return true;
  const unavailable = () => {
    state.setNoiseStatus('unavailable');
    state.setNoiseSuppressionEnabled(false);
  };
  try {
    const stage = await createNoiseSuppressor(g.ctx, state.noiseStrength);
    if (g !== graph || !useMediaStore.getState().noiseSuppressionEnabled || g.suppressor ||
        getMicTrack()?.getSettings().noiseSuppression) {
      stage.dispose();
      return !!g.suppressor;
    }
    stage.setStrength(useMediaStore.getState().noiseStrength);
    g.suppressor = stage;
    stage.node.onprocessorerror = () => {
      if (g !== graph || g.suppressor !== stage) return;
      console.warn('[Audio] RNNoise failed, switching to native microphone input');
      retireSuppressor(g);
      unavailable();
      reconnectAudioGraph();
    };
    state.setNoiseStatus('running');
    return true;
  } catch (error) {
    console.warn('[Audio] RNNoise unavailable', error);
    if (graph === g && !g.suppressor && useMediaStore.getState().noiseSuppressionEnabled) unavailable();
    return false;
  }
}

// A Bluetooth profile switch can change the input behind a still-live track.
// Rebind only the source when its format changes. Keep the sender, mute and effects intact.
export async function refreshCaptureProcessing(onlyIfChanged = false) {
  const g = graph;
  const track = getMicTrack();
  if (!track || track.readyState !== 'live') return;
  const settings = track.getSettings();
  if (!g) {
    const state = useMediaStore.getState();
    const status = settings.noiseSuppression ? 'device' : 'idle';
    if (direct && state.noiseStatus !== status) state.setNoiseStatus(status);
    return;
  }
  const before = g.capture;
  const formatChanged = before.deviceId !== settings.deviceId || before.groupId !== settings.groupId ||
    before.sampleRate !== settings.sampleRate || before.channelCount !== settings.channelCount;
  if (onlyIfChanged && !formatChanged && before.noiseSuppression === settings.noiseSuppression &&
      before.echoCancellation === settings.echoCancellation) return;
  if (formatChanged) {
    try {
      const next = g.ctx.createMediaStreamSource(g.stream);
      const enhancer = useMediaStore.getState().vocalEnhancerEnabled ? g.enhancer : null;
      next.connect(g.suppressor?.input ?? enhancer?.input ?? g.highpass);
      g.source.disconnect();
      g.source = next;
    } catch (error) {
      // Keep the current source and still honour changes to native processing.
      console.warn('[Audio] Could not refresh capture source', error);
    }
  }
  g.capture = settings;
  updateDynamicsSettings();
  const previous = g.suppressor;
  await syncSuppression(g);
  if (graph === g && previous !== g.suppressor) reconnectAudioGraph();
}

export async function setupLocalAudioGraph(stream: MediaStream): Promise<void> {
  const session = ++generation;
  if (useMediaStore.getState().headsetCompatibility) {
    if (graph || direct || useVoiceChangerStore.getState().enabled) {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('兼容模式不能与变声器同时使用，请检查麦克风设置');
    }
    const state = useMediaStore.getState();
    // A previous local preview may have left an output context open.
    closeAudioContext();
    direct = stream;
    setMicMute(state.pushToTalk || state.isMicMuted || state.amIServerMuted);
    await refreshCaptureProcessing();
    return;
  }
  const ctx = await initAudioContext();
  if (session !== generation || ctx !== audioContext || graph || direct) {
    stream.getTracks().forEach(track => track.stop());
    throw new Error('语音会话已变更');
  }
  const g = graph = createGraph(ctx, stream);
  threshold = loadThreshold();
  setMicGain(loadMicGain());
  const media = useMediaStore.getState();
  setMicMute(media.pushToTalk || media.isMicMuted || media.amIServerMuted);

  await Promise.all([
    setupDynamics(g),
    syncSuppression(g),
  ]);
  if (graph !== g) throw new Error('语音会话已结束');
  reconnectAudioGraph();
}

export function getProcessedStream() { return graph?.destination.stream ?? null; }
export function getMicTrack() { return (direct ?? graph?.stream)?.getAudioTracks()[0]; }
export function getPublishTrack() { return (direct ?? getProcessedStream())?.getAudioTracks()[0]; }
export function usingDirectCapture() { return !!direct; }

// A new native track must start silent. The caller disables mediasoup's track
// toggling for this mode so only the current mic/grant state can open it.
async function replaceDirectInput(stream: MediaStream, expected: MediaStreamTrack) {
  const { producer } = useMediaStore.getState();
  const track = stream.getAudioTracks()[0];
  const previous = direct;
  let installed = false;
  try {
    if (!previous || !track || !producer || producer.closed || producer.track !== expected) return false;
    track.enabled = false;
    await producer.replaceTrack({ track });
    const state = useMediaStore.getState();
    if (direct !== previous || producer !== state.producer || producer.closed) return false;
    direct = stream;
    installed = true;
    setMicMute(micMuted || state.isMicMuted || state.amIServerMuted);
    previous.getTracks().forEach(t => t.stop());
    await refreshCaptureProcessing();
    return true;
  } finally {
    if (!installed) stream.getTracks().forEach(t => t.stop());
  }
}

// Replace only the source. The producer keeps the same processed track and
// worklet history. On failure the last working microphone stays connected.
export function replaceMicInput(stream: MediaStream, expected: MediaStreamTrack) {
  if (direct && getMicTrack() === expected) return replaceDirectInput(stream, expected);
  const g = graph;
  if (!g || getMicTrack() !== expected) {
    stream.getTracks().forEach(track => track.stop());
    return false;
  }
  const previous = g.source;
  try {
    const source = g.ctx.createMediaStreamSource(stream);
    g.source = source;
    reconnectAudioGraph();
    previous.disconnect();
    g.stream.getTracks().forEach(track => track.stop());
    g.stream = stream;
    g.capture = stream.getAudioTracks()[0].getSettings();
    void refreshCaptureProcessing();
    return true;
  } catch (error) {
    g.source.disconnect();
    g.source = previous;
    stream.getTracks().forEach(track => track.stop());
    reconnectAudioGraph();
    throw error;
  }
}

export function reconnectAudioGraph() {
  if (!graph) return;
  const { source, suppressor, highpass, meter, dynamics, fallback, manual, limiter, safety, outputMeter, destination } = graph;
  disconnectVoiceChanger();
  graph.enhancer?.output.disconnect();
  for (const node of [source, suppressor?.output, highpass, meter, dynamics, fallback, manual, limiter, safety, outputMeter]) node?.disconnect();

  const enhance = useMediaStore.getState().vocalEnhancerEnabled;
  if (enhance) graph.enhancer ??= createVocalEnhancer(graph.ctx);
  connectInputStages(source, suppressor, enhance ? graph.enhancer : null, highpass);
  highpass.connect(meter).connect(dynamics ?? fallback).connect(manual);

  const changeVoice = useVoiceChangerStore.getState().enabled;
  if (changeVoice) {
    // Never publish an unprocessed stream when the requested preset fails.
    connectVoiceChanger(graph.ctx, manual, limiter);
  } else {
    destroyVoiceChanger();
    manual.connect(limiter);
  }
  limiter.connect(safety).connect(outputMeter).connect(destination);
}

export async function toggleNoiseSuppressor(enabled: boolean) {
  useMediaStore.getState().setNoiseSuppressionEnabled(enabled);
  const g = graph;
  if (g) {
    if (!await syncSuppression(g) || graph !== g) return false;
    reconnectAudioGraph();
  }
  preferences.setItem('vc_denoise_enabled', String(enabled));
  return true;
}

export function setNoiseStrength(strength: NoiseStrength) {
  useMediaStore.getState().setNoiseStrength(strength);
  graph?.suppressor?.setStrength(strength);
}

export function toggleVocalEnhancer(enabled: boolean) {
  useMediaStore.getState().setVocalEnhancerEnabled(enabled);
  reconnectAudioGraph();
}

export function setMicGain(value: number) {
  manualGain = boundedNumber(value, 1, 0, 4);
  if (graph) graph.manual.gain.value = micMuted ? 0 : manualGain;
  updateDynamicsSettings();
}

export function setMicMute(muted: boolean) {
  micMuted = muted;
  if (direct) for (const track of direct.getAudioTracks()) track.enabled = !muted;
  if (graph) {
    graph.manual.gain.value = muted ? 0 : manualGain;
    // Silence any tail from the voice changer as well.
    for (const track of graph.destination.stream.getAudioTracks()) track.enabled = !muted;
  }
  updateDynamicsSettings();
}

export function setNoiseGateThreshold(db: number) {
  threshold = boundedNumber(db, -45, -60, -30);
  updateDynamicsSettings();
}

export function getAudioLevel(): number {
  if (!graph || micMuted) return -100;
  graph.outputMeter.getFloatTimeDomainData(graph.samples);
  return rmsDb(graph.samples);
}

export function destroyAudioGraph() {
  ++generation;
  const g = graph;
  graph = null;
  if (direct) {
    direct.getTracks().forEach(t => t.stop());
    direct = null;
    useMediaStore.getState().setNoiseStatus('idle');
  }
  destroyVoiceChanger();
  g?.enhancer?.dispose();
  if (g) {
    if (g.fallbackTimer) window.clearInterval(g.fallbackTimer);
    retireSuppressor(g);
    useMediaStore.getState().setNoiseStatus('idle');
    disposeWorklet(g.dynamics);
    for (const node of [g.source, g.highpass, g.meter, g.dynamics, g.fallback, g.manual, g.limiter, g.safety, g.outputMeter]) node?.disconnect();
    for (const stream of [g.stream, g.destination.stream]) stream.getTracks().forEach(track => track.stop());
  }
  cleanupAllRemoteAudio();
  closeAudioContext();
}

function closeAudioContext() {
  if (audioContext && audioContext.state !== 'closed') void audioContext.close();
  audioContext = null;
}
