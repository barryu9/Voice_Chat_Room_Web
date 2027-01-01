import { ChevronRight, Download, Ellipsis, Headphones, LogOut, Pencil, PhoneOff, Share2, ShieldCheck, Signal, Smile } from 'lucide-react';
import { inGameViewport } from '../../utils/gameViewport';
import { BrandMark } from '../common/BrandMark';
import type { VoiceSettings } from '../../utils/customVoice';
import type { Scene } from '../../utils/audioScenes';
import type { MicAdvice } from '../../utils/micCalibration';
import React, { lazy, Suspense, useCallback, useState, useEffect, useRef } from 'react';
import { useGameStore } from '../../stores/gameStore';
import { saveSeatKey } from '../../services/gameService';
import { useUserStore } from '../../stores/userStore';
import { useRoomStore } from '../../stores/roomStore';
import { useMediaStore } from '../../stores/mediaStore';
import { useAdminStore } from '../../stores/adminStore';
import { useVoiceChangerStore } from '../../stores/voiceChangerStore';
import { getSocket } from '../../services/socketService';
import { playSound } from '../../services/soundService';
import { initAudioContext, toggleNoiseSuppressor, setNoiseStrength, reconnectAudioGraph, updateDynamicsSettings, toggleVocalEnhancer } from '../../services/audioService';
import { requestMicrophone, silenceLocalMic } from '../../services/microphoneService';
import { voiceGeneration } from '../../services/voiceSessionService';
import { switchPreset } from '../../services/voiceChangerService';
import type { NoiseStrength } from '../../services/rnnoiseService';
import { VOICE_PRESETS } from '../../utils/voicePresets';
import { useMediasoup, type VoiceInput } from '../../hooks/useMediasoup';
import { useAudioGraph } from '../../hooks/useAudioGraph';
import { useMicInput } from '../../hooks/useMicInput';
import { useWakeLock } from '../../hooks/useWakeLock';
import { useVoicePreflight } from '../../hooks/useVoicePreflight';
import { UserGrid } from './UserGrid';
import { AudioControls } from '../audio/AudioControls';
import { showToast } from '../common/Toast';
import { Announcement } from '../common/Announcement';
import { TechBackground } from '../common/TechBackground';
import { MobileMembersButton } from '../common/OnlineMembersPanel';
import { SettingsPanel } from '../common/SettingsPanel';
import { EditUserChannelModal } from '../lobby/EditUserChannelModal';
import { LatencyIndicator } from './LatencyIndicator';
import { EVENTS, getAudioQualityLabel } from '../../utils/constants';
import { clearChannelUrlParam } from '../../utils/helpers';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';

const GameRoom = lazy(() => import('../games/GameRoom'));
const InviteModal = lazy(() => import('./InviteModal').then(m => ({ default: m.InviteModal })));
const CallDiagnostics = lazy(() => import('../audio/CallDiagnostics').then(m => ({ default: m.CallDiagnostics })));
const VoicePreviewModal = lazy(() => import('../audio/VoicePreviewModal').then((module) => ({ default: module.VoicePreviewModal })));
const VoicePreflightModal = lazy(() => import('../audio/VoicePreflightModal').then((module) => ({ default: module.VoicePreflightModal })));

