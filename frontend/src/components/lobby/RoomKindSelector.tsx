import type { GameKind } from '../../types/game';
import { gameCatalog, gameKinds } from '../../utils/gameCatalog';

interface Props {
  kind: GameKind | '';
  limit: number;
  onChange: (value: GameKind | '') => void;
}

export function RoomKindSelector({ kind, limit, onChange }: Props) {
  return <label className="block space-y-1.5">
    <span className="text-xs text-gray-400">房间类型</span>
    <select aria-label="房间类型" value={kind} onChange={e => onChange(e.target.value as GameKind | '')}
      className="w-full bg-gray-800/60 border border-gray-600/50 rounded-lg px-2 h-8 text-sm text-white">
      <option value="">语音聊天</option>
      {gameKinds.map(id => {
        const game = gameCatalog[id];
        const max = Math.min(limit, game.max);
        return <option key={id} value={id} disabled={max < game.min}>
          {(id === 'mystery' || id === 'inn' || id === 'campus') && '剧本杀 · '}{game.name} · {max < game.min ? '至少 ' + game.min + ' 人' :
            max === game.min ? max + ' 人' : game.min + '–' + max + ' 人'}
        </option>;
      })}
    </select>
  </label>;
}
