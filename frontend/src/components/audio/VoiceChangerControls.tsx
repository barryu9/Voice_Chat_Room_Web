import { CirclePlay } from 'lucide-react';
import React from 'react';
import { useVoiceChangerStore } from '../../stores/voiceChangerStore';
import { Switch } from '../common/Switch';
import { VOICE_PRESETS } from '../../utils/voicePresets';

interface Props {
  onToggle: (enabled: boolean) => void;
  onPresetChange: (presetId: string) => void;
  onPreview: () => void;
  transiting: boolean;
}

export const VoiceChangerControls: React.FC<Props> = ({ onToggle, onPresetChange, onPreview, transiting }) => {
  const enabled = useVoiceChangerStore((s) => s.enabled);
  const presetId = useVoiceChangerStore((s) => s.presetId);

  const handlePresetChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    onPresetChange(id);
  };

  return (
    <div className="space-y-2 pt-3 border-t border-gray-700/50">
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-400">
          变声器
          <button
            onClick={(e) => { e.stopPropagation(); if (!transiting) onPreview(); }}
            disabled={transiting} className="icon-btn small align-middle ml-1" title="预览变声效果" aria-label="预览变声效果">
            <CirclePlay />
          </button>
        </span>
        <Switch label="变声器" checked={enabled} disabled={transiting} onChange={onToggle} />
      </div>

      {enabled && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 w-8">预设</span>
          <select
            aria-label="变声预设" value={presetId}
            onChange={handlePresetChange}
            disabled={transiting}
            className={`flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-7 text-xs text-white focus:outline-none focus:border-primary-500/50 ${transiting ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {Object.entries(VOICE_PRESETS).map(([id, p]) => (
              <option key={id} value={id}>{p.label}</option>
            ))}
            <option value="custom">自定义</option>
          </select>
        </div>
      )}
    </div>
  );
};
