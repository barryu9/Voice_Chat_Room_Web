import type { Device, types } from 'mediasoup-client';
import { useMediaStore } from '../stores/mediaStore';
import { useUserStore } from '../stores/userStore';
import { EVENTS } from '../utils/constants';
import { getSocket } from './socketService';
import { silenceLocalMic } from './microphoneService';
import { handleLocalVoiceSessionLost } from './voiceSessionService';

const JOIN_TIMEOUT_MS = 15000;

async function request<T>(event: string, data: object): Promise<T> {
  const socket = getSocket();
  if (!socket?.connected) throw new Error('服务器未连接');
  // Per-request ACKs keep a late response or a failed subscription from
  // settling other producers' pending requests.
  const result = await socket.timeout(JOIN_TIMEOUT_MS).emitWithAck(event, data);
  if (result?.error) throw new Error(result.error);
  return result as T;
}

export function getRtpCapabilities() {
  return request<types.RtpCapabilities>(EVENTS.CLIENT.RTP_GET_CAPABILITIES, {});
}

function watchTransport(transport: types.Transport) {
  let grace: number | undefined;
  let deadline: number | undefined;
  let applying = false;
  const current = () => {
    const state = useMediaStore.getState();
    return !transport.closed && getSocket()?.connected &&
      (state.producerTransport === transport || state.consumerTransport === transport);
  };
  const clear = () => {
    window.clearTimeout(grace);
    window.clearTimeout(deadline);
    grace = deadline = undefined;
  };
  const reconnect = () => {
    clear();
    if (current()) handleLocalVoiceSessionLost('transport');
  };
  const restartIce = async () => {
    if (!current() || deadline != null) return;
    // Preserve the other transport, audio graph, mute state and producer.
    // A stalled renegotiation or a closed server transport still gets a
    // bounded fallback to the regular voice reconnection workflow.
    applying = true;
    deadline = window.setTimeout(reconnect, 8000);
    try {
      const params = await request<{ iceParameters: types.IceParameters }>(
        EVENTS.CLIENT.TRANSPORT_RESTART_ICE, { transportId: transport.id },
      );
      if (!current()) return;
      await transport.restartIce(params);
      if (transport.connectionState === 'connected') clear();
    } catch {
      reconnect();
    } finally {
      applying = false;
    }
  };
  transport.on('connectionstatechange', state => {
    window.clearTimeout(grace);
    if (applying) return;
    if (state === 'connected') clear();
    else if (state === 'failed') void restartIce();
    else if (state === 'disconnected') grace = window.setTimeout(restartIce, 2500);
  });
  transport.observer.once('close', clear);
}

export async function createTransport(device: Device, direction: 'producer' | 'consumer', isCurrent: () => boolean) {
  const roomId = useUserStore.getState().currentRoom;
  const params = await request<Omit<types.TransportOptions, 'id'> & { transportId: string }>(
    EVENTS.CLIENT.TRANSPORT_CREATE, { roomId, direction },
  );
  const transportId = params.transportId;
  if (!isCurrent()) {
    if (getSocket()?.connected) getSocket()?.emit(EVENTS.CLIENT.PRODUCER_CLOSE, { transportId });
    throw new Error('语音会话已结束');
  }
  const options = { ...params, id: transportId };
  const transport = direction === 'producer' ? device.createSendTransport(options) : device.createRecvTransport(options);
  transport.on('connect', ({ dtlsParameters }, done, fail) => {
    request(EVENTS.CLIENT.TRANSPORT_CONNECT, { transportId, dtlsParameters }).then(() => done(), fail);
  });

  if (direction === 'producer') {
    transport.on('produce', ({ kind, rtpParameters }, done, fail) => {
      const media = useMediaStore.getState();
      request<{ producerId: string; muted: boolean }>(EVENTS.CLIENT.PRODUCER_CREATE, {
        transportId, kind, rtpParameters, muted: media.isMicMuted || media.amIServerMuted,
      }).then(({ producerId, muted }) => {
        if (muted && isCurrent()) silenceLocalMic();
        done({ id: producerId });
      }, fail);
    });
    useMediaStore.getState().setProducerTransport(transport);
  } else {
    useMediaStore.getState().setConsumerTransport(transport);
  }
  watchTransport(transport);
  return transport;
}

export async function consumeProducer(transport: types.Transport, device: Device, producerId: string) {
  const result = await request<{
    consumerId: string;
    kind: types.MediaKind;
    rtpParameters: types.RtpParameters;
  }>(EVENTS.CLIENT.CONSUMER_CREATE, {
    transportId: transport.id, producerId, rtpCapabilities: device.rtpCapabilities,
  });
  const socket = getSocket();
  const cancel = () => {
    if (!transport.closed && socket?.connected) {
      socket.emit(EVENTS.CLIENT.CONSUMER_CLOSE, { consumerId: result.consumerId });
    }
  };
  if (transport.closed || !useMediaStore.getState().remoteProducers.has(producerId)) {
    cancel();
    return null;
  }
  let consumer: types.Consumer | undefined;
  try {
    consumer = await transport.consume({
      id: result.consumerId, producerId, kind: result.kind, rtpParameters: result.rtpParameters,
    });
    // A local decoder failure must also release the server's paused subscription.
    consumer.observer.once('close', cancel);
    await request(EVENTS.CLIENT.CONSUMER_RESUME, { consumerId: consumer.id });
    return consumer;
  } catch (error) {
    if (consumer) consumer.close();
    else cancel();
    throw error;
  }
}
