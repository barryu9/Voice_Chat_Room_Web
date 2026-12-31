import { useEffect, useState } from 'react';
import { useMediaStore } from '../stores/mediaStore';
import { createStatsReader, type CallStats, type ReceiveTrack } from '../services/callStats';

export function useCallStats() {
  const [stats, setStats] = useState<CallStats>();
  const up = useMediaStore(s => s.producerTransport);
  const down = useMediaStore(s => s.consumerTransport);
  useEffect(() => {
    const read = createStatsReader();
    let timer = 0;
    let stopped = false;
    const sample = async () => {
      try {
        const [outbound, inbound] = await Promise.all([
          up?.getStats().catch(() => undefined), down?.getStats().catch(() => undefined),
        ]);
        if (stopped) return;
        const media = useMediaStore.getState();
        const tracks = new Map<string | number, ReceiveTrack>();
        for (const [id, consumer] of media.consumers) {
          const user = media.remoteProducers.get(id)?.userId;
          if (!user || consumer.closed) continue;
          const ssrc = consumer.rtpParameters.encodings?.[0]?.ssrc;
          const track = { userId: user, ssrc };
          if (ssrc != null) tracks.set(ssrc, track);
          tracks.set(consumer.track.id, track);
        }
        setStats(read(outbound, inbound, tracks));
      } catch {
        if (!stopped) setStats(undefined);
      } finally {
        if (!stopped) timer = window.setTimeout(sample, 2000);
      }
    };
    void sample();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [up, down]);
  return stats;
}
