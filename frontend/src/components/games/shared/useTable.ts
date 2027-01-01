import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useGameStore } from '../../../stores/gameStore';
import { useUserStore } from '../../../stores/userStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { sendGameAction } from '../../../services/gameService';
import { requestMicrophone } from '../../../services/microphoneService';
import { getSocket } from '../../../services/socketService';
import { showToast } from '../../common/Toast';
import type { GameAction, GameView } from '../../../types/game';
import type { Dialog, GameSpec, RoomProps, TableController } from '../types';
import { useMarks } from './useMarks';

const common: Record<string, string> = { lobby: '等待入座', countdown: '即将发牌', reveal: '确认身份', end: '本局结束' };

function interaction(game: GameView, spec: GameSpec) {
  if (game.me.ghost) return;
  if (game.phase === 'lobby') {
    const seats = Array.from({ length: game.options.size }, (_, i) => i + 1)
      .filter(n => !game.seats.some(s => s.no === n));
    if (seats.length) return { seats, verb: '换座' };
  }
  if (common[game.phase] || game.me.choice !== undefined) return undefined;
  return spec.targets(game);
}

function useTurnMic(game: GameView, connected: boolean) {
  const automatic = useGameStore(s => s.automatic);
  const blocked = useMediaStore(s => s.amIServerMuted || s.pushToTalk);
  const { grant } = game.audio;
  const eligible = connected && automatic && !blocked && !!grant && game.phase !== 'lobby' && !game.result;
  useEffect(() => {
    if (!eligible || document.hidden || useGameStore.getState().view?.audio.grant !== grant) return;
    if (useUserStore.getState().connectionState !== 'connected') return;
    void requestMicrophone(false, true);
  }, [eligible, grant]);

  useEffect(() => {
    function onChange() {
      const store = useGameStore.getState();
      if (document.hidden && store.automatic) void requestMicrophone(true);
      if (!document.hidden && getSocket()?.connected) getSocket()?.emit('game:sync', { roomId: game.roomId });
    }
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [game.roomId]);
}

function useKeys(table: TableController, cancel: () => void) {
  // Always read the latest targets, authority and command lock. Do not
  // cycle key listeners every time the level meters or clock update.
  const latest = useRef({ table, cancel });
  latest.current = { table, cancel };
  useEffect(() => {
    let holding = '';
    function release() {
      if (!holding) return;
      const grant = holding;
      holding = '';
      useGameStore.setState({ heldGrant: undefined });
      if (grant === useGameStore.getState().view?.audio.grant) void requestMicrophone(true);
    }
    function up(e: KeyboardEvent) { if (e.code === 'KeyV') release(); }
    function down(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (document.hidden || document.querySelector('[aria-modal="true"],.audio-popover')) return;
      const el = e.target as HTMLElement;
      if (el.isContentEditable || el.closest('input,textarea,select,[role="textbox"]')) return;
      const { table: current, cancel: clear } = latest.current;
      const { selected, mode, game, select, confirm, busy, handbook } = current;
      const media = useMediaStore.getState();
      if (e.code === 'KeyV' && !media.pushToTalk && !holding && game.audio.grant && media.isVoiceConnected &&
          !media.amIServerMuted && media.isMicMuted && !media.micOpening && !useGameStore.getState().automatic) {
        e.preventDefault();
        holding = game.audio.grant;
        useGameStore.setState({ heldGrant: holding });
        void requestMicrophone(false);
        return;
      }
      if (e.code === 'KeyH') {
        e.preventDefault();
        handbook();
        return;
      }
      if (e.key === 'Escape') { clear(); return; }
      if (!mode || busy) return;
      const list = mode.seats;
      function pickSeat(no: number) {
        // Keyboard selection also moves focus away from the previously
        // clicked toolbar action. Enter must never reopen that dialog.
        if (!mode?.binary) document.querySelector<HTMLButtonElement>(
          '.gt-seat[data-seat="' + no + '"] .gt-target')?.focus({ preventScroll: true });
        select(no);
      }
      if (/^[1-9]$/.test(e.key) && list.includes(Number(e.key))) {
        e.preventDefault();
        pickSeat(Number(e.key));
      } else if (/^Arrow(Left|Right|Down|Up)$/.test(e.key) && list.length) {
        e.preventDefault();
        const direction = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1;
        const i = selected === undefined ? (direction === 1 ? -1 : 0) : list.indexOf(selected);
        pickSeat(list[(i + direction + list.length) % list.length]);
      } else if (e.key === 'Enter' && selected !== undefined &&
          (!el.closest('button,a') || el.closest('.gt-target'))) {
        e.preventDefault();
        confirm();
      }
    }
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up, true);
    window.addEventListener('blur', release);
    window.addEventListener('pagehide', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
      window.removeEventListener('pagehide', release);
      document.removeEventListener('visibilitychange', release);
      release();
    };
  }, []);
}

const handheld = window.matchMedia('(orientation: portrait), (max-width: 1100px) and (pointer: coarse), (max-width: 1100px) and (max-height: 540px)');
function watchLayout(change: () => void) {
  handheld.addEventListener('change', change);
  return () => handheld.removeEventListener('change', change);
}

export function useTable({ game, voice, onShare }: RoomProps, spec: GameSpec) {
  const online = useUserStore(s => s.connectionState === 'connected');
  const compact = useSyncExternalStore(watchLayout, () => handheld.matches);
  const mobile = !!game.schema?.script && compact;
  const [dialog, open] = useState<Dialog | null>(null);
  useEffect(() => {
    open(prev => prev && ['menu','bag','roster','investigation'].includes(prev) ? null : prev);
  }, [mobile,game.phase]);
  const [reading, setReading] = useState(false);
  const [markSeat, setMarkSeat] = useState(0);
  const { marks, write } = useMarks(game);
  const [pick, setPick] = useState<{ epoch: number; no: number }>();
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const busy = !online || pending;
  const mode = interaction(game, spec);
  const selected = pick?.epoch === game.epoch && mode?.seats.includes(pick.no) ? pick.no : undefined;
  const status = game.phase === 'lobby' && game.seats.length === game.options.size ? '准备开局'
    : common[game.phase] ?? spec.phases[game.phase] ?? '等待结算';
  const guide = spec.guide(game);

  useTurnMic(game, voice.connected);
  async function send(command: GameAction) {
    if (sending.current || !online) return false;
    sending.current = true;
    setPending(true);
    try {
      await sendGameAction(game, command);
      setPick(undefined);
      return true;
    } catch (error) {
      if (useGameStore.getState().view?.id === game.id) {
        showToast(error instanceof Error ? error.message : '操作失败', 'warning');
      }
      return false;
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  function select(no: number) {
    if (!mode?.seats.includes(no) || busy) return;
    setPick(selected === no ? undefined : { epoch: game.epoch, no });
  }
  function confirm() {
    if (selected === undefined || !mode) return;
    const action = game.phase === 'lobby' ? 'move' : mode.invite ? 'invite' : 'choose';
    void send({ action, target: selected });
  }
  function mark(no: number) {
    if (no === game.me.no || !game.me.role || game.result) return;
    setMarkSeat(no);
    open('mark');
  }
  function cancel() {
    if (pick) setPick(undefined);
    else setReading(false);
  }
  const table: TableController = {
    game, spec, voice, status, guide, busy, selected, mode, marks, open, send, select, confirm, mark, mobile, dialog,
    share: onShare, handbook: () => setReading(v => !v),
  };
  useKeys(table, cancel);
  return { table, dialog, reading, markSeat, write, online };
}
