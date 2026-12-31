import { createDynamicsState, updateDynamics, type DynamicsSettings } from './voiceDynamics';

// The DOM library describes AudioWorkletNode but not the processor global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof VoiceDynamicsProcessor): void;

class VoiceDynamicsProcessor extends AudioWorkletProcessor {
  private readonly state = createDynamicsState();
  private settings: DynamicsSettings;
  private readonly frameSize = Math.round(sampleRate / 100);
  private energy = 0;
  private count = 0;
  private gain = 1;
  private target = 1;

  constructor(options: { processorOptions: DynamicsSettings }) {
    super();
    this.settings = options.processorOptions;
    this.port.onmessage = ({ data }) => { this.settings = data; };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const source = inputs[0]?.[0];
    const out = outputs[0][0];
    if (!source) return true;
    // Use 10 ms of contiguous samples even when the browser's quantum is
    // shorter. Ramp over a quantum to avoid steps, without adding a delay.
    const step = (this.target - this.gain) / out.length;
    for (let i = 0; i < out.length; i++) {
      const x = source[i];
      this.energy += x * x;
      this.gain += step;
      out[i] = x * this.gain;
      if (++this.count >= this.frameSize) {
        const db = 10 * Math.log10(Math.max(1e-10, this.energy / this.count));
        this.target = updateDynamics(this.state, db, this.count / sampleRate, this.settings);
        this.energy = 0;
        this.count = 0;
      }
    }
    return true;
  }
}

registerProcessor('voice-dynamics', VoiceDynamicsProcessor);
