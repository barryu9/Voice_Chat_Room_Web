import { ArrowUpRight, AudioLines, Crown, Gamepad2, Headphones, LockKeyhole, Mic, Pencil, Radio, Trash2, UsersRound } from 'lucide-react';
import React from 'react';
import type { Channel } from '../../utils/constants';
import { AUDIO_QUALITY_TIERS } from '../../utils/constants';

function getQualityName(bitrate?: number): string {
  const tier = AUDIO_QUALITY_TIERS.find((t) => t.value === (bitrate ?? 48));
  return tier?.label ?? '标准';
}

function fmtStatus(channel: Channel): string | null {
  const online = channel.onlineCount ?? 0;
  const voice = channel.voiceCount ?? 0;
  if (online > 0) return `${online} 人在线 · ${voice} 人语音中`;
  if (!channel.lastActivityAt) return '暂无人在线';
  const elapsed = (Date.now() - new Date(channel.lastActivityAt || Date.now()).getTime()) / 1000;
  if (elapsed < 60) return '刚刚活跃';
  const mins = Math.ceil(elapsed / 60);
  return mins <= 60 ? `${mins} 分钟前有人来过` : '暂无人在线';
}

interface ChannelCardProps {
  channel: Channel;
  onJoin: (roomId: string) => void;
  onJoinWithPwd: (roomId: string) => void;
  onEdit?: (roomId: string) => void;
  onDelete?: (roomId: string) => void;
  isAdmin?: boolean;
  disabled?: boolean;
  currentUserId?: string | null;
}

export const ChannelCard: React.FC<ChannelCardProps> = ({
  channel, onJoin, onJoinWithPwd, onEdit, onDelete, isAdmin, disabled, currentUserId,
}) => {
  const qualityName = getQualityName(channel.audioBitrate);
  const hasPassword = !!channel.hasPassword;
  const isUserChannel = channel.type === 'user';
  const status = fmtStatus(channel);
  const isCreator = isUserChannel && currentUserId === channel.creatorUserId;
  const canManage = isAdmin;

  const displayOnline = channel.onlineCount != null ? channel.onlineCount : 0;
  const displayMax = channel.maxUsers || 10;

  const handleClick = () => {
    if (disabled) return;
    if (hasPassword && !isCreator) onJoinWithPwd(channel.roomId);
    else onJoin(channel.roomId);
  };

  const Icon = isUserChannel ? Radio : channel.roomId === 'gaming' ? Gamepad2 : channel.roomId === 'music' ? Headphones : AudioLines;
  return (
    <div className={'glass-card channel-tile' + (isCreator ? ' mine' : '')} onClick={handleClick}>
      <div className="flex items-center gap-3">
        <div className="channel-icon" aria-hidden><Icon size={24} /></div>
        <div className="flex-1 min-w-0">
          <h3 className="flex items-center gap-1 text-lg font-semibold text-white">
            <span className="truncate" title={channel.name}>{channel.name}</span>
            {hasPassword && <span data-tip="密码频道" aria-label="密码频道" role="img"><LockKeyhole size={15} /></span>}
            {isCreator && <span data-tip="你是创建者" aria-label="你是创建者" role="img"><Crown size={15} /></span>}
          </h3>
          <p className="text-xs text-gray-400 truncate mt-0.5">{isUserChannel ? channel.creatorNickname || channel.creatorUserId?.slice(0, 8) : '#' + channel.roomId}</p>
        </div>
        <button disabled={disabled} onClick={e => { e.stopPropagation(); handleClick(); }} className="icon-btn join-channel" title="加入" aria-label={'加入' + channel.name}><ArrowUpRight /></button>
      </div>
      <div className="channel-stats">
        <span data-tip={status ?? '在线人数'}><UsersRound />{displayOnline} / {displayMax}</span>
        <span data-tip="语音中" className={channel.voiceCount ? 'text-green-400' : ''}><Mic />{channel.voiceCount ?? 0}</span>
        {isUserChannel && canManage ?
          <div className="ml-auto flex" onClick={e => e.stopPropagation()}>
            {onEdit && <button onClick={() => onEdit(channel.roomId)} className="icon-btn small" title="编辑"><Pencil /></button>}
            {onDelete && <button onClick={() => onDelete(channel.roomId)} className="icon-btn small danger" title="删除"><Trash2 /></button>}
          </div> :
          <span className="ml-auto" data-tip={'音质 ' + (channel.audioBitrate ?? 48) + ' kbps'}><AudioLines />{qualityName}</span>}
      </div>
      <div className="occupancy" aria-hidden><div style={{ width: Math.min(100, displayOnline / displayMax * 100) + '%' }} /></div>
    </div>
  );
};
