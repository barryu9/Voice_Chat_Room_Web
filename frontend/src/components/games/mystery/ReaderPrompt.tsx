import { CheckCheck, Mic, MicOff, SkipForward } from 'lucide-react';
import type { TableController } from '../types';
import { Timer } from '../shared/Primitives';
import { useMediaStore } from '../../../stores/mediaStore';
import { requestMicrophone } from '../../../services/microphoneService';
import './reader.css';

function useReaderMic(table:TableController) {
  const muted = useMediaStore(s => s.isMicMuted);
  const blocked = useMediaStore(s => s.amIServerMuted);
  const opening = useMediaStore(s => s.micOpening);
  const ptt = useMediaStore(s => s.pushToTalk);
  const {game,voice} = table;
  const label = !voice.connected ? '接入后朗读' : blocked ? '已被禁言' : ptt ? '按住说话键朗读' :
    opening ? '正在开麦' : muted ? '开麦朗读' : '已开麦';
  return { label, muted, disabled:voice.connecting || (voice.connected && (blocked || opening || ptt || !game.audio.grant)),
    toggle:() => voice.connected ? void requestMicrophone(!muted) : voice.join() };
}

export function ReaderPrompt({table}:{table:TableController}) {
  const {game,busy,send} = table;
  const actor = game.seats.find(s => s.no===game.speaker);
  const mine = actor?.no===game.me.no;
  const mic = useReaderMic(table);
  return <div className="dr-reader-prompt" data-mine={mine}>
    <strong role="status">{mine ? '轮到你朗读' : actor ? actor.no+' 号 · '+actor.nickname+' 朗读' : '字幕演出'}</strong>
    <Timer until={game.until}/>
    {mine && <>
      <button type="button" className="gt-btn" disabled={mic.disabled} onClick={mic.toggle}
        title={mic.muted ? mic.label : '点击静音'} data-live={!mic.muted}>
        {mic.muted ? <MicOff /> : <Mic />}{mic.label}
      </button>
      <button className="gt-btn gt-primary" disabled={busy} onClick={() => send({action:'finishLine'})}>
        <CheckCheck />结束朗读
      </button>
      <button className="gt-btn" disabled={busy} title="交给下一句" onClick={() => send({action:'skipLine'})}>
        <SkipForward />跳过
      </button>
    </>}
  </div>;
}
