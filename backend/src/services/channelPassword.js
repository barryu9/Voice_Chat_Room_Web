const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const prefix = 'scrypt-v1$';

async function encodePassword(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.trim().length < 4 || value.trim().length > 16) {
    throw new Error('密码需为 4-16 位');
  }
  const salt = randomBytes(16);
  const key = await derive(value.trim(), salt, 32, options);
  return prefix + salt.toString('hex') + '$' + key.toString('hex');
}

async function verifyPassword(value, stored) {
  if (!stored) return true;
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  // Read legacy rooms without rewriting existing data. Editing a password
  // stores it in the versioned form above.
  if (!stored.startsWith(prefix) || stored.length <= 16) return value === stored;
  const [, salt, digest] = stored.split('$');
  if (!/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{64}$/.test(digest)) return false;
  const key = await derive(value, Buffer.from(salt, 'hex'), 32, options);
  return timingSafeEqual(key, Buffer.from(digest, 'hex'));
}

module.exports = { encodePassword, verifyPassword };
