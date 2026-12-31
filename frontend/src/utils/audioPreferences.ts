import { preferences } from './preferences.ts';
export function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export const loadMicGain = () => boundedNumber(preferences.getItem('vc_gain'), 1, 0, 4);
export const loadThreshold = () => boundedNumber(preferences.getItem('vc_threshold'), -45, -60, -30);
export const loadMasterVolume = () => boundedNumber(preferences.getItem('vc_master_volume'), 1, 0, 1);

export function loadRemoteVolumes(): Map<string, number> {
  try {
    const entries = JSON.parse(preferences.getItem('vc_remote_volumes') || '{}');
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return new Map();
    return new Map(Object.entries(entries).map(([id, gain]) => [id, boundedNumber(gain, 1, 0, 1)]));
  } catch {
    return new Map();
  }
}
