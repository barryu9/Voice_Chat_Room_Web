import { useModalDialog } from '../../hooks/useModalDialog';
import { getAudioContext, getMicTrack, usingDirectCapture } from '../../services/audioService';
import { useVoiceChangerStore } from '../../stores/voiceChangerStore';
import { useCallStats } from '../../hooks/useCallStats';
import { useMediaStore } from '../../stores/mediaStore';
import { useRoomStore } from '../../stores/roomStore';
import { memberCodes, memberLabel } from '../../utils/memberNames';

function fmt(value: number | undefined, unit: string, digits = 0) {
  return value == null || !Number.isFinite(value) ? '—' : value.toFixed(digits) + unit;
}

export function CallDiagnostics({ onClose }: { onClose: () => void }) {
  const ref = useModalDialog(onClose);
  const stats = useCallStats();
  const quality = useMediaStore(s => s.audioQuality);
  const mic = useMediaStore(s => s.myAudioLevel);
  const muted = useMediaStore(s => s.isMicMuted || s.amIServerMuted);
  const settings = getMicTrack()?.getSettings();
  const direct = usingDirectCapture();
  const changing = useVoiceChangerStore(s => s.enabled && s.chainReady);
  const noise = useMediaStore(s => s.noiseStatus);
  const members = useRoomStore(s => s.roomUsers);
  const online = useRoomStore(s => s.onlineUsers);
  const codes = memberCodes([...online, ...members.values()]);
  const receivers = [...(stats?.receive ?? [])];
  const poorDownlink = receivers.some(([, row]) => (row.loss ?? 0) > 3 || (row.jitter ?? 0) > 40 || (row.concealment ?? 0) > 5);
  const ready = quality.quality !== '检测中';

  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="call-diag" tabIndex={-1}
      className="glass-panel w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-3 text-sm text-gray-300">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white" id="call-diag">通话质量诊断</h3>
        <button className="w-9 h-9" aria-label="关闭诊断" onClick={onClose}>✕</button>
      </div>
      <section className="glass-card p-3 leading-6 tabular-nums">
        <h4 className="text-white">本机发送 · {quality.quality} {stats?.transport}</h4>
        <p>往返 {fmt(quality.rtt || undefined, ' ms')} · 丢包 {fmt(ready ? quality.loss : undefined, '%', 1)} · 上行抖动 {fmt(stats?.uplinkJitter, ' ms')}</p>
        <p>实测速率 {fmt(stats?.send?.kbps, ' kbps', 1)} · 上限 {fmt(quality.bitrate / 1000, ' kbps')}</p>
        <p>麦克风 {muted ? '静音' : fmt(mic, ' dBFS')} · 回声消除 {settings?.echoCancellation == null ? '—' : settings.echoCancellation ? '开' : '关'}</p>
        {settings && <p>采集 {fmt(settings.sampleRate, ' Hz')} · {direct ? '蓝牙兼容 · 浏览器直发' :
          '网页处理 ' + fmt(getAudioContext()?.sampleRate, ' Hz') + (changing ? ' · 变声开' : ' · 变声关')}</p>}
        <p>降噪 · {direct && settings?.noiseSuppression == null ? '设备未报告' :
          { device: '设备处理', running: '网页处理', unavailable: '不可用', idle: '关闭' }[noise]}
          {direct && <span> · 自动增益 {settings?.autoGainControl == null ? '—' : settings.autoGainControl ? '开' : '关'}</span>}</p>
      </section>
      <h4 className="text-white">本机接收 · {receivers.length} 路</h4>
      {receivers.length === 0 && <p className="text-xs text-gray-400">正在等待其他成员的语音数据。</p>}
      {receivers.map(([id, row]) => {
        const member = members.get(id);
        return member && <div key={id} className="glass-card p-3 tabular-nums text-xs leading-5">
          <p className="text-sm text-white break-all">{memberLabel(member, codes.get(id))} · {fmt(row.kbps, ' kbps', 1)}</p>
          <p>丢包 {fmt(row.loss, '%', 1)} · 抖动 {fmt(row.jitter, ' ms')} · 音频补偿 {fmt(row.concealment, '%', 1)}</p>
        </div>;
      })}
      <p className="text-xs leading-5 text-gray-300">{poorDownlink || (stats?.uplinkJitter ?? 0) > 40 || (ready && quality.quality !== '良好')
        ? '检测到网络波动。建议暂停大流量下载，或切换到更稳定的网络。'
        : direct ? '若声音仍有变调，可换用手机自带麦克风对比。断开语音后可调整浏览器降噪。'
        : '若声音断续，可戴耳机，尝试轻柔降噪并用麦克风测试对比效果。'}</p>
      <p className="text-xs text-gray-400">约每 2 秒采样。音频补偿表示浏览器补出的采样占比。暂缺数据用 — 表示。</p>
    </div>
  </div>;
}
