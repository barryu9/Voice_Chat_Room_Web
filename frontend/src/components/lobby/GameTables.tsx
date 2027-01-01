import { useId } from 'react';
import { ArrowUpRight, Dices, Ghost, LockKeyhole, Pencil, Trash2, UsersRound } from 'lucide-react';
import { readSeatKey } from '../../services/gameService';
import type { Channel } from '../../utils/constants';
import { gameCatalog } from '../../utils/gameCatalog';
import './gameTables.css';

interface Props {
  rooms: Channel[];
  userId: string | null;
  admin: boolean;
  onJoin: (id: string, watch?: boolean) => void;
  onPassword: (id: string, watch?: boolean) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
}

function TableCard({ room, userId, admin, onJoin, onPassword, onEdit, onDelete }: Omit<Props, 'rooms'> & { room: Channel }) {
  const details = useId();
  const { gameKind, table, name, roomId: id, hasPassword } = room;
  if (!gameKind || !Object.prototype.hasOwnProperty.call(gameCatalog,gameKind)) return null;
  const pack = gameCatalog[gameKind];
  const temporary = room.type === 'user';
  const managed = temporary && (admin || room.creatorUserId === userId);
  const full = !!table && table.taken >= table.size;
  const inGame = !!table && table.status !== 'open';
  const key = readSeatKey(id);
  const resume = inGame && !!key && !key.startsWith('ghost:');
  const blocked = !resume && (inGame || full);
  const action = resume ? '回座' : table?.status === 'end' ? '复盘中' : inGame ? '对局中' : full ? '已满座' : '入座';
  const join = hasPassword && !managed && !admin ? onPassword : onJoin;
  const enter = () => join(id, false);
  return <article className={'table-tile ' + gameKind} aria-label={name}>
    <div className="tile-info" id={details}>
      <span className="tile-count"><UsersRound aria-hidden size={14} />{table?.taken ?? 0} / {table?.size ?? room.maxUsers}
        <span className="sr-only">人</span>
        {hasPassword && <><LockKeyhole size={13} aria-hidden /><span className="sr-only">需密码</span></>}
        {temporary && ' · 临时'}{table?.practice && ' · 练习'}
      </span>
      <h3 className="tile-title">{name}</h3>
      <span className="tile-detail">{name !== pack.name ? pack.name + ' · ' : ''}{pack.hook}</span>
    </div>
    <button type="button" className="tile-enter" onClick={enter} disabled={blocked}
      title={action + ' · ' + name} aria-label={action + ' · ' + name} aria-describedby={details}>
      <span className="tile-play">{action}{!blocked && <ArrowUpRight size={18} aria-hidden />}</span>
    </button>
    {!!table?.watchLimit && !resume && <button type="button" className="tile-watch"
      aria-label={'观战 · ' + name} title="幽灵观战 · 只能听同场景，复盘可发言" onClick={() => join(id, true)}
      disabled={(table.watching ?? 0) >= table.watchLimit}>
      <Ghost size={15} />观战 {table.watching}/{table.watchLimit}</button>}
    {managed && <div className="tile-tools">
      <button onClick={() => onEdit(id)} aria-label={'编辑 ' + name} title="编辑游戏桌"><Pencil size={16} /></button>
      <button onClick={() => onDelete(id)} aria-label={'删除 ' + name} title="删除游戏桌"><Trash2 size={16} /></button>
    </div>}
  </article>;
}

export function GameTables({ rooms, ...props }: Props) {
  if (!rooms.length) return null;
  return <section className="mt-9" aria-labelledby="table-lobby-title">
    <h2 id="table-lobby-title" className="channel-section"><Dices aria-hidden />桌游大厅 <span>{rooms.length}</span></h2>
    <div className="table-tiles">{rooms.map(room => <TableCard key={room.roomId} room={room} {...props} />)}</div>
  </section>;
}
