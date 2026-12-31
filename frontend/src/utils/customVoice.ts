export const voiceControls = [
  { key: 'pitch', label: '音高', unit: '半音', min: -10, max: 10 },
  { key: 'formant', label: '共振峰模拟', unit: '%', min: -30, max: 30 },
  { key: 'bass', label: '低音', unit: 'dB', min: -10, max: 10 },
  { key: 'brightness', label: '明亮度', unit: 'dB', min: -10, max: 10 },
  { key: 'reverb', label: '混响', unit: '%', min: 0, max: 35 },
] as const;

export type VoiceSettings = Record<typeof voiceControls[number]['key'], number>;
export const defaultVoice: VoiceSettings = { pitch: 3, formant: 10, bass: -2, brightness: 2, reverb: 5 };
export interface SavedVoice { name: string; settings: VoiceSettings }

export function cleanVoice(data: unknown): VoiceSettings {
  const voice = { ...defaultVoice };
  if (!data || typeof data !== 'object') return voice;
  for (const { key, min, max } of voiceControls) {
    const value = (data as VoiceSettings)[key];
    if (Number.isFinite(value)) voice[key] = Math.round(Math.max(min, Math.min(max, value)));
  }
  return voice;
}

export function readVoices(raw: string | null): SavedVoice[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const list: SavedVoice[] = [];
    for (const entry of parsed) {
      if (typeof entry?.name !== 'string') continue;
      const name = entry.name.trim().slice(0, 16);
      if (!name || list.some(item => item.name === name)) continue;
      list.push({ name, settings: cleanVoice(entry.settings) });
      if (list.length === 8) break;
    }
    return list;
  } catch { return []; }
}
