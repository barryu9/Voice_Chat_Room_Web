import { useRoomStore } from '../stores/roomStore';
import { preferences } from '../utils/preferences';
import type { types } from 'mediasoup-client';
import { useMediaStore } from '../stores/mediaStore';
import { createPlaybackState, playbackVolume, updatePlaybackBalance } from './playbackBalance';

interface Remote {
  audio: HTMLAudioElement;
  consumer: types.Consumer;
  deviceId: string;
  userId: string;
  balance: ReturnType<typeof createPlaybackState>;
  dispose: () => void;
}

const remotes = new Map<string, Remote>();
let timer = 0;
let unsubscribe: (() => void) | undefined;
let unsubscribeRoom: (() => void) | undefined;
let fadeTimer = 0;
let duck = 1;
let target = 1;

function updatePriority() {
  const { activeSpeakers, priorityUsers, roomUsers } = useRoomStore.getState();
  const media = useMediaStore.getState();
  const active = priorityUsers.size > 0 && [...remotes.values()].some(({ userId, deviceId }) =>
    priorityUsers.has(userId) && activeSpeakers.get(userId)?.isSpeaking &&
    !roomUsers.get(userId)?.micMuted && !media.mutedUsers.has(userId) &&
    !media.serverMutedUsers.has(userId) && (media.memberGains.get(userId) ?? media.remoteAudioGains.get(deviceId) ?? 1) > 0);
  target = active ? 0.5 : 1;
  if (fadeTimer || duck === target) return;
  fadeTimer = window.setInterval(() => {
    duck = target < duck ? Math.max(target, duck - 0.1) : Math.min(target, duck + 0.04);
    for (const remote of remotes.values()) applyVolume(remote);
    if (duck === target) {
      window.clearInterval(fadeTimer);
      fadeTimer = 0;
    }
  }, 25);
}

let monitoring: types.Transport | undefined;

function applyVolume(remote: Remote) {
  const state = useMediaStore.getState();
  const { audio, deviceId, userId, balance } = remote;
  const muted = state.isAllMuted || state.mutedUsers.has(userId);
  const volume = playbackVolume(state.masterVolume, state.memberGains.get(userId) ?? state.remoteAudioGains.get(deviceId) ?? 1,
    state.playbackBalanceEnabled ? balance.attenuationDb : 0) * (useRoomStore.getState().priorityUsers.has(userId) ? 1 : duck);
  audio.muted = muted || volume === 0;
  // Some mobile WebViews delegate volume exclusively to the OS.
  try { audio.volume = muted ? 0 : volume; } catch { /* HTML mute still works. */ }
}

// Query the shared receive transport once per interval, not once per listener.
async function samplePlayback() {
  const { consumerTransport: transport, playbackBalanceEnabled } = useMediaStore.getState();
  if (!transport || transport.closed || !playbackBalanceEnabled || monitoring === transport) return;
  monitoring = transport;
  try {
    const report: RTCStatsReport = await transport.getStats();
    if (transport !== useMediaStore.getState().consumerTransport) return;
    const tracks = new Map<string, Remote>();
    const sources = new Map<number, Remote>();
    for (const remote of remotes.values()) {
      tracks.set(remote.consumer.track.id, remote);
      const ssrc = remote.consumer.rtpParameters.encodings?.[0]?.ssrc;
      if (ssrc != null) sources.set(ssrc, remote);
    }
    report.forEach(item => {
      if (item.type !== 'inbound-rtp' || (item.kind ?? item.mediaType) !== 'audio') return;
      const remote = sources.get(item.ssrc) ?? tracks.get(item.trackIdentifier);
      if (!remote) return;
      // The receive connection can retain historical reports after a rejoin.
      const ssrc = remote.consumer.rtpParameters.encodings?.[0]?.ssrc;
      if (item.ssrc != null && ssrc != null && item.ssrc !== ssrc) return;
      updatePlaybackBalance(remote.balance, item);
      applyVolume(remote);
    });
  } catch {
    // Some browsers do not expose receive statistics. Keep native playback.
  } finally {
    if (monitoring === transport) monitoring = undefined;
  }
}

function syncMonitoring() {
  if (timer) window.clearInterval(timer);
  timer = 0;
  if (remotes.size && useMediaStore.getState().playbackBalanceEnabled) {
    timer = window.setInterval(samplePlayback, 400);
  }
}

export async function setupRemoteAudio(consumer: types.Consumer, producerId: string, peer: { deviceId: string; userId: string }) {
  cleanupRemoteAudio(producerId);
  const audio = document.createElement('audio');
  audio.setAttribute('playsinline', 'true');
  audio.hidden = true;
  const removeRetry = () => {
    document.removeEventListener('click', retry);
    document.removeEventListener('touchend', retry);
  };
  const retry = () => {
    removeRetry();
    if (audio.srcObject) void audio.play().catch(() => {});
  };
  const remote = { audio, consumer, deviceId: peer.deviceId, userId: peer.userId, balance: createPlaybackState(), dispose: removeRetry };
  remotes.set(producerId, remote);
  if (!unsubscribe) {
    unsubscribeRoom = useRoomStore.subscribe((state, prev) => {
      if (state.priorityUsers !== prev.priorityUsers) {
        for (const item of remotes.values()) applyVolume(item);
      }
      if (state.priorityUsers !== prev.priorityUsers || state.activeSpeakers !== prev.activeSpeakers ||
          state.roomUsers !== prev.roomUsers) updatePriority();
    });
    unsubscribe = useMediaStore.subscribe((state, prev) => {
      if (state.playbackBalanceEnabled !== prev.playbackBalanceEnabled) {
        for (const item of remotes.values()) item.balance = createPlaybackState();
        syncMonitoring();
      } else if (state.masterVolume === prev.masterVolume && state.remoteAudioGains === prev.remoteAudioGains &&
        state.memberGains === prev.memberGains &&
        state.isAllMuted === prev.isAllMuted && state.mutedUsers === prev.mutedUsers &&
        state.serverMutedUsers === prev.serverMutedUsers) return;
      updatePriority();
      for (const item of remotes.values()) applyVolume(item);
    });
    syncMonitoring();
  }
  updatePriority();
  // Apply all user choices before the first frame can be heard.
  applyVolume(remote);
  audio.srcObject = new MediaStream([consumer.track]);
  document.body.appendChild(audio);
  const selected = preferences.getItem('vc_selected_output');
  if (selected && audio.setSinkId) {
    await audio.setSinkId(selected).catch(error => console.warn('[Audio] Output unavailable', error));
  }
  if (remotes.get(producerId) !== remote) return;
  void audio.play().catch(() => {
    if (!audio.srcObject) return;
    document.addEventListener('click', retry, { once: true });
    document.addEventListener('touchend', retry, { once: true });
  });
}

export async function setAllSinkIds(deviceId: string) {
  await Promise.all(Array.from(remotes.values(), ({ audio }) => audio.setSinkId?.(deviceId)));
}

export function cleanupRemoteAudio(producerId: string) {
  const remote = remotes.get(producerId);
  if (!remote) return;
  remotes.delete(producerId);
  remote.dispose();
  remote.audio.pause();
  remote.audio.srcObject = null;
  remote.audio.remove();
  if (!remotes.size) {
    unsubscribeRoom?.();
    unsubscribeRoom = undefined;
    window.clearInterval(fadeTimer);
    fadeTimer = 0;
    duck = target = 1;
    unsubscribe?.();
    unsubscribe = undefined;
    syncMonitoring();
  } else updatePriority();
}

export function cleanupAllRemoteAudio() {
  for (const id of remotes.keys()) cleanupRemoteAudio(id);
}
