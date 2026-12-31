import { getSocket } from './socketService';
import { submitAction } from './actionService';
import { EVENTS } from '../utils/constants';

export interface Enrollment {
  enrollment: string;
  uri: string;
  secret: string;
  codes: string[];
}

export async function adminRequest<T = void>(data: object, event = 'admin:security'): Promise<T> {
  const socket = getSocket();
  if (!socket?.connected) throw new Error('连接已断开');
  const reply = await socket.timeout(12000).emitWithAck(event, data)
    .catch(() => { throw new Error('服务器响应超时，请刷新后确认结果'); });
  if (!reply?.success) throw new Error(reply?.error || reply?.message || '请求失败');
  return reply;
}

export async function authenticate(data: object) {
  const result = await submitAction(EVENTS.CLIENT.ADMIN_AUTH, data, EVENTS.SERVER.ADMIN_AUTH_RESULT);
  if (!result.success) throw new Error(result.message || '验证失败');
}
