import * as Tone from 'tone';
import { useMediaStore } from '../stores/mediaStore';
import { useVoiceChangerStore } from '../stores/voiceChangerStore';
import { boundedNumber, loadMicGain, loadThreshold } from '../utils/audioPreferences';
import { createNoiseSuppressor, destroyNoiseSuppressor } from './rnnoiseService';
import { connectVoiceChanger, destroyVoiceChanger, disconnectVoiceChanger, initVoiceChanger, isVoiceChangerReady } from './voiceChangerService';
import { connectVocalEnhancer, destroyVocalEnhancer, disconnectVocalEnhancer, initVocalEnhancer } from './vocalEnhancerService';
import { createDynamicsState, rmsDb, updateDynamics, type DynamicsSettings } from './voiceDynamics';
import dynamicsUrl from './voiceDynamics.worklet.ts?worker&url';
import { cleanupAllRemoteAudio } from './remoteAudioService';

let audioContext: AudioContext | null = null;
const worklets = new WeakMap<AudioContext, Promise<void>>();
let generation = 0;
let micMuted = false;
let manualGain = 1;
let threshold = -45;

function createGraph(ctx: AudioContext, stream: MediaStream) {
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 85;
  highpass.Q.value = 0.7;

  const meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  const outputMeter = ctx.createAnalyser();
  outputMeter.fftSize = meter.fftSize;
  const samples = new Float32Array(meter.fftSize);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 2;
  limiter.ratio.value = 16;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.12;
  // A browser compressor has a non-zero attack. Keep the first transient
  // bounded too, with a linear passband for ordinary speech.
  const safety = ctx.createWaveShaper();
  safety.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) <= 0.65 ? x : Math.sign(x) * (0.65 + 0.24 * Math.tanh((Math.abs(x) - 0.65) / 0.24));
  });
  const destination = ctx.createMediaStreamDestination();
  destination.channelCount = 1;
  return {
    ctx, stream, source: ctx.createMediaStreamSource(stream), highpass, meter, outputMeter, samples,
    manual: ctx.createGain(), limiter, safety, destination,
    dynamics: null as AudioWorkletNode | null,
    suppressor: null as Awaited<ReturnType<typeof createNoiseSuppressor>> | null,
    fallback: ctx.createGain(),
    fallbackTimer: 0,
  };
}

type Graph = ReturnType<typeof createGraph>;
let graph: Graph | null = null;

export function getAudioContext() { return audioContext; }

