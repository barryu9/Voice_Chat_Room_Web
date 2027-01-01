const { guardEvents, allowConnection } = require('../services/abuseService');
const { handleChat } = require('./handlers/chat');
const { handleInvitations } = require('./handlers/invitations');
const config = require('../config/env');
const { allowHandshake } = require('../config/requestPolicy');
const socketIO = require('socket.io');
const { EVENTS } = require('./events');
const { handleConnection } = require('./handlers/connection');
const { handleRoomEvents } = require('./handlers/roomHandler');
const { handleGameEvents } = require('./handlers/gameHandler');
const { handleTransportEvents } = require('./handlers/transportHandler');
const { handleProducerEvents } = require('./handlers/producerHandler');
const { handleConsumerEvents } = require('./handlers/consumerHandler');
const { handleAdminEvents } = require('./handlers/adminHandler');
const { handleUserChannelEvents } = require('./handlers/userChannelHandler');

let io;

function initSocket(server) {
  io = socketIO(server, {
    cors: {
      origin: config.CORS_ORIGIN,
      methods: ['GET', 'POST'],
    },
    allowRequest(request, done) {
      const allowed = allowHandshake(request.headers, config.CORS_ORIGIN, config.NODE_ENV === 'production');
      done(allowed ? null : 'Origin not allowed', allowed);
    },
    maxHttpBufferSize: 96 * 1024,
    pingTimeout: 5000,
    pingInterval: 1000,
  });

  io.use((socket, next) => next(allowConnection(socket) ? undefined : new Error('连接过于频繁，请稍后重试')));
  io.on('connection', (socket) => {
    console.log(`[Socket] Connected: ${socket.id}`);

    guardEvents(socket);
    handleConnection(socket, io);
    handleRoomEvents(socket, io);
    handleGameEvents(socket);
    handleInvitations(socket);
    handleChat(socket);
    handleTransportEvents(socket, io);
    handleProducerEvents(socket, io);
    handleConsumerEvents(socket);
    handleAdminEvents(socket, io);
    handleUserChannelEvents(socket, io);
  });

  return io;
}

function getIO() {
  return io;
}

module.exports = { initSocket, getIO, EVENTS };
