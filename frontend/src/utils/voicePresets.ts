import { cleanVoice, type VoiceSettings } from './customVoice';
import * as Tone from 'tone';

type PresetFactory = () => Tone.ToneAudioNode[];

export interface PresetEntry {
  label: string;
  /** Initial compensation in dB, also used without AudioWorklet. */
  trimDb: number;
  factory: PresetFactory;
}

// Run .start() on nodes that need it (Chorus, Vibrato, Tremolo, etc.)
function startNode(node: Tone.ToneAudioNode): Tone.ToneAudioNode {
  if ('start' in node && typeof node.start === 'function') node.start();
  return node;
}

// Fixed-resolution quantization with a dry blend. WaveShaper initializes
// synchronously, including on browsers without AudioWorklet support.
function crusher(bits: number, mix: number) {
  const scale = 2 ** (bits - 1);
  return new Tone.WaveShaper(x => x * (1 - mix) + Math.round(x * scale) / scale * mix, 8193);
}

// A speech band with a presence peak keeps the character of radio effects
// without discarding most of the lower syllables in a narrow bandpass.
function radioBand(low: number, center: number, high: number) {
  return [
    new Tone.Filter({ type: 'highpass', frequency: low, Q: 0.8 }),
    new Tone.Filter({ type: 'peaking', frequency: center, Q: 1.1, gain: 4 }),
    new Tone.Filter({ type: 'lowpass', frequency: high, Q: 0.8 }),
  ];
}

export function customPreset(settings: VoiceSettings): PresetEntry {
  const { pitch, formant, bass, brightness, reverb } = cleanVoice(settings);
  return {
    label: '自定义',
    trimDb: -Math.max(0, bass, brightness) * 0.35,
    factory: () => {
      const nodes: Tone.ToneAudioNode[] = [];
      if (pitch) nodes.push(new Tone.PitchShift({ pitch, windowSize: pitch < 0 ? 0.075 : 0.045, wet: 1 }));
      // Approximate a shorter/longer vocal tract by moving three broad
      // resonances independently of the fundamental pitch.
      if (formant) {
        for (const center of [550, 1500, 2600]) {
          nodes.push(new Tone.Filter({ type: 'peaking', Q: 2, frequency: center, gain: -6 }));
          nodes.push(new Tone.Filter({ type: 'peaking', Q: 2, frequency: center * (1 + formant / 100), gain: 6 }));
        }
      }
      nodes.push(new Tone.Filter({ type: 'lowshelf', frequency: 220, gain: bass }));
      nodes.push(new Tone.Filter({ type: 'highshelf', frequency: 3200, gain: brightness }));
      if (reverb) nodes.push(new Tone.Reverb({ decay: 1.6, wet: reverb / 100 }));
      return nodes;
    },
  };
}

