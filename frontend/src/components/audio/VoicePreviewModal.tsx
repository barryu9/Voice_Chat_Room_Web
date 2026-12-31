import React, { useState } from 'react';
import { VOICE_PRESETS } from '../../utils/voicePresets';
import { useVoicePreview } from '../../hooks/useVoicePreview';
import { useModalDialog } from '../../hooks/useModalDialog';

interface Props {
  onClose: () => void;
}

const presetEntries = Object.entries(VOICE_PRESETS);

export const VoicePreviewModal: React.FC<Props> = ({ onClose }) => {
  const dialogRef = useModalDialog(onClose);
  const [presetId, setPresetId] = useState(presetEntries[0]?.[0] || '');
  const { countdown, recording, playing, hasRecorded, error, record, play, reset, stop } = useVoicePreview();

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="voice-preview-title" tabIndex={-1} className="glass-panel p-5 w-full max-w-xs mx-4 animate-in zoom-in-95 fade-in duration-200 relative">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 text-gray-500 hover:text-white transition-colors text-sm leading-none"
        >
          ✕
        </button>
        <h3 id="voice-preview-title" className="text-lg font-semibold text-white mb-4">变声预览</h3>

        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs text-gray-400">选择预设</span>
            <select
              value={presetId}
              disabled={playing}
              onChange={(e) => setPresetId(e.target.value)}
              className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-xs text-white focus:outline-none focus:border-primary-500/50"
            >
              {presetEntries.map(([id, p]) => (
                <option key={id} value={id}>{p.label}</option>
              ))}
            </select>
          </label>

          <div className="flex items-center justify-center gap-2 pt-1">
            {!hasRecorded ? (
              <button
                onClick={() => void record()}
                disabled={recording}
                className="bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white text-sm px-5 py-2 rounded-xl"
              >
                {recording ? (countdown ? `录音中... ${countdown}s` : '准备录音…') : '开始录音 (5秒)'}
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={reset}
                  className="bg-gray-700 hover:bg-gray-600 text-white text-sm px-3 py-2 rounded-xl"
                >
                  重新录音
                </button>
                {playing ? (
                  <button
                    onClick={stop}
                    className="bg-yellow-500 hover:bg-yellow-400 text-white text-sm px-3 py-2 rounded-xl"
                  >
                    停止
                  </button>
                ) : (
                  <button
                    onClick={() => void play(presetId)}
                    className="bg-primary-600 hover:bg-primary-500 text-white text-sm px-3 py-2 rounded-xl"
                  >
                    播放预览
                  </button>
                )}
              </div>
            )}
          </div>

          {playing && (
            <p className="text-xs text-green-400 text-center -mt-1">正在播放变声效果...</p>
          )}

          {error && <p className="text-red-400 text-xs">{error}</p>}
        </div>
      </div>
    </div>
  );
};
