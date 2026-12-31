const { EVENTS } = require('./events');

// Socket.IO does not await async listeners. Contain rejected queries and
// malformed payloads at the event boundary so one client cannot end a call.
function onRequest(socket, event, handler) {
  socket.on(event, async (data, ...rest) => {
    try {
      const payload = data == null ? {} : data;
      if (typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Invalid payload');
      await handler(payload, ...rest);
    } catch (error) {
      console.error('[Socket] Request failed', event, error.message);
      const message = '请求失败，请检查输入后重试';
      if (event === EVENTS.CLIENT.USER_LOGIN) socket.emit(EVENTS.SERVER.LOGIN_ERROR, { message });
      else if (event.startsWith('user:channel-')) socket.emit('user:channel-error', { event, message });
      else socket.emit(EVENTS.SERVER.ERROR, { event, message });
    }
  });
}

module.exports = { onRequest };
