import { showToast } from '../components/common/Toast';
import { gameKinds } from '../utils/gameCatalog';
import { preferences } from '../utils/preferences';
import { io, Socket } from 'socket.io-client';
import { useRoomStore } from '../stores/roomStore';
import { useUserStore } from '../stores/userStore';
import { useAdminStore } from '../stores/adminStore';
import { useMediaStore } from '../stores/mediaStore';
import { useGameStore } from '../stores/gameStore';
import type { GameView, TableSummary } from '../types/game';
import type { Motion } from '../types/mystery';
import { forgetSeatKeys, joinPayload, saveSeatKey } from './gameService';
import { playSound } from './soundService';
import { EVENTS } from '../utils/constants';
import { clearChannelUrlParam } from '../utils/helpers';
import { cleanupRemoteAudio } from './remoteAudioService';
import { requestMicrophone, silenceLocalMic } from './microphoneService';
import { handleLocalVoiceSessionLost, releaseVoice } from './voiceSessionService';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined;
const SPEAKING_HOLD_MS = 450;
const SOCKET_DISCONNECT_GRACE_MS = 5000;
const SOCKET_RECONNECT_DELAY_MS = 500;
const SOCKET_RECONNECT_ATTEMPTS = 120;

let socket: Socket | null = null;
// Session proof is never placed in localStorage, room lists or broadcasts.
let recoveryToken: string | undefined;
let restoringRoom = false;
let incomingTable: GameView | undefined;

function applyTable(view: GameView) {
  const game = useGameStore.getState();
  const previous = game.view;
  const media = useMediaStore.getState();
  const keepOpen = previous?.id === view.id && previous.epoch === view.epoch &&
    previous.audio.mode === 'scene' && view.audio.mode === 'scene' && previous.audio.grant !== view.audio.grant &&
    !media.isMicMuted && !media.pushToTalk && !media.amIServerMuted && !game.automatic &&
    !game.heldGrant && !document.hidden;
  // A public performance can keep the same grant across several lines.
  const sameGrant = !!view.audio.grant && previous?.audio.grant === view.audio.grant;
  if (!previous || previous.id !== view.id || (!sameGrant && (previous.epoch !== view.epoch ||
      previous.audio.grant !== view.audio.grant))) {
    // Cancel the old microphone ACK before React can render an open mic
    // in the new audience. The server has already paused the old routes.
    silenceLocalMic(true);
    useRoomStore.setState({ activeSpeakers: new Map() });
  }
  game.accept(view);
  if (keepOpen) void requestMicrophone(false, true);
  if (previous?.id !== view.id || useMediaStore.getState().isAllMuted ||
      useUserStore.getState().connectionState !== 'connected') return;
  const invitation = view.me.request;
  const gathering = view.phase === 'explore' && view.me.drama?.gathering && !previous.me.drama?.gathering;
  if (gathering || (view.speaker === view.me.no && view.epoch !== previous.epoch) ||
      (invitation?.to === view.me.no && invitation.expires !== previous.me.request?.expires)) {
    playSound('tableAlert');
  } else if (view.phase !== previous.phase && !['lobby', 'countdown'].includes(view.phase)) {
    playSound('tablePhase');
  }
}

function clearSession() {
  incomingTable = undefined;
  useGameStore.getState().clear();
  recoveryToken = undefined;
  restoringRoom = false;
  useAdminStore.getState().setAdmin(false);
  useAdminStore.getState().setKickedList([]);
}

function exitRoom() {
  restoringRoom = false;
  incomingTable = undefined;
  useGameStore.getState().clear();
  releaseVoice(false);
  useUserStore.getState().setCurrentRoom(null);
  useMediaStore.getState().reset();
  clearChannelUrlParam();
}
const speakerExpiryTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
const recentlyReconnectedUsers: Map<string, ReturnType<typeof setTimeout>> = new Map();
let socketDisconnectTimer: ReturnType<typeof setTimeout> | null = null;
let socketHasConnectedOnce = false;
let socketReconnectWarningShown = false;

function clearSocketDisconnectTimer() {
  if (socketDisconnectTimer) {
    clearTimeout(socketDisconnectTimer);
    socketDisconnectTimer = null;
  }
}

