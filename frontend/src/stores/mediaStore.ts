import { preferences } from '../utils/preferences';
import type { NoiseStrength } from '../services/rnnoiseService';
import type { types } from 'mediasoup-client';
import { create } from 'zustand';
import { boundedNumber, loadMasterVolume, loadRemoteVolumes, loadThreshold } from '../utils/audioPreferences';

interface RemoteProducer {
  producerId: string;
  userId: string;
  deviceId: string;
  kind: string;
}

interface MediaState {
  producerTransport: types.Transport | null;
  consumerTransport: types.Transport | null;
  producer: types.Producer | null;
  consumers: Map<string, types.Consumer>;
  remoteProducers: Map<string, RemoteProducer>;
  consumedProducerIds: Set<string>;
  consumingProducerIds: Set<string>;
  remoteAudioGains: Map<string, number>;
  memberGains: Map<string, number>;
  pushToTalk: boolean;
  isMicMuted: boolean;
  micOpening: boolean;
  isVoiceConnected: boolean;
  noiseGateThreshold: number;
  myAudioLevel: number;
  mutedUsers: Set<string>;
  isAllMuted: boolean;
  headsetCompatibility: boolean;
  setHeadsetCompatibility: (enabled: boolean) => void;
  noiseSuppressionEnabled: boolean;
  noiseStrength: NoiseStrength;
  noiseStatus: 'idle' | 'running' | 'device' | 'unavailable';
  echoCancellationEnabled: boolean;
  autoGainControlEnabled: boolean;
  vocalEnhancerEnabled: boolean;
  masterVolume: number;
  playbackBalanceEnabled: boolean;
  setPlaybackBalanceEnabled: (v: boolean) => void;
  serverMutedUsers: Map<string, number>;
  amIServerMuted: boolean;
  amIServerMutedByAdmin: boolean;
  voiceReconnectPending: boolean;
  voiceReconnectTargetRoom: string | null;
  voiceReconnectRoomReady: boolean;
  audioQuality: { loss: number; rtt: number; bitrate: number; quality: string };

  setProducerTransport: (t: types.Transport) => void;
  setConsumerTransport: (t: types.Transport) => void;
  setProducer: (p: types.Producer) => void;
  addConsumer: (id: string, c: types.Consumer) => void;
  removeConsumer: (id: string) => void;
  addRemoteProducer: (p: RemoteProducer) => void;
  removeRemoteProducer: (producerId: string) => void;
  clearRemoteProducers: () => void;
  markConsumed: (producerId: string) => void;
  markConsuming: (producerId: string) => void;
  unmarkConsuming: (producerId: string) => void;
  isConsuming: (producerId: string) => boolean;
  isConsumed: (producerId: string) => boolean;
  setRemoteAudioGain: (deviceId: string, userId: string, gain: number) => void;
  setVoiceConnected: (v: boolean) => void;
  setNoiseGateThreshold: (v: number) => void;
  setMyAudioLevel: (v: number) => void;
  toggleMuteUser: (userId: string) => void;
  toggleMuteAll: () => void;
  setNoiseSuppressionEnabled: (v: boolean) => void;
  setNoiseStrength: (v: NoiseStrength) => void;
  setNoiseStatus: (v: 'idle' | 'running' | 'device' | 'unavailable') => void;
  setEchoCancellationEnabled: (v: boolean) => void;
  setAutoGainControlEnabled: (v: boolean) => void;
  setVocalEnhancerEnabled: (v: boolean) => void;
  setMasterVolume: (v: number) => void;
  setServerMutedUser: (userId: string, expiresAt: number) => void;
  removeServerMutedUser: (userId: string) => void;
  setAmIServerMuted: (v: boolean, byAdmin?: boolean) => void;
  requestVoiceReconnect: (roomId: string) => void;
  setVoiceReconnectRoomReady: (ready: boolean) => void;
  clearVoiceReconnect: () => void;
  setAudioQuality: (value: { loss: number; rtt: number; bitrate: number; quality: string }) => void;
  resetVoice: () => void;
  reset: () => void;
}

