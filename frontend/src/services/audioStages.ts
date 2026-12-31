import type { createNoiseSuppressor } from './rnnoiseService';
import type { createVocalEnhancer } from './vocalEnhancerService';
import dynamicsUrl from './voiceDynamics.worklet.ts?worker&url';
import { createDynamicsState, rmsDb, updateDynamics, type DynamicsSettings } from './voiceDynamics';

const worklets = new WeakMap<AudioContext, Promise<void>>();
const registered = new WeakSet<AudioContext>();

export function connectInputStages(
  input: AudioNode,
  suppressor: Awaited<ReturnType<typeof createNoiseSuppressor>> | null,
  enhancer: ReturnType<typeof createVocalEnhancer> | null,
  highpass: BiquadFilterNode,
) {
  if (suppressor) {
    input.connect(suppressor.input);
    input = suppressor.output;
  }
  if (enhancer) {
    input.connect(enhancer.input);
    input = enhancer.output;
  }
  input.connect(highpass);
}

export function createHighpass(ctx: AudioContext) {
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 85;
  highpass.Q.value = 0.7;
  return highpass;
}

export function createOutputProtection(ctx: AudioContext) {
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
  return { limiter, safety };
}

export function startDynamicsFallback(
  ctx: AudioContext,
  meter: AnalyserNode,
  gain: GainNode,
  settings: () => DynamicsSettings,
) {
  const state = createDynamicsState();
  const samples = new Float32Array(meter.fftSize);
  let last = ctx.currentTime;
  return window.setInterval(() => {
    const now = ctx.currentTime;
    meter.getFloatTimeDomainData(samples);
    const target = updateDynamics(state, rmsDb(samples), now - last, settings());
    last = now;
    gain.gain.setTargetAtTime(document.hidden ? 1 : target, now, 0.01);
  }, 40);
}

export function disposeWorklet(node: AudioWorkletNode | null) {
  if (!node) return;
  node.onprocessorerror = null;
  node.port.postMessage(null);
  node.port.close();
  node.disconnect();
}

export async function createDynamicsNode(ctx: AudioContext, settings: DynamicsSettings) {
  if (!ctx.audioWorklet) throw new Error('AudioWorklet unavailable');
  let registration = worklets.get(ctx);
  if (!registration) {
    registration = ctx.audioWorklet.addModule(dynamicsUrl);
    worklets.set(ctx, registration);
  }
  try {
    await registration;
    registered.add(ctx);
  } catch (error) {
    worklets.delete(ctx);
    throw error;
  }
  return new AudioWorkletNode(ctx, 'voice-dynamics', {
    channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
    processorOptions: settings,
  });
}

// The effect always has a calibrated starting gain. On supported browsers,
// also match the user's processed level to their *own* pre-effect speech.
export function createEffectMatcher(ctx: AudioContext) {
  if (!registered.has(ctx)) return null;
  return new AudioWorkletNode(ctx, 'effect-level', {
    numberOfInputs: 2, channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
  });
}