function clearSpeakingAfter(userId: string, delayMs: number) {
  const existing = speakerExpiryTimers.get(userId);
  if (existing) clearTimeout(existing);
  speakerExpiryTimers.set(userId, setTimeout(() => {
    useRoomStore.getState().setActiveSpeakers([{ userId, level: -100, isSpeaking: false }]);
    speakerExpiryTimers.delete(userId);
  }, delayMs));
}

function markRecentlyReconnected(userId: string) {
  const existing = recentlyReconnectedUsers.get(userId);
  if (existing) clearTimeout(existing);
  recentlyReconnectedUsers.set(userId, setTimeout(() => {
    recentlyReconnectedUsers.delete(userId);
  }, 5000));
}

export function getSocket(): Socket | null {
  return socket;
}

export function connectSocket(): Socket {
  if (socket) {
    if (!socket.active) socket.connect();
    return socket;
  }

  // Older releases persisted the administrator password in plain text.
  preferences.removeItem('vc_admin_pass');
  socket = io(SOCKET_URL, {
    transports: ['polling', 'websocket'],
    auth: { gameKinds },
    reconnection: true,
    reconnectionAttempts: SOCKET_RECONNECT_ATTEMPTS,
    reconnectionDelay: SOCKET_RECONNECT_DELAY_MS,
    reconnectionDelayMax: SOCKET_RECONNECT_DELAY_MS,
    randomizationFactor: 0,
  });

  registerConnectionListeners();
  registerListeners();
  return socket;
}

function resetSocketLifecycleState() {
  clearSession();
  for (const timer of speakerExpiryTimers.values()) clearTimeout(timer);
  speakerExpiryTimers.clear();
  clearSocketDisconnectTimer();
  for (const timer of recentlyReconnectedUsers.values()) {
    clearTimeout(timer);
  }
  recentlyReconnectedUsers.clear();
  socketHasConnectedOnce = false;
  socketReconnectWarningShown = false;
}

export function endCurrentSession(options: { disconnect?: boolean } = {}) {
  forgetSeatKeys();
  clearSession();
  if (!socket) return;
  if (socket.connected) socket.emit(EVENTS.CLIENT.USER_LOGOUT);

  if (options.disconnect) {
    socket.disconnect();
    socket = null;
    resetSocketLifecycleState();
  }
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  resetSocketLifecycleState();
}

function dropExpiredRoomRequests(connection: Socket) {
  // On wake, a heartbeat can expire during emit(), before "disconnect".
  // Socket.IO would replay these packets before the next "connect"/login.
  // Remove them here so Socket.IO also rejects their outstanding ACKs.
  connection.sendBuffer = connection.sendBuffer.filter(({ data }) => {
    const event: unknown = Array.isArray(data) ? data[0] : undefined;
    return typeof event !== 'string' ||
      (event !== EVENTS.CLIENT.USER_MUTE_SELF && !/^(?:rtp|transport|producer|consumer|game):/.test(event));
  });
}

