const { onRequest } = require('../request');
const { getConnection } = require('./connection');
const { memberRoom } = require('../../mediasoup/consumerManager');
const { GameError } = require('../../games/rules');

function handleGameEvents(socket) {
  onRequest(socket, 'game:sync', data => {
    const room = memberRoom(socket.id);
    if (room?.table && room.roomId === data.roomId) room.table.send(socket.id, room.table.context(), true);
  });

  onRequest(socket, 'game:step', async (data, ack) => {
    if (typeof ack !== 'function') return;
    const room = memberRoom(socket.id);
    if (!room?.table || room.roomId !== data.roomId) return ack({ error: '请先进入游戏桌' });
    try {
      const motion = await room.table.step(socket, getConnection(socket.id), data);
      ack({ motion });
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      ack({ error: error.message, retryAfterMs: error.retryAfterMs });
    }
  });
  onRequest(socket, 'game:act', async (data, ack) => {
    if (typeof ack !== 'function') return;
    const room = memberRoom(socket.id);
    if (!room?.table || room.roomId !== data.roomId) return ack({ error: '请先进入游戏桌' });
    try {
      await room.table.command(socket, getConnection(socket.id), data);
      ack({ success: true });
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      ack({ error: error.message });
      room.table?.send(socket.id, room.table.context(), true);
    }
  });
}

module.exports = { handleGameEvents };
