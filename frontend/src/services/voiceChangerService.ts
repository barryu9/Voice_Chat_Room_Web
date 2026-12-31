import type { VoiceSettings } from '../utils/customVoice';
import * as Tone from 'tone';
import { useVoiceChangerStore } from '../stores/voiceChangerStore';
import { VOICE_PRESETS, customPreset } from '../utils/voicePresets';
import { createEffectMatcher, disposeWorklet } from './audioStages';

// A preview always owns a separate instance. Only the context and the preset
// definition are shared with the call.
export function createVoiceEffect(ctx: AudioContext, presetId: string, custom?: VoiceSettings) {
  if (presetId !== 'custom' && !Object.prototype.hasOwnProperty.call(VOICE_PRESETS, presetId)) throw new Error('无效的变声预设');
  const preset = presetId === 'custom' ? customPreset(custom ?? useVoiceChangerStore.getState().custom) : VOICE_PRESETS[presetId];
  const inlet = new Tone.Gain(1);
  const outlet = new Tone.Gain(10 ** (preset.trimDb / 20));
  const output = ctx.createGain();
  const nodes: Tone.ToneAudioNode[] = [inlet, outlet];
  let matcher: AudioWorkletNode | null = null;
  function dispose() {
    output.disconnect();
    disposeWorklet(matcher);
    for (const node of nodes) {
      try { node.dispose(); } catch (error) { console.warn('[VoiceChanger] Dispose failed', error); }
    }
  }

  try {
    const effects = preset.factory();
    nodes.push(...effects);
    let previous: Tone.ToneAudioNode = inlet;
    for (const effect of effects) {
      previous.connect(effect);
      previous = effect;
    }
    previous.connect(outlet);
    matcher = createEffectMatcher(ctx);
    if (matcher) {
      outlet.output.connect(matcher, 0, 0);
      inlet.output.connect(matcher, 0, 1);
      matcher.connect(output);
      matcher.onprocessorerror = () => {
        // If matching fails, keep only the calibrated effect. The reference
        // input must not be routed around the processing chain.
        if (!matcher) return;
        inlet.output.disconnect(matcher);
        outlet.output.disconnect(matcher);
        disposeWorklet(matcher);
        matcher = null;
        outlet.output.connect(output);
        console.warn('[VoiceChanger] Using calibrated gain after level matching stopped');
      };
    } else outlet.output.connect(output);
    return { input: inlet.input, output, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

type Effect = ReturnType<typeof createVoiceEffect>;
interface Bus {
  ctx: AudioContext;
  input: GainNode;
  output: GainNode;
  active: Effect;
  fading: { effect: Effect; timer: number } | null;
  source?: AudioNode;
}
let bus: Bus | null = null;

function disposeEffect(b: Bus, effect: Effect) {
  b.input.disconnect(effect.input);
  effect.dispose();
}

function finishTransition(b: Bus) {
  if (!b.fading) return;
  window.clearTimeout(b.fading.timer);
  disposeEffect(b, b.fading.effect);
  b.fading = null;
}

function transition(b: Bus, next: Effect) {
  // Let the new pitch delay fill before the crossfade. During quick selections
  // keep the louder of the previous two chains and retire the other immediately.
  const now = b.ctx.currentTime;
  if (b.fading) {
    if (b.fading.effect.output.gain.value > b.active.output.gain.value) {
      [b.active, b.fading.effect] = [b.fading.effect, b.active];
    }
    finishTransition(b);
  }
  const previous = b.active;
  const start = now + 0.1;
  const end = start + 0.045;
  next.output.gain.setValueAtTime(0, now);
  b.input.connect(next.input);
  next.output.connect(b.output);
  previous.output.gain.cancelScheduledValues(now);
  previous.output.gain.setValueAtTime(1, now).setValueAtTime(1, start).linearRampToValueAtTime(0, end);
  next.output.gain.setValueAtTime(0, start).linearRampToValueAtTime(1, end);
  b.active = next;
  b.fading = { effect: previous, timer: window.setTimeout(() => finishTransition(b), 210) };
}

export function switchPreset(presetId: string, custom?: VoiceSettings): boolean {
  if (presetId !== 'custom' && !Object.prototype.hasOwnProperty.call(VOICE_PRESETS, presetId)) return false;
  if (useVoiceChangerStore.getState().presetId === presetId && !custom) return true;
  // Construct first, so a failed switch leaves the previous effect intact.
  if (bus) {
    try {
      transition(bus, createVoiceEffect(bus.ctx, presetId, custom));
    } catch (error) {
      console.warn('[VoiceChanger] Preset failed', error);
      return false;
    }
  }
  useVoiceChangerStore.getState().applyPreset(presetId, custom);
  return true;
}

export function connectVoiceChanger(ctx: AudioContext, source: AudioNode, destination: AudioNode) {
  if (!bus) {
    const state = useVoiceChangerStore.getState();
    let active: Effect;
    try {
      active = createVoiceEffect(ctx, state.presetId);
    } catch (error) {
      console.warn('[VoiceChanger] Could not start effect', error);
      throw new Error('无法启动变声，已阻止语音发送。请更换预设或关闭变声后重试');
    }
    const input = ctx.createGain();
    const output = ctx.createGain();
    input.connect(active.input);
    active.output.connect(output);
    bus = { ctx, input, output, active, fading: null };
    state.setChainReady(true);
  }
  bus.source = source;
  source.connect(bus.input);
  bus.output.connect(destination);
}

export function disconnectVoiceChanger() {
  if (!bus) return;
  bus.source?.disconnect(bus.input);
  bus.source = undefined;
  bus.output.disconnect();
}

export function destroyVoiceChanger() {
  if (!bus) return;
  disconnectVoiceChanger();
  finishTransition(bus);
  disposeEffect(bus, bus.active);
  bus = null;
  useVoiceChangerStore.getState().setChainReady(false);
}
