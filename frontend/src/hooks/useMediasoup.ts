import { preferences } from '../utils/preferences';
import { useCallback, useEffect } from 'react';
import { Device, type types } from 'mediasoup-client';
import { useUserStore } from '../stores/userStore';
import { useMediaStore } from '../stores/mediaStore';
import { useRoomStore } from '../stores/roomStore';
import { getSocket } from '../services/socketService';
import { requestMicrophone } from '../services/microphoneService';
import { createTransport, consumeProducer, getRtpCapabilities } from '../services/mediasoupService';
import { setupLocalAudioGraph, getProcessedStream } from '../services/audioService';
import { setupRemoteAudio, cleanupRemoteAudio } from '../services/remoteAudioService';
import { releaseVoice, voiceGeneration } from '../services/voiceSessionService';
import { startAudioQualityMonitor } from '../services/audioQualityService';
import { EVENTS } from '../utils/constants';
import { getUserAudioStream } from '../services/captureService';

export interface VoiceInput {
  stream: MediaStream;
  capabilities: types.RtpCapabilities;
}

async function listenToProducers(device: Device, transport: types.Transport) {
  const socket = getSocket();
  const myUserId = useUserStore.getState().userId;
  const isCurrent = () => !transport.closed && useMediaStore.getState().consumerTransport === transport;
  const subscribe = async ({ producerId }: { producerId: string }) => {
    const media = useMediaStore.getState();
    const info = media.remoteProducers.get(producerId);
    if (!isCurrent() || !info || info.userId === myUserId || media.isConsumed(producerId) || media.isConsuming(producerId)) return;
    media.markConsuming(producerId);
    let consumer: types.Consumer | null = null;
    try {
      consumer = await consumeProducer(transport, device, producerId).catch(error => {
        if (!isCurrent() || !useMediaStore.getState().remoteProducers.has(producerId)) return null;
        // A failed local setup releases the paused server consumer first.
        // Try once more while the producer and this transport are still live.
        console.warn('[Voice] Retrying subscription', producerId, error);
        return consumeProducer(transport, device, producerId);
      });
      if (!consumer) return;
      if (!isCurrent() || !useMediaStore.getState().remoteProducers.has(producerId)) {
        consumer.close();
        return;
      }
      media.addConsumer(producerId, consumer);
      await setupRemoteAudio(consumer, producerId, info);
      if (isCurrent() && !consumer.closed) media.markConsumed(producerId);
    } catch (error) {
      consumer?.close();
      if (isCurrent() && useMediaStore.getState().remoteProducers.has(producerId)) {
        cleanupRemoteAudio(producerId);
        media.removeConsumer(producerId);
        console.warn('[Voice] Failed to subscribe', producerId, error);
        useRoomStore.getState().setNotification('部分成员的语音连接失败，请重新加入语音');
      }
    } finally {
      if (isCurrent()) media.unmarkConsuming(producerId);
    }
  };

  // Subscribe before taking the snapshot, including while earlier calls await ACKs.
  socket?.on(EVENTS.SERVER.NEW_PRODUCER, subscribe);
  transport.observer.once('close', () => socket?.off(EVENTS.SERVER.NEW_PRODUCER, subscribe));
  await Promise.all(Array.from(useMediaStore.getState().remoteProducers.values(), subscribe));
}

export function useMediasoup() {
  useEffect(() => () => releaseVoice(), []);

  const connectVoice = useCallback(async (input?: VoiceInput) => {
    const generation = voiceGeneration();
    const room = useUserStore.getState().currentRoom;
    const socketId = getSocket()?.id;
    const isCurrent = () => generation === voiceGeneration() && !!room &&
      useUserStore.getState().currentRoom === room && !!socketId && getSocket()?.id === socketId;
    const check = () => { if (!isCurrent()) throw new Error('语音会话已结束'); };
    let stream = input?.stream;
    try {
      check();
      const device = new Device();
      await device.load({ routerRtpCapabilities: input?.capabilities ?? await getRtpCapabilities() });
      check();
      stream ??= await getUserAudioStream(preferences.getItem('vc_selected_input') || undefined);
      check();
      await setupLocalAudioGraph(stream);
      check();
      const send = await createTransport(device, 'producer', isCurrent);
      const track = getProcessedStream()?.getAudioTracks()[0];
      if (!track) throw new Error('未能初始化语音处理');
      const kbps = useRoomStore.getState().channels.find(ch => ch.roomId === room)?.audioBitrate ?? 48;
      const producer = await send.produce({
        track,
        encodings: [{ maxBitrate: kbps * 1000 }],
        codecOptions: { opusFec: true, opusDtx: false, opusStereo: false },
      });
      check();
      useMediaStore.getState().setProducer(producer);
      // Also cover a local mute clicked while produce() was in flight.
      if (useMediaStore.getState().isMicMuted) void requestMicrophone(true);
      startAudioQualityMonitor(producer, kbps);
      const receive = await createTransport(device, 'consumer', isCurrent);
      await listenToProducers(device, receive);
      check();
      return true;
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      if (generation !== voiceGeneration()) return false;
      // A retry belongs to the same room. Preserve the selected effect.
      releaseVoice(true, true);
      throw error;
    }
  }, []);

  const stopProduce = useCallback(() => releaseVoice(), []);
  return { connectVoice, stopProduce };
}
