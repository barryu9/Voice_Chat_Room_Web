import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const backend = createRequire(new URL('../backend/package.json', import.meta.url));
export const frontend = createRequire(new URL('../frontend/package.json', import.meta.url));

export async function startTestServer() {
  // Never read or modify a developer's or a deployed MongoDB instance.
  const adminPassword = randomUUID();
  Object.assign(process.env, {
    NODE_ENV: 'test', CORS_ORIGIN: '*', TRUSTED_PROXY_IP: '', HOST: '127.0.0.1', MONGODB_URI: '', ADMIN_PASSWORD: adminPassword,
    MEDIASOUP_LISTEN_IP: '127.0.0.1', MEDIASOUP_ANNOUNCED_IP: '127.0.0.1',
    MEDIASOUP_RTC_MIN_PORT: '40000', MEDIASOUP_RTC_MAX_PORT: '49999',
    MONGOMS_DOWNLOAD_DIR: fileURLToPath(new URL('../backend/node_modules/.cache/mongodb-memory-server/', import.meta.url)),
  });
  const { startServer } = backend('./src/index.js');
  const server = await startServer(0);
  return { ...server, adminPassword, origin: 'http://127.0.0.1:' + server.server.address().port };
}
