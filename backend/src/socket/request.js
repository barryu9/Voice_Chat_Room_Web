const { beginChange } = require('../services/auditService');
const { EVENTS } = require('./events');

// Socket.IO does not await async listeners. Contain rejected queries and
// malformed payloads at the event boundary so one client cannot end a call.
function onRequest(socket, event, handler) {
  socket.on(event, async (data, ...rest) => {
    let audit;
    try {
      const payload = data == null ? {} : data;
      if (typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Invalid payload');
      const pending = beginChange(socket, event, payload);
      if (pending) audit = await pending;
      if (audit && !audit.valid()) {
        await audit.finish('denied');
        const message = '管理会话或频道已变更，请刷新后重试';
        if (typeof rest[0] === 'function') return rest[0]({ error: message });
        socket.emit(EVENTS.SERVER.ERROR, { event, message });
        return;
      }
      const result = await handler(payload, ...rest);
      // The handler may already have acknowledged the operation. A failed
      // final write leaves the pending record for review, never sends a second ACK.
      if (audit) await audit.finish(result ? 'ok' : 'denied').catch(() => console.error('[Audit] Unconfirmed result', event));
    } catch (error) {
      if (audit) await audit.finish('failed').catch(() => {});
      console.error('[Socket] Request failed', event, error.name);
      if (typeof rest[0] === 'function') return rest[0]({ success: false, error: '服务器处理失败', message: '服务器处理失败' });
      const message = '请求失败，请检查输入后重试';
      if (event === EVENTS.CLIENT.USER_LOGIN) socket.emit(EVENTS.SERVER.LOGIN_ERROR, { message });
      else if (event.startsWith('user:channel-')) socket.emit('user:channel-error', { event, message });
      else socket.emit(EVENTS.SERVER.ERROR, { event, message });
    }
  });
}

module.exports = { onRequest };
