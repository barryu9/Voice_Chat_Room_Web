const { encodePassword } = require('./channelPassword');
const Channel = require('../models/Channel');
const { capacityFor, games } = require('../games/catalog');
const { createRoom, getRoom, removeRoom, setGlobalEffects } = require('../mediasoup/roomManager');

function validateChannel(data) {
  if (data.gameKind !== undefined) capacityFor(data.gameKind, data.maxUsers ?? 12);
  if (typeof data.roomId !== 'string' || !data.roomId.trim() || data.roomId.length > 64 ||
      (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 64)) ||
      (data.audioBitrate !== undefined && ![24, 32, 48, 64, 96, 128].includes(data.audioBitrate)) ||
      (data.maxUsers !== undefined && (!Number.isInteger(data.maxUsers) || data.maxUsers < 2 || data.maxUsers > 100)) ||
      (data.sortOrder !== undefined && !Number.isSafeInteger(data.sortOrder)) ||
      (data.voiceChangerEnabled !== undefined && typeof data.voiceChangerEnabled !== 'boolean')) {
    throw new Error('频道参数无效');
  }
}

async function initRoom(room, channel) {
  room.type = channel.type;
  room.creatorUserId = channel.creatorUserId;
  room.hasPassword = !!channel.password;
  room.setChannelEffects(channel.voiceChangerEnabled);
  if (channel.gameKind) {
    const { Table } = require('../games/table');
    room.table = new Table(room, channel);
    await room.table.restore();
  }
  await room.init();
}

// A new channel is only usable when its SFU router has been created too.
async function openNewRoom(channel, io) {
  const room = createRoom(channel.roomId, channel.name, channel.maxUsers, channel.audioBitrate, io);
  try {
    await initRoom(room, channel);
    return room;
  } catch (error) {
    if (getRoom(room.roomId) === room) removeRoom(room.roomId);
    await room.close();
    await Channel.deleteOne({ _id: channel._id });
    throw error;
  }
}

async function initChannels(io) {
  const { getConfig } = require('./configService');
  setGlobalEffects(await getConfig('config:voice_changer_enabled'));
  const channels = await Channel.find({}).lean();

  if (channels.length === 0) {
    await Channel.create({ roomId: 'lobby', name: '大厅', maxUsers: 50, isDefault: true, sortOrder: 0, audioBitrate: 48 });
    await Channel.create({ roomId: 'music', name: '音乐频道', maxUsers: 20, sortOrder: 1, audioBitrate: 128 });
    await Channel.create({ roomId: 'gaming', name: '游戏频道', maxUsers: 20, sortOrder: 2, audioBitrate: 96 });
    // Seed new installations only. Existing sites decide which tables to
    // offer from the admin panel, without creating public rooms on upgrade.
    for (const [i, pack] of games.entries()) {
      await Channel.create({ roomId: 'table-' + pack.id, name: pack.title,
        gameKind: pack.id, maxUsers: pack.max, sortOrder: 3 + i, audioBitrate: 48 });
    }
  }

  const allChannels = await Channel.find({}).lean();

  for (const ch of allChannels) {
    const room = createRoom(ch.roomId, ch.name, ch.maxUsers, ch.audioBitrate, io);
    await initRoom(room, ch);
    if (ch.type === 'user') await require('../socket/handlers/roomHandler').startAutoDelete(ch.roomId, io);
  }

  console.log(`[Channel] Loaded ${allChannels.length} channels from DB`);
  return allChannels;
}

async function getAllChannels() {
  return Channel.find({}).sort({ sortOrder: 1, createdAt: 1 }).lean();
}

function serializeChannel(channel) {
  if (!channel) return channel;
  const plain = typeof channel.toObject === 'function' ? channel.toObject() : { ...channel };
  const hasPassword = !!plain.password;
  delete plain.password;
  delete plain.passwordText;
  delete plain.creatorDeviceId;
  const room = getRoom(plain.roomId);
  return { ...plain, hasPassword, onlineCount: room?.users.size ?? 0, voiceCount: room?.getVoiceUserCount() ?? 0,
    ...(room?.table && { table: room.table.summary() }) };
}

function serializeChannels(channels) {
  return channels.map(serializeChannel);
}

async function createChannel(data) {
  validateChannel(data);
  const existing = await Channel.findOne({ name: data.name }).lean();
  if (existing) throw new Error('频道名已存在');

  let sortOrder = data.sortOrder;
  if (sortOrder === undefined || sortOrder === null) {
    const maxCh = await Channel.findOne({}).sort({ sortOrder: -1 }).lean();
    sortOrder = maxCh ? (maxCh.sortOrder || 0) + 1 : 0;
  }

  const channel = await Channel.create({
    roomId: data.roomId || data.name.toLowerCase().replace(/\s+/g, '-'),
    name: data.name,
    maxUsers: data.gameKind ? capacityFor(data.gameKind, data.maxUsers ?? 12) : data.maxUsers || 20,
    gameKind: data.gameKind,
    sortOrder,
    audioBitrate: data.audioBitrate ?? 48,
    password: await encodePassword(data.password),
    voiceChangerEnabled: data.voiceChangerEnabled !== false,
  });
  return channel;
}

