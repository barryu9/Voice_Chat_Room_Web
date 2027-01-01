import { useId } from 'react';
import { ArrowUpRight, Dices, LockKeyhole, Pencil, Trash2, UsersRound } from 'lucide-react';
import { readSeatKey } from '../../services/gameService';
import type { Channel } from '../../utils/constants';
import { gameCatalog } from '../../utils/gameCatalog';
import './gameTables.css';

interface Props {
  rooms: Channel[];
  userId: string | null;
  admin: boolean;
  onJoin: (id: string) => void;
  onPassword: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
}

function TableCard({ room, userId, admin, onJoin, onPassword, onEdit, onDelete }: Omit<Props, 'rooms'> & { room: Channel }) {
  const details = useId();
  const { gameKind, table, name, roomId: id, hasPassword } = room;
  if (!gameKind) return null;
  const pack = gameCatalog[gameKind];
  const temporary = room.type === 'user';
  const managed = temporary && (admin || room.creatorUserId === userId);
  const full = !!table && table.taken >= table.size;
  const inGame = !!table && table.status !== 'open';
  const resume = inGame && !!readSeatKey(id);
  const blocked = !resume && (inGame || full);
  const action = resume ? '回座' : table?.status === 'end' ? '复盘中' : inGame ? '对局中' : full ? '已满座' : '入座';
  const enter = () => (hasPassword && !managed && !admin ? onPassword : onJoin)(id);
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
