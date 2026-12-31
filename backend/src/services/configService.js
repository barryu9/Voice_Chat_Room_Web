const SiteSettings = require('../models/SiteSettings');

const isDev = process.env.NODE_ENV !== 'production';

const DEFAULTS = {
  'config:multi_login': isDev,
  'config:ban_duration': isDev ? 1 : 24 * 60,       // minutes
  'config:mute_duration': isDev ? 1 : 60,           // minutes
  'config:kick_duration': isDev ? 1 : 60,           // minutes
  'config:pwd_retry_cooldown': isDev ? 1 : 5,        // minutes
  'config:user_channel_max_per_device': isDev ? 5 : 1,
  'config:user_channel_max_users': isDev ? 20 : 10,
  'config:user_channel_allowed_bitrates': isDev ? '48,64' : '48',
  'config:user_channel_auto_delete': isDev ? 2 : 10,    // minutes
  'config:user_channel_max_name_len': isDev ? 6 : 6,
  'config:user_channel_enabled': true,
  'config:voice_changer_enabled': true,
  'config:chat_enabled': true,
  'config:chat_links': true,
  'config:chat_interval': 2,
  'config:random_device_id': isDev,
};

function validSetting(key, value) {
  if (typeof key !== 'string' || (!isDev && key === 'config:random_device_id')) return false;
  if (['siteName', 'version', 'loginFooter', 'announcement'].includes(key)) {
    return typeof value === 'string' && value.length <= 4096 &&
      (!['siteName', 'version'].includes(key) || !!value.trim());
  }
  if (!Object.hasOwn(DEFAULTS, key) || typeof value !== typeof DEFAULTS[key]) return false;
  if (typeof value === 'boolean') return true;
  if (key === 'config:user_channel_allowed_bitrates') {
    const values = value.split(',');
    return values.length <= 6 && values.every(n => ['24', '32', '48', '64', '96', '128'].includes(n));
  }
  if (!Number.isSafeInteger(value)) return false;
  if (key === 'config:chat_interval') return value >= 1 && value <= 60;
  if (key === 'config:user_channel_max_per_device') return value >= 0 && value <= 20;
  if (key === 'config:user_channel_max_users') return value >= 2 && value <= 100;
  if (key === 'config:user_channel_max_name_len') return value >= 1 && value <= 20;
  // Durations are in minutes. Stay within the Node.js timer range.
  return value >= 1 && value <= Math.floor(2147483647 / 60000);
}

async function getUserChannelConfig() {
  const config = await getAllConfig();
  return {
    maxNameLen: config['config:user_channel_max_name_len'],
    maxUsers: config['config:user_channel_max_users'],
    allowedBitrates: config['config:user_channel_allowed_bitrates'],
    maxPerDevice: config['config:user_channel_max_per_device'],
    enabled: config['config:user_channel_enabled'],
    voiceChangerEnabled: config['config:voice_changer_enabled'],
    ...require('../socket/handlers/chat').chatPolicy(),
  };
}

async function getConfig(key) {
  const doc = await SiteSettings.findOne({ key });
  const val = doc?.value !== undefined && doc.value !== null ? doc.value : DEFAULTS[key];
  return val;
}

async function setConfig(key, value) {
  await SiteSettings.findOneAndUpdate(
    { key },
    { key, value },
    { upsert: true, returnDocument: 'after' }
  );
}

async function getAllConfig() {
  const keys = Object.keys(DEFAULTS);
  const docs = await SiteSettings.find({ key: { $in: keys } }).lean();
  const result = {};
  for (const k of keys) {
    const doc = docs.find(d => d.key === k);
    result[k] = doc?.value ?? DEFAULTS[k];
  }
  return result;
}

function getDurationMs(minutes) {
  const ms = Number(minutes) * 60000;
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 2147483647) : 60000;
}

module.exports = { validSetting, getUserChannelConfig, getConfig, setConfig, getAllConfig, getDurationMs, DEFAULTS };
