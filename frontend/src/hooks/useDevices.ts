import { preferences } from '../utils/preferences';
import { useState, useCallback, useEffect } from 'react';

interface DeviceInfo {
  deviceId: string;
  label: string;
  kind: string;
}

export function useDevices() {
  const [audioInputs, setAudioInputs] = useState<DeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<DeviceInfo[]>([]);
  const [selectedInput, setSelectedInputState] = useState<string>(() => {
    return preferences.getItem('vc_selected_input') || '';
  });
  const [selectedOutput, setSelectedOutputState] = useState<string>(() => {
    return preferences.getItem('vc_selected_output') || '';
  });

  const setSelectedInput = useCallback((deviceId: string) => {
    setSelectedInputState(deviceId);
    preferences.setItem('vc_selected_input', deviceId);
  }, []);

  const setSelectedOutput = useCallback((deviceId: string) => {
    setSelectedOutputState(deviceId);
    preferences.setItem('vc_selected_output', deviceId);
  }, []);

  const enumerate = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    // Merely entering a room must not start capture or trigger a permission prompt.
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const inputs: DeviceInfo[] = [];
    const outputs: DeviceInfo[] = [];

    for (const d of devices) {
      if (d.kind === 'audioinput') {
        inputs.push({ deviceId: d.deviceId, label: d.label || `麦克风 ${inputs.length + 1}`, kind: 'audioinput' });
      } else if (d.kind === 'audiooutput') {
        outputs.push({ deviceId: d.deviceId, label: d.label || `扬声器 ${outputs.length + 1}`, kind: 'audiooutput' });
      }
    }

    setAudioInputs(inputs);
    setAudioOutputs(outputs);

    const savedInput = preferences.getItem('vc_selected_input');
    const savedOutput = preferences.getItem('vc_selected_output');
    const inputExists = inputs.some((d) => d.deviceId === savedInput);
    const outputExists = outputs.some((d) => d.deviceId === savedOutput);

    if (savedInput && inputs.some(d => d.deviceId) && !inputExists) setSelectedInput('');
    if (savedOutput && outputs.some(d => d.deviceId) && !outputExists) setSelectedOutput('');
  }, [setSelectedInput, setSelectedOutput]);

  useEffect(() => {
    void enumerate();
    navigator.mediaDevices?.addEventListener?.('devicechange', enumerate);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', enumerate);
  }, [enumerate]);

  return {
    audioInputs,
    audioOutputs,
    selectedInput,
    selectedOutput,
    setSelectedInput,
    setSelectedOutput,
    enumerate,
  };
}
