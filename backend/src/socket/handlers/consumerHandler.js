const { memberRoom, onMediaRequest } = require('../../mediasoup/consumerManager');
const { EVENTS } = require('../events');
const { reconcileConsumer } = require('../../games/tableAudio');

function handleConsumerEvents(socket) {
  onMediaRequest(socket, EVENTS.CLIENT.CONSUMER_CREATE, EVENTS.SERVER.CONSUMER_CREATED, async (room, data, reply) => {
    const { transportId, producerId, rtpCapabilities } = data;
    const transport = room.ownedTransport(socket.id, transportId, 'consumer');
    const producer = room.getProducer(producerId);
    if (!transport || !producer || producer.socketId === socket.id || !room.router.canConsume({ producerId, rtpCapabilities })) {
      throw new Error('Subscription unavailable');
    }
    const pending = transport.appData.subscriptions ??= new Set();
    if (pending.has(producerId)) throw new Error('Duplicate subscription');
    pending.add(producerId);
    let consumer;
    try {
      consumer = await transport.consume({ producerId, rtpCapabilities, paused: !!room.table || reply });
      if (memberRoom(socket.id) !== room || !room.getProducer(producerId) || consumer.closed || transport.closed) {
        consumer.close();
        throw new Error('Subscription ended');
      }
    } catch (error) {
      pending.delete(producerId);
      throw error;
    }

    const info = { instance: consumer, socketId: socket.id, producerId, wantsAudio: !reply };
    room.addConsumer(consumer.id, info);
    consumer.observer.once('close', () => {
      pending.delete(producerId);
      room.removeConsumer(consumer.id);
      socket.emit(EVENTS.SERVER.CONSUMER_CLOSED, {
        consumerId: consumer.id, producerId, ...(info.routeFailed && { reason: 'table-route' }),
      });
    });
    if (room.table) await reconcileConsumer(room, info);
    if (consumer.closed) throw new Error('Subscription ended');
    return { consumerId: consumer.id, producerId, kind: consumer.kind, rtpParameters: consumer.rtpParameters };
  });

  onMediaRequest(socket, EVENTS.CLIENT.CONSUMER_CLOSE, null, (room, { consumerId }) => {
    const info = room.getConsumer(consumerId);
    if (!info) return;
    if (info.socketId !== socket.id) throw new Error('Consumer unavailable');
    info.instance.close();
  });

  const toggle = (action) => async (room, { consumerId }) => {
    const info = room.getConsumer(consumerId);
    if (!info || info.socketId !== socket.id) throw new Error('Consumer unavailable');
    if (room.table) {
      info.wantsAudio = action === 'resume';
      await reconcileConsumer(room, info);
      if (info.instance.closed) throw new Error('Subscription ended');
    } else await info.instance[action]();
    return { consumerId, producerId: info.producerId };
  };
  onMediaRequest(socket, EVENTS.CLIENT.CONSUMER_PAUSE, EVENTS.SERVER.CONSUMER_PAUSED, toggle('pause'));
  onMediaRequest(socket, EVENTS.CLIENT.CONSUMER_RESUME, EVENTS.SERVER.CONSUMER_RESUMED, toggle('resume'));
}

module.exports = { handleConsumerEvents };
