import { useEffect, useState } from 'react';
import { ArrowLeft, Bell, BellOff, BookOpen, ChevronRight, LogOut, NotebookTabs, ScrollText, Settings2, Share2 } from 'lucide-react';
import { useRoomStore } from '../../stores/roomStore';
import { useSoundStore } from '../../stores/soundStore';
import { gameCatalog } from '../../utils/gameCatalog';
import { UserGrid } from '../room/UserGrid';
import { games } from './registry';
import { useTable } from './shared/useTable';
import { Timer, Tool, DialogBox } from './shared/Primitives';
import { TurnPanel } from './shared/TurnPanel';
import { TableRules } from './shared/TableRules';
import { MenuButton, PlayMenu } from './mystery/PlayMenu';
import { Evidence } from './mystery/Journal';
import { Handbook, type Section } from './shared/Handbook';
import { CardTrigger, PrivateCard, RecordBook } from './shared/PrivateCard';
import { VoiceBar } from './shared/VoiceBar';
import { MarkEditor } from './shared/MarkEditor';
import { Atmosphere } from './mystery/Atmosphere';
import type { RoomProps } from './types';
import './game.css';
import './mystery/mobile.css';

function Sounds() {
  const phase = useSoundStore(s => s.enabled.tablePhase);
  const alert = useSoundStore(s => s.enabled.tableAlert);
  const toggle = useSoundStore(s => s.toggle);
  const muted = !phase && !alert;
  return <Tool title={muted ? '开启桌游提示音' : '关闭桌游提示音'} onClick={() => {
    if (phase === !muted) toggle('tablePhase');
    if (alert === !muted) toggle('tableAlert');
  }}>{muted ? <BellOff /> : <Bell />}</Tool>;
}

export default function GameRoom(props: RoomProps) {
  const { game, channel, onLeave } = props;
  const spec = games[game.kind];
  const { table, dialog, reading, markSeat, write, online } = useTable(props, spec);
  const [page, setPage] = useState<{initial:Section; revision:number}>({initial:'play',revision:0});
  const { mobile } = table;
  const footerMenu = mobile && ['opening','read','scene'].includes(game.phase);
  const showHeader = !footerMenu && (!mobile || game.phase !== 'explore');
  const roomNotice = useRoomStore(s => s.notification);
  const { Board, Rules = TableRules, Identity = PrivateCard } = spec;
  const title = gameCatalog[game.kind].name;
  const sub = channel?.name && channel.name !== title ? channel.name : game.round ? '' : spec.roundName(game);
  const close = () => table.open(null);
  const live = !game.me.ghost && (!!game.me.role || game.phase === 'opening') && !game.result;
  const leave = () => live ? table.open('leave') : onLeave();
  const showRecord = () => table.open(game.result ? 'complete' : 'record');
  const myTurn = game.speaker === game.me.no || game.me.request?.to === game.me.no;

  useEffect(() => {
    // Never leave the identity dialog exposed in a hidden tab, and close
    // action-only dialogs when their target is no longer valid.
    if (dialog !== 'identity') return;
    const hide = () => { if (document.hidden) table.open(null); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [dialog, table.open]);

  return <div className="game-viewport"><main className={'gt gt-' + game.kind + (game.schema?.script && game.kind !== 'mystery' ? ' gt-mystery' : '')} data-mobile={mobile} data-dark={spec.dark(game)} data-reading={reading}
    data-phase={game.phase} aria-label={title + '游戏桌'}>
    <div className="gt-scene" aria-hidden />
    <div className="gt-main" data-header={showHeader}>
      {showHeader && <header className="gt-header">
        <Tool title="离开游戏桌" onClick={leave} disabled={!online} accent="gt-exit"><ArrowLeft /></Tool>
        <div className="gt-brand">
          <strong>{title}</strong>
          {sub && <span>{sub}</span>}
        </div>
        <div className="gt-day">
          {game.round > 0 ? spec.roundName(game) : game.options.size + ' 人局'}
          {game.seats.some(s => s.bot) && <span>练习</span>}
        </div>
        <div className="gt-tools">
          {mobile ? <MenuButton table={table} /> : <>
            {game.schema?.script && <Atmosphere game={game} />}
            <Sounds />
            <Tool title="本桌房规" onClick={() => table.open('rules')}><Settings2 /></Tool>
            <Tool title="分享游戏桌" onClick={props.onShare}><Share2 /></Tool>
            <Tool title={game.result ? '查看复盘' : '公开记录'} onClick={showRecord}><ScrollText /></Tool>
            <Tool title="游戏手册" onClick={table.handbook} active={reading} accent="gt-manual">
              <BookOpen /><span>手册</span></Tool>
          </>}
        </div>
      </header>}
      <section className="gt-arena" aria-label="玩家座位和行动">
        <Board table={table} center={<TurnPanel table={table} />} />
        {(!online || roomNotice) && <aside role="status" className="gt-notice">
          {online ? roomNotice : '连接已断开，正在尝试回座…'}
        </aside>}
      </section>
      <footer className="gt-footer">
        <div className="gt-local">
          {footerMenu && <MenuButton table={table} />}
          <span className="gt-me">{game.me.ghost ? '幽灵观战' : game.me.no + ' 号席'}</span>
          {mobile ? <><Atmosphere game={game} /><Sounds /></> : <CardTrigger table={table} />}
          {!live && !game.result && !game.me.ghost && <span className="gt-help">{game.owner === game.me.no ? '桌主' : '玩家'}</span>}
          {!mobile && game.me.role && !game.result && <Tool title="查看个人线索" accent="gt-notes" onClick={() => table.open('identity')}><NotebookTabs /></Tool>}
        </div>
        <div className="gt-live" data-mine={myTurn}>
          <span>{game.speaker ? game.speaker + ' 号发言' : table.status}</span>
          <Timer until={game.until} />
        </div>
        <VoiceBar table={table} />
      </footer>
    </div>
    <Handbook key={page.revision} initial={page.initial} table={table} visible={reading} />
    {dialog === 'menu' && <PlayMenu table={table} leave={leave} showRecord={showRecord}
      showPage={initial => {
        close();
        setPage(old => ({initial, revision:old.revision + 1}));
        if (!reading) table.handbook();
      }} />}
    {dialog === 'bag' && game.phase !== 'explore' && <DialogBox title="随身记录" close={close}>
      <Evidence table={table} />
    </DialogBox>}
    {dialog === 'rules' && <Rules table={table} />}
    {dialog === 'identity' && <Identity table={table} />}
    {(dialog === 'complete' || dialog === 'record') && <RecordBook table={table} complete={dialog === 'complete'} />}
    {dialog === 'mark' && live && <MarkEditor table={table} seat={markSeat} save={write} />}
    {dialog === 'members' && <DialogBox title="语音成员与独立音量" close={close} variant="gt-members">
      <div className="glass-panel p-4"><UserGrid hideChat /></div>
    </DialogBox>}
    {dialog === 'leave' && <DialogBox title="要离开本局吗？" close={close}>
      <p>{game.seats.filter(s => !s.bot && s.online).length === 1
        ? '你是最后一位在线玩家。主动离开会结束本局。'
        : '你离开后对局仍会继续，轮到你时将按超时规则处理。'}</p>
      <div className="gt-actions">
        <button className="gt-btn" onClick={close}><ChevronRight />继续游玩</button>
        <button className="gt-btn gt-danger" disabled={!online} onClick={onLeave}><LogOut />确认离桌</button>
      </div>
    </DialogBox>}
  </main></div>;
}
