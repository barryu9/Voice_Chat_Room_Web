import React, { useCallback, useState, useEffect } from 'react';
import { useUserStore, ConnectionState } from '../../stores/userStore';
import { useRoomStore } from '../../stores/roomStore';
import { submitAction } from '../../services/actionService';
import { getSocket } from '../../services/socketService';
import { EVENTS } from '../../utils/constants';
import { getSavedNickname, readLegacyNickname, removeLegacyCookie, saveNickname } from '../../utils/cookies';
import { useDeviceId } from '../../hooks/useDeviceId';
import { showToast } from '../common/Toast';
import { containsBlockedWord } from '../../utils/blockedWords';
import { TechBackground } from '../common/TechBackground';
import { PreferencesModal } from '../common/SettingsPanel';

const connectionStatusConfig: Record<ConnectionState, { text: string; color: string; icon: string }> = {
  connecting:   { text: '正在连接服务器...',       color: 'text-yellow-400', icon: '⟳' },
  connected:    { text: '服务器已连接',            color: 'text-green-400',  icon: '●' },
  disconnected: { text: '连接已断开，等待重连...', color: 'text-orange-400', icon: '◉' },
  reconnecting: { text: '正在重连...',             color: 'text-yellow-400', icon: '⟳' },
  failed:       { text: '无法连接服务器，请检查网络', color: 'text-red-400',   icon: '✕' },
};

export const NicknameModal: React.FC = () => {
  const [nickname, setNickname] = useState(() => getSavedNickname() || readLegacyNickname() || '');
  const [remember, setRemember] = useState(() => !!getSavedNickname());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPreferences, setShowPreferences] = useState(false);
  const getDeviceId = useDeviceId();
  const notification = useRoomStore((s) => s.notification);
  const siteName = useRoomStore((s) => s.siteName);
  const version = useRoomStore((s) => s.version);
  const loginFooter = useRoomStore((s) => s.loginFooter);
  const connectionState = useUserStore((s) => s.connectionState);
  const reconnectAttempt = useUserStore((s) => s.reconnectAttempt);

  const cfg = connectionStatusConfig[connectionState];
  const isLoginError = !!(error && !error.includes('违规'));

  // Priority: login error > banned > connection failed
  const statusText = isLoginError ? error : cfg.text;
  const statusColor = isLoginError ? 'text-red-400' : cfg.color;
  const statusIcon = isLoginError ? '✕' : cfg.icon;

  useEffect(() => {
    removeLegacyCookie();
    getSocket()?.emit('site:info');
  }, []);

  useEffect(() => {
    if (notification.startsWith('登录失败') || notification.startsWith('你已被封禁')) {
      setError(notification);
      useRoomStore.getState().setNotification('');
    }
  }, [notification]);

  // Server-initiated disconnects stop Socket.IO's automatic reconnect loop.
  // Let the user retry after a restriction expires, with the same device ID.
  const reconnect = useCallback(() => {
    const socket = getSocket();
    if (!socket || socket.connected) return;
    setError('');
    useUserStore.getState().setConnectionState('connecting', 0);
    socket.connect();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed || loading || connectionState !== 'connected') return;

    if (containsBlockedWord(trimmed)) {
      setError('昵称包含违规词汇，请修改');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const deviceId = await getDeviceId();
      await submitAction(EVENTS.CLIENT.USER_LOGIN, { nickname: trimmed, deviceId }, EVENTS.SERVER.LOGIN_SUCCESS);
      // The global success listener has already populated the session.
      if (!saveNickname(remember ? useUserStore.getState().nickname : null) && remember) {
        showToast('已进入聊天室，此浏览器无法保存昵称', 'warning');
      }
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex overflow-y-auto py-4">
      <TechBackground />

      <div className="relative w-full max-w-md m-auto px-4">
        <div className="glass-panel p-5 sm:p-8 animate-in zoom-in-95 fade-in duration-300">
          <h1 className="theme-brand-title text-center break-words mb-2 text-2xl bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent font-semibold">
            {siteName}
          </h1>
          <label htmlFor="guest-nickname" className="block text-gray-500 text-center mb-4 text-sm">免注册，输入昵称即可进入</label>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <input
                id="guest-nickname" type="text" autoComplete={remember ? "nickname" : "off"}
                value={nickname} disabled={loading}
                onChange={(e) => { setNickname(e.target.value); setError(''); }}
                placeholder="输入你的昵称..."
                maxLength={16}
                className="w-full bg-gray-800/60 border border-gray-600/50 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500/50 transition-all"
                autoFocus
              />
              {error && !isLoginError && (
                <p role="alert" className="text-red-400 text-xs mt-1.5">{error}</p>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
              <input type="checkbox" disabled={loading} checked={remember} onChange={e => setRemember(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded accent-primary-500" />
              记住昵称，30 天内自动进入
            </label>

            <div role="status" className={`flex items-center gap-2 text-xs ${statusColor} justify-center`}>
              <span className={connectionState === 'reconnecting' || connectionState === 'connecting' ? 'animate-spin inline-block' : ''}>
                {statusIcon}
              </span>
              <span>
                {connectionState === 'reconnecting' && reconnectAttempt > 0 && !isLoginError
                  ? `${statusText} (${reconnectAttempt}/120)`
                  : statusText}
              </span>
            </div>

            {connectionState === 'failed' ? (
              <button type="button" onClick={reconnect} className="w-full bg-primary-600 hover:bg-primary-500 text-white font-medium py-3 rounded-xl">
                重新连接
              </button>
            ) : (
              <button
                type="submit"
                disabled={!nickname.trim() || loading || connectionState !== 'connected'}
                className="w-full bg-primary-600 hover:bg-primary-500 disabled:bg-gray-700 disabled:text-gray-500 text-white font-medium py-3 rounded-xl transition-all active:scale-[0.98]"
              >
                {loading
                  ? '连接中...'
                  : connectionState !== 'connected'
                    ? '等待连接...'
                    : isLoginError ? '重新登录' : '进入聊天室'}
              </button>
            )}
          </form>
          <p className="text-xs text-gray-500 mt-4 leading-relaxed">
            昵称可重复。进入时读取设备标识，用于限制多开和处理封禁。仅在加入语音或主动测试时使用麦克风。
          </p>
        </div>

        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setShowPreferences(true)}
            className="min-h-9 px-2 text-sm text-primary-400 transition-colors hover:text-primary-300"
          >
            偏好设置
          </button>
        </div>

        {(loginFooter || version) && (
          <div className="mt-4 text-center text-xs text-gray-600 px-4">
            {loginFooter && <span>{loginFooter}</span>}
            {loginFooter && version && <span className="mx-2">|</span>}
            {version && <span>{version}</span>}
          </div>
        )}
      </div>

      {showPreferences && <PreferencesModal onClose={() => setShowPreferences(false)} />}
    </div>
  );
};
