import { AudioLines, LoaderCircle, ScanLine } from 'lucide-react';
import { gamePoint } from '../../utils/gameViewport';
import { useMediaStore } from '../../stores/mediaStore';
import { usePushToTalk } from '../../hooks/usePushToTalk';
import { currentScene, scenes, type Scene } from '../../utils/audioScenes';
import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import type { NoiseStrength } from '../../services/rnnoiseService';
import { Switch } from '../common/Switch';
import { VoiceChangerControls } from './VoiceChangerControls';

interface AudioControlsProps {
  micLock?: string;
  headsetLock?: string;
  onHeadsetChange: (enabled: boolean) => void;
  prepareReviewMic?: boolean;
  gain: number; muted: boolean; threshold: number; audioLevel: number;
  noiseSuppressionEnabled: boolean;
  echoCancellationEnabled: boolean;
  autoGainControlEnabled: boolean;
  vocalEnhancerEnabled: boolean;
  onToggleMute: () => void;
  onGainChange: (v: number) => void;
  onThresholdChange: (v: number) => void;
  onNoiseSuppressionToggle: () => void;
  onEchoCancellationToggle: () => void;
  onAutoGainControlToggle: () => void;
  onVocalEnhancerToggle: () => void;
  noiseTransiting: boolean;
  echoTransiting: boolean;
  agcTransiting: boolean;
  vocalEnhancerTransiting: boolean;
  inputs: { deviceId: string; label: string }[];
  outputs: { deviceId: string; label: string }[];
  selectedInput: string; selectedOutput: string;
  onInputChange: (deviceId: string) => void;
  onOutputChange: (deviceId: string) => void;
  isAllMuted: boolean; masterVolume: number;
  playbackBalanceEnabled: boolean;
  onPlaybackBalanceToggle: () => void;
  amIServerMuted: boolean;
  onToggleMuteAll: () => void;
  onMasterVolumeChange: (v: number) => void;
  voiceChangerEnabled: boolean;
  onVoiceChangerToggle: (enabled: boolean) => void;
  onVoiceChangerPresetChange: (presetId: string) => void;
  onVoiceChangerPreview: () => void;
  onScene: (scene: Scene) => void;
  onCalibrate: () => void;
  onMicTest: () => void;
  noiseStrength: NoiseStrength;
  deviceNoise: boolean;
  onNoiseStrengthChange: (strength: NoiseStrength) => void;
  vcTransiting: boolean;
}

function levelPercent(db: number): number {
  return Math.max(0, Math.min(100, ((db + 45) / 30) * 100));
}

type Panel = 'mic' | 'speaker';
type Popup = { panel: Panel; pinned: boolean };

