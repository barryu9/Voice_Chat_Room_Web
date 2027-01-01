import { showToast } from '../components/common/Toast';
import { useMediaStore } from '../stores/mediaStore';
import { useGameStore } from '../stores/gameStore';
import { EVENTS } from '../utils/constants';
import { preferences } from '../utils/preferences';
import { setMicMute } from './audioService';
import { getSocket } from './socketService';

const ACK_TIMEOUT_MS = 1600;
let intent = 0;

function applyLocal(muted: boolean, temporary = !!useGameStore.getState().view) {
  setMicMute(muted);
  useMediaStore.setState({ isMicMuted: muted, micOpening: false });
  if (temporary) return;
  // A held key is never permission to join the next call with an open mic.
  preferences.setItem('vc_muted', String(muted || useMediaStore.getState().pushToTalk));
}

// Server restrictions and disconnects must cancel a pending ACK synchronously,
// even if React batches a mute and an unmute into the same render.
export function silenceLocalMic(temporary?: boolean) {
  ++intent;
  applyLocal(true, temporary);
}

export async function requestMicrophone(muted: boolean, automatic = false): Promise<boolean> {
  const { producer, producerTransport, amIServerMuted, isMicMuted } = useMediaStore.getState();
  const game = useGameStore.getState();
  const grant = game.view?.audio.grant;
  if (game.view) {
    if (!muted && (!grant || !producer || !useMediaStore.getState().isVoiceConnected)) return false;
    if (!automatic && game.automatic) game.setAutomatic(false);
  }
  const socket = getSocket();
  const socketId = socket?.id;
  if (!muted && amIServerMuted) return false;
  if (!producer) {
    // Pre-call controls set the join preference. Once negotiation has begun
    // only allow closing until the new producer can be addressed by ID.
    if (!muted && producerTransport) return false;
    applyLocal(muted);
    return true;
  }
  if (!muted && !isMicMuted) return true;
  const sequence = ++intent;
  if (muted) applyLocal(true);
  if (!socket?.connected || !socketId || producer.closed) {
    if (!muted) showToast('语音连接尚未恢复，请稍后再开麦', 'warning');
    return false;
  }
  if (!muted) useMediaStore.setState({ micOpening: true });

  const current = () => intent === sequence && getSocket() === socket && socket.connected &&
    socket.id === socketId && useMediaStore.getState().producer === producer && !producer.closed &&
    (!game.view || useGameStore.getState().view?.audio.grant === grant);
  const data = { producerId: producer.id, sequence, muted, ...(grant && { grant }) };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // A lost ACK may be retried with the same ID. Never issue a fresh
      // resume for a cancelled operation or a replacement transport.
      const ack = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(EVENTS.CLIENT.USER_MUTE_SELF, data);
      if (!current()) return false;
      // A revoked turn is already fenced. Sending a compensating manual mute
      // would cancel the player's opt-in for subsequent turns.
      if (!muted && grant && ack?.producerId === producer.id && ack.sequence === sequence &&
          ack.expiredGrant && ack.restricted && ack.muted) {
        applyLocal(true, true);
        return false;
      }
      if (ack?.producerId === producer.id && ack.sequence === sequence && ack.muted === muted &&
          (muted || (!ack.restricted && !useMediaStore.getState().amIServerMuted))) {
        if (!muted) applyLocal(false);
        return true;
      }
      break;
    } catch {
      if (!current()) return false;
    }
  }
  if (!muted) {
    // A reply can be lost after a successful resume. Compensate with a
    // newer pause while the local track and gain are still disabled.
    void requestMicrophone(true);
    showToast('未能确认开麦，已保持静音，请重试', 'warning');
  } else {
    showToast('本机已静音，未能确认服务器状态', 'warning');
  }
  return false;
}
