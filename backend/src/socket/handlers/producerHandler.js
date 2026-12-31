const { broadcastAllRoomOnlineCounts } = require('../../mediasoup/roomManager');
const { memberRoom, onMediaRequest } = require('../../mediasoup/consumerManager');
const { isUserMuted } = require('../../services/muteService');
const { getConnection, broadcastOnlineUsers } = require('./connection');
const { EVENTS } = require('../events');

function handleProducerEvents(socket, io) {
  let lastEmojiAt = 0;
  const updatePresence = () => {
    broadcastAllRoomOnlineCounts(io);
    broadcastOnlineUsers(io);
  };

  onMediaRequest(socket, EVENTS.CLIENT.PRODUCER_CREATE, EVENTS.SERVER.PRODUCER_CREATED, async (room, data) => {
    const { transportId, kind, rtpParameters, muted } = data;
    const conn = getConnection(socket.id);
    const transport = room.ownedTransport(socket.id, transportId, 'producer');
    if (!transport || kind !== 'audio' || transport.appData.producing || room.getProducersForUser(socket.id).length) {
      throw new Error('Producer unavailable');
    }
    transport.appData.producing = true;
    let producer;
    try {
      // Wait for registration and current mute state before forwarding any RTP.
      producer = await transport.produce({ kind, rtpParameters, paused: true });
      await room.audioObserver.addProducer({ producerId: producer.id });
      if (memberRoom(socket.id) !== room || transport.closed || producer.closed) throw new Error('Voice session ended');
      const serverMuted = isUserMuted(room.roomId, conn.userId);
      const info = {
        instance: producer, socketId: socket.id, userId: conn.userId, deviceId: conn.deviceId,
        kind, muted: serverMuted, selfMuted: muted === true || serverMuted,
      };
      room.addProducer(producer.id, info);
      if (!info.selfMuted) await producer.resume();
      if (producer.closed || !room.getProducer(producer.id)) throw new Error('Producer closed');
    } catch (error) {
      if (producer) {
        room.removeProducer(producer.id);
        producer.close();
      }
      throw error;
    } finally {
      transport.appData.producing = false;
    }

    producer.on('transportclose', () => {
      if (room.getProducer(producer.id) && room.closeVoice(socket.id, 'disconnect')) updatePresence();
    });
    socket.to(room.roomId).emit(EVENTS.SERVER.NEW_PRODUCER, {
      producerId: producer.id, userId: conn.userId, deviceId: conn.deviceId, kind,
    });
    room.broadcast(room.roomId, EVENTS.SERVER.USER_JOINED, {
      userId: conn.userId, nickname: conn.nickname, deviceId: conn.deviceId,
      recovered: !!conn.recoveredVoice, micMuted: room.getProducer(producer.id).selfMuted,
    });
    conn.recoveredVoice = false;
    updatePresence();
    return { producerId: producer.id };
  });

  socket.on(EVENTS.CLIENT.PRODUCER_CLOSE, (data) => {
    const room = memberRoom(socket.id);
    if (!room) return;
    // Ignore a late close for a replaced session.
    if (data?.transportId && !room.ownedTransport(socket.id, data.transportId)) return;
    if (data?.producerId && room.getProducer(data.producerId)?.socketId !== socket.id) return;
    if (room.closeVoice(socket.id)) updatePresence();
  });

  onMediaRequest(socket, EVENTS.CLIENT.USER_MUTE_SELF, null, async (room, { muted }) => {
    if (typeof muted !== 'boolean') throw new Error('Invalid mute state');
    const conn = getConnection(socket.id);
    const activeMute = isUserMuted(room.roomId, conn.userId);
    for (const { producerId } of room.getProducersForUser(socket.id)) {
      const info = room.getProducer(producerId);
      info.muted = activeMute;
      info.selfMuted = muted || activeMute;
      if (info.selfMuted) await info.instance.pause();
      else await info.instance.resume();
    }
    room.broadcast(room.roomId, EVENTS.SERVER.SELF_MUTED, {
      deviceId: conn.deviceId, userId: conn.userId, muted: muted || activeMute,
    });
  });

  socket.on(EVENTS.CLIENT.EMOJI_SEND, (data) => {
    const emoji = data?.emoji;
    const conn = getConnection(socket.id);
    const allowed = new Set(['👍', '👏', '❤️', '😂', '🎉', '🤔', '👋', '🔥']);
    if (!conn?.currentRoom || isUserMuted(conn.currentRoom, conn.userId) || !allowed.has(emoji) || Date.now() - lastEmojiAt < 700) return;
    const room = memberRoom(socket.id);
    if (!room || room.getProducersForUser(socket.id).length === 0) return;
    lastEmojiAt = Date.now();
    room.broadcast(conn.currentRoom, EVENTS.SERVER.EMOJI_RECEIVED, { userId: conn.userId, deviceId: conn.deviceId, nickname: conn.nickname, emoji });
  });
}

module.exports = { handleProducerEvents };
