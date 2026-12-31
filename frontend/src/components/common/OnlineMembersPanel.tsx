import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRoomStore } from '../../stores/roomStore';
import { useUserStore } from '../../stores/userStore';
import { useAdminStore } from '../../stores/adminStore';
import { submitAction } from '../../services/actionService';
import { EVENTS, type OnlineUser } from '../../utils/constants';
import { useModalDialog } from '../../hooks/useModalDialog';
import { showToast } from './Toast';
import { ConfirmModal } from './ConfirmModal';

function getStatus(user: OnlineUser, channelNames: Map<string, string>) {
  if (!user.roomId) return '大厅中';
  const roomName = channelNames.get(user.roomId) || user.roomId;
  return user.inVoice ? `语音中 · ${roomName}` : `频道中 · ${roomName}`;
}

export const MobileMembersButton: React.FC = () => {
  const count = useRoomStore(s => s.onlineUsers.length);
  const mobileOpen = useRoomStore(s => s.mobileMembersOpen);
  const setMobileOpen = useRoomStore(s => s.setMobileMembersOpen);
  return (
    <button type="button" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)} className="flex h-9 ml-auto shrink-0 items-center justify-center gap-1 rounded-lg bg-white/5 px-2 text-gray-400 hover:text-primary-300 lg:hidden" title="在线成员">
      <svg className="h-[19px] w-[19px] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="3.2" /><circle cx="5.5" cy="10" r="2.4" opacity=".7" /><circle cx="18.5" cy="10" r="2.4" opacity=".7" /><path d="M6.4 20c.35-3.35 2.55-5.45 5.6-5.45s5.25 2.1 5.6 5.45H6.4z" /><path d="M1.4 19.5c.2-2.2 1.6-3.8 3.85-3.8.8 0 1.5.2 2.1.55A7.1 7.1 0 006.2 20H1.4z" opacity=".7" /><path d="M22.6 19.5c-.2-2.2-1.6-3.8-3.85-3.8-.8 0-1.5.2-2.1.55.7.95 1.05 2.2 1.15 3.75h4.8z" opacity=".7" /></svg>
      <span className="sr-only">查看在线成员</span>
      <span className="text-xs tabular-nums">{count}</span>
    </button>
  );
};

