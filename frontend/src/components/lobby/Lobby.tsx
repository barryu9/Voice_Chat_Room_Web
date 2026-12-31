import React, { useEffect, useState, useRef } from 'react';
import { useRoomStore } from '../../stores/roomStore';
import { useUserStore } from '../../stores/userStore';
import { useAdminStore } from '../../stores/adminStore';
import { useMediaStore } from '../../stores/mediaStore';
import { submitAction } from '../../services/actionService';
import { endCurrentSession, getSocket } from '../../services/socketService';
import { EVENTS } from '../../utils/constants';
import { getSavedNickname, saveNickname } from '../../utils/cookies';
import { containsBlockedWord } from '../../utils/blockedWords';
import { ChannelCard } from './ChannelCard';
import { NicknameModal } from './NicknameModal';
import { AdminLogin } from '../admin/AdminLogin';
import { Announcement } from '../common/Announcement';
import { showToast } from '../common/Toast';
import { TechBackground } from '../common/TechBackground';
import { MobileMembersButton } from '../common/OnlineMembersPanel';
import { SettingsPanel } from '../common/SettingsPanel';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { ChannelPasswordModal } from './ChannelPasswordModal';
import { CreateUserChannelModal } from './CreateUserChannelModal';
import { EditUserChannelModal } from './EditUserChannelModal';
import { ConfirmModal } from '../common/ConfirmModal';
import { useModalDialog } from '../../hooks/useModalDialog';

