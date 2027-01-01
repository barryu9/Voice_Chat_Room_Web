import { SeatTile } from '../shared/SeatTile';
import { Emblem } from '../shared/Primitives';
import type { BoardProps, GameSpec } from '../types';
import { moonManual } from './manual';
import './moon.css';

function MoonBoard({ table, center }: BoardProps) {
  const { game, spec } = table;
  const size = game.options.size;
  // A flattened ellipse leaves the campfire and phase panel clear. Rotate
  // by half a slot on even tables so no seat sits over the central crest.
  return <div className="moon-board" data-size={size}>
    <div className="moon-orbit" aria-hidden />
    <div className="moon-center">
      <Emblem spec={spec} skill="moon" />
      {center}
    </div>
    {Array.from({ length: size }, (_, i) => {
      const angle = 2 * Math.PI * (i + (size % 2 ? 0 : .5)) / size;
      const x = Math.sin(angle);
      const y = Math.cos(angle);
      // Leave room for both nameplates on the narrow diagonals. The
      // two outer seats on each side also need vertical touch clearance.
      const diagonal = size === 12 && Math.abs(Math.abs(x) - Math.SQRT1_2) < .01;
      return <SeatTile table={table} key={i} no={i + 1} style={{
        left: (50 + (diagonal ? 38.5 : 43.5) * x) + '%',
        top: (50 - (size === 12 && Math.abs(y) < .8 ? 40.5 : 37) * y) + '%',
      }} />;
    })}
  </div>;
}

const verbs: Record<string, string> = { hunt: '袭击', see: '查验', track: '跟踪', guard: '守护' };
const phases: Record<string, string> = {
  night: '月下行动', dawn: '晨曦公告', speech: '篝火发言', vote: '村民投票',
  plea: '平票申辩', runoff: '平票复投', farewell: '最后留言', outcome: '放逐结果',
};

export const moon: GameSpec = {
  Board: MoonBoard, phases, manual: moonManual,
  icons: { hunt: 0, see: 1, guard: 2, track: 3, rest: 4, moon: 5 },
  columns: 3,
  dark: game => ['night', 'reveal', 'countdown', 'lobby'].includes(game.phase),
  roundName: game => game.round ? '第 ' + game.round + ' 轮' : '松林营地',
  progress: game => '连续无人出局　' + (game.me.stale ?? 0) + ' / ' + (game.options.drawAfter ?? 3) + ' 轮',
  guide(game) {
    const { me, phase, speaker } = game;
    if (speaker) return speaker === me.no ? '轮到你了，说完可以提前过麦。' : '请听 ' + speaker + ' 号发言';
    if (phase === 'night') {
      if (!me.targets?.length) return '天亮前请静候，夜间行动同时结算。';
      if (me.role?.skill === 'hunt') return '与同伴商议，选择一位非同伴。';
      return '选择一位玩家' + (verbs[me.role?.skill ?? ''] || '行动') + '，天亮结算。';
    }
    if (phase === 'vote') return '选择一位玩家放逐，或弃票。';
    if (phase === 'runoff') return '仅可投平票席位，再平票则无人出局。';
    return game.log[game.log.length - 1] ?? '';
  },
  targets({ me, phase }) {
    if (!me.targets?.length) return;
    const night = phase === 'night';
    const verb = night ? verbs[me.role?.skill ?? ''] : '投票';
    return { seats: me.targets.filter(n => n > 0), verb, skip: night ? '跳过' : '弃票' };
  },
  options: o => [o.runoff ? '平票申辩后复投' : '平票无人出局', o.farewell ? '放逐可留遗言' : '无遗言',
    '连续 ' + (o.drawAfter ?? 3) + ' 轮无人出局则平局'].join(' · '),
  ExtraRules({ options, change }) {
    return <div className="gt-checks">
      <label><input type="checkbox" checked={options.runoff} onChange={e => change({ ...options, runoff: e.target.checked })} />平票申辩并复投</label>
      <label><input type="checkbox" checked={options.farewell} onChange={e => change({ ...options, farewell: e.target.checked })} />放逐后留遗言</label>
      <label>连续无人出局
        <select aria-label="平局所需轮数" value={options.drawAfter ?? 3}
          onChange={e => change({ ...options, drawAfter: Number(e.target.value) })}>
          {[2, 3, 4, 5].map(n => <option key={n} value={n}>{n} 轮</option>)}
        </select>判平局
      </label>
    </div>;
  },
};