export async function initAudioContext(): Promise<AudioContext> {
  if (!audioContext || audioContext.state === 'closed') {
    try {
      audioContext = new AudioContext({ sampleRate: 48000 });
    } catch {
      audioContext = new AudioContext();
    }
    Tone.setContext(audioContext, true);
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
  g.dynamics?.disconnect();
  g.dynamics?.port.close();
  g.dynamics = null;
  const state = createDynamicsState();
  let last = g.ctx.currentTime;
  g.fallbackTimer = window.setInterval(() => {
    if (g !== graph) return;
    const now = g.ctx.currentTime;
    g.meter.getFloatTimeDomainData(g.samples);
    const target = updateDynamics(state, rmsDb(g.samples), now - last, dynamicsSettings(g));
    last = now;
    g.fallback.gain.setTargetAtTime(document.hidden ? 1 : target, now, 0.01);
  }, 40);
}

async function setupDynamics(g: Graph) {
  const { ctx } = g;
  try {
    if (!ctx.audioWorklet) throw new Error('AudioWorklet unavailable');
    let registered = worklets.get(ctx);
    if (!registered) {
      registered = ctx.audioWorklet.addModule(dynamicsUrl);
      worklets.set(ctx, registered);
    }
    await registered;
    if (graph !== g) return;
    g.dynamics = new AudioWorkletNode(ctx, 'voice-dynamics', {
      channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
      processorOptions: dynamicsSettings(g),
    });
    g.dynamics.onprocessorerror = error => {
      if (graph !== g) return;
      enableFallback(g, error);
      reconnectAudioGraph();
    };
  } catch (error) {
    enableFallback(g, error);
  }
}

async function attachSuppressor(g: Graph): Promise<boolean> {
  const state = useMediaStore.getState();
  if (g.suppressor) return true;
  try {
    const node = await createNoiseSuppressor(g.ctx);
    if (g !== graph || !useMediaStore.getState().noiseSuppressionEnabled || g.suppressor) {
      destroyNoiseSuppressor(node);
      return !!g.suppressor;
    }
    g.suppressor = node;
    node.onprocessorerror = () => {
      if (g !== graph || g.suppressor !== node) return;
      console.warn('[Audio] RNNoise failed, switching to native microphone input');
      g.suppressor = null;
      destroyNoiseSuppressor(node);
      state.setNoiseSuppressionEnabled(false);
      reconnectAudioGraph();
    };
    return true;
  } catch (error) {
    console.warn('[Audio] RNNoise unavailable', error);
    if (graph === g) state.setNoiseSuppressionEnabled(false);
    return false;
  }
}

export async function setupLocalAudioGraph(stream: MediaStream): Promise<void> {
  const session = ++generation;
  const ctx = await initAudioContext();
  if (session !== generation || ctx !== audioContext || graph) {
    stream.getTracks().forEach(track => track.stop());
    throw new Error('语音会话已变更');
  }
  const g = graph = createGraph(ctx, stream);
  threshold = loadThreshold();
  setMicGain(loadMicGain());
  setMicMute(localStorage.getItem('vc_muted') === 'true' || useMediaStore.getState().amIServerMuted);

  await Promise.all([
    setupDynamics(g),
    useMediaStore.getState().noiseSuppressionEnabled && attachSuppressor(g),
  ]);
  if (graph !== g) throw new Error('语音会话已结束');
  reconnectAudioGraph();
}

export function getProcessedStream() { return graph?.destination.stream ?? null; }
export function getMicTrack() { return graph?.stream.getAudioTracks()[0]; }

// Replace only the source. The producer keeps the same processed track and
// worklet history. On failure the last working microphone stays connected.
export function replaceMicInput(stream: MediaStream, expected: MediaStreamTrack) {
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
    updateDynamicsSettings();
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
  disconnectVocalEnhancer();
  for (const node of [source, suppressor, highpass, meter, dynamics, fallback, manual, limiter, safety, outputMeter]) node?.disconnect();

  const input = suppressor ?? source;
  if (suppressor) source.connect(suppressor);
  const enhance = useMediaStore.getState().vocalEnhancerEnabled;
  if (enhance) initVocalEnhancer();
  if (!enhance || !connectVocalEnhancer(input, highpass)) input.connect(highpass);
  highpass.connect(meter).connect(dynamics ?? fallback).connect(manual);

  const changeVoice = useVoiceChangerStore.getState().enabled;
  if (changeVoice) initVoiceChanger();
  if (changeVoice && isVoiceChangerReady()) connectVoiceChanger(manual, limiter);
  else manual.connect(limiter);
  limiter.connect(safety).connect(outputMeter).connect(destination);
}

export async function toggleNoiseSuppressor(enabled: boolean) {
  useMediaStore.getState().setNoiseSuppressionEnabled(enabled);
  const g = graph;
  if (g) {
    if (enabled) {
      if (!await attachSuppressor(g) || graph !== g) return false;
    } else {
      // The package's worklet assumes there is an input on every quantum.
      // Retire it before disconnecting; registration stays cached on the context.
      destroyNoiseSuppressor(g.suppressor);
      g.suppressor = null;
    }
    reconnectAudioGraph();
  }
  localStorage.setItem('vc_denoise_enabled', String(enabled));
  return true;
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
  destroyVoiceChanger();
  destroyVocalEnhancer();
  if (g) {
    if (g.fallbackTimer) window.clearInterval(g.fallbackTimer);
    destroyNoiseSuppressor(g.suppressor);
    if (g.dynamics) {
      g.dynamics.onprocessorerror = null;
      g.dynamics.port.close();
    }
    for (const node of [g.source, g.highpass, g.meter, g.dynamics, g.fallback, g.manual, g.limiter, g.safety, g.outputMeter]) node?.disconnect();
    for (const stream of [g.stream, g.destination.stream]) stream.getTracks().forEach(track => track.stop());
  }
  cleanupAllRemoteAudio();
  if (audioContext && audioContext.state !== 'closed') void audioContext.close();
  audioContext = null;
}
