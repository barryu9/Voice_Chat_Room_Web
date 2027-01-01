interface Counter {
  timestamp: number;
  bytesSent?: number;
  bytesReceived?: number;
  packetsReceived?: number;
  packetsLost?: number;
  jitter?: number;
  totalSamplesReceived?: number;
  concealedSamples?: number;
}

function delta(a?: number, b?: number) {
  return a != null && b != null && a >= b && Number.isFinite(a - b) ? a - b : undefined;
}

export function snapshot(row: Counter, last?: Counter) {
  const ms = delta(row.timestamp, last?.timestamp);
  const bytes = delta(row.bytesReceived ?? row.bytesSent, last?.bytesReceived ?? last?.bytesSent);
  const received = delta(row.packetsReceived, last?.packetsReceived);
  const lost = delta(row.packetsLost, last?.packetsLost);
  const samples = delta(row.totalSamplesReceived, last?.totalSamplesReceived);
  const concealed = delta(row.concealedSamples, last?.concealedSamples);
  return {
    kbps: ms && bytes != null ? 8 * bytes / ms : undefined,
    jitter: row.jitter != null ? row.jitter * 1000 : undefined,
    loss: ms && lost != null && received != null && received + lost ? 100 * lost / (lost + received) : undefined,
    concealment: ms && samples && concealed != null ? Math.min(100, 100 * concealed / samples) : undefined,
  };
}

export interface ReceiveTrack { userId: string; ssrc?: number }
export type Metrics = ReturnType<typeof snapshot>;
export interface CallStats {
  send?: Metrics;
  transport?: string;
  uplinkJitter?: number;
  receive: Map<string, Metrics>;
}

// Only keep numerical RTP samples between updates. No candidate addresses.
export function createStatsReader() {
  let previous = new Map<string, Counter>();
  return (up: RTCStatsReport | undefined, down: RTCStatsReport | undefined, tracks: Map<string | number, ReceiveTrack>) => {
    const result: CallStats = { receive: new Map() };
    const next = new Map<string, Counter>();
    up?.forEach(row => {
      if (row.type === 'transport') {
        const pair = up.get(row.selectedCandidatePairId);
        const local = pair && up.get(pair.localCandidateId);
        if (local?.protocol) result.transport = local.protocol.toUpperCase();
      }
      if (row.type !== 'outbound-rtp' || (row.kind ?? row.mediaType) !== 'audio') return;
      result.send = snapshot(row, previous.get(row.id));
      const remote = row.remoteId && up.get(row.remoteId);
      if (remote?.type === 'remote-inbound-rtp' && Number.isFinite(remote.jitter)) {
        result.uplinkJitter = remote.jitter * 1000;
      }
      next.set(row.id, row);
    });
    down?.forEach(row => {
      if (row.type !== 'inbound-rtp' || (row.kind ?? row.mediaType) !== 'audio') return;
      const track = tracks.get(row.ssrc) ?? tracks.get(row.trackIdentifier);
      // Reused receivers may still report an old SSRC after a peer rejoins.
      if (!track || (row.ssrc != null && track.ssrc != null && row.ssrc !== track.ssrc)) return;
      const key = row.id + '/' + track.userId;
      result.receive.set(track.userId, snapshot(row, previous.get(key)));
      next.set(key, row);
    });
    previous = next;
    return result;
  };
}
