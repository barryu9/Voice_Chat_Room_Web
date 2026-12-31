import type { types } from 'mediasoup-client';
import { useMediaStore } from '../stores/mediaStore';
import { useRoomStore } from '../stores/roomStore';
import { useUserStore } from '../stores/userStore';
import { lossPercent, voiceQuality, type LossSample } from './voiceQuality';

let timer: number | undefined;
let session = 0;

export function stopAudioQualityMonitor() {
  ++session;
  window.clearTimeout(timer);
  timer = undefined;
}

export function startAudioQualityMonitor(producer: types.Producer, initialKbps: number) {
  stopAudioQualityMonitor();
  const current = session;
  const active = () => current === session && !producer.closed;
  let appliedBitrate = initialKbps * 1000;
  let previous: LossSample | undefined;

  const update = async () => {
    try {
      const stats = await producer.getStats();
      if (!active()) return;
      let outbound: RTCOutboundRtpStreamStats | undefined;
      let remote: (Omit<LossSample, 'packetsSent'> & { roundTripTime?: number }) | undefined;
      for (const item of stats.values()) {
        if (item.kind !== 'audio' && item.mediaType !== 'audio') continue;
        if (item.type === 'outbound-rtp') outbound = item;
        if (item.type === 'remote-inbound-rtp') remote = item;
      }
      if (!outbound) return;
      const sample = { packetsSent: outbound.packetsSent ?? 0, packetsLost: remote?.packetsLost,
        packetsReceived: remote?.packetsReceived, fractionLost: remote?.fractionLost };
      const loss = lossPercent(sample, previous);
      previous = sample;
      const rtt = Math.max(0, remote?.roundTripTime ?? 0) * 1000;
      const room = useUserStore.getState().currentRoom;
      const kbps = useRoomStore.getState().channels.find(ch => ch.roomId === room)?.audioBitrate ?? initialKbps;
      const { quality, target } = voiceQuality(kbps, loss, rtt);
      const sender = producer.rtpSender;
      if (sender && target !== appliedBitrate) {
        try {
          const params = sender.getParameters();
          if (params.encodings?.length) {
            params.encodings[0].maxBitrate = target;
            await sender.setParameters(params);
            appliedBitrate = target;
          }
        } catch { /* Keep the previous limit on browsers that reject changes. */ }
      }
      if (active()) useMediaStore.getState().setAudioQuality({
        loss, rtt, bitrate: appliedBitrate, quality: remote ? quality : '检测中',
      });
    } catch { /* No stats during teardown or on unsupported receivers. */ }
    finally {
      if (active()) timer = window.setTimeout(update, 3000);
    }
  };
  void update();
}
