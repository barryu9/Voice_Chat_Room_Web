import { useCallback, useState } from 'react';
import { preferences } from '../utils/preferences';
import { readVoices, type VoiceSettings } from '../utils/customVoice';

export function usePersonalVoices() {
  const [voices, setVoices] = useState(() => readVoices(preferences.getItem('vc_personal_voices')));
  const save = useCallback((name: string, settings?: VoiceSettings) => {
    const rest = voices.filter(item => item.name !== name);
    const next = settings ? [...rest, { name, settings }] : rest;
    if (!name || next.length > 8) return false;
    preferences.setItem('vc_personal_voices', JSON.stringify(next));
    setVoices(next);
    return true;
  }, [voices]);
  return { voices, save };
}