async function updateChannel(roomId, updates) {
  if (typeof roomId !== 'string') throw new Error('频道 ID 无效');
  const table = getRoom(roomId)?.table;
  if (table && ((updates.maxUsers !== undefined && updates.maxUsers !== table.state.capacity) ||
      (updates.newRoomId && updates.newRoomId !== roomId && table.state.seats.length))) {
    throw new Error('桌游人数请在桌内设置，有人入座时不能修改桌号');
  }
  validateChannel({ ...updates, roomId: updates.newRoomId ?? roomId });
  const setFields = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
  if (updates.password !== undefined) {
    setFields.password = await encodePassword(updates.password);
    setFields.passwordText = '';
  }
  const newRoomId = setFields.newRoomId;
  delete setFields.newRoomId;

  if (updates.name) {
    const dup = await Channel.findOne({ name: updates.name, roomId: { $ne: roomId } }).lean();
    if (dup) throw new Error('频道名已存在');
  }

  if (newRoomId && newRoomId !== roomId) {
    setFields.roomId = newRoomId;
  }

  const channel = await Channel.findOneAndUpdate(
    { roomId },
    { $set: setFields },
    { returnDocument: 'after', runValidators: true }
  ).lean();
  return channel;
}

async function deleteChannel(roomId) {
  return Channel.findOneAndDelete({ roomId, isDefault: { $ne: true } }).lean();
}

async function getAnnouncement() {
  const SiteSettings = require('../models/SiteSettings');
  const doc = await SiteSettings.findOne({ key: 'announcement' });
  return doc?.value || '';
}

async function getSiteName() {
  const SiteSettings = require('../models/SiteSettings');
  const doc = await SiteSettings.findOne({ key: 'siteName' });
  return doc?.value || '语音聊天室';
}

async function getAnnouncements() {
  const SiteSettings = require('../models/SiteSettings');
  const doc = await SiteSettings.findOne({ key: 'announcements' });
  if (!doc?.value) return [];
  try {
    const list = JSON.parse(doc.value);
    return Array.isArray(list) ? list.filter(a => a?.active && typeof a.message === 'string') : [];
  } catch {
    console.warn('[Channel] Invalid announcements, skipping public display');
    return [];
  }
}

async function getSetting(key) {
  const SiteSettings = require('../models/SiteSettings');
  const doc = await SiteSettings.findOne({ key });
  return doc?.value || '';
}

async function reorderChannels(items) {
  const ids = await Channel.distinct('roomId', { type: { $ne: 'user' } });
  const remaining = new Set(ids);
  if (items.length !== ids.length ||
      !items.every((item, index) => item?.sortOrder === index && remaining.delete(item.roomId))) {
    throw new Error('频道排序无效');
  }
  if (!items.length) return;
  await Channel.bulkWrite(items.map(({ roomId, sortOrder }) => ({
    updateOne: { filter: { roomId, type: { $ne: 'user' } }, update: { $set: { sortOrder } } },
  })));
}

async function createUserChannel(data) {
  const existing = await Channel.findOne({ name: data.name }).lean();
  if (existing) throw new Error('频道名已存在');

  const rid = 'user-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ch = await Channel.create({
    roomId: rid,
    name: data.name,
    maxUsers: data.gameKind ? capacityFor(data.gameKind, data.maxUsers ?? 10) : data.maxUsers || 10,
    gameKind: data.gameKind,
    sortOrder: 99999,
    audioBitrate: data.audioBitrate || 48,
    password: await encodePassword(data.password),
    type: 'user',
    creatorUserId: data.creatorUserId,
    creatorNickname: data.creatorNickname,
    creatorDeviceId: data.creatorDeviceId,
    lastActivityAt: new Date(),
    voiceChangerEnabled: data.voiceChangerEnabled !== false,
  });
  return ch;
}

async function getUserChannelCount(deviceId, legacyDeviceId) {
  return Channel.countDocuments({ type: 'user', creatorDeviceId: { $in: [deviceId, legacyDeviceId] } });
}

async function getUserChannelsByDevice(deviceId) {
  return Channel.find({ type: 'user', creatorDeviceId: deviceId }).lean();
}

async function updateUserChannel(roomId, userId, updates) {
  validateChannel({ ...updates, roomId });
  const query = userId
    ? { roomId, type: 'user', creatorUserId: userId }
    : { roomId, type: 'user' };
  const ch = await Channel.findOne(query);
  if (!ch) return null;
  if (ch.gameKind && updates.maxUsers !== undefined && updates.maxUsers !== ch.maxUsers) {
    throw new Error('桌游人数请在桌内设置');
  }
  const setFields = {};
  if (updates.name !== undefined) {
    if (await Channel.exists({ name: updates.name, roomId: { $ne: roomId } })) throw new Error('频道名已存在');
    setFields.name = updates.name;
  }
  if (updates.maxUsers !== undefined) setFields.maxUsers = updates.maxUsers;
  if (updates.audioBitrate !== undefined) setFields.audioBitrate = updates.audioBitrate;
  if (updates.password !== undefined) {
    setFields.password = await encodePassword(updates.password);
    setFields.passwordText = '';
  }
  if (updates.voiceChangerEnabled !== undefined) setFields.voiceChangerEnabled = updates.voiceChangerEnabled;
  return Channel.findOneAndUpdate(query, { $set: setFields }, { returnDocument: 'after', runValidators: true }).lean();
}

async function refreshActivity(roomId) {
  await Channel.updateOne({ roomId }, { $set: { lastActivityAt: new Date() } });
}

async function deleteUserChannel(roomId) {
  return Channel.findOneAndDelete({ roomId, type: 'user' }).lean();
}

module.exports = {
  initChannels, openNewRoom, getAllChannels, createChannel, reorderChannels,
  updateChannel, deleteChannel, getAnnouncement, getSiteName, getAnnouncements, getSetting,
  createUserChannel, getUserChannelCount, updateUserChannel, refreshActivity, deleteUserChannel, getUserChannelsByDevice,
  serializeChannel, serializeChannels,
};