export const RoomPanel: React.FC = () => {
  const game = useGameStore(s => s.view);
  const currentRoom = useUserStore((s) => s.currentRoom);
  const setCurrentRoom = useUserStore((s) => s.setCurrentRoom);
  const connectionState = useUserStore((s) => s.connectionState);
  const myUserId = useUserStore((s) => s.userId);
  const channels = useRoomStore((s) => s.channels);
  const notification = useRoomStore((s) => s.notification);
  const announcements = useRoomStore((s) => s.announcements);
  const selfLatency = useRoomStore(s => myUserId ? s.peerLatencies.get(myUserId) : undefined);
  const isVoiceConnected = useMediaStore((s) => s.isVoiceConnected);
  const hasSender = useMediaStore(s => !!s.producer);
  const prepareReviewMic = !!game?.me.ghost && !!game.audio.grant && isVoiceConnected && !hasSender;
  const setVoiceConnected = useMediaStore((s) => s.setVoiceConnected);
  const isAllMuted = useMediaStore((s) => s.isAllMuted);
  const toggleMuteAll = useMediaStore((s) => s.toggleMuteAll);
  const amIServerMuted = useMediaStore((s) => s.amIServerMuted);
  const amIServerMutedByAdmin = useMediaStore((s) => s.amIServerMutedByAdmin);
  const headsetCompatibility = useMediaStore(s => s.headsetCompatibility);
  const noiseSuppressionEnabled = useMediaStore((s) => s.noiseSuppressionEnabled);
  const autoGainControlEnabled = useMediaStore((s) => s.autoGainControlEnabled);
  const setAutoGainControlEnabled = useMediaStore((s) => s.setAutoGainControlEnabled);
  const vocalEnhancerEnabled = useMediaStore((s) => s.vocalEnhancerEnabled);
  const masterVolume = useMediaStore((s) => s.masterVolume);
  const setMasterVolume = useMediaStore((s) => s.setMasterVolume);
  const playbackBalanceEnabled = useMediaStore(s => s.playbackBalanceEnabled);
  const setPlaybackBalanceEnabled = useMediaStore(s => s.setPlaybackBalanceEnabled);
  const voiceReconnectPending = useMediaStore((s) => s.voiceReconnectPending);
  const voiceReconnectTargetRoom = useMediaStore((s) => s.voiceReconnectTargetRoom);
  const voiceReconnectRoomReady = useMediaStore((s) => s.voiceReconnectRoomReady);
  const audioQuality = useMediaStore((s) => s.audioQuality);

  const { connectVoice, stopProduce } = useMediasoup();
  const { gain, muted, threshold, audioLevel, updateGain, updateThreshold } = useAudioGraph();
  useWakeLock(isVoiceConnected);
  const { selectedInput, audioInputs, audioOutputs, selectedOutput, echoCancellationEnabled, echoTransiting,
    handleDeviceChange, handleOutputChange, handleEchoCancellationToggle, setEcho } = useMicInput();
  const { checks, runChecks: runVoicePreflight, running: preflightRunning } = useVoicePreflight(selectedInput);
  const { isSupported: installSupported, isInstalled, installApp } = useInstallPrompt();

  const [connecting, setConnecting] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  useEffect(() => { if (!isVoiceConnected) setDiagnosing(false); }, [isVoiceConnected]);
  const [showPreflight, setShowPreflight] = useState(false);
  const [duration, setDuration] = useState(0);
  const [callSessionActive, setCallSessionActive] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [preview, setPreview] = useState<'voice' | 'mic' | 'calibrate' | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showMobileActions, setShowMobileActions] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showMobileActions) return;
    const outside = (event: Event) => {
      if (document.querySelector('[aria-modal="true"]') || actionsRef.current?.contains(event.target as Node)) return;
      setShowMobileActions(false);
    };
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      setShowMobileActions(false);
      actionsRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', close);
    };
  }, [showMobileActions]);
  const noiseStrength = useMediaStore(s => s.noiseStrength);
  const noiseStatus = useMediaStore(s => s.noiseStatus);
  useEffect(() => {
    if (noiseStatus === 'unavailable') showToast('网页降噪暂不可用，其他语音设置保持不变', 'warning');
  }, [noiseStatus]);
  const [voiceReconnectTick, setVoiceReconnectTick] = useState(0);
  const voiceReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceReconnectInFlightRef = useRef(false);
  const voiceReconnectAttemptsRef = useRef(0);
  useEffect(() => {
    return () => {
      if (voiceReconnectTimerRef.current) {
        clearTimeout(voiceReconnectTimerRef.current);
        voiceReconnectTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (voiceReconnectPending) {
      voiceReconnectAttemptsRef.current = 0;
    }
  }, [voiceReconnectPending, voiceReconnectTargetRoom]);
  const durationRef = useRef<number>(0);
  const currentChannel = channels.find((c) => c.roomId === currentRoom);
  const isCreator = currentChannel?.type === 'user' && currentChannel?.creatorUserId === myUserId;
  const isConnectionRestoring = connectionState !== 'connected';
  const isVoiceActionRestoring = isConnectionRestoring || voiceReconnectPending;

  const isAdmin = useAdminStore((s) => s.isAdmin);
  const kickedList = useAdminStore((s) => s.kickedList);
  const [, kickTick] = useState(0);

  useEffect(() => {
    if (!isAdmin && !isCreator) return;
    getSocket()?.emit(EVENTS.CLIENT.ADMIN_KICKLIST);
    const timer = setInterval(() => kickTick((t) => t + 1), 1000);
    return () => {
      clearInterval(timer);
    };
  }, [isAdmin, isCreator, currentRoom]);

  useEffect(() => {
    if (!isVoiceConnected) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isVoiceConnected]);

  const fmtKick = (ms: number) => {
    if (ms <= 0) return '已过期';
    const s = Math.ceil(ms / 1000);
    if (s < 60) return `${s}秒`;
    const m = Math.floor(s / 60);
    return `${m}分${s % 60}秒`;
  };

  const handleVoiceConnect = useCallback(async (input?: VoiceInput): Promise<boolean> => {
    if (connectionState !== 'connected' || connecting) {
      input?.stream.getTracks().forEach(track => track.stop());
      return false;
    }
    setConnecting(true);
    try {
      if (!await connectVoice(input)) return false;
      setVoiceConnected(true);
      setCallSessionActive(true);
      useMediaStore.getState().clearVoiceReconnect();
      playSound('connected');
      showToast('已加入语音', 'success');
      return true;
    } catch (err: any) {
      console.error('[RoomPanel] Voice connect failed:', err);
      showToast(err.message || '加入语音失败，请检查麦克风权限', 'error');
      setVoiceConnected(false);
      return false;
    } finally {
      setConnecting(false);
    }
  }, [connectionState, connecting, connectVoice, setVoiceConnected]);

  const handleVoiceJoinRequest = useCallback(async () => {
    const socket = getSocket();
    if (connecting || preflightRunning || !currentRoom || !socket?.connected || connectionState !== 'connected') return;
    const session = voiceGeneration();
    // A drop before produce() previously looked like a user who never asked
    // to join. Remember only the active, explicit action until room recovery.
    const interrupted = () => {
      if (!socket.active || session !== voiceGeneration() || useUserStore.getState().currentRoom !== currentRoom) return;
      useMediaStore.getState().requestVoiceReconnect(currentRoom);
      setShowPreflight(false);
    };
    socket.once('disconnect', interrupted);
    try {
      // Start the context inside the user's gesture on mobile browsers.
      if (!headsetCompatibility) void initAudioContext().catch(() => {});
      const view = useGameStore.getState().view;
      const review = view?.me.ghost && useMediaStore.getState().isVoiceConnected ? view.audio.grant : undefined;
      if (view?.me.ghost && !review) {
        if (!useMediaStore.getState().isVoiceConnected) await handleVoiceConnect();
        return;
      }
      const input = await runVoicePreflight();
      if (session !== voiceGeneration() || useMediaStore.getState().voiceReconnectPending ||
          (review && review !== useGameStore.getState().view?.audio.grant)) {
        input?.stream.getTracks().forEach(track => track.stop());
        return;
      }
      if (input) {
        setShowPreflight(false);
        const ready = await handleVoiceConnect(input);
        if (ready && review && review === useGameStore.getState().view?.audio.grant &&
            !useMediaStore.getState().pushToTalk && !document.hidden) await requestMicrophone(false);
      } else {
        setShowPreflight(true);
      }
    } finally {
      socket.off('disconnect', interrupted);
    }
  }, [connecting, preflightRunning, currentRoom, connectionState, runVoicePreflight, handleVoiceConnect, headsetCompatibility]);

  // At rematch the server has already revoked speech. Release local capture
  // too, then reconnect the observer without asking for the microphone.
  useEffect(() => {
    if (!game?.me.ghost || game.result || !currentRoom || game.roomId !== currentRoom) return;
    setShowPreflight(false);
    if (!hasSender) return;
    stopProduce();
    const media = useMediaStore.getState();
    media.requestVoiceReconnect(currentRoom);
    media.setVoiceReconnectRoomReady(true);
  }, [game?.me.ghost, game?.result, game?.roomId, hasSender, currentRoom, stopProduce]);

  useEffect(() => {
    if (!voiceReconnectPending || !voiceReconnectTargetRoom || !voiceReconnectRoomReady) return;
    if (voiceReconnectTargetRoom !== currentRoom) return;
    if (connectionState !== 'connected' || isVoiceConnected || connecting) return;
    if (voiceReconnectInFlightRef.current || voiceReconnectTimerRef.current) return;

    voiceReconnectInFlightRef.current = true;
    useRoomStore.getState().setNotification('正在自动重连语音...');

    handleVoiceConnect().then((ok) => {
      voiceReconnectInFlightRef.current = false;
      if (ok) {
        voiceReconnectAttemptsRef.current = 0;
        useRoomStore.getState().setNotification('语音已自动重连');
        return;
      }

      if (!useMediaStore.getState().voiceReconnectPending) return;
      voiceReconnectAttemptsRef.current += 1;
      if (voiceReconnectAttemptsRef.current >= 24) {
        useMediaStore.getState().clearVoiceReconnect();
        useRoomStore.getState().setNotification('语音自动重连失败，请手动加入语音');
        return;
      }

      useRoomStore.getState().setNotification(`语音重连失败，正在重试 (${voiceReconnectAttemptsRef.current}/24)`);
      voiceReconnectTimerRef.current = setTimeout(() => {
        voiceReconnectTimerRef.current = null;
        setVoiceReconnectTick((v) => v + 1);
      }, 2500);
    });
  }, [
    voiceReconnectPending,
    voiceReconnectTargetRoom,
    voiceReconnectRoomReady,
    currentRoom,
    connectionState,
    isVoiceConnected,
    connecting,
    handleVoiceConnect,
    voiceReconnectTick,
  ]);

  const handleVoiceDisconnect = useCallback(() => {
    if (voiceReconnectTimerRef.current) {
      clearTimeout(voiceReconnectTimerRef.current);
      voiceReconnectTimerRef.current = null;
    }
    useMediaStore.getState().clearVoiceReconnect();
    setCallSessionActive(false);
    setDuration(0);
    stopProduce();
    setVoiceConnected(false);
    playSound('disconnected');
    showToast('已断开语音', 'info');
  }, [stopProduce, setVoiceConnected]);

  const handleLeaveRoom = useCallback(() => {
    if (connectionState !== 'connected') return;
    useMediaStore.getState().clearVoiceReconnect();
    setCallSessionActive(false);
    setDuration(0);
    stopProduce();
    if (isVoiceConnected) playSound('disconnected');
    getSocket()?.emit(EVENTS.CLIENT.ROOM_LEAVE);
    const table = useGameStore.getState();
    if (table.view) {
      if (table.view.me.ghost || ['lobby', 'end'].includes(table.view.phase)) saveSeatKey(table.view.roomId);
      table.clear();
    }
    useMediaStore.getState().reset();
    setCurrentRoom(null);
    clearChannelUrlParam();
  }, [connectionState, isVoiceConnected, stopProduce, setCurrentRoom]);

  const handleMicToggle = useCallback(() => {
    if (amIServerMuted) {
      const actor = amIServerMutedByAdmin ? '管理员' : '频道创建者';
      showToast(`${actor}已禁言你`, 'warning');
      return;
    }
    const media = useMediaStore.getState();
    const close = media.micOpening || !media.isMicMuted;
    const result = requestMicrophone(close);
    if (close) playSound('micMuted');
    void result.then(confirmed => {
      if (confirmed && !close) playSound('micActivated');
    });
  }, [amIServerMuted, amIServerMutedByAdmin]);

  const handleToggleMuteAll = useCallback(() => {
    toggleMuteAll();
    playSound(isAllMuted ? 'soundResumed' : 'soundMuted');
  }, [isAllMuted, toggleMuteAll]);

  const [noiseTransiting, setNoiseTransiting] = useState(false);
  const [agcTransiting, setAgcTransiting] = useState(false);
  const [vocalEnhancerTransiting, setVocalEnhancerTransiting] = useState(false);
  const handleNoiseSuppressionToggle = useCallback(async () => {
    if (noiseTransiting) return;
    setNoiseTransiting(true);
    try {
      await toggleNoiseSuppressor(!noiseSuppressionEnabled);
    } finally {
      setNoiseTransiting(false);
    }
  }, [noiseTransiting, noiseSuppressionEnabled]);

  const handleAutoGainControlToggle = useCallback(() => {
    if (agcTransiting) return;
    const next = !autoGainControlEnabled;
    setAgcTransiting(true);
    setAutoGainControlEnabled(next);

    updateDynamicsSettings();
    window.setTimeout(() => setAgcTransiting(false), 200);
  }, [
    agcTransiting,
    autoGainControlEnabled,
    setAutoGainControlEnabled,
  ]);

  const handleVocalEnhancerToggle = useCallback(() => {
    if (vocalEnhancerTransiting) return;
    const next = !vocalEnhancerEnabled;
    setVocalEnhancerTransiting(true);
    toggleVocalEnhancer(next);
    window.setTimeout(() => setVocalEnhancerTransiting(false), 200);
  }, [vocalEnhancerTransiting, vocalEnhancerEnabled]);

  const voiceChangerGlobalEnabled = useAdminStore((s) => s.config.voiceChangerEnabled);
  const voiceChangerChannelEnabled = currentChannel?.voiceChangerEnabled !== false;
  const voiceChangerAllowed = voiceChangerGlobalEnabled && voiceChangerChannelEnabled && !headsetCompatibility;
  const voiceChangerEnabled = useVoiceChangerStore((s) => s.enabled);
  const [vcTransiting, setVcTransiting] = useState(false);

  const presetId = useVoiceChangerStore(s => s.presetId);
  const chainReady = useVoiceChangerStore(s => s.chainReady);
  useEffect(() => {
    if (!isVoiceConnected || !voiceChangerAllowed) return;
    const enabled = voiceChangerEnabled && chainReady;
    getSocket()?.emit(EVENTS.CLIENT.VC_STATUS, { enabled, presetLabel: enabled ? (presetId === 'custom' ? '自定义' : VOICE_PRESETS[presetId]?.label) : '' });
  }, [isVoiceConnected, voiceChangerAllowed, voiceChangerEnabled, chainReady, presetId]);

  const protectMic = useCallback(() => {
    void requestMicrophone(true);
  }, []);

  const handleVoiceChangerToggle = useCallback((enabled: boolean) => {
    if (enabled && !voiceChangerAllowed) return false;
    const voice = useVoiceChangerStore.getState();
    setVcTransiting(true);
    voice.setEnabled(enabled);
    try {
      reconnectAudioGraph();
      return true;
    } catch {
      protectMic();
      voice.setEnabled(false);
      reconnectAudioGraph();
      showToast('变声器启动失败，已自动静音。请检查设置后再开麦', 'error');
      return false;
    } finally {
      setVcTransiting(false);
    }
  }, [voiceChangerAllowed, protectMic]);

  const handleVoiceChangerPresetChange = useCallback((id: string, custom?: VoiceSettings) => {
    if (switchPreset(id, custom)) return true;
    showToast('切换失败，已保留原有预设', 'error');
    return false;
  }, []);

  const applyPreset = useCallback((id: string, custom?: VoiceSettings) => {
    if (!voiceChangerAllowed || !handleVoiceChangerPresetChange(id, custom)) return false;
    return useVoiceChangerStore.getState().enabled || handleVoiceChangerToggle(true);
  }, [voiceChangerAllowed, handleVoiceChangerPresetChange, handleVoiceChangerToggle]);

  const applyNoise = useCallback(async (noise: NoiseStrength | 'off') => {
    const enabled = noise !== 'off';
    if (useMediaStore.getState().noiseSuppressionEnabled !== enabled && !await toggleNoiseSuppressor(enabled)) return false;
    if (enabled) setNoiseStrength(noise);
    return true;
  }, []);

  const applyScene = useCallback(async (scene: Scene) => {
    if (noiseTransiting || echoTransiting) return;
    setNoiseTransiting(true);
    const previous = useMediaStore.getState();
    try {
      if (!await setEcho(scene.echo)) {
        showToast('无法应用场景，请检查麦克风和回声消除设置', 'warning');
        return;
      }
      if (!await applyNoise(scene.noise)) {
        await setEcho(previous.echoCancellationEnabled);
        showToast('场景需要的降噪不可用，请检查设置', 'warning');
        return;
      }
      setAutoGainControlEnabled(scene.agc);
      updateThreshold(scene.threshold);
      if (previous.vocalEnhancerEnabled !== scene.clarity) toggleVocalEnhancer(scene.clarity);
      showToast('已切换至' + scene.name, 'success');
    } catch {
      showToast('场景应用失败，请检查麦克风设置', 'error');
    } finally {
      setNoiseTransiting(false);
    }
  }, [noiseTransiting, echoTransiting, setEcho, applyNoise, setAutoGainControlEnabled, updateThreshold]);

  const applyCalibration = useCallback(async (advice: MicAdvice, native: boolean) => {
    if (!native && !await applyNoise(advice.noise)) return false;
    updateGain(advice.gain);
    updateThreshold(advice.threshold);
    showToast('已应用麦克风校准建议', 'success');
    return true;
  }, [applyNoise, updateGain, updateThreshold]);

  useEffect(() => {
    if (voiceChangerAllowed) return;
    setPreview(mode => (mode === 'voice' || voiceChangerEnabled) ? null : mode);
    if (!voiceChangerEnabled) return;
    protectMic();
    handleVoiceChangerToggle(false);
    showToast('频道已停用变声，已自动静音。确认使用原声后再开麦', 'warning');
  }, [voiceChangerAllowed, voiceChangerEnabled, handleVoiceChangerToggle, protectMic]);

  const handlePlaybackBalanceToggle = useCallback(() => {
    setPlaybackBalanceEnabled(!playbackBalanceEnabled);
  }, [playbackBalanceEnabled, setPlaybackBalanceEnabled]);

  // A server-side close can end voice without a click on the hang-up button.
  useEffect(() => {
    if (!isVoiceConnected && !voiceReconnectPending) setCallSessionActive(false);
  }, [isVoiceConnected, voiceReconnectPending]);

  useEffect(() => {
    clearInterval(durationRef.current);
    if (!callSessionActive) {
      setDuration(0);
      return;
    }
    durationRef.current = window.setInterval(() => setDuration((d) => d + 1), 1000);
    return () => clearInterval(durationRef.current);
  }, [callSessionActive]);

  const fmt = (d: number) => {
    const m = Math.floor(d / 60).toString().padStart(2, '0');
    const s = (d % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (!currentRoom) return null;

  const controls = (
    <AudioControls
      micLock={game ? !isVoiceConnected ? '请先加入语音' : !game.audio.grant ? '当前阶段由系统闭麦' :
        prepareReviewMic && (preflightRunning || connecting) ? '正在接入麦克风' : undefined : undefined}
      prepareReviewMic={prepareReviewMic}
      headsetLock={isVoiceConnected || connecting || preflightRunning || voiceReconnectPending
        ? '断开语音后可切换' : voiceChangerEnabled ? '请先关闭变声器' : undefined}
      onHeadsetChange={next => {
        const state = useMediaStore.getState();
        if (state.isVoiceConnected || state.producerTransport || state.voiceReconnectPending ||
          connecting || preflightRunning || useVoiceChangerStore.getState().enabled) return;
        // Changing the capture path must never expose a previously gated voice.
        if (next) silenceLocalMic(false);
        state.setHeadsetCompatibility(next);
      }}
      gain={gain}
      muted={muted}
      threshold={threshold}
      audioLevel={audioLevel}
      noiseSuppressionEnabled={noiseSuppressionEnabled}
      noiseStrength={noiseStrength}
      deviceNoise={noiseStatus === 'device'}
      onNoiseStrengthChange={setNoiseStrength}
      echoCancellationEnabled={echoCancellationEnabled}
      autoGainControlEnabled={autoGainControlEnabled}
      vocalEnhancerEnabled={vocalEnhancerEnabled}
      onToggleMute={prepareReviewMic && !amIServerMuted ? handleVoiceJoinRequest : handleMicToggle}
      onGainChange={updateGain}
      onThresholdChange={updateThreshold}
      onNoiseSuppressionToggle={handleNoiseSuppressionToggle}
      onEchoCancellationToggle={handleEchoCancellationToggle}
      onAutoGainControlToggle={handleAutoGainControlToggle}
      onVocalEnhancerToggle={handleVocalEnhancerToggle}
      noiseTransiting={noiseTransiting}
      echoTransiting={echoTransiting}
      agcTransiting={agcTransiting}
      vocalEnhancerTransiting={vocalEnhancerTransiting}
      inputs={audioInputs}
      outputs={audioOutputs}
      selectedInput={selectedInput}
      selectedOutput={selectedOutput}
      onInputChange={handleDeviceChange}
      onOutputChange={handleOutputChange}
      isAllMuted={isAllMuted}
      masterVolume={masterVolume}
      onToggleMuteAll={handleToggleMuteAll}
      onMasterVolumeChange={setMasterVolume}
      playbackBalanceEnabled={playbackBalanceEnabled}
      onPlaybackBalanceToggle={handlePlaybackBalanceToggle}
      amIServerMuted={amIServerMuted}
      voiceChangerEnabled={voiceChangerAllowed}
      onVoiceChangerToggle={handleVoiceChangerToggle}
      onVoiceChangerPresetChange={handleVoiceChangerPresetChange}
      onVoiceChangerPreview={() => setPreview('voice')}
      onScene={applyScene}
      onCalibrate={() => setPreview('calibrate')}
      onMicTest={() => setPreview('mic')}
      vcTransiting={vcTransiting}
    />
  );
  const activeKicked = kickedList.filter(k => k.expiresAt > Date.now());

  return (
    <div className="min-h-[100dvh] relative">
      {game && game.roomId === currentRoom ? (
        <Suspense fallback={<p role="status" className="p-8 text-center">正在入座…</p>}>
          <GameRoom key={game.id} game={game} channel={currentChannel}
            voice={{ controls, connected: isVoiceConnected, connecting: connecting || preflightRunning,
              reconnecting: voiceReconnectPending, join: handleVoiceJoinRequest, leave: handleVoiceDisconnect,
              diagnose: () => setDiagnosing(true) }}
            onShare={() => setShowShareModal(true)} onLeave={handleLeaveRoom} />
        </Suspense>
      ) : <>
      <TechBackground />
      <div className="room-shell max-w-6xl mx-auto px-4 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:pb-6 relative z-10">
        <header className="relative flex items-center gap-3 mb-6">
          <div className="hidden sm:block"><BrandMark /></div>
          <div className="min-w-0 flex-1 break-all">
            <h1 className="text-2xl font-bold text-white flex items-center gap-1.5 flex-wrap mb-1">
              {currentChannel?.hasPassword && (
                <svg className="w-5 h-5 text-yellow-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
              )}
              {currentChannel?.type === 'user' && (
                <span className={`text-[10px] px-1 py-px rounded border shrink-0 ${currentChannel?.hasPassword ? 'text-yellow-400 border-yellow-500/30' : 'text-primary-300 border-primary-500/30'} leading-none`}>
                   临时
                </span>
              )}
              <span>{currentChannel?.name || currentRoom}</span>
              {selfLatency != null && (
                <span className="inline-flex ml-1 sm:ml-2 items-center align-middle"><LatencyIndicator latency={selfLatency} /></span>
              )}
            </h1>
            <p className="text-gray-500 text-sm">
              {currentChannel?.type === 'user' && currentChannel?.creatorNickname
                ? `创建者：${currentChannel.creatorNickname}`
                : `#${currentRoom}`}
              <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-white/5 text-gray-500 border border-white/5">
                {getAudioQualityLabel(currentChannel?.audioBitrate ?? 32)}
              </span>
            </p>
          </div>
          <MobileMembersButton />
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            {isCreator && <button onClick={() => setShowEditModal(true)} className="icon-btn" title="编辑频道"><Pencil /></button>}
            <button onClick={() => setShowShareModal(true)} title="分享频道" className="icon-btn"><Share2 /></button>
            {installSupported && !isInstalled && <button onClick={installApp} title="安装到桌面" className="icon-btn"><Download /></button>}
            {isAdmin && <button className="icon-btn active" title="管理面板" onClick={() => useAdminStore.getState().setShowPanel(true)}><ShieldCheck /></button>}
            <SettingsPanel />
            <button onClick={handleLeaveRoom} disabled={isConnectionRestoring} title="离开频道" className="icon-btn danger"><LogOut /></button>
          </div>
          <div ref={actionsRef} className="sm:hidden shrink-0">
            <button type="button" aria-expanded={showMobileActions} onClick={() => setShowMobileActions((value) => !value)} className="icon-btn" title="频道菜单">
              <Ellipsis />
            </button>
            {showMobileActions && <div className="glass-panel absolute right-0 top-11 z-50 flex min-w-36 flex-col gap-1 p-2">
              {isCreator && <button onClick={() => { setShowEditModal(true); setShowMobileActions(false); }} className="rounded px-3 py-2 text-left text-sm text-gray-300 hover:bg-white/5">编辑频道</button>}
              <button onClick={() => { setShowShareModal(true); setShowMobileActions(false); }} className="rounded px-3 py-2 text-left text-sm text-gray-300 hover:bg-white/5">分享频道</button>
              {installSupported && !isInstalled && <button onClick={() => { installApp(); setShowMobileActions(false); }} className="rounded px-3 py-2 text-left text-sm text-gray-300 hover:bg-white/5">安装到桌面</button>}
              {isAdmin && <button onClick={() => { setShowMobileActions(false); useAdminStore.getState().setShowPanel(true); }} className="rounded px-3 py-2 text-left text-sm text-gray-300 hover:bg-white/5">管理面板</button>}
              <div><SettingsPanel textTrigger /></div>
              <button onClick={() => { setShowMobileActions(false); handleLeaveRoom(); }} disabled={isConnectionRestoring} className="theme-exit-action rounded px-3 py-2 text-left text-sm hover:bg-red-500/10">退出频道</button>
            </div>}
          </div>
        </header>

        {announcements.length > 0 && (
          <div className="mb-4">
            <Announcement announcements={announcements} />
          </div>
        )}
        {notification && (
          <div className="mb-4">
            <div className="theme-notice px-4 py-2 rounded-xl text-sm">
              {notification}
            </div>
          </div>
        )}

        <div className="room-mobile-audio-bar glass-panel px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4 sm:mb-6 flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:gap-4 overflow-visible sm:static fixed bottom-0 left-0 right-0 z-40 rounded-none sm:rounded-2xl">
          {controls}

          {isVoiceConnected && (
            <button type="button" aria-haspopup="dialog" onClick={() => setDiagnosing(true)} className="order-first sm:order-none flex min-h-6 rounded-lg hover:bg-white/5 w-full sm:w-auto items-center gap-2 px-1 text-[11px] text-gray-400 tabular-nums"
              title="查看 WebRTC 通话质量诊断">
              <span className="sr-only">通话质量诊断</span>
              <Signal size={16} className="text-primary-400" aria-hidden /><span>{audioQuality.quality}</span>
              <span>丢包 {audioQuality.quality === '检测中' ? '—' : audioQuality.loss.toFixed(1) + '%'}</span>
              <span>{audioQuality.rtt ? Math.round(audioQuality.rtt) + 'ms' : '—'}</span>
              <span>{Math.round(audioQuality.bitrate / 1000)}kbps</span>
              <ChevronRight size={13} aria-hidden />
              {callSessionActive && <span className="ml-auto sm:hidden font-mono">{fmt(duration)}</span>}
            </button>
          )}

          <div className="flex-1" />

          {callSessionActive && (
            <span className="hidden sm:inline text-sm text-gray-400 font-mono tabular-nums">{fmt(duration)}</span>
          )}

          {isVoiceActionRestoring && (isVoiceConnected || voiceReconnectPending) ? (
            <button onClick={handleVoiceDisconnect} className="semantic-red-button text-sm font-medium px-4 py-2.5 rounded-xl">
              取消语音重连
            </button>
          ) : isVoiceActionRestoring ? (
            <button
              disabled
              className="semantic-green-button disabled:from-gray-700 disabled:to-gray-700 disabled:text-gray-500 text-sm font-medium px-5 py-2.5 rounded-xl transition-all"
            >
              正在连接
            </button>
          ) : isVoiceConnected ? (
            <button
              onClick={handleVoiceDisconnect} title="断开语音" aria-label="断开语音"
              className="semantic-red-button inline-flex items-center justify-center gap-2 text-sm font-medium px-4 py-2.5 rounded-xl">
              <PhoneOff size={18} aria-hidden /><span className="hidden sm:inline">断开语音</span>
            </button>
          ) : (
            <button
              onClick={handleVoiceJoinRequest}
              disabled={connecting || preflightRunning}
              className="semantic-green-button disabled:from-gray-700 disabled:to-gray-700 disabled:text-gray-500 text-sm font-medium px-5 py-2.5 rounded-xl transition-all active:scale-95"
            >
              <Headphones size={17} className="hidden sm:inline mr-2" aria-hidden />{preflightRunning ? '正在检查' : connecting ? '正在连接' : '加入语音'}
            </button>
          )}
        </div>

        {(isAdmin || isCreator) && activeKicked.length > 0 && (
          <div className="glass-panel p-3 mb-4">
            <h4 className="text-xs font-medium text-gray-400 mb-2">被踢出用户（冷却中）</h4>
            <div className="flex flex-wrap gap-2">
              {activeKicked.map((k) => (
                <div key={k.deviceId} className="flex items-center gap-2 text-xs bg-gray-800/60 rounded-lg px-3 py-1.5">
                  <span className="text-gray-300">{k.nickname || k.deviceId.slice(-6)}</span>
                  <span className="text-gray-500">{k.deviceId.slice(-6)}</span>
                  <span className="text-yellow-400">{fmtKick(k.expiresAt - Date.now())}</span>
                  <button onClick={() => {
                    getSocket()?.emit(EVENTS.CLIENT.ADMIN_UNKICK, { deviceId: k.deviceId });
                    getSocket()?.emit(EVENTS.CLIENT.ADMIN_KICKLIST);
                  }} className="min-h-7 text-green-400 hover:text-green-300 ml-1">解除</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="room-members glass-panel px-3 py-5 sm:px-5">
          <UserGrid />
          {isVoiceConnected && (
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-700/40 pt-3">
              <span className="text-gray-400" data-tip="发送表情"><Smile size={20} aria-hidden /></span>
              <div className="grid grid-cols-4 min-[420px]:grid-cols-8 gap-1" role="group" aria-label="发送表情">
                {['👍', '👏', '❤️', '😂', '🎉', '🤔', '👋', '🔥'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => getSocket()?.emit(EVENTS.CLIENT.EMOJI_SEND, { emoji })}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-base transition-all hover:bg-primary-500/15 hover:scale-110 active:scale-95"
                    title={`发送 ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      </>}

      {inGameViewport(<>
        {showShareModal && (
          <Suspense fallback={null}>
            <InviteModal key={currentRoom} roomId={currentRoom} privateRoom={!!currentChannel?.hasPassword}
              manager={!!(isAdmin || isCreator)} onClose={() => setShowShareModal(false)} />
          </Suspense>
        )}

        {diagnosing && isVoiceConnected && (
          <Suspense fallback={null}><CallDiagnostics onClose={() => setDiagnosing(false)} /></Suspense>
        )}

        {preview && (
          <Suspense fallback={null}>
            <VoicePreviewModal mode={preview} onCalibrate={applyCalibration} onApplyPreset={applyPreset} onApplyNoise={applyNoise}
              onMute={protectMic} onClose={() => setPreview(null)} />
          </Suspense>
        )}

        {showPreflight && (
          <Suspense fallback={null}><VoicePreflightModal checks={checks} running={preflightRunning} onClose={() => setShowPreflight(false)} onRetry={handleVoiceJoinRequest} /></Suspense>
        )}
      </>)}
      {showEditModal && currentChannel && (
        <EditUserChannelModal
          channel={currentChannel}
          maxNameLen={6}
          maxUsers={20}
          allowedBitrates={[48, 64]}
          onClose={() => setShowEditModal(false)}
          voiceChangerGlobalEnabled={voiceChangerGlobalEnabled}
        />
      )}
    </div>
  );
};
