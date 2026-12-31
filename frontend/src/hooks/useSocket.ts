import { useEffect } from 'react';
import { connectSocket, disconnectSocket } from '../services/socketService';
import { EVENTS } from '../utils/constants';
import { showToast } from '../components/common/Toast';

// Ban/unban and form actions handle their own correlated errors.
const moderation = new Set<string>([
  EVENTS.CLIENT.ADMIN_MUTE_TARGET, EVENTS.CLIENT.ADMIN_UNMUTE_TARGET, EVENTS.CLIENT.ADMIN_TEMP_MUTE,
  EVENTS.CLIENT.ADMIN_KICK, EVENTS.CLIENT.ADMIN_UNKICK,
]);

export function useSocket() {
  useEffect(() => {
    const socket = connectSocket();
    const onForcedLogout = ({ message }: { message?: string }) => showToast(message || '你已被强制下线', 'error');
    const onError = ({ event, message }: { event: string; message?: string }) => {
      if (moderation.has(event)) showToast(message || '操作失败', 'error');
    };
    socket.on(EVENTS.SERVER.FORCE_LOGOUT, onForcedLogout);
    socket.on(EVENTS.SERVER.ERROR, onError);
    return () => {
      socket.off(EVENTS.SERVER.FORCE_LOGOUT, onForcedLogout);
      socket.off(EVENTS.SERVER.ERROR, onError);
      disconnectSocket();
    };
  }, []);
}