export const useMediaStore = create<MediaState>((set, get) => ({
  producerTransport: null,
  consumerTransport: null,
  producer: null,
  consumers: new Map(),
  remoteProducers: new Map(),
  consumedProducerIds: new Set(),
  consumingProducerIds: new Set(),
  remoteAudioGains: loadRemoteVolumes(),
  memberGains: new Map(),
  pushToTalk: preferences.getItem('vc_ptt') === 'true',
  micOpening: false,
  isMicMuted: preferences.getItem('vc_ptt') === 'true' || preferences.getItem('vc_muted') === 'true',
  isVoiceConnected: false,
  noiseGateThreshold: loadThreshold(),
  myAudioLevel: -100,
  mutedUsers: new Set(),
  isAllMuted: false,
  noiseStatus: 'idle',
  headsetCompatibility: preferences.getItem('vc_headset_compatibility') === 'true',
  setHeadsetCompatibility: enabled => {
    preferences.setItem('vc_headset_compatibility', String(enabled));
    set({ headsetCompatibility: enabled });
  },
  noiseStrength: preferences.getItem('vc_noise_strength') === 'gentle' ? 'gentle' : 'strong',
  noiseSuppressionEnabled: (() => {
    const saved = preferences.getItem('vc_denoise_enabled');
    return saved !== null ? saved === 'true' : true;
  })(),
  echoCancellationEnabled: (() => {
    const saved = preferences.getItem('vc_echo_cancellation_enabled');
    return saved !== null ? saved === 'true' : true;
  })(),
  autoGainControlEnabled: (() => {
    const saved = preferences.getItem('vc_auto_gain_control_enabled');
    return saved !== null ? saved === 'true' : true;
  })(),
  vocalEnhancerEnabled: (() => {
    const saved = preferences.getItem('vc_vocal_enhancer_enabled');
    return saved !== null ? saved === 'true' : false;
  })(),
  masterVolume: loadMasterVolume(),
  playbackBalanceEnabled: preferences.getItem('vc_playback_balance') !== 'false',
  setPlaybackBalanceEnabled: (v) => {
    preferences.setItem('vc_playback_balance', String(v));
    set({ playbackBalanceEnabled: v });
  },
  serverMutedUsers: new Map(),
  amIServerMuted: false,
  amIServerMutedByAdmin: true,
  voiceReconnectPending: false,
  voiceReconnectTargetRoom: null,
  voiceReconnectRoomReady: false,
  audioQuality: { loss: 0, rtt: 0, bitrate: 64000, quality: '检测中' },

  setProducerTransport: (t) => set({ producerTransport: t }),
  setConsumerTransport: (t) => set({ consumerTransport: t }),
  setProducer: (p) => set({ producer: p }),
  addConsumer: (id, c) =>
    set((s) => {
      const m = new Map(s.consumers);
      m.set(id, c);
      return { consumers: m };
    }),
  removeConsumer: (id) =>
    set((s) => {
      const m = new Map(s.consumers);
      const consumed = new Set(s.consumedProducerIds);
      const pending = new Set(s.consumingProducerIds);
      m.delete(id);
      consumed.delete(id);
      pending.delete(id);
      return { consumers: m, consumedProducerIds: consumed, consumingProducerIds: pending };
    }),

  addRemoteProducer: (p) =>
    set((s) => {
      const m = new Map(s.remoteProducers);
      m.set(p.producerId, p);
      return { remoteProducers: m };
    }),
  removeRemoteProducer: (producerId) =>
    set((s) => {
      const m = new Map(s.remoteProducers);
      m.delete(producerId);
      return { remoteProducers: m };
    }),
  clearRemoteProducers: () => set({ remoteProducers: new Map() }),
  markConsumed: (producerId) =>
    set((s) => {
      const ids = new Set(s.consumedProducerIds);
      const pending = new Set(s.consumingProducerIds);
      ids.add(producerId);
      pending.delete(producerId);
      return { consumedProducerIds: ids, consumingProducerIds: pending };
    }),
  markConsuming: (producerId) =>
    set((s) => {
      const ids = new Set(s.consumingProducerIds);
      ids.add(producerId);
      return { consumingProducerIds: ids };
    }),
  unmarkConsuming: (producerId) =>
    set((s) => {
      const ids = new Set(s.consumingProducerIds);
      ids.delete(producerId);
      return { consumingProducerIds: ids };
    }),
  isConsuming: (producerId) => get().consumingProducerIds.has(producerId),
  isConsumed: (producerId) => get().consumedProducerIds.has(producerId),

  setRemoteAudioGain: (deviceId, userId, gain) =>
    set((s) => {
      const value = boundedNumber(gain, 1, 0, 1);
      // Multi-login can give two people the same public device ID. A local
      // adjustment then belongs to this member only, including after reconnect.
      const shared = [...s.remoteProducers.values()].some(peer => peer.deviceId === deviceId && peer.userId !== userId);
      if (shared || s.memberGains.has(userId)) {
        return { memberGains: new Map(s.memberGains).set(userId, value) };
      }
      const m = new Map(s.remoteAudioGains);
      m.set(deviceId, value);
      preferences.setItem('vc_remote_volumes', JSON.stringify(Object.fromEntries(m)));
      return { remoteAudioGains: m };
    }),
  setVoiceConnected: (v) => set({ isVoiceConnected: v }),
  setNoiseGateThreshold: (v) => set({ noiseGateThreshold: v }),
  setMyAudioLevel: (v) => set({ myAudioLevel: v }),

  setNoiseSuppressionEnabled: (v) => set({ noiseSuppressionEnabled: v }),
  setNoiseStatus: (noiseStatus) => set({ noiseStatus }),
  setNoiseStrength: (noiseStrength) => {
    preferences.setItem('vc_noise_strength', noiseStrength);
    set({ noiseStrength });
  },
  setEchoCancellationEnabled: (v) => {
    preferences.setItem('vc_echo_cancellation_enabled', String(v));
    set({ echoCancellationEnabled: v });
  },
  setAutoGainControlEnabled: (v) => {
    preferences.setItem('vc_auto_gain_control_enabled', String(v));
    set({ autoGainControlEnabled: v });
  },
  setVocalEnhancerEnabled: (v) => {
    preferences.setItem('vc_vocal_enhancer_enabled', String(v));
    set({ vocalEnhancerEnabled: v });
  },

  setMasterVolume: (v) => {
    v = boundedNumber(v, 1, 0, 1);
    preferences.setItem('vc_master_volume', String(v));
    set({ masterVolume: v });
  },

  setServerMutedUser: (userId, expiresAt) =>
    set((s) => {
      const m = new Map(s.serverMutedUsers);
      m.set(userId, expiresAt);
      return { serverMutedUsers: m };
    }),

  removeServerMutedUser: (userId) =>
    set((s) => {
      const m = new Map(s.serverMutedUsers);
      m.delete(userId);
      return { serverMutedUsers: m };
    }),


  setAmIServerMuted: (v, byAdmin) => set({ amIServerMuted: v, amIServerMutedByAdmin: byAdmin ?? true }),

  requestVoiceReconnect: (roomId) => set({ voiceReconnectPending: true, voiceReconnectTargetRoom: roomId, voiceReconnectRoomReady: false }),
  setVoiceReconnectRoomReady: (ready) => set({ voiceReconnectRoomReady: ready }),
  clearVoiceReconnect: () => set({ voiceReconnectPending: false, voiceReconnectTargetRoom: null, voiceReconnectRoomReady: false }),
  setAudioQuality: (audioQuality) => set({ audioQuality }),

  toggleMuteUser: (userId) =>
    set((s) => {
      const m = new Set(s.mutedUsers);
      if (m.has(userId)) m.delete(userId);
      else m.add(userId);
      return { mutedUsers: m };
    }),

  toggleMuteAll: () =>
    set((s) => ({ isAllMuted: !s.isAllMuted })),

  resetVoice: () =>
    set({
      producerTransport: null,
      consumerTransport: null,
      producer: null,
      consumers: new Map(),
      consumedProducerIds: new Set(),
      consumingProducerIds: new Set(),
      micOpening: false,
      isMicMuted: get().pushToTalk || preferences.getItem('vc_muted') === 'true',
      isVoiceConnected: false,
      myAudioLevel: -100,
      audioQuality: { loss: 0, rtt: 0, bitrate: 64000, quality: '检测中' },
    }),

  reset: () =>
    set({
      producerTransport: null,
      consumerTransport: null,
      producer: null,
      consumers: new Map(),
      remoteProducers: new Map(),
      consumedProducerIds: new Set(),
      consumingProducerIds: new Set(),
      remoteAudioGains: loadRemoteVolumes(),
      memberGains: new Map(),
      micOpening: false,
      isMicMuted: get().pushToTalk || preferences.getItem('vc_muted') === 'true',
      isVoiceConnected: false,
      myAudioLevel: -100,
      noiseGateThreshold: loadThreshold(),
      mutedUsers: new Set(),
      isAllMuted: false,
      serverMutedUsers: new Map(),
      amIServerMuted: false,
      amIServerMutedByAdmin: true,
      voiceReconnectPending: false,
      voiceReconnectTargetRoom: null,
      voiceReconnectRoomReady: false,
      echoCancellationEnabled: (() => {
        const saved = preferences.getItem('vc_echo_cancellation_enabled');
        return saved !== null ? saved === 'true' : true;
      })(),
      autoGainControlEnabled: (() => {
        const saved = preferences.getItem('vc_auto_gain_control_enabled');
        return saved !== null ? saved === 'true' : true;
      })(),
      vocalEnhancerEnabled: (() => {
        const saved = preferences.getItem('vc_vocal_enhancer_enabled');
        return saved !== null ? saved === 'true' : false;
      })(),
    }),
}));