const Popover: React.FC<{
  panel: Panel;
  anchor: React.RefObject<HTMLButtonElement>;
  trigger: React.RefObject<HTMLButtonElement>;
  pinned: boolean;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
  children: React.ReactNode;
}> = ({ panel, anchor, trigger, pinned, onClose, onEnter, onLeave, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const popup = ref.current;
    const button = trigger.current;
    const origin = anchor.current;
    if (!popup || !button || !origin) return;
    const place = () => {
      const box = origin.getBoundingClientRect();
      const board = origin.closest('.game-viewport');
      const a = board && gamePoint(board,box.left,box.top);
      const b = board && gamePoint(board,box.right,box.bottom);
      const rect = a && b ? { left:Math.min(a.x,b.x), top:Math.min(a.y,b.y), bottom:Math.max(a.y,b.y) } : box;
      const width = a?.width ?? window.innerWidth;
      const height = a?.height ?? window.innerHeight;
      const above = width < 640 || (rect.bottom + 260 > height && rect.top > height - rect.bottom);
      popup.style.left = Math.max(8, Math.min(rect.left, width - popup.offsetWidth - 8)) + 'px';
      popup.style.top = above ? 'auto' : rect.bottom + 4 + 'px';
      popup.style.bottom = above ? height - rect.top + 4 + 'px' : 'auto';
      popup.style.maxHeight = Math.max(80, (above ? rect.top : height - rect.bottom) - 12) + 'px';
    };
    const outside = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || button.contains(target) || popup.contains(target)) return;
      onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || popup.closest('[inert]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (popup.contains(document.activeElement)) button.focus({ preventScroll: true });
        onClose();
      }
      if (event.key === 'Tab' && popup.contains(document.activeElement)) {
        const fields = popup.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled');
        const boundary = event.shiftKey ? fields[0] : fields[fields.length - 1];
        if (document.activeElement === boundary) {
          // Continue tabbing from the trigger across the portal.
          if (event.shiftKey) event.preventDefault();
          button.focus({ preventScroll: true });
          onClose();
        }
      }
    };
    place();
    if (pinned) popup.querySelector('select')?.focus({ preventScroll: true });
    // The sidebar padding and wrapped controls can shift the anchor after
    // the window resize event (especially when rotating a mobile screen).
    const resize = new ResizeObserver(place);
    resize.observe(origin.closest('.room-mobile-audio-bar') ?? origin);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', handleKey);
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [panel, anchor, trigger, pinned, onClose]);

  return createPortal(
    <div ref={ref} id={panel + '-settings'} role="group" aria-label={panel === 'mic' ? '麦克风设置' : '扬声器设置'}
      className={`fixed glass-panel p-3 shadow-xl z-[70] audio-popover overflow-y-auto overscroll-contain max-w-[calc(100vw-1rem)]
        animate-in fade-in duration-150 slide-in-from-bottom-1 sm:slide-in-from-top-1 ${panel === 'mic' ? 'w-72' : 'w-64'}`}
      onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {children}
    </div>,
    anchor.current?.closest('.game-viewport') ?? document.body,
  );
};