function registerConnectionListeners() {
  if (!socket) return;
  const connection = socket;

  const emitCurrentLogin = (recoverSession = false) => {
    const { isLoggedIn, nickname, loginDeviceId: deviceId } = useUserStore.getState();
    if (isLoggedIn && nickname && deviceId) {
      socket?.emit(EVENTS.CLIENT.USER_LOGIN, { nickname, deviceId, recoverSession, recoveryToken });
    }
  };

  socket.on('connect', () => {
    const isReconnect = socketHasConnectedOnce;
    socketHasConnectedOnce = true;
    clearSocketDisconnectTimer();
    if (isReconnect && useUserStore.getState().currentRoom) {
      // The server replaces the old peer connections even on a fast reconnect.
      handleLocalVoiceSessionLost('socket');
      useUserStore.getState().setConnectionState('reconnecting');
    } else {
      useUserStore.getState().setConnectionState('connected');
    }
    if (isReconnect) emitCurrentLogin(true);
  });

  socket.on('disconnect', (reason) => {
    dropExpiredRoomRequests(connection);
    clearSocketDisconnectTimer();
    incomingTable = undefined;
    const media = useMediaStore.getState();
    const game = useGameStore.getState();
    if (game.view) {
      game.setAutomatic(false);
      silenceLocalMic(true);
      useGameStore.setState({ view: { ...game.view, audio: { mode: 'locked' } } });
    } else if (media.micOpening || (media.pushToTalk && !media.isMicMuted)) silenceLocalMic();
    if (reason === 'io client disconnect') return;
    if (reason === 'io server disconnect') {
      exitRoom();
      clearSession();
      useUserStore.getState().logout();
      useUserStore.getState().setConnectionState('failed');
      return;
    }
    useUserStore.getState().setConnectionState('disconnected');
    if (!socketReconnectWarningShown && useUserStore.getState().isLoggedIn) {
      socketReconnectWarningShown = true;
      if (useUserStore.getState().currentRoom) {
        useRoomStore.getState().setNotification('连接已断开，正在尝试重连服务器...');
      }
      playSound('connectionLost');
    }
    socketDisconnectTimer = setTimeout(() => {
      socketDisconnectTimer = null;
      handleLocalVoiceSessionLost('socket');
    }, SOCKET_DISCONNECT_GRACE_MS);
  });

  socket.io.on('reconnect_attempt', (attempt) => {
    useUserStore.getState().setConnectionState('reconnecting', attempt);
    if (useUserStore.getState().currentRoom) {
      useRoomStore.getState().setNotification(`连接已断开，正在尝试重连服务器... (${attempt}/120)`);
    }
  });

  socket.io.on('reconnect_error', () => {
    useUserStore.getState().setConnectionState('reconnecting');
  });

  socket.io.on('reconnect_failed', () => {
    useUserStore.getState().setConnectionState('failed');
    socketReconnectWarningShown = false;
  });
}

