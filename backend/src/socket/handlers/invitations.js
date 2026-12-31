const { randomBytes, randomUUID } = require('node:crypto');
const { onMemberAction } = require('../memberAction');
const { EVENTS } = require('../events');

function prune(room, now) {
  for (const [key, entry] of room.invites) {
    if (entry.expiresAt <= now || entry.remaining <= 0) room.invites.delete(key);
  }
}

function consumeInvite(room, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length !== 32) return false;
  const entry = room.invites.get(token);
  if (!entry) return false;
  const allowed = entry.expiresAt > now && entry.remaining > 0;
  if (!allowed || --entry.remaining === 0) room.invites.delete(token);
  return allowed;
}

function list({ room, conn, manager }) {
  const now = Date.now();
  prune(room, now);
  const invites = [];
  for (const [token, entry] of room.invites) {
    const mine = entry.userId === conn.userId;
    if (!mine && !manager) continue;
    const { id, expiresAt, remaining, nickname } = entry;
    invites.push({ id, expiresAt, remaining, nickname, ...(mine && { token }) });
  }
  return { invites, now };
}

function handleInvitations(socket) {
  onMemberAction(socket, EVENTS.CLIENT.INVITE_LIST, list);
  onMemberAction(socket, EVENTS.CLIENT.INVITE_CREATE, context => {
    const { room, conn, data, manager } = context;
    if (room.hasPassword && !manager) return { error: '仅频道创建者或管理员可以签发免密邀请' };
    const { minutes, uses } = data;
    if (![5, 30, 120, 1440].includes(minutes) || !Number.isInteger(uses) || uses < 1 || uses > 20) {
      return { error: '邀请有效期或次数无效' };
    }
    const { invites, now } = list(context);
    if (room.invites.size >= 40 || invites.filter(item => item.token).length >= 5) {
      return { error: '有效邀请数量已达上限，请先撤销旧邀请' };
    }
    const id = randomUUID();
    const token = randomBytes(24).toString('base64url');
    room.invites.set(token, { id, userId: conn.userId, nickname: conn.nickname, remaining: uses, expiresAt: now + minutes * 60000 });
    return { ...list(context), id };
  });
  onMemberAction(socket, EVENTS.CLIENT.INVITE_REVOKE, context => {
    const { room, conn, data, manager } = context;
    for (const [key, item] of room.invites) {
      if (item.id !== data.id || (!manager && item.userId !== conn.userId)) continue;
      room.invites.delete(key);
      return list(context);
    }
    return { error: '邀请已失效或无权撤销' };
  });
}

module.exports = { handleInvitations, consumeInvite };
