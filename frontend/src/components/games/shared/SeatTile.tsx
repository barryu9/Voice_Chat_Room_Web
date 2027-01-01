import { Check, CircleHelp, Crown, Flag, Mic, Plus, Radio, WifiOff } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useRoomStore } from '../../../stores/roomStore';
import { useMediaStore } from '../../../stores/mediaStore';
import { Emblem } from './Primitives';
import type { TableController } from '../types';

export function SeatTile({ table, no, style }: { table: TableController; no: number; style?: CSSProperties }) {
  const { game, selected, select, mode, marks, mark, busy } = table;
  const seat = game.seats.find(s => s.no === no);
  const self = no === game.me.no;
  const talking = useRoomStore(s => !!seat && s.activeSpeakers.has(seat.userId));
  const local = useMediaStore(s => self && s.isVoiceConnected && !s.isMicMuted && s.myAudioLevel > s.noiseGateThreshold);
  const enabled = !!mode?.seats.includes(no) && !mode.binary && !busy;
  const preparing = ['lobby', 'countdown'].includes(game.phase);
  const flag = marks[no];
  const marked = flag?.role || flag?.note || '';
  const canMark = !!game.me.role && !!seat && !self && !game.result;
  const role = game.result?.roles.find(r => r.no === no)?.role;
  const character = game.me.drama?.players?.find(p => p.no === no)?.character;
  const name = character && game.schema?.script?.cast.find(c => c.id === character)?.name;
  const status = !seat ? '空座' : !seat.online ? '离线' : role ? role.name
    : game.speaker === no ? '发言中' : !seat.alive ? '出局'
    : preparing && seat.ready ? '已准备' : seat.bot ? '练习席' : seat.voice ? '语音在线' : '未连麦';
  const confirmed = game.me.drama?.concluded?.includes(no);
  const title = no + ' 号 · ' + (seat?.nickname ?? '空座') + (seat ? ' · ' + status : '') +
    (confirmed ? ' · 已确认结束讨论' : '');
  const footer = (name && role ? name + ' · ' + role.side : name) ?? role?.name ?? (seat?.bot ? '练习' : self ? '我' : '');
  const label = (enabled ? (game.phase === 'lobby' ? '换到 ' : '选择 ') : canMark ? '标注 ' : '') + title + (name ? ' · ' + name : '');
  return <div className="gt-seat" style={style} data-seat={no} data-state={seat ? !seat.alive ? 'out' : 'taken' : 'free'}
    data-self={self} data-bot={seat?.bot} data-ready={preparing && seat?.ready} data-turn={game.speaker === no}
    data-speaking={talking || local} data-selected={selected === no} data-option={enabled}>
    <button type="button" className="gt-target" title={label}
      aria-pressed={enabled ? selected === no : undefined} aria-disabled={!enabled && !canMark}
      onClick={() => { if (enabled) select(no); else if (canMark) mark(no); }}
      onContextMenu={e => { if (canMark) { e.preventDefault(); mark(no); } }}>
      <span className="gt-portrait" aria-hidden>
        {character ? <Emblem spec={table.spec} skill={character} /> : seat ? <span className="gt-person" style={{
          backgroundPosition: ((no - 1) % 4) * (100 / 3) + '% ' + Math.floor((no - 1) / 4) * 50 + '%',
        }} /> : <Plus />}
        {seat && game.owner === no && preparing && <Crown className="gt-crown" />}
        {selected === no && <span className="gt-check"><Check /></span>}
      </span>
      <span className="gt-nameplate">
        <span className="gt-no">{String(no).padStart(2, '0')}</span>
        <span className="gt-name">{seat?.nickname ?? '空座'}</span>
        {seat && <span className="gt-seat-sign" aria-hidden>
          {!seat.online ? <WifiOff /> : preparing && seat.ready ? <Check /> :
            game.speaker === no || talking || local ? <Radio /> : seat.voice ? <Mic /> : null}
        </span>}
      </span>
      {seat && <span className="gt-badge" data-concluded={confirmed}>
        {game.speaker === no ? '发言' : !seat.alive && !role ? '出局' : footer}
        {confirmed && <span className="dr-confirmed"><Check />已确认</span>}
      </span>}
      <span className="sr-only">{status}{enabled ? game.phase === 'lobby' ? '，换到此座位' : '，选为目标' : canMark ? '，标注身份' : ''}</span>
    </button>
    {canMark && <button className="gt-pin" title={marked ? [flag.role, flag.note].filter(Boolean).join(' · ') : '标注 ' + no + ' 号身份'}
      aria-label={'标注 ' + no + ' 号身份' + (marked ? ' · ' + marked : '')}
      type="button" data-marked={!!marked} onClick={() => mark(no)}>
      {marked ? <><Flag /><span>{marked}</span></> : <CircleHelp />}
    </button>}
  </div>;
}
