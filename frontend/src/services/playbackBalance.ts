export interface InboundLevel {
  totalAudioEnergy?: number;
  totalSamplesDuration?: number;
  audioLevel?: number;
}

export function createPlaybackState() {
  return { energy: 0, duration: -1, attenuationDb: 0, previousTarget: 0 };
}

// One controller per inbound SSRC. Leave headroom to the operating system:
// an HTMLMediaElement can attenuate a loud talker, never amplify past unity.
export function updatePlaybackBalance(state: ReturnType<typeof createPlaybackState>, report: InboundLevel) {
  const { totalAudioEnergy: energy, totalSamplesDuration: duration, audioLevel } = report;
  // A pause or stale counter must also break a run of loud reports.
  const previous = state.previousTarget;
  state.previousTarget = 0;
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
  // A stressed syllable should not suppress the next few words. Reserve
  // the faster reduction for sustained loud speech over consecutive reports.
  const excess = state.attenuationDb - target;
  const sustained = excess > 3 && state.attenuationDb - previous > 3;
  const tau = excess > 0 ? 0.65 : 2.5;
  const change = -excess * (1 - Math.exp(-elapsed / tau));
  state.attenuationDb += Math.max(sustained ? -4.5 : -1.5, Math.min(1.2, change));
  state.previousTarget = target;
}

export function playbackVolume(master: number, personal: number, attenuationDb: number) {
  return Math.max(0, Math.min(1, master * personal * 10 ** (attenuationDb / 20)));
}
