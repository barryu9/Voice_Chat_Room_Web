import { Ellipsis, MicOff, ShieldCheck, Star } from 'lucide-react';
import React, { useState, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { memberLabel as labelForMember } from '../../utils/memberNames';
import { ConfirmModal } from '../common/ConfirmModal';
import { useRoomStore } from '../../stores/roomStore';
import type { UserInfo } from '../../utils/constants';
import { getAvatarColor, getInitial, getLightAvatarColor } from '../../utils/helpers';
import { SpeakingIndicator } from './SpeakingIndicator';
import { RemoteVolume } from '../audio/RemoteVolume';
import { useUserStore } from '../../stores/userStore';
import { useAdminStore } from '../../stores/adminStore';
import { useMediaStore } from '../../stores/mediaStore';
import { getSocket } from '../../services/socketService';
import { LatencyIndicator } from './LatencyIndicator';
import { EVENTS } from '../../utils/constants';

interface UserCardProps {
  user: UserInfo;
  code?: string;
}

export const UserCard: React.FC<UserCardProps> = React.memo(({ user, code }) => {
  const speaker = useRoomStore(s => s.activeSpeakers.get(user.userId));
  const isAdmin = useAdminStore((s) => s.isAdmin);
  const currentUserId = useUserStore((s) => s.userId);
  const currentRoom = useUserStore((s) => s.currentRoom);
  const channels = useRoomStore((s) => s.channels);
  const currentChannel = channels.find(c => c.roomId === currentRoom);
  const isCreator = currentChannel?.type === 'user' && currentChannel?.creatorUserId === currentUserId;
  const priority = useRoomStore(s => s.priorityUsers.has(user.userId));
  const togglePriority = useRoomStore(s => s.togglePriority);
  const isMuted = useMediaStore((s) => s.mutedUsers.has(user.userId));
  const toggleMuteUser = useMediaStore((s) => s.toggleMuteUser);
  const peerLatency = useRoomStore((s) => s.peerLatencies.get(user.userId));
  const vcState = useRoomStore((s) => s.vcStates.get(user.userId));
  const emoji = useRoomStore(s => s.emojis.get(user.userId));
  const serverMutedExpires = useMediaStore((s) => s.serverMutedUsers.get(user.userId));
  const [confirmKick, setConfirmKick] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const isAdminTarget = useRoomStore(s => s.onlineUsers.some(u => u.userId === user.userId && u.isAdmin));
  const memberLabel = labelForMember(user, code);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeMenu = () => {
    trigger.current?.focus({ preventScroll: true });
    setShowMenu(false);
  };
  useEffect(() => {
    if (!showMenu) return;
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) setShowMenu(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [showMenu]);
  const [emojiBubbles, setEmojiBubbles] = useState<Array<{ id: string; emoji: string; x: number }>>([]);

  useEffect(() => {
    if (!emoji || Date.now() - emoji.sentAt > 3800) return;
    const id = String(Math.random());
    const bubble = { id, emoji: emoji.value, x: 12 + Math.random() * 64 };
    setEmojiBubbles(items => [...items, bubble].slice(-6));
  }, [emoji]);

  const isSelf = user.userId === currentUserId;
  const isReconnecting = !!user.reconnecting;
  const speakingLevel = speaker?.level ?? -100;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!serverMutedExpires) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [serverMutedExpires]);
  useEffect(() => {
    if (!serverMutedExpires || serverMutedExpires > now) return;
    useMediaStore.getState().removeServerMutedUser(user.userId);
    if (isSelf) useMediaStore.getState().setAmIServerMuted(false);
  }, [serverMutedExpires, now, isSelf, user.userId]);
  const isServerMuted = !!(serverMutedExpires && serverMutedExpires > now);

  const isSpeaking = !!speaker?.isSpeaking && !user.micMuted && !isReconnecting && !isServerMuted;
  const handleToggleLocalMute = () => toggleMuteUser(user.userId);

  const handleTempMute = () => {
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_TEMP_MUTE, { targetUserId: user.userId });
    closeMenu();
  };

  const avatarDarkColor = getAvatarColor(user.userId);
  const avatarLightColor = getLightAvatarColor(user.userId);
  const initial = getInitial(user.nickname);

  const handleKick = () => {
    setConfirmKick(false);
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_KICK, { targetUserId: user.userId });
  };

  const handleBan = () => {
    useAdminStore.getState().setBanTarget({ userId: user.userId, nickname: user.nickname });
    closeMenu();
  };

  const handleMute = () => {
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_MUTE_TARGET, { targetUserId: user.userId });
    closeMenu();
  };

  const handleUnmute = () => {
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_UNMUTE_TARGET, { targetUserId: user.userId });
    closeMenu();
  };

  return (
    <div
      className={`glass-card speaker-tile min-w-0 px-2 pt-5 pb-3 sm:px-2.5 flex flex-col items-center gap-2 relative transition-all duration-300 group/hover ${
        isSelf ? 'ring-1 ring-primary-500/30' : ''
      } ${isReconnecting ? 'opacity-75 ring-1 ring-yellow-500/30' : ''}`}
      role="group" aria-label={isSelf ? memberLabel + '（我）' : memberLabel}
      style={showMenu ? { zIndex: 20 } : undefined}
    >
      {emojiBubbles.map((bubble, index) => <span key={bubble.id} onAnimationEnd={() => setEmojiBubbles(items => items.filter(item => item.id !== bubble.id))} className="theme-emoji-bubble absolute top-2 z-10 px-2 py-1 text-lg" style={{ left: `${bubble.x}%`, animationDelay: `${index * 70}ms` }} aria-label="表情">{bubble.emoji}</span>)}
      {!isSelf && <button type="button" className={`absolute top-0 left-0 w-8 h-8 text-lg rounded-lg hover:bg-white/5 ${priority ? 'text-yellow-400' : 'text-gray-400 hover:text-white'}`}
        title={priority ? '取消重点收听' : '重点收听 · 对方说话时仅在本机调低其他人'}
        aria-label={'重点收听 ' + memberLabel} aria-pressed={priority} onClick={() => togglePriority(user.userId)}>
        <Star aria-hidden size={17} fill={priority ? 'currentColor' : 'none'} className="mx-auto" />
      </button>}
      {/* Avatar */}
      <div className="relative">
        <div
          aria-hidden="true"
          className={`avatar-circle rounded-full flex items-center justify-center text-white font-bold text-lg select-none ${isSpeaking ? 'avatar-speaking' : ''}`}
          style={{
            width: 48,
            height: 48,
            '--avatar-dark': avatarDarkColor,
            '--avatar-light': avatarLightColor,
            '--avatar-glow-dark': `${avatarDarkColor}80`,
            '--avatar-glow-light': `${avatarLightColor}99`,
          } as React.CSSProperties}
        >
          {initial}
        </div>
        <SpeakingIndicator isSpeaking={isSpeaking} level={speakingLevel} />
        {isSpeaking && (
          <span className="theme-speaking-badge absolute -right-1 -bottom-1" role="img" aria-label="正在说话" data-tip="正在说话">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 9.5v5h3.5L13 18V6L8.5 9.5H5z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 9a4 4 0 010 6" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M18.5 6.5a7.5 7.5 0 010 11" />
            </svg>
          </span>
        )}
      </div>

      <div className="w-full min-w-0 text-center">
        <p className="break-all text-xs sm:text-sm font-medium text-white">
          {user.nickname}
          {isSelf && <span className="text-gray-500 text-xs ml-1">(我)</span>}
        </p>
        {code && <p className="break-all text-xs text-gray-400">同名 · #{code}</p>}
        {isAdminTarget && <span className="inline-block align-middle text-primary-400 mx-1" role="img" data-tip="管理员" aria-label="管理员"><ShieldCheck size={16} /></span>}
        {isReconnecting && <p className="text-xs text-yellow-400">正在重连</p>}
        {isMuted && <p className="text-xs text-red-400">已被你静音</p>}
        {user.micMuted && !isServerMuted && !isReconnecting && <span className="inline-block align-middle text-gray-400 mx-1" role="img" data-tip="已关麦" aria-label="已关麦"><MicOff size={15} /></span>}
        {vcState?.enabled && <p className="text-xs text-green-400">变声：{vcState.presetLabel}</p>}
        {peerLatency != null && (
          <div className="mt-0.5 flex justify-center">
            <LatencyIndicator latency={peerLatency} />
          </div>
        )}
        {isServerMuted && (
          <p className="text-xs text-yellow-400 mt-0.5">
            已被禁言
            {(isAdmin || isSelf || isCreator) && serverMutedExpires ? ` ${Math.max(0, Math.ceil((serverMutedExpires - now) / 1000))}s` : ''}
          </p>
        )}
      </div>

      {/* Keep the controls clear of the member's name, including on touch laptops. */}
      {!isSelf && (
        <div className="remote-volume-toolbar flex w-full max-w-[10rem] min-w-0 items-center justify-center gap-0.5 mt-auto rounded-lg py-0.5 sm:px-1 bg-gray-900/80">
          <button
            onClick={handleToggleLocalMute}
            className={`remote-volume-icon shrink-0 text-gray-400 hover:text-white transition-colors p-1 ${isMuted ? 'text-yellow-400' : ''}`}
            aria-label={(isMuted ? '取消静音 ' : '静音 ') + memberLabel}
            title={isMuted ? '取消静音' : '静音'}
          >
            {isMuted ? (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
                <line x1="17" y1="9" x2="23" y2="15" stroke="currentColor" strokeWidth="2" />
                <line x1="23" y1="9" x2="17" y2="15" stroke="currentColor" strokeWidth="2" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
              </svg>
            )}
          </button>
          <RemoteVolume deviceId={user.deviceId} userId={user.userId} nickname={memberLabel} />
        </div>
      )}

      {confirmKick && createPortal(
        <ConfirmModal title="踢出频道" confirmLabel="确认踢出"
          message={`确定踢出“${memberLabel}”吗？冷却期间，该设备不能重新加入本频道，已在线的其他会话不受影响。`}
          onCancel={() => setConfirmKick(false)} onConfirm={handleKick} />,
        document.body
      )}

      {/* Admin/Creator menu */}
      {(isAdmin || isCreator) && !isSelf && !isAdminTarget && (
        <div ref={menu} className="absolute top-0 right-0" onKeyDown={e => {
          if (e.key === 'Escape' && showMenu) {
            e.preventDefault();
            closeMenu();
          }
        }}>
          <button
            ref={trigger} type="button" aria-expanded={showMenu} aria-controls={showMenu ? menuId : undefined}
            title={'管理 ' + memberLabel} aria-label={'管理 ' + memberLabel}
            onClick={() => setShowMenu(!showMenu)}
            className="text-gray-400 hover:text-white text-base w-8 h-8 rounded transition-colors"
          >
            <Ellipsis aria-hidden size={18} className="mx-auto" />
          </button>
          {showMenu && (
            <div id={menuId} role="group" aria-label={memberLabel + '的管理操作'}
              className="member-actions absolute right-0 top-full glass-panel p-1.5 flex flex-col gap-1 min-w-[92px] max-h-[50dvh] overflow-y-auto shadow-xl z-20">
              {isServerMuted ? (
                <button onClick={handleUnmute} className="text-xs text-green-300 hover:bg-green-500/10 px-2 min-h-8 rounded text-left">解禁</button>
              ) : (
                <button onClick={handleMute} className="text-xs text-yellow-300 hover:bg-yellow-500/10 px-2 min-h-8 rounded text-left">禁言</button>
              )}
              <button onClick={() => { closeMenu(); setConfirmKick(true); }} className="text-xs text-orange-300 hover:bg-orange-500/10 px-2 min-h-8 rounded text-left">踢出</button>
              <button onClick={handleTempMute} className="text-xs text-yellow-400 hover:bg-yellow-500/10 px-2 min-h-8 rounded text-left">强制关麦</button>
              {isAdmin && (
                <button onClick={handleBan} className="text-xs text-red-400 hover:bg-red-500/10 px-2 min-h-8 rounded text-left">封禁</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
