import { preferences } from '../utils/preferences';
import { useCallback, useEffect } from 'react';
import { Device, type types } from 'mediasoup-client';
import { useUserStore } from '../stores/userStore';
import { useMediaStore } from '../stores/mediaStore';
import { useRoomStore } from '../stores/roomStore';
import { getSocket } from '../services/socketService';
import { requestMicrophone, silenceLocalMic } from '../services/microphoneService';
import { useGameStore } from '../stores/gameStore';
import { createTransport, consumeProducer, getRtpCapabilities } from '../services/mediasoupService';
import { setupLocalAudioGraph, getPublishTrack, usingDirectCapture } from '../services/audioService';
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
  const repairAfterSetup = new Set<string>();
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
      if (isCurrent()) {
        media.unmarkConsuming(producerId);
        if (repairAfterSetup.delete(producerId)) void subscribe({ producerId });
      }
    }
  };

  // Only replace a failed table route, never an intentional close. A delayed
  // event for an older subscription cannot tear down the replacement.
  function repairRoute({ producerId, consumerId, reason }: { producerId: string; consumerId: string; reason?: string }) {
    if (reason !== 'table-route' || !isCurrent() || !useGameStore.getState().view) return;
    const media = useMediaStore.getState();
    const consumer = media.consumers.get(producerId);
    if (!consumer || consumer.id !== consumerId || !media.remoteProducers.has(producerId)) return;
    const settingUp = media.isConsuming(producerId);
    consumer.close();
    cleanupRemoteAudio(producerId);
    media.removeConsumer(producerId);
    if (settingUp) repairAfterSetup.add(producerId);
    else void subscribe({ producerId });
  }

  // Subscribe before taking the snapshot, including while earlier calls await ACKs.
  socket?.on(EVENTS.SERVER.NEW_PRODUCER, subscribe);
  socket?.on(EVENTS.SERVER.CONSUMER_CLOSED, repairRoute);
  transport.observer.once('close', () => {
    repairAfterSetup.clear();
    socket?.off(EVENTS.SERVER.NEW_PRODUCER, subscribe);
    socket?.off(EVENTS.SERVER.CONSUMER_CLOSED, repairRoute);
  });
  await Promise.all(Array.from(useMediaStore.getState().remoteProducers.values(), subscribe));
}

export function useMediasoup() {
  useEffect(() => () => releaseVoice(), []);

  const connectVoice = useCallback(async (input?: VoiceInput) => {
    const generation = voiceGeneration();
    const room = useUserStore.getState().currentRoom;
    const socketId = getSocket()?.id;
    const spectator = !!useGameStore.getState().view?.me.ghost;
    const review = spectator && input ? useGameStore.getState().view?.audio.grant : undefined;
    const isCurrent = () => generation === voiceGeneration() && !!room &&
      (!spectator || !input || (!!review && review === useGameStore.getState().view?.audio.grant)) &&
      useUserStore.getState().currentRoom === room && !!socketId && getSocket()?.id === socketId;
    const check = () => { if (!isCurrent()) throw new Error('语音会话已结束'); };
    let stream = input?.stream;
    try {
      check();
      const device = new Device();
      await device.load({ routerRtpCapabilities: input?.capabilities ?? await getRtpCapabilities() });
      check();
      // Spectators join and reconnect receive-only, even if they previously
      // spoke in a review. Adding a sender requires a fresh user gesture.
      if (spectator && !input) {
        silenceLocalMic(true);
        const receive = await createTransport(device, 'consumer', isCurrent);
        await listenToProducers(device, receive);
        check();
        return true;
      }
      stream ??= await getUserAudioStream(preferences.getItem('vc_selected_input') || undefined);
      check();
      if (useGameStore.getState().view) silenceLocalMic(true);
      await setupLocalAudioGraph(stream);
      check();
      const send = await createTransport(device, 'producer', isCurrent);
      const track = getPublishTrack();
      if (!track) throw new Error('未能初始化语音处理');
      const kbps = useRoomStore.getState().channels.find(ch => ch.roomId === room)?.audioBitrate ?? 48;
      const producer = await send.produce({
        track,
        disableTrackOnPause: !usingDirectCapture(),
        encodings: [{ maxBitrate: kbps * 1000 }],
        codecOptions: { opusFec: true, opusDtx: false, opusStereo: false },
      });
      check();
      useMediaStore.getState().setProducer(producer);
      // Also cover a local mute clicked while produce() was in flight.
      if (useMediaStore.getState().isMicMuted) void requestMicrophone(true);
      startAudioQualityMonitor(producer, kbps);
      if (review && useMediaStore.getState().consumerTransport) return true;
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
