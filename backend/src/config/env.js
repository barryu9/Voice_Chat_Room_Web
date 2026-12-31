const path = require('path');
const fs = require('fs');
const { parseOrigins, validateProduction } = require('./requestPolicy');

const envFile = process.env.NODE_ENV === 'production'
  ? '.env.production'
  : '.env.development';

const envPath = path.resolve(__dirname, '..', '..', envFile);
if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
} else {
  console.log(`[Config] No ${envFile} found, using process env vars`);
}

const required = ['MEDIASOUP_LISTEN_IP', 'MEDIASOUP_ANNOUNCED_IP', 'ADMIN_PASSWORD'];
const production = process.env.NODE_ENV === 'production';
if (production) required.push('MONGODB_URI', 'CORS_ORIGIN');
for (const key of required) {
  if (!process.env[key]) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Missing required env variable: ${key}`);
    }
    console.warn(`[WARN] Missing env variable: ${key} (using default)`);
  }
}

if (production) validateProduction(process.env.ADMIN_PASSWORD, process.env.TRUSTED_PROXY_IP);

module.exports = {
  NODE_ENV:                 process.env.NODE_ENV || 'development',
  PORT:                     parseInt(process.env.PORT, 10) || 3001,
  HOST:                     process.env.HOST || '0.0.0.0',
  MONGODB_URI:              process.env.MONGODB_URI || 'mongodb://localhost:27017/voice-chat-dev',
  MEDIASOUP_LISTEN_IP:      process.env.MEDIASOUP_LISTEN_IP || '0.0.0.0',
  MEDIASOUP_ANNOUNCED_IP:   process.env.MEDIASOUP_ANNOUNCED_IP || '127.0.0.1',
  MEDIASOUP_RTC_MIN_PORT:   parseInt(process.env.MEDIASOUP_RTC_MIN_PORT, 10) || 40000,
  MEDIASOUP_RTC_MAX_PORT:   parseInt(process.env.MEDIASOUP_RTC_MAX_PORT, 10) || 49999,
  ADMIN_PASSWORD:           process.env.ADMIN_PASSWORD || 'admin123',
  CORS_ORIGIN:              parseOrigins(process.env.CORS_ORIGIN || 'http://localhost:5173', production),
  TRUSTED_PROXY_IP:         process.env.TRUSTED_PROXY_IP || '',
};
