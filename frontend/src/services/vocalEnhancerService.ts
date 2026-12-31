// Fixed EQ shared by the microphone and the local recording preview. Native
// biquads use the same single 12 dB/octave stages without a global Tone bus.
export function createVocalEnhancer(ctx: AudioContext) {
  function filter(type: BiquadFilterType, frequency: number, Q: number, gain = 0) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = Math.min(frequency, ctx.sampleRate / 2);
    node.Q.value = Q;
    node.gain.value = gain;
    return node;
  }
  const nodes = [
    filter('highpass', 95, 1),
    filter('peaking', 240, 0.85, -2.2),
    filter('peaking', 520, 1, -0.8),
    filter('peaking', 2100, 0.75, 0.9),
    filter('peaking', 3000, 0.8, 0.8),
    filter('peaking', 3900, 4, -2.4),
    filter('peaking', 5800, 4.2, -2.8),
    filter('peaking', 7600, 2, -2.6),
    filter('highshelf', 11500, 0.7, 0.7),
  ];
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  return {
    input: nodes[0],
    output: nodes[nodes.length - 1],
    dispose: () => nodes.forEach(node => node.disconnect()),
  };
}
