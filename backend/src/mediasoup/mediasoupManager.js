const mediasoup = require('mediasoup');
const config = require('../config/env');

let worker = null;
let probe = null;

async function createWorker() {
  worker = await mediasoup.createWorker({
    logLevel: 'warn',
    rtcMinPort: config.MEDIASOUP_RTC_MIN_PORT,
    rtcMaxPort: config.MEDIASOUP_RTC_MAX_PORT,
  });

  worker.on('died', () => {
    console.error('[Mediasoup] Worker died, exiting...');
    process.exit(1);
  });

  console.log(`[Mediasoup] Worker started (RTP ports: ${config.MEDIASOUP_RTC_MIN_PORT}-${config.MEDIASOUP_RTC_MAX_PORT})`);
  return worker;
}

async function createRouter(opusMaxBitrate) {
  const opusCodec = {
    kind: 'audio',
    mimeType: 'audio/opus',
    clockRate: 48000,
    // mediasoup requires the standard Opus RTP capability declaration with two
    // channels. Clients still request mono microphone capture, so this does not
    // force stereo audio on the wire.
    channels: 2,
    parameters: {
      useinbandfec: 1,
      // Keep soft syllables during native echo cancellation. Self mute still
      // pauses the producer at the SFU, independent of codec silence detection.
      usedtx: 0,
      minptime: 10,
      maxptime: 20,
    },
  };

  if (opusMaxBitrate) {
    opusCodec.parameters = {
      ...opusCodec.parameters,
      'maxaveragebitrate': opusMaxBitrate * 1000,
    };
  }

  const router = await worker.createRouter({
    mediaCodecs: [opusCodec],
  });
  return router;
}

async function createWebRtcTransport(router, direction, socketId) {
  const transport = await router.createWebRtcTransport({
    listenIps: [{ ip: config.MEDIASOUP_LISTEN_IP, announcedIp: config.MEDIASOUP_ANNOUNCED_IP }],
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
    initialAvailableOutgoingBitrate: 1000000,
    appData: { direction, socketId },
  });

  return transport;
}

function getWorker() {
  return worker;
}

// A PID alone makes a stalled worker look healthy. Share one outstanding
// probe across dashboard refreshes, including after a timeout.
async function workerResponseTime() {
  const target = worker;
  if (!target || target.closed) return null;
  if (!probe || probe.worker !== target) {
    const start = performance.now();
    const sample = { worker: target };
    sample.result = target.getResourceUsage()
      .then(() => Math.round(performance.now() - start), () => null)
      .finally(() => { if (probe === sample) probe = null; });
    probe = sample;
  }
  let timer;
  try {
    return await Promise.race([
      probe.result,
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { createWorker, createRouter, createWebRtcTransport, getWorker, workerResponseTime };
