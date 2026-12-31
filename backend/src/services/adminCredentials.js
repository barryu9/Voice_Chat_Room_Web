const { randomBytes, createHash, timingSafeEqual, scrypt, createCipheriv, createDecipheriv } = require('node:crypto');
const { promisify } = require('node:util');
const path = require('node:path');
const fs = require('node:fs/promises');
const OTPAuth = require('otpauth');
const Admin = require('../models/AdminAccount');
const derive = promisify(scrypt);

let key;
const digest = value => createHash('sha256').update(value).digest('hex');
const same = (a, b) => typeof a === 'string' && a.length <= 1024 &&
  timingSafeEqual(Buffer.from(digest(a), 'hex'), Buffer.from(digest(b), 'hex'));
const validPassword = value => typeof value === 'string' && value.length <= 256 && [...value.trim()].length >= 15;

async function initCredentials() {
  await Admin.init();
  const stored = await Admin.findOne({ factor: { $exists: true } }).lean();
  if (process.env.ADMIN_MFA_KEY) {
    if (!/^[a-f0-9]{64}$/i.test(process.env.ADMIN_MFA_KEY)) throw new Error('ADMIN_MFA_KEY must contain 64 hex characters');
    key = Buffer.from(process.env.ADMIN_MFA_KEY, 'hex');
  } else if (process.env.NODE_ENV !== 'production' && !process.env.MONGODB_URI) {
    key = randomBytes(32);
  } else {
    const dir = path.resolve(__dirname, '../../.admin-private');
    const file = path.join(dir, 'mfa.key');
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (!stored) {
      try { await fs.writeFile(file, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    key = await fs.readFile(file);
    if (key.length !== 32) throw new Error('Restore the original admin MFA key');
  }
  // Never silently provision new credentials if an existing key is missing.
  if (stored) unseal(stored.username, stored.factor);
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const bytes = await derive(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
  return salt + ':' + bytes.toString('hex');
}

async function matches(password, stored) {
  if (!validPassword(password)) return false;
  const computed = await hashPassword(password, stored?.split(':')[0]);
  return !!stored && timingSafeEqual(Buffer.from(computed), Buffer.from(stored));
}

function seal(username, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(username));
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function unseal(username, value) {
  const input = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, input.subarray(0, 12));
  decipher.setAAD(Buffer.from(username));
  decipher.setAuthTag(input.subarray(12, 28));
  return Buffer.concat([decipher.update(input.subarray(28)), decipher.final()]).toString('utf8');
}

function authenticator(username, secret) {
  return new OTPAuth.TOTP({ issuer: 'Voice Chat Room', label: username, period: 30, digits: 6, algorithm: 'SHA1',
    secret: secret ? OTPAuth.Secret.fromBase32(secret) : new OTPAuth.Secret({ size: 20 }) });
}

function checkCode(username, secret, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const delta = authenticator(username, secret).validate({ token: code, timestamp: now, window: 1 });
  return delta === null ? null : Math.floor(now / 30000) + delta;
}

function newFactor(username) {
  const totp = authenticator(username);
  const codes = Array.from({ length: 8 }, () => randomBytes(12).toString('hex').toUpperCase());
  return {
    factor: seal(username, totp.secret.base32), backups: codes.map(digest),
    display: { uri: totp.toString(), secret: totp.secret.base32, codes },
  };
}

module.exports = { initCredentials, validPassword, hashPassword, matches, same, digest, unseal, newFactor, checkCode };
