import { createDynamicsState, updateDynamics, type DynamicsSettings } from './voiceDynamics';

// The DOM library describes AudioWorkletNode but not the processor global scope.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof VoiceDynamicsProcessor | typeof EffectLevelProcessor): void;

class VoiceDynamicsProcessor extends AudioWorkletProcessor {
  private disposed = false;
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
    this.port.onmessage = ({ data }) => {
      if (data === null) this.disposed = true;
      else this.settings = data;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.disposed) return false;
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

// Input 0 is the calibrated effect, input 1 is a level reference only. The
// reference must never reach the output, even when an effect has no samples.
class EffectLevelProcessor extends AudioWorkletProcessor {
  private disposed = false;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => { if (data === null) this.disposed = true; };
  }
  private readonly window = Math.round(sampleRate * 0.3);
  private readonly smoothing = 1 - Math.exp(-1 / (sampleRate * 0.18));
  private count = 0;
  private wet = 0;
  private dry = 0;
  private wetHistory = 0;
  private dryHistory = 0;
  private gain = 1;
  private target = 1;

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.disposed) return false;
    const effect = inputs[0]?.[0];
    const reference = inputs[1]?.[0];
    const out = outputs[0][0];
    if (!effect) return true;
    for (let i = 0; i < out.length; i++) {
      const x = effect[i];
      const y = reference?.[i] ?? 0;
      // Rectified levels give voiced syllables more weight than isolated
      // consonant peaks, especially after narrow filtering and distortion.
      this.wet += Math.abs(x);
      this.dry += Math.abs(y);
      this.gain += (this.target - this.gain) * this.smoothing;
      out[i] = x * this.gain;
      if (++this.count < this.window) continue;
      // Ignore pauses and reverb tails. Long windows accommodate pitch-shift
      // latency without pumping on syllables. Bound correction to -9/+6 dB.
      if (this.dry > this.count * 0.002 && this.wet > this.count * 0.0007) {
        this.wetHistory = 0.65 * this.wetHistory + this.wet;
        this.dryHistory = 0.65 * this.dryHistory + this.dry;
        this.target = Math.min(2, Math.max(0.355, this.dryHistory / this.wetHistory));
      }
      this.count = this.wet = this.dry = 0;
    }
    return true;
  }
}

registerProcessor('effect-level', EffectLevelProcessor);
