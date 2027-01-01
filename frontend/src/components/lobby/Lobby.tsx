import { Clock3, Download, LogOut, Pencil, Plus, Radio, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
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
import { GameTables } from './GameTables';
import { joinPayload } from '../../services/gameService';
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
  const fixed = channels.filter(c => !c.gameKind && c.type !== 'user');
  const temporary = channels.filter(c => !c.gameKind && c.type === 'user');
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
      getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(pendingChannelId));
    }
    setPendingChannelId('');
  }, [pendingChannelId, channels, showAdmin]);

  const watching = useRef(false);
  const handleJoin = (roomId: string, watch = false) => {
    getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(roomId, { watch }));
  };

  const handleJoinWithPwd = (roomId: string, watch = false) => {
    watching.current = watch;
    if (showAdmin) {
      handleJoin(roomId, watch);
      return;
    }
    setPwdRoomId(roomId);
    setPwdError('');
  };

  const handlePwdSubmit = async (password: string) => {
    getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(pwdRoomId, { password, watch: watching.current }));
  };

  const handlePwdClose = () => {
    watching.current = false;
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
      <div className="page-shell max-w-6xl mx-auto relative z-10">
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
        <header className="page-top">
          <div className="page-title">
            <BrandMark />
            <h1 className="truncate" title={siteName}>{siteName}</h1>
          </div>
          <div className="identity-row">
            <span className="status-dot" aria-hidden />
            <span className="truncate" title={nickname}>{nickname}</span>
            <button onClick={handleStartEditNickname} className="icon-btn small" title="编辑昵称" aria-label="编辑"><Pencil /></button>
            <MobileMembersButton />
          </div>
          <div className="page-tools">
            <SettingsPanel />
            {isSupported && !isInstalled && <button title="安装到桌面" className="icon-btn" onClick={() => installApp()}><Download /></button>}
            {!showAdmin && showAdminEntry && <AdminLogin />}
            {showAdmin && <button title="管理面板" className="icon-btn active" onClick={() => setShowPanel(true)}><ShieldCheck /></button>}
            <button onClick={handleLogout} title="退出登录" className="icon-btn danger"><LogOut /></button>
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
            <h2 className="channel-section"><Radio aria-hidden />固定频道 <span>{fixed.length}</span></h2>
            <div className="channel-grid">
              {fixed.map((ch) => (
                <ChannelCard key={ch.roomId} channel={ch} onJoin={handleJoin} onJoinWithPwd={handleJoinWithPwd} disabled={currentRoom === ch.roomId} currentUserId={userId} />
              ))}
            </div>

            <GameTables rooms={channels.filter(c => c.gameKind && (c.type !== 'user' || adminConfig.userChannelEnabled))}
              userId={userId} admin={showAdmin} onJoin={handleJoin} onPassword={handleJoinWithPwd}
              onEdit={handleEditChannel} onDelete={handleDeleteChannel} />

            {adminConfig.userChannelEnabled && (
            <>
            <div className="flex items-center justify-between gap-2 mt-9 mb-4">
              <h2 className="channel-section" data-tip="无人时自动删除" title="无人时自动删除"><Clock3 aria-hidden />临时频道 <span>{temporary.length}</span></h2>
              <button onClick={() => setShowCreateModal(true)} className="ui-action primary" aria-label="+ 创建频道" title="创建临时频道"><Plus />创建频道</button>
            </div>
            {!temporary.length && <div className="channel-empty text-gray-400">
              <Clock3 aria-hidden size={22} />暂无临时频道，空闲后自动删除
            </div>}
            <div className="channel-grid">
              {temporary.sort((a, b) => {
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
