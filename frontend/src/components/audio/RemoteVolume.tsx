import React from 'react';
import { useMediaStore } from '../../stores/mediaStore';

interface RemoteVolumeProps {
  deviceId: string;
  userId: string;
  nickname: string;
}

export const RemoteVolume: React.FC<RemoteVolumeProps> = ({ deviceId, userId, nickname }) => {
  const value = useMediaStore((s) => s.memberGains.get(userId) ?? s.remoteAudioGains.get(deviceId) ?? 1);
  const setRemoteAudioGain = useMediaStore((s) => s.setRemoteAudioGain);
  const isVoiceConnected = useMediaStore((s) => s.isVoiceConnected);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <input
        type="range"
        min="0"
        aria-label={`${nickname}的成员音量`} aria-valuetext={`${Math.round(value * 100)}%`}
        max="1"
        step="0.05"
        value={value}
        onChange={(e) => setRemoteAudioGain(deviceId, userId, Number(e.target.value))}
        className={`remote-volume-range min-w-0 flex-1 w-16 h-6 cursor-pointer ${isVoiceConnected ? 'accent-primary-500' : 'accent-gray-600 opacity-50'}`}
        disabled={!isVoiceConnected}
        onClick={(e) => e.stopPropagation()}
      />
      <span className="remote-volume-value shrink-0 text-[10px] text-gray-400 w-7 text-right">{Math.round(value * 100)}%</span>
    </div>
  );
};
