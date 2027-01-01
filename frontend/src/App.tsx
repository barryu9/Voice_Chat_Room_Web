import { IconHints } from './components/common/IconHints';
import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { useAdminStore } from './stores/adminStore';
import { useUserStore } from './stores/userStore';
import { useRoomStore } from './stores/roomStore';
import { useGameStore } from './stores/gameStore';
import { joinPayload } from './services/gameService';
import { useSocket } from './hooks/useSocket';
import { useDeviceId } from './hooks/useDeviceId';
import { useLatency } from './hooks/useLatency';
import { getSocket } from './services/socketService';
import { EVENTS } from './utils/constants';
import { getSavedNickname } from './utils/cookies';
import { submitAction } from './services/actionService';
import { useMediaStore } from './stores/mediaStore';
import { preloadAllSounds, playSound, unlockAudio } from './services/soundService';
import { Lobby } from './components/lobby/Lobby';
import { RoomPanel } from './components/room/RoomPanel';
import { ToastContainer, showToast } from './components/common/Toast';
import { useTheme } from './hooks/useTheme';
import { clearChannelUrlParam } from './utils/helpers';
import { OnlineMembersPanel } from './components/common/OnlineMembersPanel';

const AdminPanel = lazy(() => import('./components/admin/AdminPanel').then((module) => ({ default: module.AdminPanel })));

const App: React.FC = () => {
  const currentRoom = useUserStore((s) => s.currentRoom);
  const isLoggedIn = useUserStore((s) => s.isLoggedIn);
  const channels = useRoomStore((s) => s.channels);
  const table = useGameStore(s => s.view?.roomId);
  const inGame = !!currentRoom && (currentRoom === table || channels.some(c => c.roomId === currentRoom && c.gameKind));
  const siteName = useRoomStore((s) => s.siteName);
  const onlineSidebarOpen = useRoomStore((s) => s.onlineSidebarOpen);
  const appLoading = useUserStore((s) => s.appLoading);
  const setAppLoading = useUserStore((s) => s.setAppLoading);
  const connectionState = useUserStore((s) => s.connectionState);
  const logout = useUserStore((s) => s.logout);
  const getDeviceId = useDeviceId();
  const showAdminPanel = useAdminStore(s => s.isAdmin && s.showPanel);
  const autoLoginTried = useRef(false);
  const loginSent = useRef(false);
  const failHandled = useRef(false);
  const wasConnected = useRef(false);
  const autoJoinTried = useRef(false);
  const invitation = useRef<string | undefined>(undefined);
  useEffect(() => {
    const url = new URL(window.location.href);
    const token = new URLSearchParams(url.hash.slice(1)).get('invite');
    if (token === null) return;
    invitation.current = token;
    url.hash = '';
    window.history.replaceState(window.history.state, '', url);
  }, []);

  useSocket();
  useLatency();
  useTheme();

  useEffect(() => {
    preloadAllSounds();

    const unlock = () => {
      unlockAudio();
      document.removeEventListener('click', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('click', unlock);
    document.addEventListener('keydown', unlock);
    return () => {
      document.removeEventListener('click', unlock);
      document.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn) {
      document.title = `登录 - ${siteName}`;
    } else if (!currentRoom) {
      document.title = `频道列表 - ${siteName}`;
    } else {
      const ch = channels.find((c) => c.roomId === currentRoom);
      document.title = `${ch?.name || currentRoom} - ${siteName}`;
    }
  }, [isLoggedIn, currentRoom, siteName, channels]);

  useEffect(() => {
    if (connectionState === 'failed' && isLoggedIn && !failHandled.current) {
      failHandled.current = true;
      autoLoginTried.current = false;
      if (currentRoom) {
        useRoomStore.getState().setNotification('连接失败，仍保留在当前频道内等待重连');
        playSound('connectionLost');
        return;
      }
      useMediaStore.getState().reset();
      clearChannelUrlParam();
      playSound('connectionLost');
      logout();
    }
    if (connectionState === 'connected') {
      if (failHandled.current) {
        playSound('connected');
      }
      failHandled.current = false;
      wasConnected.current = true;
    }
  }, [connectionState, isLoggedIn, currentRoom]);

  useEffect(() => {
    if (isLoggedIn) {
      setAppLoading(false);
      return;
    }
    if (!appLoading || autoLoginTried.current) return;
    const nickname = getSavedNickname();
    if (!nickname) {
      autoLoginTried.current = true;
      setAppLoading(false);
      return;
    }
    if (!getSocket()?.connected) return;
    autoLoginTried.current = true;
    getDeviceId()
      .then(deviceId => {
        // Once the form is visible, the visitor owns the next login. A late
        // connection or delayed fingerprint must not submit the saved name.
        if (!useUserStore.getState().appLoading || getSavedNickname() !== nickname) return;
        loginSent.current = true;
        return submitAction(EVENTS.CLIENT.USER_LOGIN, { nickname, deviceId }, EVENTS.SERVER.LOGIN_SUCCESS);
      })
      .catch(error => {
        useRoomStore.getState().setNotification(`登录失败: ${error.message}`);
      })
      .finally(() => setAppLoading(false));
  }, [appLoading, getDeviceId, isLoggedIn, connectionState, setAppLoading]);

  useEffect(() => {
    if (!isLoggedIn) return;
    const interval = setInterval(() => {
      if (getSocket()?.connected) {
        getSocket()?.emit(EVENTS.CLIENT.ROOM_LIST);
      }
    }, 30000);

    return () => clearInterval(interval);
  }, [isLoggedIn]);

  useEffect(() => {
    const timer = setTimeout(() => {
      // An in-flight request already has its own timeout and disconnect handler.
      if (!loginSent.current && useUserStore.getState().appLoading) {
        useUserStore.getState().setAppLoading(false);
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (appLoading || !isLoggedIn || currentRoom || channels.length === 0) return;
    if (autoJoinTried.current) return;

    const params = new URLSearchParams(window.location.search);
    const targetChannelId = params.get('channel');
    if (!targetChannelId) return;

    autoJoinTried.current = true;

    const targetChannel = channels.find((c) => c.roomId === targetChannelId);
    if (!targetChannel) {
      showToast('频道不存在', 'error');
      return;
    }

    const invite = invitation.current;
    invitation.current = undefined;
    if (invite !== undefined) {
      clearChannelUrlParam();
      getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(targetChannelId, { invite }));
      return;
    }

    if (targetChannel.hasPassword) {
      useRoomStore.getState().setPendingChannelId(targetChannelId);
      return;
    }

    getSocket()?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(targetChannelId));
  }, [appLoading, isLoggedIn, currentRoom, channels]);

  if (appLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-950">
        <div className="text-center">
          <h1 className="theme-brand-title text-3xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent mb-4">
            {siteName}
          </h1>
          <div className="flex items-center justify-center gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-2 h-2 rounded-full bg-primary-400 animate-bounce"
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {isLoggedIn && !inGame && <OnlineMembersPanel />}
      <div className={`transition-[padding] duration-200 ${!inGame && isLoggedIn && onlineSidebarOpen ? 'lg:pl-64' : ''}`}>
        {currentRoom ? <RoomPanel /> : <Lobby />}
      </div>
      {showAdminPanel && <Suspense fallback={null}><AdminPanel /></Suspense>}
      <ToastContainer />
      <IconHints />
    </>
  );
};

export default App;
