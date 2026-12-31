import { cleanVoice, type VoiceSettings } from '../utils/customVoice';
import { preferences } from '../utils/preferences';
import { create } from 'zustand';

interface VoiceChangerState {
  enabled: boolean;
  chainReady: boolean;
  presetId: string;
  custom: VoiceSettings;

  setEnabled: (v: boolean) => void;
  setChainReady: (v: boolean) => void;
  applyPreset: (presetId: string, custom?: VoiceSettings) => void;
  reset: () => void;
}

export const useVoiceChangerStore = create<VoiceChangerState>((set) => ({
  enabled: false,
  chainReady: false,
  presetId: 'male-to-female',
  custom: (() => {
    try { return cleanVoice(JSON.parse(preferences.getItem('vc_custom_voice') ?? 'null')); }
    catch { return cleanVoice(null); }
  })(),

  setEnabled: (v) => set({ enabled: v }),
  setChainReady: (v) => set({ chainReady: v }),
  applyPreset: (id, value) => {
    if (id !== 'custom' || !value) return set({ presetId: id });
    const custom = cleanVoice(value);
    preferences.setItem('vc_custom_voice', JSON.stringify(custom));
    set({ presetId: id, custom });
  },
  reset: () => set({ enabled: false, chainReady: false, presetId: 'male-to-female' }),
}));
