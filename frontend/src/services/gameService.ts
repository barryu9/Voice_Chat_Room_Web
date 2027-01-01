import { useRoomStore } from '../stores/roomStore';
import { preferences } from '../utils/preferences';
import { useGameStore } from '../stores/gameStore';
import { useUserStore } from '../stores/userStore';
import { getSocket } from './socketService';
import type { GameAction, GameView } from '../types/game';
import type { Motion, Point } from '../types/mystery';

const prefix = 'vc_game_seat_';
export const markPrefix = 'vc_table_marks_';
const fallback = new Map<string, string>();

export function readSeatKey(roomId: string) {
  try { return sessionStorage.getItem(prefix + roomId) ?? fallback.get(roomId); }
  catch { return fallback.get(roomId); }
}

export function saveSeatKey(roomId: string, key?: string, watch = false) {
  if (key && watch) key = 'ghost:' + key;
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

const rulesKey = (kind:string) => 'vc_table_rules_v1_' + kind;

function rememberedRules(roomId:string) {
  const room = useRoomStore.getState().channels.find(ch => ch.roomId === roomId);
  if (!room?.gameKind || room.table?.taken) return;
  const raw = preferences.getItem(rulesKey(room.gameKind));
  if (!raw || raw.length > 12000) return;
  try {
    const options = JSON.parse(raw);
    if (Number.isInteger(options?.size) && options.size <= room.maxUsers && Array.isArray(options.roles)) {
      return { kind:room.gameKind, options };
    }
  } catch { /* Ignore an interrupted or incompatible save. */ }
}

export function joinPayload(roomId: string, extra?: { password?: string; invite?: string; watch?: boolean }) {
  const saved = readSeatKey(roomId);
  const watching = !!saved?.startsWith('ghost:');
  return { roomId, tableVersion: 1, seatKey: watching ? saved?.slice(6) : saved,
    watch: watching, ...extra, preferredRules:(extra?.watch ?? watching) ? undefined : rememberedRules(roomId) };
}

export async function walk(view: GameView, step: number, dir: Point): Promise<boolean | { retryAfterMs: number }> {
  const socket = getSocket();
  if (!socket?.connected || useUserStore.getState().connectionState !== 'connected') return false;
  const sid = socket.id;
  const { roomId, id, epoch } = view;
  try {
    const reply: { motion?: Motion; retryAfterMs?: number } = await socket.timeout(1600).emitWithAck('game:step', {
      roomId, id, epoch, step, dx: dir.x, dy: dir.y,
    });
    if (reply.motion && socket.id === sid) {
      useGameStore.getState().move(reply.motion);
      return true;
    }
    if (reply.retryAfterMs && reply.retryAfterMs > 0 && reply.retryAfterMs <= 100 && socket.id === sid) {
      return { retryAfterMs: reply.retryAfterMs };
    }
  } catch { /* Resolve a lost movement ACK from the authoritative board. */ }
  if (socket.connected && socket.id === sid && useGameStore.getState().view?.epoch === epoch) {
    socket.emit('game:sync', { roomId });
  }
  return false;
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
    if (action.action === 'configure' && view.owner === view.me.no) {
      // Persist only validated public house rules. Never keep picks, marks,
      // seat proofs, voice consent or private script content here.
      const latest = useGameStore.getState().view;
      const options = latest?.id === view.id && latest.epoch > epoch ? latest.options : action.options;
      preferences.setItem(rulesKey(view.kind), JSON.stringify(options));
    }
    return;
  }
}
