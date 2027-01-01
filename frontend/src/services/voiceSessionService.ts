import { useMediaStore } from '../stores/mediaStore';
import { useGameStore } from '../stores/gameStore';
import { useRoomStore } from '../stores/roomStore';
import { useUserStore } from '../stores/userStore';
import { useVoiceChangerStore } from '../stores/voiceChangerStore';
import { EVENTS } from '../utils/constants';
import { destroyAudioGraph } from './audioService';
import { stopAudioQualityMonitor } from './audioQualityService';
import { getSocket } from './socketService';
import { playSound } from './soundService';

let generation = 0;
export const voiceGeneration = () => generation;

// Invalidate pending joins before closing anything. A delayed permission grant
// or an ACK from a previous transport cannot resurrect a failed session.
export function releaseVoice(notifyServer = true, preservePreset = false) {
  ++generation;
  const media = useMediaStore.getState();
  const socket = getSocket();
  if (notifyServer && socket?.connected && (media.producerTransport || media.consumerTransport)) {
    socket.emit(EVENTS.CLIENT.PRODUCER_CLOSE, {
      producerId: media.producer?.id, transportId: media.producerTransport?.id ?? media.consumerTransport?.id,
    });
  }
  stopAudioQualityMonitor();
  media.resetVoice();
  if (useGameStore.getState().view) {
    useGameStore.getState().setAutomatic(false);
    useMediaStore.setState({ isMicMuted: true });
  }
  media.producerTransport?.close();
  media.consumerTransport?.close();
  destroyAudioGraph();
  if (!preservePreset) useVoiceChangerStore.getState().reset();
}

export function handleLocalVoiceSessionLost(reason: 'socket' | 'transport') {
  const media = useMediaStore.getState();
  const room = useUserStore.getState().currentRoom;
  if (!room) return;
  const wasInVoice = media.isVoiceConnected || !!media.producer || media.voiceReconnectPending;
  releaseVoice(reason === 'transport', true);
  if (wasInVoice) {
    media.requestVoiceReconnect(room);
    if (reason === 'transport') media.setVoiceReconnectRoomReady(true);
  }
  if (reason === 'socket') media.clearRemoteProducers();
  else playSound('disconnected');
  useRoomStore.getState().setNotification(wasInVoice ? '连接已断开，正在频道内自动重连语音...' : '连接已断开，正在重新连接频道...');
}
