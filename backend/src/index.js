const express = require('express');
const http = require('http');
const cors = require('cors');
const config = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { initSocket } = require('./socket');
const { initGuestIdentity } = require('./services/guestIdentity');
const { initChannels } = require('./services/channelService');
const { getRooms, destroyRoom } = require('./mediasoup/roomManager');
const { createWorker, getWorker } = require('./mediasoup/mediasoupManager');

async function startServer(port = config.PORT) {
  await connectDB();

  const app = express();
  app.use(cors({ origin: config.CORS_ORIGIN }));
  app.use(express.json());

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  const server = http.createServer(app);
  const io = initSocket(server);

  async function close() {
    await io.close();
    await Promise.all([...getRooms().keys()].map(destroyRoom));
    getWorker()?.close();
    await disconnectDB();
  }

  try {
    await initGuestIdentity();
    await require('./services/adminCredentials').initCredentials();
    await require('./models/AdminAudit').init();
    await createWorker();
    await initChannels(io);
    await require('./socket/handlers/chat').loadChatPolicy();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, config.HOST, resolve);
    });
    console.log(`[Server] Running on http://${config.HOST}:${server.address().port}`);
    return { server, io, close };
  } catch (error) {
    await close();
    throw error;
  }
}

if (require.main === module) {
  startServer().then(({ close }) => {
    process.once('SIGTERM', close);
    process.once('SIGINT', close);
  }).catch(error => {
    console.error('[Server] Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { startServer };
