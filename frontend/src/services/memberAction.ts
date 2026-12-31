import { getSocket } from './socketService';

export async function memberAction<T>(event: string, roomId: string, data: object = {}): Promise<T> {
  const socket = getSocket();
  if (!socket?.connected) throw new Error('连接已断开，请稍后重试');
  const result = await socket.timeout(8000).emitWithAck(event, { ...data, roomId })
    .catch(() => { throw new Error('服务器响应超时，请确认操作结果'); });
  if (!result || result.error) throw new Error(result?.error || '请求失败');
  return result;
}