export const Lobby: React.FC = () => {
  const channels = useRoomStore((s) => s.channels);
  const isLoggedIn = useUserStore((s) => s.isLoggedIn);
  const currentRoom = useUserStore((s) => s.currentRoom);
  const userId = useUserStore((s) => s.userId);
  const nickname = useUserStore((s) => s.nickname);
  const setNickname = useUserStore((s) => s.setNickname);
  const logout = useUserStore((s) => s.logout);
  const announcement = useRoomStore((s) => s.notification);
  const announcements = useRoomStore((s) => s.announcements);
  const siteName = useRoomStore((s) => s.siteName);
  const version = useRoomStore((s) => s.version);
  const pendingChannelId = useRoomStore((s) => s.pendingChannelId);
  const setPendingChannelId = useRoomStore((s) => s.setPendingChannelId);
  const showAdmin = useAdminStore((s) => s.isAdmin);
  const adminConfig = useAdminStore((s) => s.config);
  const setShowPanel = useAdminStore((s) => s.setShowPanel);
  const { isSupported, isInstalled, installApp } = useInstallPrompt();
  const allowedBitrates = adminConfig.userChannelAllowedBitrates.split(',').filter(Boolean).map(Number);
  const showAdminEntry = new URLSearchParams(window.location.search).has('admin');
  const [editingNickname, setEditingNickname] = useState(false);
  const [newNickname, setNewNickname] = useState('');
  const [editError, setEditError] = useState('');
  const [savingNickname, setSavingNickname] = useState(false);
  const [pwdRoomId, setPwdRoomId] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editChannelRoomId, setEditChannelRoomId] = useState('');
  const [deleteChannelRoomId, setDeleteChannelRoomId] = useState('');
  const nicknameDialogRef = useModalDialog(() => setEditingNickname(false), editingNickname);
  const editChannel = channels.find(c => c.roomId === editChannelRoomId);
  const connectionState = useUserStore((s) => s.connectionState);
  const reconnectAttempt = useUserStore((s) => s.reconnectAttempt);
  const pwdRoomRef = useRef(pwdRoomId);
  useEffect(() => {
    pwdRoomRef.current = pwdRoomId;
  }, [pwdRoomId]);

  useEffect(() => {
    getSocket()?.emit(EVENTS.CLIENT.ROOM_LIST);
  }, []);

  useEffect(() => {
    const handler = (data: any) => {
      if (data.event === EVENTS.CLIENT.ROOM_JOIN && pwdRoomRef.current) {
        setPwdError(data.message || '密码错误');
      }
    };
    getSocket()?.on(EVENTS.SERVER.ERROR, handler);
    return () => { getSocket()?.off(EVENTS.SERVER.ERROR, handler); };
  }, []);

  useEffect(() => {
    if (!pendingChannelId || channels.length === 0) return;
    const target = channels.find((c) => c.roomId === pendingChannelId);
    if (!target) {
      showToast('频道不存在', 'error');
      setPendingChannelId('');
      return;
    }
    if (target.hasPassword && !showAdmin) {
      setPwdRoomId(pendingChannelId);
      setPwdError('');
    } else {
      getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, { roomId: pendingChannelId });
    }
    setPendingChannelId('');
  }, [pendingChannelId, channels, showAdmin]);

  const handleJoin = (roomId: string) => {
    getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, { roomId });
  };

  const handleJoinWithPwd = (roomId: string) => {
    if (showAdmin) {
      handleJoin(roomId);
      return;
    }
    setPwdRoomId(roomId);
    setPwdError('');
  };

  const handlePwdSubmit = async (password: string) => {
    getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, { roomId: pwdRoomId, password });
  };

  const handlePwdClose = () => {
    setPwdRoomId('');
    setPwdError('');
    setPendingChannelId('');
  };

  const handleEditChannel = (roomId: string) => {
    setEditChannelRoomId(roomId);
  };

  const handleDeleteChannel = (roomId: string) => {
    setDeleteChannelRoomId(roomId);
  };

  const confirmDeleteChannel = async () => {
    const roomId = deleteChannelRoomId;
    if (!roomId) return;
    try {
      await submitAction('user:channel-delete', { roomId }, 'user:channel-deleted', reply => reply.roomId === roomId);
      showToast('频道已删除', 'success');
      setDeleteChannelRoomId('');
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleLogout = () => {
    endCurrentSession();
    saveNickname(null);
    useMediaStore.getState().reset();
    logout();
  };

  const handleStartEditNickname = () => {
    setNewNickname(nickname);
    setEditError('');
    setEditingNickname(true);
  };

  const handleSaveNickname = async () => {
    if (savingNickname) return;
    const trimmed = newNickname.trim();
    if (!trimmed || trimmed === nickname) {
      setEditingNickname(false);
      return;
    }
    if (containsBlockedWord(trimmed)) {
      setEditError('昵称包含违规词汇，请修改');
      return;
    }
    setSavingNickname(true);
    try {
      await submitAction('user:updateNickname', { nickname: trimmed }, 'user:nickname-updated');
      setNickname(trimmed);
      if (getSavedNickname() === nickname && !saveNickname(trimmed)) {
        showToast('已修改昵称，此浏览器无法保存昵称', 'warning');
      }
      setEditingNickname(false);
    } catch (error) {
      setEditError((error as Error).message);
    } finally {
      setSavingNickname(false);
    }
  };

  if (!isLoggedIn) {
    return <NicknameModal />;
  }

  return (
    <div className="min-h-[100dvh] relative">
      <TechBackground />
      <div className="max-w-6xl mx-auto px-4 py-6 relative z-10">
        {connectionState !== 'connected' && (
          <div className={`mb-4 px-4 py-2 rounded-lg text-xs text-center ${
            connectionState === 'reconnecting' ? 'theme-notice' :
            connectionState === 'disconnected' ? 'theme-alert-warning' :
            'theme-alert-error'
          }`}>
            {connectionState === 'reconnecting' && `正在重连服务器... (${reconnectAttempt}/120)`}
            {connectionState === 'disconnected' && '连接已断开，正在尝试重连...'}
            {connectionState === 'failed' && '服务器连接失败，请刷新页面重试'}
          </div>
        )}
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 mb-6">
          <h1 className="theme-brand-title break-words text-xl sm:text-3xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent">
            {siteName}
          </h1>
          <p className="col-span-2 sm:col-span-1 row-start-2 text-gray-500 text-sm flex items-center gap-2">
            <span className="shrink-0">已登录</span>
            <span className="text-gray-300 truncate" title={nickname}>{nickname}</span>
            <button
              onClick={handleStartEditNickname}
              className="shrink-0 min-h-8 px-1 text-sm text-primary-400 hover:text-primary-300 transition-colors" title="编辑昵称"
            >
              编辑
            </button>
            <MobileMembersButton />
          </p>
          <div className="col-start-2 row-start-1 sm:row-span-2 flex gap-1.5 sm:gap-3 self-start">
            <SettingsPanel />
            {isSupported && !isInstalled && (
              <button
                onClick={() => { installApp(); }}
                title="安装到桌面"
                className="p-3 sm:p-2 rounded-lg transition-all bg-white/5 text-gray-400 hover:text-gray-200 hover:bg-white/10"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </button>
            )}
            <button
              onClick={handleLogout}
              title="退出登录"
              className="semantic-red-button p-3 sm:p-2 rounded-lg transition-all"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
            {!showAdmin && showAdminEntry && <AdminLogin />}
            {showAdmin && (
              <button
                onClick={() => setShowPanel(true)}
                title="管理面板"
                className="p-3 sm:p-2 bg-primary-600 hover:bg-primary-500 text-white rounded-lg transition-all"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </button>
            )}
          </div>
        </header>

        {announcements.length > 0 && (
          <div className="mb-6">
            <Announcement announcements={announcements} />
          </div>
        )}
        {announcement && (
          <div className="mb-6">
            <div className="theme-notice px-4 py-3 rounded-xl text-sm">
              {announcement}
            </div>
          </div>
        )}

        {channels.length === 0 ? (
          <div className="text-center py-16 text-gray-600">
            <p className="text-lg">暂无可用频道</p>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-white mb-1">固定频道</h2>
              <p className="text-gray-500 text-sm">管理员创建的频道</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {channels.filter(c => c.type !== 'user').map((ch) => (
                <ChannelCard key={ch.roomId} channel={ch} onJoin={handleJoin} onJoinWithPwd={handleJoinWithPwd} disabled={currentRoom === ch.roomId} currentUserId={userId} />
              ))}
            </div>

            {adminConfig.userChannelEnabled && (
            <>
            <hr className="border-gray-700/30 mb-6" />
            <div className="mb-4 flex items-center gap-2 justify-between">
              <div>
                <h2 className="text-xl font-semibold text-white mb-1">临时频道</h2>
                <p className="text-gray-500 text-sm">临时频道，无人时自动删除</p>
              </div>
              <button onClick={() => setShowCreateModal(true)} className="shrink-0 bg-primary-600 hover:bg-primary-500 text-white text-sm px-4 py-2 rounded-lg transition-all">
                + 创建频道
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(channels.filter(c => c.type === 'user') as any[]).sort((a, b) => {
                const aOwn = a.creatorUserId === userId;
                const bOwn = b.creatorUserId === userId;
                if (aOwn && !bOwn) return -1;
                if (!aOwn && bOwn) return 1;
                return 0;
              }).map((ch) => (
                <ChannelCard key={ch.roomId} channel={ch} onJoin={handleJoin} onJoinWithPwd={handleJoinWithPwd} disabled={currentRoom === ch.roomId} isAdmin={showAdmin} currentUserId={userId} onEdit={handleEditChannel} onDelete={handleDeleteChannel} />
              ))}
            </div>
            </>
            )}
          </>
        )}

        <footer className="mt-10 pb-2 text-center text-[11px] text-gray-500" aria-label="版本信息">
          {version || '2026.05.24.v1'}
        </footer>
      </div>

      {editingNickname && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div ref={nicknameDialogRef} role="dialog" aria-modal="true" aria-labelledby="edit-nickname-title" tabIndex={-1} className="glass-panel p-6 w-full max-w-sm mx-4 animate-in zoom-in-95 fade-in duration-200">
            <h3 id="edit-nickname-title" className="text-lg font-semibold text-white mb-5">修改昵称</h3>
            <input
              value={newNickname}
              onChange={(e) => { setNewNickname(e.target.value); setEditError(''); }}
              maxLength={16}
              placeholder="输入新昵称"
              className="w-full bg-gray-800/60 border border-gray-600/50 rounded-xl px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500/50 mb-4"
              data-autofocus aria-label="新昵称"
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') handleSaveNickname();
              }}
            />
            {editError && <p role="alert" className="text-red-400 text-xs mb-4 -mt-2">{editError}</p>}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setEditingNickname(false)} className="flex-1 bg-gray-700 hover:bg-gray-600 text-white text-sm py-2.5 rounded-xl transition-all">取消</button>
              <button disabled={savingNickname} onClick={handleSaveNickname} className="flex-1 bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white text-sm py-2.5 rounded-xl transition-all">保存</button>
            </div>
          </div>
        </div>
      )}

      {pwdRoomId && (
        <ChannelPasswordModal
          channelName={channels.find(c => c.roomId === pwdRoomId)?.name || pwdRoomId}
          onSubmit={handlePwdSubmit}
          onClose={handlePwdClose}
          error={pwdError}
        />
      )}

      {showCreateModal && (
        <CreateUserChannelModal
          onClose={() => setShowCreateModal(false)}
          maxNameLen={adminConfig.userChannelMaxNameLen}
          maxUsers={adminConfig.userChannelMaxUsers}
          allowedBitrates={allowedBitrates}
          voiceChangerGlobalEnabled={adminConfig.voiceChangerEnabled}
        />
      )}

      {editChannel && (
        <EditUserChannelModal
          channel={editChannel}
          maxNameLen={adminConfig.userChannelMaxNameLen}
          maxUsers={adminConfig.userChannelMaxUsers}
          allowedBitrates={allowedBitrates}
          onClose={() => setEditChannelRoomId('')}
          voiceChangerGlobalEnabled={adminConfig.voiceChangerEnabled}
        />
      )}
      {deleteChannelRoomId && <ConfirmModal title="删除频道" message="确定要删除该临时频道吗？频道内用户将被移出。" onCancel={() => setDeleteChannelRoomId('')} onConfirm={confirmDeleteChannel} />}
    </div>
  );
};
