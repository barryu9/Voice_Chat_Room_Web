import { useState } from 'react';
import { usePersonalVoices } from '../../hooks/usePersonalVoices';
import { defaultVoice, voiceControls, type VoiceSettings } from '../../utils/customVoice';

interface Props {
  value: VoiceSettings;
  onChange: (value: VoiceSettings) => void;
  busy: boolean;
}

export function CustomVoiceEditor({ value, onChange, busy }: Props) {
  const { voices, save } = usePersonalVoices();
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const title = name.trim();
  const exists = voices.some(v => v.name === title);

  return <fieldset disabled={busy} className="glass-card min-w-0 w-full p-3 space-y-2 text-xs text-gray-300">
    <div className="flex items-center gap-2">
      <select aria-label="载入个人预设" value="" onChange={e => {
        const saved = voices.find(item => item.name === e.target.value);
        if (saved) { setName(saved.name); onChange(saved.settings); setNotice('已载入 ' + saved.name); }
      }} className="bg-gray-800/60 rounded-lg h-8 min-w-0 flex-1 px-2">
        <option value="" disabled>个人预设 · {voices.length}/8</option>
        {voices.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
      </select>
      <button type="button" className="min-h-8 px-1" onClick={() => { onChange(defaultVoice); setName(''); setNotice(''); }}>重置参数</button>
    </div>
    {voiceControls.map(({ key, label, unit, min, max }) => (
      <label className="flex gap-2 items-center" key={key}>
        <span className="w-16 shrink-0">{label}</span>
        <input type="range" min={min} max={max} step={1} aria-label={label} aria-valuetext={value[key] + unit}
          className="accent-primary-500 min-w-0 h-6 flex-1" value={value[key]}
          onChange={e => { onChange({ ...value, [key]: Number(e.target.value) }); setNotice(''); }} />
        <span className="w-12 text-right tabular-nums">{value[key]}{unit}</span>
      </label>
    ))}
    <div className="flex gap-2">
      <input className="min-w-0 flex-1 bg-gray-800/60 rounded-lg h-9 border border-gray-600/50 px-2"
        placeholder="本机预设名称" aria-label="本机预设名称" maxLength={16} value={name} onChange={e => { setName(e.target.value); setNotice(''); }} />
      <button type="button" className="px-2 rounded-lg bg-gray-700 text-white disabled:opacity-60" disabled={!title}
        onClick={() => setNotice(save(title, value) ? '已保存到本机，应用后生效。' : '已保存 8 个，请先删除或覆盖。')}>{exists ? '覆盖' : '保存'}</button>
      {exists && <button type="button" className="text-red-400 px-1"
        onClick={() => { save(title); setName(''); setNotice('已删除本机预设'); }}>删除</button>}
    </div>
    <p role="status" className="text-gray-400">{notice || '共振峰使用多频段滤波模拟。保存不会改变当前通话。'}</p>
  </fieldset>;
}
