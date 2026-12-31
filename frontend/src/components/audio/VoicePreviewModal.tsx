import { CustomVoiceEditor } from './CustomVoiceEditor';
import type { VoiceSettings } from '../../utils/customVoice';
import type { MicAdvice } from '../../utils/micCalibration';
import React, { useState } from 'react';
import { VOICE_PRESETS } from '../../utils/voicePresets';
import { useVoicePreview } from '../../hooks/useVoicePreview';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useVoiceChangerStore } from '../../stores/voiceChangerStore';
import { useMediaStore } from '../../stores/mediaStore';
import type { NoiseStrength } from '../../services/rnnoiseService';

type NoiseChoice = NoiseStrength | 'off';

interface Props {
  mode: 'voice' | 'mic' | 'calibrate';
  onCalibrate: (advice: MicAdvice, native: boolean) => Promise<boolean>;
  onApplyPreset: (id: string, custom?: VoiceSettings) => boolean;
  onApplyNoise: (noise: NoiseChoice) => Promise<boolean>;
  onMute: () => void;
  onClose: () => void;
}

const presetEntries = Object.entries(VOICE_PRESETS);
const secondary = 'min-h-10 rounded-xl bg-gray-700 hover:bg-gray-600 text-white text-sm px-2 disabled:opacity-60';
const primary = 'min-h-10 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-sm px-2 disabled:opacity-60';

