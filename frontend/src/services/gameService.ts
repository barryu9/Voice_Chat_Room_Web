import { useGameStore } from '../stores/gameStore';
import { useUserStore } from '../stores/userStore';
import { getSocket } from './socketService';
import type { GameAction, GameView } from '../types/game';

const prefix = 'vc_game_seat_';
export const markPrefix = 'vc_table_marks_';
const fallback = new Map<string, string>();

export function readSeatKey(roomId: string) {
  try { return sessionStorage.getItem(prefix + roomId) ?? fallback.get(roomId); }
  catch { return fallback.get(roomId); }
}

export function saveSeatKey(roomId: string, key?: string) {
  if (key) fallback.set(roomId, key);
  else fallback.delete(roomId);
  try {
    if (key) sessionStorage.setItem(prefix + roomId, key);
    else sessionStorage.removeItem(prefix + roomId);
  } catch { /* Private browser modes may disallow session storage. */ }
}

export function forgetSeatKeys() {
  fallback.clear();
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix) || key.startsWith(markPrefix)) sessionStorage.removeItem(key);
    }
  } catch { /* No persistent session data available. */ }
}

export function joinPayload(roomId: string, extra?: { password?: string; invite?: string }) {
  return { roomId, tableVersion: 1, seatKey: readSeatKey(roomId), ...extra };
}

export async function sendGameAction(view: GameView, action: GameAction) {
  const socket = getSocket();
  const sid = socket?.id;
  const { roomId, id, epoch } = view;
  const current = () => socket?.connected && sid && socket.id === sid && getSocket() === socket &&
    useUserStore.getState().currentRoom === roomId && useUserStore.getState().connectionState === 'connected';
  if (!socket || !current()) throw new Error('连接已中断，请等待回座');
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  const message = { roomId, id, epoch, nonce, ...action };
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: { error?: string; success?: boolean };
    try {
      reply = await socket.timeout(4000).emitWithAck('game:act', message);
    } catch {
      const game = useGameStore.getState().view;
      if (current() && game?.id === id && game.epoch === epoch && !attempt) continue;
      if (current()) socket.emit('game:sync', { roomId });
      throw new Error('未收到回执，请核对最新桌面状态');
    }
    if (!reply?.success) throw new Error(reply?.error || '操作未完成');
    return;
  }
}