export const AudioControls: React.FC<AudioControlsProps> = ({
  gain, muted, threshold, audioLevel,
  noiseSuppressionEnabled, echoCancellationEnabled, autoGainControlEnabled, vocalEnhancerEnabled,
  onToggleMute, onGainChange, onThresholdChange, micLock, prepareReviewMic, headsetLock, onHeadsetChange,
  onNoiseSuppressionToggle, onEchoCancellationToggle, onAutoGainControlToggle, onVocalEnhancerToggle, noiseTransiting, echoTransiting, agcTransiting, vocalEnhancerTransiting,
  inputs, outputs, selectedInput, selectedOutput,
  onInputChange, onOutputChange,
  isAllMuted, masterVolume, amIServerMuted, playbackBalanceEnabled, onPlaybackBalanceToggle,
  onToggleMuteAll, onMasterVolumeChange,
  voiceChangerEnabled, onVoiceChangerToggle, onVoiceChangerPresetChange, onVoiceChangerPreview, onMicTest, onCalibrate, onScene, noiseStrength, deviceNoise, onNoiseStrengthChange, vcTransiting,
}) => {
  const [popup, setPopup] = useState<Popup | null>(null);
  const timer = useRef(0);
  const ptt = usePushToTalk();
  const native = useMediaStore(s => s.headsetCompatibility);
  const micOpening = useMediaStore(s => s.micOpening);
  const micTitle = micLock ? micLock : amIServerMuted ? '已被禁言'
    : prepareReviewMic ? (ptt.enabled ? '接入复盘麦克风' : '开启复盘麦克风')
    : micOpening ? (ptt.enabled ? '正在开麦，松开取消' : '正在开麦，点击取消')
    : ptt.enabled ? '按住说话 (V)' : muted ? '取消静音' : '静音';
  const micBtnRef = useRef<HTMLButtonElement>(null);
  const speakerBtnRef = useRef<HTMLButtonElement>(null);
  const micArrowRef = useRef<HTMLButtonElement>(null);
  const speakerArrowRef = useRef<HTMLButtonElement>(null);
  const pct = levelPercent(audioLevel);
  const micOpen = popup?.panel === 'mic';
  const speakerOpen = popup?.panel === 'speaker';

  useEffect(() => () => window.clearTimeout(timer.current), []);
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setPopup(null);
  }, []);
  const toggle = (panel: Panel) => {
    window.clearTimeout(timer.current);
    setPopup(prev => prev?.panel === panel && prev.pinned ? null : { panel, pinned: true });
  };
  const enter = (panel: Panel) => {
    window.clearTimeout(timer.current);
    if (!window.matchMedia('(min-width: 640px) and (hover: hover)').matches) return;
    setPopup(prev => prev?.pinned || prev?.panel === panel ? prev : { panel, pinned: false });
  };
  const leave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!document.activeElement?.closest('.audio-popover')) setPopup(prev => prev?.pinned ? prev : null);
    }, 250);
  };

  return (
    <div className="flex items-center gap-3">
      {/* ====== Speaker ====== */}
      <div className="flex items-center gap-0.5 sm:gap-0" onMouseEnter={() => enter('speaker')} onMouseLeave={leave}>
        <button
          ref={speakerBtnRef}
          onClick={onToggleMuteAll}
          className={`p-3 sm:p-2.5 rounded-xl transition-all active:scale-95 ${
            isAllMuted
              ? 'audio-muted-speaker border'
              : 'bg-gray-800/60 text-gray-300 border border-gray-600/50 hover:border-primary-500/40'
          }`}
          title={isAllMuted ? '取消全部静音' : '全部静音'}
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            {isAllMuted ? (
              <>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                <line x1="1" y1="1" x2="23" y2="23" stroke="currentColor" strokeWidth="2" />
              </>
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
            )}
          </svg>
        </button>
        <button
          ref={speakerArrowRef}
          onClick={() => toggle('speaker')} aria-controls={speakerOpen ? 'speaker-settings' : undefined}
          className="flex items-center justify-center w-7 h-10 rounded-lg text-gray-400 hover:text-gray-200 active:scale-95 transition-all"
          title="扬声器设置" aria-expanded={speakerOpen}
        >
          <svg className={`w-3 h-3 transition-transform duration-200 ${speakerOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 12 12" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 4.5l3 3 3-3" />
          </svg>
        </button>
      </div>

      {speakerOpen && <Popover panel="speaker" anchor={speakerBtnRef} trigger={speakerArrowRef} pinned={popup.pinned}
        onEnter={() => enter('speaker')} onLeave={leave} onClose={close}>
        <p className="text-xs text-gray-400 mb-2">扬声器</p>
        <select
          aria-label="扬声器" value={selectedOutput === 'default' ? '' : selectedOutput}
          onChange={(e) => onOutputChange(e.target.value)}
          className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-7 text-xs text-white focus:outline-none focus:border-primary-500/50 mb-2"
        >
          <option value="">系统默认扬声器</option>
          {outputs.filter(d => d.deviceId && d.deviceId !== 'default').map((d) => (
            <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 w-10 shrink-0">音量</span>
          <input type="range" min="0" max="1" step="0.05" value={masterVolume}
            aria-label="扬声器音量" aria-valuetext={`${Math.round(masterVolume * 100)}%`}
            onChange={(e) => onMasterVolumeChange(parseFloat(e.target.value))}
            className="flex-1 min-w-0 h-6 accent-primary-500 cursor-pointer" />
          <span className="text-xs text-gray-400 w-10 text-right">{Math.round(masterVolume * 100)}%</span>
        </div>
        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-gray-400">自动均衡人声</span>
          <Switch label="自动均衡人声" checked={playbackBalanceEnabled} title="自动调低过响的成员，保留个人音量设置"
            onChange={onPlaybackBalanceToggle} />
        </div>
      </Popover>}

      {/* ====== Mic ====== */}
      <div className="flex items-center gap-0.5 sm:gap-0" onMouseEnter={() => { if (!ptt.enabled) enter('mic'); }} onMouseLeave={leave}>
        <button
          ref={micBtnRef}
          data-mic-toggle
          aria-busy={micOpening}
          disabled={!!micLock}
          data-ptt={ptt.enabled ? 'true' : undefined}
          aria-pressed={ptt.enabled ? !muted : undefined}
          aria-keyshortcuts={ptt.enabled ? 'V' : undefined}
          onPointerDown={ptt.pointerDown} onPointerUp={ptt.pointerUp}
          onPointerCancel={ptt.pointerUp} onLostPointerCapture={ptt.pointerUp}
          onContextMenu={e => { if (ptt.enabled) e.preventDefault(); }}
          style={ptt.enabled ? { touchAction: 'none', userSelect: 'none', WebkitTouchCallout: 'none' } : undefined}
          onClick={(e) => { e.stopPropagation(); if (prepareReviewMic || !ptt.enabled) onToggleMute(); }}
          className={`relative p-3 sm:p-2.5 rounded-xl transition-all active:scale-95 overflow-hidden ${
            muted || amIServerMuted
              ? 'audio-muted-mic border'
              : 'bg-gray-800/60 text-gray-300 border border-gray-600/50 hover:border-primary-500/40'
          }`}
          aria-label={micTitle}
          title={micTitle}
        >
          <div
            className="absolute bottom-0 left-0 right-0 bg-green-500/40 transition-all duration-100"
            style={{ height: muted || amIServerMuted ? '0%' : `${pct}%` }}
          />
          {micOpening ? <LoaderCircle aria-hidden="true" className="w-5 h-5 motion-safe:animate-spin" /> :
            ptt.enabled ? <span className="relative block w-5 h-5 text-sm font-bold" aria-hidden="true">{muted ? 'V' : '讲'}</span> : (muted || amIServerMuted) ? (
            <svg className="w-5 h-5 relative z-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              <line x1="1" y1="1" x2="23" y2="23" stroke="currentColor" strokeWidth="2" />
            </svg>
          ) : (
            <svg className="w-5 h-5 relative z-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
            </svg>
          )}
        </button>
        <button
          ref={micArrowRef}
          onClick={() => toggle('mic')} aria-controls={micOpen ? 'mic-settings' : undefined}
          className="flex items-center justify-center w-7 h-10 rounded-lg text-gray-400 hover:text-gray-200 active:scale-95 transition-all"
          title="麦克风设置" aria-expanded={micOpen}
        >
          <svg className={`w-3 h-3 transition-transform duration-200 ${micOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 12 12" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 4.5l3 3 3-3" />
          </svg>
        </button>
      </div>

      {micOpen && <Popover panel="mic" anchor={micBtnRef} trigger={micArrowRef} pinned={popup.pinned}
        onEnter={() => enter('mic')} onLeave={leave} onClose={close}>
        <div className="text-xs text-gray-400 mb-2">
          麦克风
          {!native && <>
            <button
              type="button"
              onClick={() => { micArrowRef.current?.focus({ preventScroll: true }); close(); onMicTest(); }}
              className="icon-btn small align-middle ml-1" aria-label="麦克风测试" title="麦克风测试"
            >
              <AudioLines />
            </button>
            <button type="button" className="icon-btn small float-right" title="智能校准" aria-label="智能校准"
              onClick={() => { micArrowRef.current?.focus({ preventScroll: true }); close(); onCalibrate(); }}>
              <ScanLine />
            </button>
          </>}
        </div>
        <select
          aria-label="麦克风" value={selectedInput === 'default' ? '' : selectedInput}
          onChange={(e) => onInputChange(e.target.value)}
          className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-7 text-xs text-white focus:outline-none focus:border-primary-500/50 mb-2"
        >
          <option value="">系统默认麦克风</option>
          {inputs.filter(d => d.deviceId && d.deviceId !== 'default').map((d) => (
            <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
          ))}
        </select>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-gray-400">按住说话 · V 键或长按麦克风</span>
          <Switch label="按住说话" checked={ptt.enabled} onChange={ptt.toggle} />
        </div>
        {ptt.enabled && <p className="text-xs mb-2 text-gray-400">松开即静音，关闭此模式后需手动开麦。</p>}
        <div className="flex items-center justify-between gap-2 mb-2 text-xs text-gray-400">
          <span>蓝牙耳机兼容{headsetLock && <small className="ml-1">· {headsetLock}</small>}</span>
          <Switch label="蓝牙耳机兼容" checked={native} disabled={!!headsetLock} onChange={onHeadsetChange}
            title={headsetLock ?? '耳机声音反复变调时可试用浏览器原生通话'} />
        </div>
        {native ? <p role="status" className="text-xs text-gray-400 max-w-[16rem] mb-2 leading-5">
          浏览器直接发送麦克风声音，暂停网页增益、噪声门和变声。{headsetLock ? '断开语音后可调降噪和增益。' : '开启兼容后需手动开麦。'}
        </p> : <>
          <label className="flex items-center gap-2 mb-2 text-xs text-gray-400">场景
            <select aria-label="音频场景" className="min-w-0 flex-1 bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-white"
              disabled={noiseTransiting || echoTransiting || agcTransiting || vocalEnhancerTransiting}
              value={currentScene(echoCancellationEnabled, noiseSuppressionEnabled ? noiseStrength : 'off', autoGainControlEnabled, vocalEnhancerEnabled, threshold)}
              onChange={e => {
                const scene = scenes.find(s => s.id === e.target.value);
                if (scene) onScene(scene);
              }}>
              <option value="" disabled>自定义</option>
              {scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-xs text-gray-400 w-10 shrink-0">增益</span>
            <input type="range" min="0" max="4" step="0.1" value={gain}
              aria-label="麦克风增益" aria-valuetext={`${gain.toFixed(1)} 倍`}
              onChange={(e) => onGainChange(parseFloat(e.target.value))}
              className="flex-1 min-w-0 h-6 accent-primary-500 cursor-pointer" />
            <span className="text-xs text-gray-400 w-10 text-right">{gain.toFixed(1)}x</span>
          </div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-xs text-gray-400 w-10 shrink-0">阈值</span>
            <input type="range" min="-60" max="-30" step="1" value={threshold}
              aria-label="噪声门阈值" aria-valuetext={`${threshold} 分贝`}
              onChange={(e) => onThresholdChange(parseInt(e.target.value))}
              className="flex-1 min-w-0 h-6 accent-primary-500 cursor-pointer" />
            <span className="text-xs text-gray-400 w-10 text-right">{threshold}dB</span>
          </div>
        </>}
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-gray-400">回声消除</span>
          <Switch label="回声消除" checked={echoCancellationEnabled} disabled={echoTransiting}
            onChange={onEchoCancellationToggle} />
        </div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-gray-400">自动增益</span>
          <Switch label="自动增益" checked={autoGainControlEnabled} disabled={agcTransiting || (native && !!headsetLock)}
            onChange={onAutoGainControlToggle} />
        </div>
        {!native && <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-gray-400">人声清晰</span>
          <Switch label="人声清晰" checked={vocalEnhancerEnabled} disabled={vocalEnhancerTransiting}
            onChange={onVocalEnhancerToggle} />
        </div>}
        {native ? (
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-400">浏览器降噪</span>
            <Switch label="浏览器降噪" checked={noiseSuppressionEnabled} disabled={!!headsetLock || noiseTransiting}
              onChange={onNoiseSuppressionToggle} />
          </div>
        ) : deviceNoise ? (
          <p role="status" className="text-xs text-gray-400 mb-2">设备已启用降噪，不再叠加网页降噪。</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs text-gray-400">降噪</span>
              {noiseSuppressionEnabled && (
                <select aria-label="降噪强度" title="轻柔可保留更多轻声和环境声" value={noiseStrength} disabled={noiseTransiting}
                  onChange={e => onNoiseStrengthChange(e.target.value as NoiseStrength)}
                  className="ml-auto bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-xs text-white">
                  <option value="strong">标准</option>
                  <option value="gentle">轻柔</option>
                </select>
              )}
              <Switch label="降噪" checked={noiseSuppressionEnabled} disabled={noiseTransiting}
                onChange={onNoiseSuppressionToggle} />
            </div>
            {echoCancellationEnabled && noiseSuppressionEnabled && (
              <p className="text-xs text-gray-400 max-w-[16rem] mb-2 leading-5">外放时建议保留回声消除。若有断音，可选轻柔或关闭降噪试听。</p>
            )}
          </>
        )}
        {voiceChangerEnabled && (
          <VoiceChangerControls
            onToggle={onVoiceChangerToggle}
            onPresetChange={onVoiceChangerPresetChange}
            onPreview={() => { micArrowRef.current?.focus({ preventScroll: true }); close(); onVoiceChangerPreview(); }}
            transiting={vcTransiting}
          />
        )}
      </Popover>}
    </div>
  );
};
