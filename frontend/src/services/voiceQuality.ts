export interface LossSample {
  packetsSent: number;
  packetsLost?: number;
  packetsReceived?: number;
  fractionLost?: number;
}

// RTCP reports may expose just the last interval or only cumulative counters.
export function lossPercent(now: LossSample, previous?: LossSample) {
  if (now.fractionLost != null && Number.isFinite(now.fractionLost)) {
    return 100 * Math.max(0, Math.min(1, now.fractionLost));
  }
  if (now.packetsLost == null || previous?.packetsLost == null || now.packetsSent < previous.packetsSent) return 0;
  const lost = Math.max(0, now.packetsLost - previous.packetsLost);
  const packets = now.packetsReceived != null && previous.packetsReceived != null
    ? now.packetsReceived - previous.packetsReceived + lost
    : now.packetsSent - previous.packetsSent;
  return packets > 0 ? Math.min(100, 100 * lost / packets) : 0;
}

export function voiceQuality(kbps: number, loss: number, rtt: number) {
  const ceiling = Math.max(24000, Math.round(kbps * 1000));
  const poor = loss > 8 || rtt > 450;
  const fair = loss > 3 || rtt > 250;
  const target = poor ? Math.max(24000, Math.round(ceiling * 0.4))
    : fair ? Math.max(32000, Math.round(ceiling * 0.65)) : ceiling;
  return { quality: poor ? '较差' : fair ? '一般' : '良好', target: Math.min(ceiling, target) };
}
