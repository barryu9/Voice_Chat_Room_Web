// Time constants are in seconds, levels in RMS dBFS, gains in dB unless noted.
// The worklet and the fallback use the same controller. Never feed its output
// back into its level detector: a closed gate must not prevent gain recovery.
export interface DynamicsSettings {
  autoGain: boolean;
  echoCancellation: boolean;
  threshold: number;
  manualGain: number;
  muted: boolean;
}

export function createDynamicsState() {
  return { speechDb: -100, gainDb: 0, hold: 0, gate: 1, activeTime: 0, noiseDb: -65 };
}

export function rmsDb(samples: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < samples.length; i++) energy += samples[i] ** 2;
  return 10 * Math.log10(Math.max(1e-10, energy / (samples.length || 1)));
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function updateDynamics(
  state: ReturnType<typeof createDynamicsState>,
  inputDb: number,
  elapsed: number,
  settings: DynamicsSettings,
): number {
  const dt = clamp(elapsed, 0, 0.1);
  const { autoGain, echoCancellation, threshold, manualGain, muted } = settings;
  if (!autoGain) {
    state.gainDb = 0;
    state.speechDb = -100;
  }
  if (muted || manualGain === 0 || !Number.isFinite(inputDb)) return 0;

  // Only learn from active frames. Quiet syllables and pauses should not
  // increase the background gain. A soft voice can start below the gate.
  // A steady low-level background is not speech, even after several seconds
  // of amplification. Track a slowly rising floor and fall quickly on pauses.
  const noiseTarget = Math.min(-48, inputDb);
  const noiseTime = noiseTarget < state.noiseDb ? 0.08 : 2;
  state.noiseDb += (noiseTarget - state.noiseDb) * (1 - Math.exp(-dt / noiseTime));
  const activityFloor = Math.max(clamp(threshold - 6, -52, -42), state.noiseDb + 5);
  if (autoGain && inputDb >= activityFloor) {
    state.activeTime += dt;
    if (state.speechDb === -100) state.speechDb = inputDb;
    const tau = inputDb > state.speechDb ? 0.055 : 1.6;
    state.speechDb += (inputDb - state.speechDb) * (1 - Math.exp(-dt / tau));
    const targetDb = clamp(-24 - state.speechDb, -16, 20);
    // Attenuate loud talkers quickly. Require multiple frames before boosting.
    const increase = state.activeTime >= 0.06 ? 8 * dt : 0;
    state.gainDb += clamp(targetDb - state.gainDb, -48 * dt, increase);
    // Immediately retract excess makeup gain on a sudden jump. The limiter
    // covers the first frame and any peaks introduced by manual effects.
    state.gainDb = Math.min(state.gainDb, Math.max(-16, -14 - inputDb));
  } else {
    state.activeTime = 0;
  }

  const levelDb = inputDb + Math.min(state.gainDb, 6) + 20 * Math.log10(manualGain);
  const openAt = threshold - (echoCancellation ? 3 : 0);
  const aboveFloor = !autoGain || inputDb >= Math.min(state.noiseDb + 5, threshold + 2);
  if (aboveFloor && (levelDb >= openAt || (state.hold > 0 && levelDb >= openAt - 7))) {
    state.hold = echoCancellation ? 1.05 : 0.65;
  } else {
    state.hold = Math.max(0, state.hold - dt);
  }
  // Native AEC can briefly attenuate the near end during double-talk.
  // Keep a softer floor and open fast. Never use the gate to implement mute.
  const closedGain = echoCancellation ? 0.35 : autoGain ? 0.2 : 0.08;
  const target = state.hold > 0 ? 1 : closedGain;
  const time = target > state.gate ? 0.004 : 0.28;
  state.gate += (target - state.gate) * (1 - Math.exp(-dt / time));
  // When fully closed remove positive makeup as well, avoiding a raised room
  // noise floor after someone has spoken quietly.
  const openness = clamp((state.gate - closedGain) / (1 - closedGain), 0, 1);
  return state.gate * 10 ** (Math.min(state.gainDb, state.gainDb * openness) / 20);
}
