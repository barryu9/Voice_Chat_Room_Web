import workletUrl from 'simple-rnnoise-wasm/rnnoise.worklet.js?url&no-inline';
import wasmUrl from 'simple-rnnoise-wasm/rnnoise.wasm?url';

type NoiseNode = import('simple-rnnoise-wasm').RNNoiseNode;
const registrations = new WeakMap<AudioContext, Promise<typeof import('simple-rnnoise-wasm').RNNoiseNode>>();

export async function createNoiseSuppressor(ctx: AudioContext): Promise<NoiseNode> {
  if (!ctx.audioWorklet || ctx.sampleRate !== 48000) throw new Error('RNNoise 需要 48 kHz AudioWorklet');
  let registration = registrations.get(ctx);
  if (!registration) {
    // Loading this package declares a subclass of AudioWorkletNode. Keep it
    // out of the initial app bundle on browsers without worklet support.
    registration = import('simple-rnnoise-wasm').then(async ({ RNNoiseNode, rnnoise_loadAssets }) => {
      await RNNoiseNode.register(ctx, rnnoise_loadAssets({ scriptSrc: workletUrl, moduleSrc: wasmUrl }));
      return RNNoiseNode;
    });
    registrations.set(ctx, registration);
  }
  try {
    const Node = await registration;
    return new Node(ctx);
  } catch (error) {
    registrations.delete(ctx);
    throw error;
  }
}

export function destroyNoiseSuppressor(node: NoiseNode | null) {
  if (!node) return;
  node.onprocessorerror = null;
  node.update(false);
  node.disconnect();
  node.port.close();
}
