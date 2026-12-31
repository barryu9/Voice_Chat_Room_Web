const Ban = require('../models/Ban');
const { isDeviceAlias } = require('./guestIdentity');
const { getConfig, getDurationMs } = require('./configService');

async function isBanned(deviceId, legacyDeviceId) {
  return !!await Ban.exists({
    deviceId: { $in: [deviceId, legacyDeviceId] },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  });
}

async function addBan(deviceId, nickname, reason, bannedBy) {
  const durMin = await getConfig('config:ban_duration');
  const expiresAt = new Date(Date.now() + getDurationMs(durMin));
  await Ban.findOneAndUpdate(
    { deviceId },
    { deviceId, nickname, reason, bannedBy: bannedBy || 'admin', expiresAt },
    { upsert: true, returnDocument: 'after' }
  );
  return true;
}

async function removeBan(deviceId) {
  const legacy = /^legacy-([a-f0-9]{24})$/.exec(deviceId);
  if (!legacy && !isDeviceAlias(deviceId)) throw new Error('无效的封禁记录');
  await Ban.deleteOne(legacy ? { _id: legacy[1] } : { deviceId });
  return true;
}

async function getBanList() {
  const bans = await Ban.find({ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }).lean();
  return bans.map((b) => ({
    deviceId: isDeviceAlias(b.deviceId) ? b.deviceId : 'legacy-' + b._id,
    nickname: b.nickname, reason: b.reason, expiresAt: b.expiresAt, createdAt: b.createdAt,
    remaining: b.expiresAt ? Math.max(0, new Date(b.expiresAt).getTime() - Date.now()) : 0,
  }));
}

module.exports = { isBanned, addBan, removeBan, getBanList };
