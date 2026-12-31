export interface MicAdvice {
  gain: number;
  threshold: number;
  noise: 'strong' | 'gentle' | 'off';
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// Use quiet and speech windows separately. Ignore encoder priming and the
// transition at the one-second prompt. This is an estimate, not a VAD.
export function measureMic(samples: Float32Array, rate: number, autoGain: boolean) {
  const width = Math.round(rate * 0.025);
  if (width < 1 || !Number.isFinite(width) || samples.length < rate * 2) return null;
  const quiet: number[] = [];
  const words: number[] = [];
  let clipped = 0;
  for (let i = width * 5; i + width <= samples.length; i += width) {
    let power = 0;
    for (let j = i; j < i + width; j++) {
      const x = samples[j];
      power += x * x;
      if (Math.abs(x) >= 0.985) clipped++;
    }
    const db = 10 * Math.log10(Math.max(1e-9, power / width));
    if (i < rate * 0.9) quiet.push(db);
    if (i >= rate * 1.1) words.push(db);
  }
  const percentile = (list: number[], fraction: number) =>
    Math.round(list.sort((a, b) => a - b)[Math.floor(list.length * fraction)]);
  const background = percentile(quiet, 0.65);
  const speech = percentile(words, 0.8);
  if (!Number.isFinite(speech + background) || speech < -55 || speech - background < 7) return null;

  // AGC already corrects normal speech. Never recommend a large boost
  // when the mic is noisy or close to clipping.
  const clipping = clipped > samples.length * 0.0005;
  const boost = autoGain ? 1 : 10 ** ((-24 - speech) / 20);
  const gain = clipping ? 0.7 : Math.round(10 * clamp(boost, 0.4, speech - background < 14 ? 1 : 2.5)) / 10;
  const advice: MicAdvice = {
    gain,
    threshold: clamp(Math.min(background + 7, speech - 12), -60, -30),
    noise: background > -43 || speech - background < 14 ? 'strong' : background < -62 ? 'off' : 'gentle',
  };
  return { background, speech, clipping, advice };
}