function registerListeners() {
  if (!socket) return;

  socket.on(EVENTS.SERVER.LOGIN_SUCCESS, (data) => {
    recoveryToken = data.recoveryToken;
    socket?.emit('user:channel-config');
    useAdminStore.getState().setAdmin(!!data.isAdmin, data.adminProfile);
    useUserStore.getState().setLogin(data.userId, data.nickname, data.deviceId);
    useRoomStore.getState().setChannels(data.rooms || []);
    // Only the local session can request a microphone restart. A previous
    // server producer may outlive "cancel" while this socket was offline.
    const media = useMediaStore.getState();
    const roomToRestore = data.recoveredRoom || media.voiceReconnectTargetRoom || useUserStore.getState().currentRoom;
    if (media.voiceReconnectPending && roomToRestore && roomToRestore !== media.voiceReconnectTargetRoom) {
      media.requestVoiceReconnect(roomToRestore);
    }
    if (roomToRestore) {
      // A live transport alone cannot serve channel-scoped media requests.
      // Keep join controls gated through login and the new room snapshot.
      useUserStore.getState().setConnectionState('reconnecting');
      restoringRoom = true;
      socket?.emit(EVENTS.CLIENT.ROOM_JOIN, joinPayload(roomToRestore));
    }
    if (socketReconnectWarningShown && roomToRestore) {
      useRoomStore.getState().setNotification(media.voiceReconnectPending ? '网络已恢复，正在恢复语音...' : '网络连接已恢复');
      if (!media.voiceReconnectPending) playSound('connected');
    }
    socketReconnectWarningShown = false;
  });

  socket.on(EVENTS.SERVER.LOGIN_ERROR, (data) => {
    useUserStore.getState().setConnectionState('connected');
    if (useUserStore.getState().isLoggedIn) {
      exitRoom();
      clearSession();
      useUserStore.getState().logout();
    }
    // NicknameModal reads this for auto-login failure fallback
    useRoomStore.getState().setNotification(`登录失败: ${data.message}`);
  });

  socket.on(EVENTS.SERVER.ROOM_LIST, (data) => {
    useRoomStore.getState().setChannels(data.rooms || []);
  });

  socket.on('game:seat', ({ roomId, key, watch }: { roomId: string; key: string; watch?: boolean }) =>
    saveSeatKey(roomId, key, watch));
  socket.on('game:positions', (motion: Motion) => useGameStore.getState().move(motion));
  socket.on('game:state', (view: GameView) => {
    if (useUserStore.getState().currentRoom === view.roomId) applyTable(view);
    else incomingTable = view;
  });

  socket.on(EVENTS.SERVER.ROOM_USERS, (data) => {
    const previous = useUserStore.getState().currentRoom;
    if (previous && previous !== data.roomId && !restoringRoom) {
      releaseVoice(false);
      useMediaStore.getState().clearVoiceReconnect();
    }
    if (restoringRoom) useUserStore.getState().setConnectionState('connected');
    restoringRoom = false;
    for (const timer of speakerExpiryTimers.values()) clearTimeout(timer);
    speakerExpiryTimers.clear();
    if (!useMediaStore.getState().isVoiceConnected) useMediaStore.getState().clearRemoteProducers();
    useUserStore.getState().setCurrentRoom(data.roomId);
    if (incomingTable && incomingTable.roomId === data.roomId) applyTable(incomingTable);
    incomingTable = undefined;
    const game = useGameStore.getState();
    if (game.view?.roomId !== data.roomId) game.clear();
    else {
      const url = new URL(window.location.href);
      url.searchParams.set('channel', data.roomId);
      window.history.replaceState(window.history.state, '', url);
    }
    useRoomStore.getState().setRoomUsers(data.users || []);
    useRoomStore.getState().clearActivityLogs();
    useRoomStore.getState().addActivityLog('已进入频道，开始记录本频道动态');
    const { voiceReconnectPending, voiceReconnectTargetRoom } = useMediaStore.getState();
    if (voiceReconnectPending && voiceReconnectTargetRoom === data.roomId) {
      useMediaStore.getState().setVoiceReconnectRoomReady(true);
    }
    useRoomStore.getState().clearVcStates();
    if (data.vcStates) {
      for (const [userId, state] of Object.entries<{ enabled: boolean; presetLabel: string }>(data.vcStates)) {
        useRoomStore.getState().setVcState(userId, state);
      }
    }
  });

  socket.on(EVENTS.SERVER.USER_JOINED, (data) => {
    useRoomStore.getState().addUser(data);
    if (data.recovered) return;
    useRoomStore.getState().addActivityLog(`${data.nickname} 加入了语音`);
    if (data.userId !== useUserStore.getState().userId && !recentlyReconnectedUsers.has(data.userId)) {
      playSound('otherJoined');
    }
  });

  socket.on(EVENTS.SERVER.USER_LEFT, (data) => {
    clearTimeout(speakerExpiryTimers.get(data.userId));
    speakerExpiryTimers.delete(data.userId);
    useRoomStore.getState().removeUser(data.userId);
    useRoomStore.getState().removeVcState(data.userId);
    if (data.reason === 'reconnect') return;
    useRoomStore.getState().addActivityLog(`${data.nickname} 离开了语音`);
    if (data.userId !== useUserStore.getState().userId && data.reason !== 'disconnect') {
      playSound('otherLeft');
    }
  });

  socket.on(EVENTS.SERVER.USER_RECONNECTING, (data) => {
    const currentUserId = useUserStore.getState().userId;
    const existing = useRoomStore.getState().roomUsers.get(data.userId);
    useRoomStore.getState().setUserReconnecting(data, true);
    if (data.userId !== currentUserId && !existing?.reconnecting) {
      playSound('otherDisconnected');
    }
  });

  socket.on(EVENTS.SERVER.USER_RECONNECTED, (data) => {
    const currentUserId = useUserStore.getState().userId;
    const existing = useRoomStore.getState().roomUsers.get(data.userId);
    useRoomStore.getState().setUserReconnecting(data, false);
    if (data.userId !== currentUserId && existing?.reconnecting) {
      markRecentlyReconnected(data.userId);
      playSound('otherJoined');
    }
  });

  socket.on(EVENTS.SERVER.VC_STATUS, (data: { userId: string; enabled: boolean; presetLabel: string }) => {
    if (data.enabled) {
      useRoomStore.getState().setVcState(data.userId, { enabled: true, presetLabel: data.presetLabel });
    } else {
      useRoomStore.getState().removeVcState(data.userId);
    }
  });

  socket.on('user:nickname-changed', (data: { userId: string; nickname: string }) => {
    useRoomStore.getState().updateUserNickname(data.userId, data.nickname);
  });

  socket.on(EVENTS.SERVER.ACTIVE_SPEAKER, (data) => {
    if (data.roomId !== useUserStore.getState().currentRoom) return;
    const updates = data.speakers ?? [data];
    useRoomStore.getState().setActiveSpeakers(updates);
    for (const { userId, isSpeaking } of updates) {
      if (isSpeaking) clearSpeakingAfter(userId, SPEAKING_HOLD_MS);
      else {
        clearTimeout(speakerExpiryTimers.get(userId));
        speakerExpiryTimers.delete(userId);
      }
    }
  });

  socket.on(EVENTS.SERVER.ANNOUNCEMENTS_UPDATED, (data: { announcements: Array<{ id: string; message: string; createdAt: string }> }) => {
    useRoomStore.getState().setAnnouncements(data.announcements || []);
  });

  socket.on(EVENTS.SERVER.KICKED, (data) => {
    exitRoom();
    const actor = data.byAdmin ? '管理员' : '频道创建者';
    useRoomStore.getState().setNotification(`${actor}已将你踢出频道`);
    playSound('disconnected');
  });

  socket.on('room:closed', (data) => {
    exitRoom();
    useRoomStore.getState().setNotification(data.message || '频道已关闭');
    playSound('disconnected');
  });

  socket.on(EVENTS.SERVER.BANNED, (data) => {
    exitRoom();
    useRoomStore.getState().setNotification(data.reason || '你已被封禁');
    playSound('disconnected');
  });

  socket.on(EVENTS.SERVER.FORCE_LOGOUT, () => {
    exitRoom();
    clearSession();
    useUserStore.getState().logout();
  });

  socket.on('dev:multi-login', (data) => {
    useRoomStore.getState().setNotification(data.message);
  });

  socket.on(EVENTS.SERVER.ROOM_INFO_UPDATED, (data) => {
    const rooms = useRoomStore.getState();
    const current = useUserStore.getState().currentRoom;
    if (data.deleted) {
      rooms.removeChannel(data.roomId);
      if (current === data.roomId) exitRoom();
      return;
    }
    const { newRoomId, ...fields } = data;
    const previous = rooms.channels.find(ch => ch.roomId === fields.roomId);
    const roomId = newRoomId || fields.roomId;
    const channel = { ...previous, ...fields, roomId };
    if (previous) rooms.updateChannel(fields.roomId, channel);
    else rooms.addChannel(channel);
    if (current === fields.roomId && current !== roomId) {
      useUserStore.getState().setCurrentRoom(roomId);
      const url = new URL(location.href);
      if (url.searchParams.has('channel')) {
        url.searchParams.set('channel', roomId);
        history.replaceState(history.state, '', url);
      }
      const media = useMediaStore.getState();
      if (media.voiceReconnectTargetRoom === current) {
        media.requestVoiceReconnect(roomId);
        media.setVoiceReconnectRoomReady(true);
      }
    }
  });

  socket.on(EVENTS.SERVER.ROOM_ONLINE_UPDATED, (data: { counts: Array<{ roomId: string; onlineCount: number; voiceCount: number; table?: TableSummary }> }) => {
    for (const c of data.counts) {
      useRoomStore.getState().updateChannel(c.roomId, {
        onlineCount: c.onlineCount,
        voiceCount: c.voiceCount,
          ...(c.table && { table: c.table }),
      });
    }
  });

  socket.on(EVENTS.SERVER.SELF_MUTED, (data) => {
    const store = useRoomStore.getState();
    const user = store.roomUsers.get(data.userId);
    if (!user) return;
    store.addUser({ ...user, micMuted: data.muted });
    store.setActiveSpeakers([{ userId: data.userId, level: -100, isSpeaking: false }]);
    const timer = speakerExpiryTimers.get(data.userId);
    if (timer) { clearTimeout(timer); speakerExpiryTimers.delete(data.userId); }
    if (!!user.micMuted !== data.muted) store.addActivityLog(`${user.nickname}${data.muted ? '关闭' : '打开'}了麦克风`);
  });

  socket.on(EVENTS.SERVER.EMOJI_RECEIVED, (data: { userId: string; nickname: string; emoji: string }) => {
    useRoomStore.getState().setEmoji(data.userId, data.emoji);
    useRoomStore.getState().addActivityLog(`${data.nickname} 发送了 ${data.emoji}`);
  });

  socket.on(EVENTS.SERVER.NEW_PRODUCER, (data) => {
    useMediaStore.getState().addRemoteProducer({
      producerId: data.producerId,
      userId: data.userId,
      deviceId: data.deviceId,
      kind: data.kind,
    });
  });

  socket.on(EVENTS.SERVER.PRODUCER_CLOSED, (data) => {
    if (data.reason === 'mic-error' && data.producerId === useMediaStore.getState().producer?.id) {
      silenceLocalMic();
      releaseVoice(false);
      showToast('麦克风状态异常，已断开语音，请重新加入', 'warning');
      return;
    }
    useMediaStore.getState().consumers.get(data.producerId)?.close();
    cleanupRemoteAudio(data.producerId);
    useMediaStore.getState().removeRemoteProducer(data.producerId);
    useMediaStore.getState().removeConsumer(data.producerId);
    const user = useRoomStore.getState().roomUsers.get(data.userId);
    if (data.userId !== useUserStore.getState().userId && data.reason === 'disconnect' && !user?.reconnecting) {
      playSound('otherDisconnected');
    }
  });

  socket.on(EVENTS.SERVER.ONLINE_USERS, (data: { users: import('../utils/constants').OnlineUser[] }) => {
    useRoomStore.getState().setOnlineUsers(data.users || []);
  });

  socket.on(EVENTS.SERVER.ADMIN_AUTH_RESULT, (data) => {
    if (data.success) useAdminStore.getState().setAdmin(true, data.profile);
  });

  socket.on('admin:report-created', () => {
    if (useAdminStore.getState().isAdmin) showToast('有新举报，请在管理面板查看', 'info');
  });

  socket.on('admin:session-ended', () => {
    useAdminStore.getState().setAdmin(false);
    showToast('管理会话已结束', 'info');
  });

  socket.on(EVENTS.SERVER.ADMIN_BANLIST, (data) => {
    useAdminStore.getState().setBans(data.bans || []);
  });

  socket.on(EVENTS.SERVER.ERROR, (data) => {
    console.error(`[Error] ${data.event}: ${data.message}`);
    const isRoomJoin = data.event === EVENTS.CLIENT.ROOM_JOIN;
    const isPasswordError = data.message?.includes('密码');
    const isAdminEvent = data.event?.startsWith('admin:');
    if (isAdminEvent) return;
    if (isRoomJoin && restoringRoom) {
      useUserStore.getState().setConnectionState('connected');
      const roomId = useUserStore.getState().currentRoom;
      exitRoom();
      if (isPasswordError && roomId) useRoomStore.getState().setPendingChannelId(roomId);
      useRoomStore.getState().setNotification(`恢复频道失败：${data.message || '频道不可用'}`);
      return;
    }
    if (!isRoomJoin || !isPasswordError) {
      useRoomStore.getState().setNotification(data.message);
    }
  });

  socket.on('latency:update', (data: { userId: string; latency: number }) => {
    useRoomStore.getState().setPeerLatency(data.userId, data.latency);
  });

  socket.on('site:info', (data: { siteName: string; version: string; loginFooter: string }) => {
    if (data.siteName) useRoomStore.getState().setSiteName(data.siteName);
    if (data.version) useRoomStore.getState().setVersion(data.version);
    if (data.loginFooter != null) useRoomStore.getState().setLoginFooter(data.loginFooter);
  });

  socket.on('site:info-updated', (data: { key: string; value: string }) => {
    if (data.key === 'version') useRoomStore.getState().setVersion(data.value);
    if (data.key === 'loginFooter') useRoomStore.getState().setLoginFooter(data.value);
  });

  socket.on(EVENTS.SERVER.ANNOUNCEMENT, (data) => {
    if (data.siteName) useRoomStore.getState().setSiteName(data.siteName);
  });

  const moderatorMute = () => {
    useGameStore.getState().setAutomatic(false);
    // An open may still be in transit in the other direction, particularly
    // for a one-shot mute. Supersede it on the same socket as well.
    if (useMediaStore.getState().micOpening) void requestMicrophone(true);
    else silenceLocalMic();
  };

  socket.on('temp-muted', (data: { userId: string; byAdmin: boolean }) => {
    if (data.userId !== useUserStore.getState().userId) return;
    moderatorMute();
    const actor = data.byAdmin ? '管理员' : '频道创建者';
    useRoomStore.getState().setNotification(`${actor}已关闭你的麦克风`);
    playSound('micMuted');
  });

  type Restriction = { userId: string; remaining: number; byAdmin?: boolean };
  socket.on('user:server-muted', (data: Restriction) => {
    useMediaStore.getState().setServerMutedUser(data.userId, Date.now() + data.remaining);
    if (data.userId === useUserStore.getState().userId) {
      moderatorMute();
      useMediaStore.getState().setAmIServerMuted(true, data.byAdmin);
    }
  });

  socket.on('user:server-muted-list', ({ muted }: { muted: Restriction[] }) => {
    const now = Date.now();
    const mine = muted.find(m => m.userId === useUserStore.getState().userId);
    if (mine && !useMediaStore.getState().amIServerMuted) moderatorMute();
    useMediaStore.setState({
      serverMutedUsers: new Map(muted.map(m => [m.userId, now + m.remaining])),
      amIServerMuted: !!mine, amIServerMutedByAdmin: mine?.byAdmin ?? true,
    });
  });

  socket.on('user:server-unmuted', (data: { userId: string }) => {
    useMediaStore.getState().removeServerMutedUser(data.userId);
    if (data.userId === useUserStore.getState().userId) {
      useMediaStore.getState().setAmIServerMuted(false);
    }
  });

  socket.on(EVENTS.SERVER.KICKED_LIST, (data: { kicked: Array<{ deviceId: string; nickname?: string; expiresAt: number }> }) => {
    useAdminStore.getState().setKickedList(data.kicked || []);
  });

  socket.on('config:chat-updated', (policy: import('../stores/adminStore').ChatPolicy) => {
    const admin = useAdminStore.getState();
    admin.setConfig({ ...admin.config, ...policy });
  });

  socket.on('user:channel-config', (config) => {
    const admin = useAdminStore.getState();
    admin.setConfig({
      ...admin.config,
      chatEnabled: config.chatEnabled !== false,
      chatLinks: config.chatLinks !== false,
      chatInterval: config.chatInterval ?? 2,
      userChannelEnabled: config.enabled !== false,
      userChannelMaxNameLen: config.maxNameLen ?? 6,
      userChannelMaxUsers: config.maxUsers ?? 10,
      userChannelAllowedBitrates: config.allowedBitrates ?? '48',
      userChannelMaxPerDevice: config.maxPerDevice ?? 1,
      voiceChangerEnabled: config.voiceChangerEnabled !== false,
    });
  });

  socket.on('admin:config-list', (data: any) => {
    if (data.config) {
      useAdminStore.getState().setConfig({
        ...useAdminStore.getState().config,
        chatEnabled: data.config['config:chat_enabled'] !== false,
        chatLinks: data.config['config:chat_links'] !== false,
        chatInterval: data.config['config:chat_interval'] ?? 2,
        multiLogin: !!data.config['config:multi_login'],
        banDuration: data.config['config:ban_duration'] ?? 1440,
        muteDuration: data.config['config:mute_duration'] ?? 60,
        kickDuration: data.config['config:kick_duration'] ?? 60,
        pwdCooldown: data.config['config:pwd_retry_cooldown'] ?? 5,
        randomDeviceId: !!data.config['config:random_device_id'],
        userChannelEnabled: !!data.config['config:user_channel_enabled'],
        voiceChangerEnabled: !!data.config['config:voice_changer_enabled'],
        userChannelMaxPerDevice: data.config['config:user_channel_max_per_device'] ?? 1,
        userChannelMaxUsers: data.config['config:user_channel_max_users'] ?? 10,
        userChannelAllowedBitrates: data.config['config:user_channel_allowed_bitrates'] ?? '48',
        userChannelAutoDelete: data.config['config:user_channel_auto_delete'] ?? 10,
        userChannelMaxNameLen: data.config['config:user_channel_max_name_len'] ?? 6,
      });
    }
  });

  socket.on('config:voice-changer-updated', (data: { enabled: boolean }) => {
    useAdminStore.getState().setConfig({
      ...useAdminStore.getState().config,
      voiceChangerEnabled: data.enabled,
    });
  });
}
