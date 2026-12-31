import { getSocket } from './socketService';
import { EVENTS } from '../utils/constants';

type Reply = { event?: string; message?: string; key?: string; success?: boolean; roomId?: string; id?: string; userId?: string; deviceId?: string };

// Legacy form actions use a named ACK and a shared error event. Only a matching
// error can reject this action, and every exit must remove the opposite listener.
export function submitAction(event: string, data: object, ack: string, matches: (reply: Reply) => boolean = () => true) {
  const socket = getSocket();
  if (!socket?.connected) return Promise.reject(new Error('连接已断开'));
  const error = event === EVENTS.CLIENT.USER_LOGIN ? EVENTS.SERVER.LOGIN_ERROR
    : event.startsWith('user:channel-') ? 'user:channel-error' : EVENTS.SERVER.ERROR;
  return new Promise<Reply>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      socket.off(ack, onSuccess);
      socket.off(error, onError);
      socket.off('disconnect', onDisconnect);
    };
    const fail = (message: string) => {
      cleanup();
      reject(new Error(message));
    };
    const onSuccess = (reply: Reply) => {
      if (!matches(reply)) return;
      cleanup();
      resolve(reply);
    };
    const onError = (reply: Reply) => {
      if (reply.event && reply.event !== event) return;
      if (reply.key && 'key' in data && reply.key !== data.key) return;
      fail(reply.message || '操作失败，请重试');
    };
    const onDisconnect = () => fail('连接已断开，请稍后重试');
    const timer = window.setTimeout(() => fail('服务器响应超时，请刷新后确认结果'), 12000);
    socket.on(ack, onSuccess);
    socket.on(error, onError);
    socket.once('disconnect', onDisconnect);
    socket.emit(event, data);
  });
}