export const VoicePreviewModal: React.FC<Props> = ({ mode, onCalibrate, onClose, onApplyPreset, onApplyNoise, onMute }) => {
  const dialogRef = useModalDialog(onClose);
  const calibrate = mode === 'calibrate';
  const voice = mode === 'voice';
  const liveMic = useMediaStore(s => s.isVoiceConnected && !s.isMicMuted && !s.amIServerMuted);
  const currentNoise = useMediaStore(s => s.noiseSuppressionEnabled ? s.noiseStrength : 'off');
  const deviceProcessing = useMediaStore(s => s.noiseStatus === 'device');
  const currentPreset = useVoiceChangerStore(s => s.presetId);
  const enabled = useVoiceChangerStore(s => s.enabled);
  const [presetId, setPresetId] = useState(currentPreset);
  const currentCustom = useVoiceChangerStore(s => s.custom);
  const [draft, setDraft] = useState(currentCustom);
  const custom = voice && presetId === 'custom';
  const [noise, setNoise] = useState<NoiseChoice>(currentNoise);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [comparing, setComparing] = useState(false);
  const { calibration, countdown, recording, playing, hasRecorded, deviceNoise, error, record, play, reset, stop } = useVoicePreview();
  const native = deviceNoise || deviceProcessing;
  const busy = recording || playing || applying;
  const advice = calibration?.advice;
  const changed = calibrate ? !!advice : voice ? (!enabled || currentPreset !== presetId || (custom && draft !== currentCustom)) : !native && noise !== currentNoise;

  const listen = (compare: boolean) => {
    setComparing(compare);
    void play({
      presetId: voice ? (compare ? undefined : presetId) : (enabled ? currentPreset : undefined),
      custom: custom ? draft : undefined,
      ...(!compare && advice ? advice : {}),
      noise: calibrate ? (!compare && advice ? advice.noise : currentNoise) : voice ? currentNoise : (compare ? 'off' : noise),
    });
  };

  const apply = async () => {
    if (busy) return;
    setApplying(true);
    try {
      const ok = advice ? await onCalibrate(advice, native) : voice ? onApplyPreset(presetId, custom ? draft : undefined) : await onApplyNoise(noise);
      if (ok) onClose();
      else setApplyError('设置未生效，请检查设备或更换选项');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="voice-preview-title" tabIndex={-1}
        className="glass-panel p-5 w-full max-w-sm max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain animate-in zoom-in-95 fade-in duration-200 relative">
        <button type="button" aria-label="关闭试听" onClick={onClose}
          className="absolute top-3 right-3 w-9 h-9 text-gray-400 hover:text-white transition-colors text-sm">✕</button>
        <h3 id="voice-preview-title" className="text-lg font-semibold text-white pr-9">{calibrate ? '智能麦克风校准' : voice ? '变声预览' : '麦克风测试'}</h3>
        <p className="text-xs text-gray-400 mt-2 leading-5">录音暂存本机，关闭即清除。建议戴耳机。</p>
        {liveMic && (
          <div className="mt-2 flex flex-wrap gap-2 items-center justify-between text-xs text-gray-300">
            <span>通话中，其他人仍能听到你说话。</span>
            <button type="button" onClick={onMute} className={secondary}>先静音</button>
          </div>
        )}

        <div className="space-y-3 mt-4">
          {calibrate ? null : voice ? (
            <label className="block space-y-1.5">
              <span className="text-xs text-gray-400">选择预设</span>
              <select value={presetId} disabled={busy} data-autofocus
                onChange={e => { setPresetId(e.target.value); setApplyError(''); }}
                className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-10 text-sm text-white">
                {presetEntries.map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
                <option value="custom">自定义</option>
              </select>
            </label>
          ) : native ? (
            <p className="text-sm text-gray-300">设备已启用降噪，不再叠加网页降噪。</p>
          ) : (
            <label className="block space-y-1.5">
              <span className="text-xs text-gray-400">试听降噪强度</span>
              <select value={noise} disabled={busy} data-autofocus
                onChange={e => { setNoise(e.target.value as NoiseChoice); setApplyError(''); }}
                className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-10 text-sm text-white">
                <option value="strong">标准 · 压低环境声</option>
                <option value="gentle">轻柔 · 保留更多细节</option>
                <option value="off">关闭网页降噪</option>
              </select>
            </label>
          )}

          {custom && <CustomVoiceEditor value={draft} busy={busy} onChange={setDraft} />}
          <p className="text-xs text-gray-400 leading-5">
            {calibrate ? '录音开始后请先安静 1 秒，再用平时的音量说一句话，例如“大家好，能听清我的声音吗？”'
              : voice ? '用同一段录音对比变声前后。变声是娱乐效果，无法保证隐藏身份。'
              : '用同一段录音对比降噪效果。回声消除在采集时生效，更改后需重新录音。'}
          </p>

          {calibrate && <div role="status" className="text-sm text-gray-300 leading-6">
            {recording && (countdown === 0 ? '正在准备麦克风…' : countdown === 5 ? '请保持安静' : '现在请说话')}
            {hasRecorded && (calibration && advice ? <>
              <p>底噪 {calibration.background} · 人声 {calibration.speech} dBFS</p>
              <p>建议增益 {advice.gain.toFixed(1)}× · 阈值 {advice.threshold} dB</p>
              <p>降噪 · {native ? '沿用设备降噪' : { off: '关闭', gentle: '轻柔', strong: '标准' }[advice.noise]}</p>
              {calibration.clipping && <p className="text-yellow-400">声音接近失真，请调低设备输入音量或离麦克风远一点再测。</p>}
            </> : '未能区分说话声和背景声。请先安静 1 秒，再连续说几秒后重试。')}
          </div>}

          {!hasRecorded ? (
            <button type="button" onClick={() => recording ? stop() : void record(calibrate)} disabled={applying}
              className={secondary + ' w-full'} aria-live="polite">
              {recording ? (countdown ? '取消录音 · 剩余 ' + countdown + ' 秒' : '取消录音') : '开始录音 (5秒)'}
            </button>
          ) : (
            <div className="space-y-2">
              {playing ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-green-400" role="status">{comparing ? '正在播放对照' : '正在播放预览'}</span>
                  <button type="button" onClick={stop} className={secondary + ' px-4'}>停止</button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {(advice || voice || (!calibrate && !native && noise !== 'off')) && (
                    <button type="button" className={secondary + ' flex-1'} onClick={() => listen(true)}>
                      {calibrate ? '当前设置' : voice ? '不变声' : '不降噪'}
                    </button>
                  )}
                  <button type="button" className={secondary + ' flex-1'} onClick={() => listen(false)}>{advice ? '试听建议' : '播放预览'}</button>
                </div>
              )}
              <button type="button" onClick={reset} className="w-full min-h-8 text-sm text-gray-300 hover:text-white">重新录音</button>
            </div>
          )}
          {(error || applyError) && <p role="alert" className="text-red-400 text-xs">{error || applyError}</p>}
          {changed && (
            <button type="button" disabled={busy} onClick={() => void apply()} className={primary + ' w-full'}>
              {calibrate ? '应用校准建议' : voice ? (enabled ? '应用预设' : '应用并开启变声') : '应用降噪设置'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
