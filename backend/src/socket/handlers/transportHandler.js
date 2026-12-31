const { createWebRtcTransport } = require('../../mediasoup/mediasoupManager');
const { memberRoom, onMediaRequest } = require('../../mediasoup/consumerManager');
const { broadcastAllRoomOnlineCounts } = require('../../mediasoup/roomManager');
const { broadcastOnlineUsers } = require('./connection');
const { EVENTS } = require('../events');

function handleTransportEvents(socket, io) {
  onMediaRequest(socket, EVENTS.CLIENT.RTP_GET_CAPABILITIES, EVENTS.SERVER.RTP_CAPABILITIES,
    (room, _, reply) => reply ? room.router.rtpCapabilities : { rtpCapabilities: room.router.rtpCapabilities });

  onMediaRequest(socket, EVENTS.CLIENT.TRANSPORT_CREATE, EVENTS.SERVER.TRANSPORT_CREATED, async (room, { roomId, direction }) => {
    if (roomId !== room.roomId || !['producer', 'consumer'].includes(direction)) throw new Error('Invalid room or direction');
    if (room.pendingTransports.has(socket.id)) throw new Error('Transport creation in progress');
    for (const transport of room.transports.values()) {
      if (transport.appData.socketId !== socket.id || transport.appData.direction !== direction) continue;
      if (direction === 'producer') {
        if (room.closeVoice(socket.id, 'reconnect')) {
          broadcastAllRoomOnlineCounts(io);
          broadcastOnlineUsers(io);
        }
      } else transport.close();
      break;
    }

    const request = Symbol();
    room.pendingTransports.set(socket.id, request);
    try {
      const transport = await createWebRtcTransport(room.router, direction, socket.id);
      if (memberRoom(socket.id) !== room || room.pendingTransports.get(socket.id) !== request) {
        transport.close();
        throw new Error('Voice session ended');
      }
      room.addTransport(transport.id, transport);
      return {
        transportId: transport.id, direction,
        iceParameters: transport.iceParameters, iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      };
    } finally {
      if (room.pendingTransports.get(socket.id) === request) room.pendingTransports.delete(socket.id);
    }
  });

  onMediaRequest(socket, EVENTS.CLIENT.TRANSPORT_CONNECT, null, async (room, { transportId, dtlsParameters }) => {
    const transport = room.ownedTransport(socket.id, transportId);
    if (!transport) throw new Error('Transport unavailable');
    await transport.connect({ dtlsParameters });
  });

  onMediaRequest(socket, EVENTS.CLIENT.TRANSPORT_RESTART_ICE, null, async (room, { transportId }, reply) => {
    const transport = room.ownedTransport(socket.id, transportId);
    // Unlike a transient browser disconnect, a server consent timeout or a
    // failed DTLS session requires a new transport instead of an ICE restart.
    if (!reply || !transport || transport.iceState === 'disconnected' ||
        ['failed', 'closed'].includes(transport.dtlsState) || transport.appData.restarting) {
      throw new Error('Transport unavailable');
    }
    transport.appData.restarting = true;
    try {
      const iceParameters = await transport.restartIce();
      if (memberRoom(socket.id) !== room || transport.closed) throw new Error('Voice session ended');
      return { iceParameters };
    } finally {
      transport.appData.restarting = false;
    }
  });
}

module.exports = { handleTransportEvents };
