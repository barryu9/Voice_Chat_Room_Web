import { AudioLines, Headphones, LockKeyhole, Mic, PhoneOff, Radio, Signal, UsersRound, Zap } from 'lucide-react';
import { useGameStore } from '../../../stores/gameStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { requestMicrophone } from '../../../services/microphoneService';
import type { TableController } from '../types';
import { Tool } from './Primitives';

const scopes = { public: '全桌', team: '阵营密谈', pair: '双人密谈', floor: '个人发言', listen: '仅旁听', locked: '系统闭麦', scene: '同场景' };

export function VoiceBar({ table }: { table: TableController }) {
  const { game, voice, open } = table;
  const { mode } = game.audio;
  const auto = useGameStore(s => s.automatic);
  const ptt = useMediaStore(s => s.pushToTalk);
  const muted = useMediaStore(s => s.isMicMuted);
  const restricted = useMediaStore(s => s.amIServerMuted);
  const canAuto = voice.connected && !restricted && !ptt && !game.result && !game.me.ghost;
  const caption = !voice.connected ? '未加入语音' : restricted ? '已禁言' :
    (game.audio.grant ? (muted ? '静音 · ' : '发言 · ') : '') + scopes[mode];
  function toggleAuto() {
    if (auto) void requestMicrophone(true);
    else if (canAuto) useGameStore.getState().setAutomatic(true);
  }
  const autoHint = ptt ? '关闭按住说话后可用' : auto ? '关闭本局自动开麦并静音' :
    '本局自动开麦，获得发言权时开启，手动静音可随时取消';
  return <div className="gt-mixer">
    <div className="gt-scope" aria-live="polite" data-live={voice.connected && !muted}>
      {!game.audio.grant || restricted ? <LockKeyhole /> : muted ? <Headphones /> : <Radio />}
      <span>{caption}</span>
    </div>
    <div className="gt-audio">{voice.controls}</div>
    {voice.connected && <Tool title={autoHint} active={auto} disabled={!canAuto} onClick={toggleAuto} accent="gt-auto">
      <Zap /><span>自动开麦</span></Tool>}
    {voice.connected && <Tool title="通话质量诊断" onClick={voice.diagnose} accent="gt-diagnose"><Signal /></Tool>}
    <Tool title="语音成员与独立音量" onClick={() => open('members')}><UsersRound /></Tool>
    {voice.connected || voice.reconnecting
      ? <Tool title={voice.reconnecting ? '取消重连' : '断开语音'} onClick={voice.leave} accent="gt-danger">
        <PhoneOff /></Tool>
      : <Tool title="接入语音" disabled={voice.connecting} onClick={voice.join} accent="gt-connect">
        {voice.connecting ? <AudioLines /> : <Mic />}</Tool>}
  </div>;
}
