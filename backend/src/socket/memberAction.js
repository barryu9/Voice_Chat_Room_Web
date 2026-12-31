const { onRequest } = require('./request');
const { getRoom } = require('../mediasoup/roomManager');
const { getConnection } = require('./handlers/connection');
const { isAdmin } = require('../services/adminService');

// Mutating requests must specify the room visible when the user acted. Never
// apply a delayed send, invite or revocation to a subsequently joined room.
function onMemberAction(socket, event, handler) {
  onRequest(socket, event, (data, ack) => {
    if (typeof ack !== 'function') return;
    const conn = getConnection(socket.id);
    const room = conn?.currentRoom && getRoom(conn.currentRoom);
    if (!room || room.deleting || room.roomId !== data.roomId || !room.users.has(socket.id)) {
      return ack({ error: '请先加入该频道' });
    }
    const manager = isAdmin(socket.id) || (room.type === 'user' && room.creatorUserId === conn.userId);
    const result = handler({ room, conn, manager, data });
    ack(result);
    return !result.error;
  });
}

module.exports = { onMemberAction };
