const Audit = require('../models/AdminAudit');

// Use a strict allowlist. No credential fields, device IDs, raw addresses,
// free-form reasons, message bodies or generic request serialisation.
const changes = new Set([
  'admin:channel-create', 'admin:channel-update', 'admin:channel-delete', 'admin:channels-reorder',
  'admin:settings-update', 'admin:announcement-create', 'admin:announcement-delete',
  'admin:kick', 'admin:unkick', 'admin:ban', 'admin:unban', 'admin:mute-target',
  'admin:unmute-target', 'admin:temp-mute', 'chat:remove', 'invite:create', 'invite:revoke',
  'user:channel-create', 'user:channel-update', 'user:channel-delete', 'admin:report-resolve',
]);

const text = v => typeof v === 'string' ? v.replace(/[\p{C}]/gu, '').slice(0, 64) : '';
const alias = id => id ? '访客#' + id.slice(0, 8) : '访客';

async function logEvent(actor, action, outcome, target = '', room = '') {
  return Audit.create({ actor: text(actor), action, target: text(target), room: text(room), outcome });
}

function changeTarget(action, data) {
  if (action === 'admin:settings-update') {
    if (!require('./configService').validSetting(data.key, data.value)) return '';
    if (typeof data.value === 'boolean') return data.key + (data.value ? ' = on' : ' = off');
    return typeof data.value === 'number' ? data.key + ' = ' + data.value : data.key;
  }
  if (action === 'admin:report-resolve') {
    const decision = ['dismiss', 'remove', 'silence'].includes(data.action) ? data.action : 'invalid';
    return decision + ' ' + text(data.id);
  }
  if (action === 'admin:unban' || action === 'admin:unkick') {
    return require('./guestIdentity').isDeviceAlias(data.deviceId) ? alias(data.deviceId.slice(6)) : '旧设备';
  }
  if (action === 'admin:channel-update') return text(data.newRoomId);
  if (action === 'admin:announcement-delete' || action === 'chat:remove') return text(data.id);
  if (['admin:kick', 'admin:ban', 'admin:mute-target', 'admin:unmute-target', 'admin:temp-mute'].includes(action)) {
    return text(data.targetUserId);
  }
  return '';
}

function beginChange(socket, action, data) {
  if (!changes.has(action)) return;
  const conn = require('../socket/handlers/connection').getConnection(socket.id);
  if (!conn) return;
  const admin = require('./adminService').getSession(conn.userId);
  const room = require('../mediasoup/roomManager').getRoom(conn.currentRoom);
  const creator = room?.creatorUserId === conn.userId;
  if (!admin && !creator && !action.startsWith('admin:') && !action.startsWith('user:channel-')) return;
  const target = changeTarget(action, data);
  const roomAtRequest = conn.currentRoom;
  const record = logEvent(admin?.username || alias(conn.userId), action, 'pending', target,
    data.roomId ?? (action.startsWith('admin:channel') || action.startsWith('user:channel') || action === 'admin:settings-update' ? '' : conn.currentRoom));
  const valid = () => socket.connected && require('../socket/handlers/connection').getConnection(socket.id) === conn &&
    conn.currentRoom === roomAtRequest && (!admin || require('./adminService').getSession(conn.userId) === admin);
  return record.then(audited => ({ valid, finish: outcome => Audit.updateOne({ _id: audited._id }, { $set: { outcome } }) }));
}

async function listAudit(before, filter) {
  const query = {};
  if (typeof before === 'string' && /^[a-f0-9]{24}$/.test(before)) query._id = { $lt: before };
  if (['denied', 'limited', 'ok', 'failed', 'pending'].includes(filter)) query.outcome = filter;
  const rows = await Audit.find(query).sort({ _id: -1 }).limit(41).lean();
  return { rows: rows.slice(0, 40), more: rows.length > 40 };
}

module.exports = { beginChange, logEvent, listAudit, alias };
