export interface InboundLevel {
  totalAudioEnergy?: number;
  totalSamplesDuration?: number;
  audioLevel?: number;
}

export function createPlaybackState() {
  return { energy: 0, duration: -1, attenuationDb: 0 };
}

// One controller per inbound SSRC. Leave headroom to the operating system:
// an HTMLMediaElement can attenuate a loud talker, never amplify past unity.
export function updatePlaybackBalance(state: ReturnType<typeof createPlaybackState>, report: InboundLevel) {
  const { totalAudioEnergy: energy, totalSamplesDuration: duration, audioLevel } = report;
  let power = audioLevel == null ? 0 : audioLevel ** 2;
  let elapsed = 0.4;
  if (energy != null && duration != null) {
    if (!Number.isFinite(energy) || !Number.isFinite(duration) || energy < 0 || duration < 0) return;
    if (state.duration >= 0) {
      // A stale audioLevel may still be non-zero on a paused receiver.
      if (duration === state.duration) return;
      if (duration < state.duration || energy < state.energy) {
        state.energy = energy;
        state.duration = duration;
        return;
      }
      elapsed = duration - state.duration;
      power = (energy - state.energy) / elapsed;
    }
    state.energy = energy;
    state.duration = duration;
  }
  // A pause, suspended tab or absent report isn't a reason to turn someone up.
  if (!Number.isFinite(power) || power < 1e-5 || elapsed > 1.5) return;
  const db = 10 * Math.log10(power);
  const target = Math.max(-18, Math.min(0, -23 - db));
  const tau = target < state.attenuationDb ? 0.55 : 4;
  state.attenuationDb += (target - state.attenuationDb) * (1 - Math.exp(-elapsed / tau));
}

export function playbackVolume(master: number, personal: number, attenuationDb: number) {
  return Math.max(0, Math.min(1, master * personal * 10 ** (attenuationDb / 20)));
}
