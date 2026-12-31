export {};

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof NoiseProcessor): void;

type RnNoise = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  newState(): number;
  deleteState(pointer: number): void;
  getInput(pointer: number): number;
  pipe(pointer: number, length: number): number;
};

interface Options {
  module: WebAssembly.Module;
  dryDelay: number;
  dryMix: number;
}

class NoiseProcessor extends AudioWorkletProcessor {
  private readonly api: RnNoise;
  private readonly memory: Float32Array;
  private readonly delayed: Float32Array;
  private index = 0;
  private state: number;
  private mix: number;
  private target: number;
  private readonly smoothing = 1 - Math.exp(-1 / (48000 * 0.015));

  constructor({ processorOptions }: { processorOptions: Options }) {
    super();
    // The pinned WASM build can allocate just one processing state in its
    // fixed memory. Share compiled code, but isolate call and preview data.
    this.api = new WebAssembly.Instance(processorOptions.module).exports as RnNoise;
    this.state = this.api.newState();
    if (!this.state) throw new Error('RNNoise initialization failed');
    this.memory = new Float32Array(this.api.memory.buffer);
    this.delayed = new Float32Array(processorOptions.dryDelay);
    this.mix = this.target = processorOptions.dryMix;
    this.port.onmessage = ({ data }) => {
      if (data === 'dispose' && this.state) {
        this.api.deleteState(this.state);
        this.state = 0;
        this.port.close();
      } else if (typeof data === 'number') this.target = data;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (!this.state) return false;
    const samples = inputs[0]?.[0];
    const out = outputs[0][0];
    if (out.length !== 128) throw new Error('Unsupported RNNoise quantum');
    // A route or device change can leave an empty input for a render block.
    // The WASM bridge advances a ring buffer each quantum.
    const input = this.api.getInput(this.state) / Float32Array.BYTES_PER_ELEMENT;
    if (samples) this.memory.set(samples, input);
    else this.memory.fill(0, input, input + out.length);
    const offset = this.api.pipe(this.state, out.length) / Float32Array.BYTES_PER_ELEMENT;
    for (let i = 0; i < out.length; i++) {
      const wet = offset ? this.memory[offset + i] : 0;
      const dry = this.delayed[this.index];
      this.delayed[this.index] = samples?.[i] ?? 0;
      if (++this.index === this.delayed.length) this.index = 0;
      this.mix += (this.target - this.mix) * this.smoothing;
      out[i] = wet + (dry - wet) * this.mix;
    }
    return true;
  }
}

registerProcessor('voice-rnnoise', NoiseProcessor);