export const OnlineMembersPanel: React.FC = () => {
  const users = useRoomStore((s) => s.onlineUsers);
  const channels = useRoomStore((s) => s.channels);
  const selfId = useUserStore((s) => s.userId);
  const currentRoom = useUserStore((s) => s.currentRoom);
  const isAdmin = useAdminStore((s) => s.isAdmin);
  const banTarget = useAdminStore(s => s.banTarget);
  const setBanTarget = useAdminStore(s => s.setBanTarget);
  const [banning, setBanning] = useState(false);
  const [banError, setBanError] = useState('');
  const sidebarOpen = useRoomStore((s) => s.onlineSidebarOpen);
  const setSidebarOpen = useRoomStore((s) => s.setOnlineSidebarOpen);
  const mobileOpen = useRoomStore(s => s.mobileMembersOpen);
  const setMobileOpen = useRoomStore(s => s.setMobileMembersOpen);
  useEffect(() => () => setMobileOpen(false), [setMobileOpen]);

  const drawerRef = useModalDialog(() => setMobileOpen(false), mobileOpen);
  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', handleChange);
    return () => desktop.removeEventListener('change', handleChange);
  }, [mobileOpen, setMobileOpen]);

  const channelNames = useMemo(
    () => new Map(channels.map((channel) => [channel.roomId, channel.name])),
    [channels],
  );
  const orderedUsers = useMemo(() => [...users].sort((a, b) => {
    if (a.userId === selfId) return -1;
    if (b.userId === selfId) return 1;
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
    return a.nickname.localeCompare(b.nickname, 'zh-CN');
  }), [users, selfId]);
  const userGroups = useMemo(() => {
    if (currentRoom) {
      return [
        { label: '本频道在线', users: orderedUsers.filter((user) => user.roomId === currentRoom) },
        { label: '其他在线', users: orderedUsers.filter((user) => user.roomId !== currentRoom) },
      ].filter((group) => group.users.length > 0);
    }
    return [
      { label: '大厅在线', users: orderedUsers.filter((user) => !user.roomId) },
      { label: '频道内成员', users: orderedUsers.filter((user) => !!user.roomId) },
    ].filter((group) => group.users.length > 0);
  }, [currentRoom, orderedUsers]);

  const closeBan = useCallback(() => {
    setBanTarget(null);
    setBanError('');
  }, [setBanTarget]);

  const confirmBan = useCallback(async () => {
    if (!banTarget || banning) return;
    setBanning(true);
    setBanError('');
    try {
      await submitAction(EVENTS.CLIENT.ADMIN_BAN, { targetDeviceId: banTarget.deviceId, reason: '管理员封禁' },
        EVENTS.SERVER.ADMIN_BANNED, data => data.deviceId === banTarget.deviceId);
      closeBan();
      showToast('用户已封禁', 'success');
    } catch (error) {
      setBanError((error as Error).message);
    } finally {
      setBanning(false);
    }
  }, [banTarget, banning, closeBan]);

  return (
    <>
      <button type="button" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)} className={`glass-panel fixed top-1/2 z-30 hidden h-12 w-9 -translate-y-1/2 items-center justify-center rounded-full p-0 text-gray-400 shadow-lg transition-all duration-200 hover:scale-105 hover:text-primary-300 lg:flex ${sidebarOpen ? 'left-[15rem]' : 'left-3'}`} title={sidebarOpen ? '收起在线成员' : '展开在线成员'}>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={sidebarOpen ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7'} /></svg>
      </button>
      <aside className={`fixed bottom-0 left-0 top-0 z-20 hidden w-64 flex-col border-r border-[var(--border)] bg-[var(--bg-panel)] p-4 shadow-2xl backdrop-blur-xl transition-transform duration-200 lg:flex ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`} aria-label="在线成员" style={{ visibility: sidebarOpen ? 'visible' : 'hidden' }}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">在线成员</h2>
          <span className="rounded-full bg-primary-500/15 px-2 py-0.5 text-[10px] text-primary-300">{orderedUsers.length}</span>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto pr-1">
          {userGroups.map((group) => <div key={group.label}><p className="mb-1.5 px-1 text-[10px] font-medium text-gray-500">{group.label} · {group.users.length}</p><div className="space-y-1.5">{group.users.map((user) => {
            const isSelf = user.userId === selfId;
            return (
              <div key={user.socketId} className={`rounded-lg px-2 py-2 ${isSelf ? 'bg-primary-500/10' : 'hover:bg-white/5'}`}>
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${user.inVoice ? 'bg-green-400 shadow-[0_0_8px_rgba(74,222,128,0.7)]' : 'bg-gray-500'}`} />
                  <span className="truncate text-xs font-medium text-white">{user.nickname}{isSelf ? '（你）' : ''}</span>
                  {user.isAdmin && <span className="shrink-0 rounded bg-primary-500/20 px-1 py-0.5 text-[9px] text-primary-300">管理员</span>}
                  {isAdmin && !isSelf && !user.isAdmin && (
                    <button type="button" onClick={() => setBanTarget(user)} className="ml-auto min-h-7 shrink-0 text-xs text-red-400 transition-colors hover:text-red-300" title={`封禁 ${user.nickname}`}>封禁</button>
                  )}
                </div>
                <p className="ml-4 mt-1 truncate text-[10px] text-gray-500">{getStatus(user, channelNames)}</p>
              </div>
            );
          })}</div></div>)}
        </div>
      </aside>

      {mobileOpen && <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)}>
        <div ref={drawerRef} role="dialog" aria-modal="true" tabIndex={-1} className="absolute bottom-0 left-0 top-0 w-72 border-r border-[var(--border)] bg-[var(--bg-panel)] p-4 shadow-2xl backdrop-blur-xl animate-in slide-in-from-left-2" onClick={(event) => event.stopPropagation()} aria-label="在线成员">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-white">在线成员</h2><button type="button" aria-label="关闭在线成员" onClick={() => setMobileOpen(false)} className="p-2 text-gray-400">✕</button></div>
          <div className="max-h-[calc(100dvh-5rem)] space-y-3 overflow-y-auto">
            {userGroups.map((group) => <div key={group.label}><p className="mb-1.5 px-1 text-xs font-medium text-gray-500">{group.label} · {group.users.length}</p><div className="space-y-1.5">{group.users.map((user) => { const isSelf = user.userId === selfId; return <div key={user.socketId} className={`rounded-lg px-2 py-2 ${isSelf ? 'bg-primary-500/10' : 'bg-white/5'}`}><div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${user.inVoice ? 'bg-green-400' : 'bg-gray-500'}`} /><span className="min-w-0 flex-1 truncate text-sm text-white">{user.nickname}{isSelf ? '（你）' : ''}</span>{user.isAdmin && <span className="rounded bg-primary-500/20 px-1 py-0.5 text-[9px] text-primary-300">管理员</span>}{isAdmin && !isSelf && !user.isAdmin && <button type="button" onClick={() => { setBanTarget(user); }} className="text-xs text-red-400">封禁</button>}</div><p className="ml-4 mt-1 text-xs text-gray-500">{getStatus(user, channelNames)}</p></div>; })}</div></div>)}
          </div>
        </div>
      </div>}

      {isAdmin && banTarget && (
        <ConfirmModal title="封禁用户" message={`确定封禁“${banTarget.nickname}”吗？该设备上的账号都将被强制下线。`}
          confirmLabel="确认封禁" pending={banning} error={banError} onCancel={closeBan} onConfirm={confirmBan} />
      )}
    </>
  );
};
