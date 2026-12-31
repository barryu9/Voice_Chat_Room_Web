const { createHmac, randomBytes } = require('node:crypto');
const SiteSettings = require('../models/SiteSettings');

let siteKey;

// This internal setting is outside the public/admin config allowlists. Keeping
// it per installation preserves bans and member volume presets across restarts.
async function initGuestIdentity() {
  const key = 'private:device_alias_key';
  const record = await SiteSettings.findOneAndUpdate(
    { key }, { $setOnInsert: { key, value: randomBytes(32).toString('hex') } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  if (typeof record.value !== 'string' || !/^[a-f0-9]{64}$/.test(record.value)) {
    throw new Error('Invalid site device alias key');
  }
  siteKey = Buffer.from(record.value, 'hex');
}

function deviceAlias(input) {
  if (!siteKey) throw new Error('Guest identities are not initialized');
  return 'guest-' + createHmac('sha256', siteKey).update(input).digest('base64url');
}

function isDeviceAlias(value) {
  return typeof value === 'string' && /^guest-[A-Za-z0-9_-]{43}$/.test(value);
}

module.exports = { initGuestIdentity, deviceAlias, isDeviceAlias };
