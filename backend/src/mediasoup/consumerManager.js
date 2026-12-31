const { getRoom } = require('./roomManager');
const { getConnection } = require('../socket/handlers/connection');
const { EVENTS } = require('../socket/events');

function memberRoom(socketId) {
  const conn = getConnection(socketId);
  const room = conn?.currentRoom && getRoom(conn.currentRoom);
  if (!room?.router || room.router.closed || conn.disconnected || !room.users.has(socketId)) return null;
  return room;
}

// A callback ties each media response to its own Socket.IO request. Keep the
// named response for clients that predate the callback protocol.
function onMediaRequest(socket, event, responseEvent, handler) {
  socket.on(event, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : null;
    const room = memberRoom(socket.id);
    try {
      if (!room) throw new Error('请先加入频道');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('请求无效');
      const result = await handler(room, payload, !!reply);
      if (reply) reply(result ?? {});
      else if (responseEvent) socket.emit(responseEvent, result);
    } catch (error) {
      console.warn('[Media]', event, error.message);
      const message = room ? '语音请求失败，请检查连接后重试' : '请先加入频道';
      if (reply) reply({ error: message });
      else socket.emit(EVENTS.SERVER.ERROR, { event, message, producerId: payload?.producerId });
    }
  });
}

module.exports = { memberRoom, onMediaRequest };
