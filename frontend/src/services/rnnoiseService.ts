import workletUrl from './rnnoise.worklet.ts?worker&url';
import wasmUrl from 'simple-rnnoise-wasm/rnnoise.wasm?url';

export type NoiseStrength = 'gentle' | 'strong';
const registrations = new WeakMap<AudioContext, Promise<void>>();
let compiled: Promise<WebAssembly.Module> | undefined;

async function compileNoiseModule() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('无法加载降噪模块');
  return WebAssembly.compile(await response.arrayBuffer());
}

// simple-rnnoise-wasm 1.1.0 buffers seven 128-sample blocks and has a
// 480-sample analysis delay. Alignment is regression-tested in a browser.
// An unaligned blend of the original and processed signal causes comb filtering.
export const NOISE_LATENCY_SAMPLES = 7 * 128 + 480;
const dryFraction = (strength: NoiseStrength) => strength === 'gentle' ? 0.22 : 0;

async function loadNoiseNode(ctx: AudioContext) {
  if (!ctx.audioWorklet || ctx.sampleRate !== 48000 ||
      ('renderQuantumSize' in ctx && ctx.renderQuantumSize !== 128)) {
    throw new Error('RNNoise 需要 48 kHz AudioWorklet 和 128 帧音频块');
  }
  let registration = registrations.get(ctx);
  if (!registration) {
    registration = ctx.audioWorklet.addModule(workletUrl).catch(error => {
      registrations.delete(ctx);
      throw error;
    });
    registrations.set(ctx, registration);
  }
  compiled ??= compileNoiseModule().catch(error => {
    compiled = undefined;
    throw error;
  });
  const [module] = await Promise.all([compiled, registration]);
  return module;
}

export async function createNoiseSuppressor(ctx: AudioContext, strength: NoiseStrength) {
  const module = await loadNoiseNode(ctx);
  const node = new AudioWorkletNode(ctx, 'voice-rnnoise', {
    channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
    processorOptions: { module, dryDelay: NOISE_LATENCY_SAMPLES, dryMix: dryFraction(strength) },
  });
  return {
    input: node, output: node, node,
    setStrength: (value: NoiseStrength) => node.port.postMessage(dryFraction(value)),
    dispose() {
      node.onprocessorerror = null;
      node.port.postMessage('dispose');
      node.port.close();
      node.disconnect();
    },
  };
}