export const VOICE_PRESETS: Record<string, PresetEntry> = {
  // === 人物变声 ===
  'male-to-female': {
    label: '男变女声',
    trimDb: 3.5,
    factory: () => [
      new Tone.PitchShift({ pitch: 5, windowSize: 0.045, wet: 1 }),
      new Tone.Filter({ type: 'highpass', frequency: 180 }),
      new Tone.EQ3({ low: -6, mid: 2, high: 5 }),
      startNode(new Tone.Chorus({ frequency: 1.5, delayTime: 3.5, depth: 0.25, wet: 0.18 })),
      new Tone.Compressor({ threshold: -20, ratio: 3 }),
    ],
  },
  'female-to-male': {
    label: '女变男声',
    trimDb: -5.5,
    factory: () => [
      new Tone.PitchShift({ pitch: -5, windowSize: 0.075, wet: 1 }),
      new Tone.Filter({ type: 'lowpass', frequency: 4200 }),
      new Tone.EQ3({ low: 5, mid: 1, high: -4 }),
      new Tone.Distortion({ distortion: 0.08, wet: 0.12 }),
      new Tone.Compressor({ threshold: -18, ratio: 4 }),
    ],
  },
  loli: {
    label: '萝莉',
    trimDb: 0,
    factory: () => [
      new Tone.PitchShift({ pitch: 8, windowSize: 0.035, wet: 1 }),
      new Tone.Filter({ type: 'highpass', frequency: 260 }),
      new Tone.EQ3({ low: -8, mid: 2, high: 7 }),
      startNode(new Tone.Vibrato({ frequency: 5.5, depth: 0.08, wet: 0.22 })),
      new Tone.Compressor({ threshold: -24, ratio: 3 }),
    ],
  },
  shota: {
    label: '正太',
    trimDb: 1.75,
    factory: () => [
      new Tone.PitchShift({ pitch: 5, windowSize: 0.04, wet: 1 }),
      new Tone.Filter({ type: 'highpass', frequency: 210 }),
      new Tone.EQ3({ low: -5, mid: 3, high: 4 }),
      startNode(new Tone.Chorus({ frequency: 1.2, delayTime: 2.5, depth: 0.18, wet: 0.12 })),
    ],
  },
  'mature-lady': {
    label: '御姐',
    trimDb: 0,
    factory: () => [
      new Tone.PitchShift({ pitch: 2, windowSize: 0.055, wet: 1 }),
      new Tone.EQ3({ low: 0, mid: 3, high: 4 }),
      new Tone.Filter({ type: 'highpass', frequency: 120 }),
      new Tone.Compressor({ threshold: -22, ratio: 3 }),
      new Tone.Reverb({ decay: 1.2, wet: 0.08 }),
    ],
  },
  uncle: {
    label: '大叔',
    trimDb: -7,
    factory: () => [
      new Tone.PitchShift({ pitch: -6, windowSize: 0.085, wet: 1 }),
      new Tone.EQ3({ low: 6, mid: 2, high: -5 }),
      new Tone.Filter({ type: 'lowpass', frequency: 3000 }),
      new Tone.Distortion({ distortion: 0.14, wet: 0.18 }),
      new Tone.Compressor({ threshold: -19, ratio: 5 }),
    ],
  },
  'deep-male': {
    label: '磁性男声',
    trimDb: -3,
    factory: () => [
      new Tone.PitchShift({ pitch: -3, windowSize: 0.07, wet: 1 }),
      new Tone.EQ3({ low: 4, mid: 1, high: -1 }),
      new Tone.Compressor({ threshold: -21, ratio: 4 }),
      new Tone.Reverb({ decay: 1.6, wet: 0.06 }),
    ],
  },
  'radio-girl': {
    label: '少女电台',
    trimDb: 1.5,
    factory: () => [
      new Tone.PitchShift({ pitch: 4, windowSize: 0.045, wet: 1 }),
      ...radioBand(230, 1700, 5500),
      new Tone.EQ3({ low: -5, mid: 3, high: 5 }),
      new Tone.Compressor({ threshold: -25, ratio: 5 }),
      new Tone.Reverb({ decay: 0.9, wet: 0.05 }),
    ],
  },
  'dark-loli': {
    label: '黑化萝莉',
    trimDb: -3,
    factory: () => [
      new Tone.PitchShift({ pitch: 7, windowSize: 0.04, wet: 1 }),
      new Tone.FrequencyShifter({ frequency: -8, wet: 0.18 }),
      new Tone.Distortion({ distortion: 0.18, wet: 0.22 }),
      new Tone.Filter({ type: 'highpass', frequency: 240 }),
      new Tone.Reverb({ decay: 2.8, wet: 0.22 }),
    ],
  },
  'old-man': {
    label: '老爷爷',
    trimDb: -3.5,
    factory: () => [
      new Tone.PitchShift({ pitch: -7, windowSize: 0.09, wet: 1 }),
      startNode(new Tone.Vibrato({ frequency: 4.2, depth: 0.16, wet: 0.35 })),
      new Tone.Filter({ type: 'lowpass', frequency: 2400 }),
      new Tone.EQ3({ low: 5, mid: 1, high: -6 }),
      new Tone.Distortion({ distortion: 0.09, wet: 0.12 }),
    ],
  },

  // === 特效变声 ===
  chipmunk: {
    label: '花栗鼠',
    trimDb: -2,
    factory: () => [
      new Tone.PitchShift({ pitch: 12, windowSize: 0.03, wet: 1 }),
      new Tone.Filter({ type: 'highpass', frequency: 250 }),
      new Tone.Compressor({ threshold: -18, ratio: 3 }),
    ],
  },
  demon: {
    label: '恶魔低语',
    trimDb: -5,
    factory: () => [
      new Tone.PitchShift({ pitch: -10, windowSize: 0.08, wet: 1 }),
      new Tone.Distortion({ distortion: 0.28, wet: 0.45 }),
      new Tone.Filter({ type: 'lowpass', frequency: 1800 }),
      new Tone.Reverb({ decay: 2.8, wet: 0.25 }),
    ],
  },
  robot: {
    label: '机器人',
    trimDb: 1,
    factory: () => [
      new Tone.FrequencyShifter({ frequency: 35, wet: 0.8 }),
      crusher(5, 0.28),
      startNode(new Tone.Tremolo({ frequency: 42, depth: 0.65, wet: 0.5 })),
      ...radioBand(180, 1050, 3900),
    ],
  },
  alien: {
    label: '外星人',
    trimDb: 2,
    factory: () => [
      new Tone.PitchShift({ pitch: 7, windowSize: 0.05, wet: 1 }),
      new Tone.FrequencyShifter({ frequency: 18, wet: 0.35 }),
      startNode(new Tone.Vibrato({ frequency: 6, depth: 0.18, wet: 0.5 })),
      new Tone.FeedbackDelay({ delayTime: 0.08, feedback: 0.18, wet: 0.25 }),
    ],
  },
  walkieTalkie: {
    label: '对讲机',
    trimDb: -2,
    factory: () => [
      ...radioBand(350, 1300, 3100),
      new Tone.Distortion({ distortion: 0.18, wet: 0.35 }),
      crusher(7, 0.2),
      new Tone.Compressor({ threshold: -24, ratio: 8 }),
    ],
  },
  ghost: {
    label: '幽灵回声',
    trimDb: 2,
    factory: () => [
      new Tone.PitchShift({ pitch: -5, windowSize: 0.09, wet: 1 }),
      startNode(new Tone.Chorus({ frequency: 1.2, delayTime: 6, depth: 0.5, wet: 0.35 })),
      new Tone.FeedbackDelay({ delayTime: 0.22, feedback: 0.45, wet: 0.35 }),
      new Tone.Reverb({ decay: 4.5, wet: 0.4 }),
    ],
  },
  'glitch-ai': {
    label: '故障AI',
    trimDb: -1,
    factory: () => [
      new Tone.PitchShift({ pitch: 3, windowSize: 0.04, wet: 0.85 }),
      crusher(4, 0.3),
      new Tone.FrequencyShifter({ frequency: -22, wet: 0.3 }),
      startNode(new Tone.Tremolo({ frequency: 12, depth: 0.35, wet: 0.4 })),
    ],
  },
  underwater: {
    label: '水下声',
    trimDb: 1,
    factory: () => [
      new Tone.Filter({ type: 'lowpass', frequency: 700, Q: 1.2 }),
      startNode(new Tone.Chorus({ frequency: 0.8, delayTime: 12, depth: 0.6, wet: 0.45 })),
      new Tone.FeedbackDelay({ delayTime: 0.12, feedback: 0.25, wet: 0.25 }),
      new Tone.Reverb({ decay: 2.2, wet: 0.3 }),
    ],
  },
};
