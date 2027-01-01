import { Anchor, Check, DoorOpen, MessageCircle, X } from 'lucide-react';
import { SeatTile } from '../shared/SeatTile';
import { Timer } from '../shared/Primitives';
import type { BoardProps, GameSpec, TableController } from '../types';
import { harborManual } from './manual';
import './harbor.css';

function HarborBoard({ table, center }: BoardProps) {
  const { game } = table;
  const voyages = game.options.voyages ?? 0;
  return <div className="harbor-board">
    <section className="harbor-console">
      <div className="harbor-heading"><Anchor /><span>航次</span>
        <div className="harbor-route" aria-label={'当前航次 ' + game.round + ' / ' + voyages}>
          {Array.from({ length: voyages }, (_, i) => <span key={i} data-current={game.round === i + 1}
            data-past={i < game.round}>{i + 1}</span>)}
        </div>
      </div>
      {center}
    </section>
    <div className="harbor-crew" data-size={game.options.size}>
      {Array.from({ length: game.options.size }, (_, index) => <SeatTile key={index} table={table} no={index + 1} />)}
    </div>
  </div>;
}

function CabinActions({ table }: { table: TableController }) {
  const { game: { me }, busy, send } = table;
  const request = me.request;
  const incoming = request?.to === me.no;
  if (me.partner || request) return <div className="gt-actions">
    {request && <Timer until={request.expires} />}
    {incoming && <button className="gt-btn gt-primary" disabled={busy}
      onClick={() => send({ action: 'accept', target: request.from })}><Check />接受密谈</button>}
    <button className="gt-btn" disabled={busy} onClick={() => send({ action: 'dock' })}>
      {me.partner ? <><DoorOpen />返回甲板</> : <><X />{incoming ? '拒绝' : '撤回邀请'}</>}
    </button>
  </div>;
  return <p className="gt-sub"><MessageCircle size={15} />密谈需双方同意，结束时自动回桌。</p>;
}

const verbs: Record<string, string> = { smuggle: '干扰', beacon: '观测', customs: '稽查' };
export const harbor: GameSpec = {
  Board: HarborBoard, manual: harborManual,
  columns: 2, icons: { smuggle: 0, beacon: 1, customs: 2, sailor: 3 },
  phases: { watch: '夜间值守', port: '甲板交流', nominate: '公开提名', case: '发起质询',
    defend: '船员答辩', verdict: '离船表决', bulletin: '航次公报' },
  dark: game => game.phase === 'watch' || game.phase === 'reveal',
  roundName: game => game.round ? '航次 ' + game.round + ' / ' + game.options.voyages : '候船厅',
  progress: game => game.round === game.options.voyages ? '最后一航次' : '当前航次　' + game.round + ' / ' + game.options.voyages,
  guide(game) {
    const { me, speaker, phase } = game;
    if (speaker) return (speaker === me.no ? '轮到你' : speaker + ' 号') +
      (phase === 'case' ? '质询 ' + me.nominee + ' 号' : '为自己答辩');
    if (phase === 'watch') {
      if (!me.targets?.length) return '海雾正浓，请等待入港。';
      return me.role?.skill === 'beacon' ? '选一席，观测其两侧的存活船员。'
        : me.role?.skill === 'smuggle' ? '选择干扰对象，使其情报失真。' : '选一名船员，查明其阵营。';
    }
    if (phase === 'port') {
      if (me.partner) return '正在与 ' + me.partner + ' 号密谈，只有双方能互听。';
      if (me.request) return me.request.to === me.no ? me.request.from + ' 号邀请你密谈' : '等待 ' + me.request.to + ' 号接受邀请';
      return '公开讨论，或选择一名在线船员密谈。';
    }
    if (phase === 'nominate') return '选择一名船员接受质询，或放弃提名。';
    if (phase === 'verdict') return '是否让 ' + me.nominee + ' 号离船？须获存活席位过半赞成。';
    return game.log[game.log.length - 1] ?? '';
  },
  targets({ phase, me, seats }) {
    if (phase === 'port' && !me.partner && !me.request && seats.some(s => s.no === me.no && s.voice && s.alive)) {
      const others = seats.filter(s => s.no !== me.no && s.alive && s.voice && s.online).map(s => s.no);
      if (others.length) return { seats: others, verb: '邀请密谈', invite: true };
    }
    if (!me.targets?.length) return;
    if (phase === 'verdict') return { seats: [0, 1], binary: ['反对', '赞成'], verb: '表决' };
    const night = phase === 'watch';
    return { seats: me.targets.filter(n => n > 0), verb: night ? verbs[me.role?.skill ?? ''] : '提名',
      skip: night ? '跳过' : '不提名' };
  },
  SpecialAction({ table }) {
    return table.game.phase === 'port' ? <CabinActions table={table} /> : null;
  },
  options: o => '共 ' + (o.roles.reduce((n, r) => n + (r.skill === 'smuggle' ? r.count : 0), 0) + (o.extraVoyages ?? 2))
    + ' 航次 · 存活席位过半赞成才离船',
  ExtraRules({ options, change }) {
    return <div className="gt-checks">
      <label>航次上限为初始走私者人数加
        <select aria-label="额外航次" value={options.extraVoyages ?? 2}
          onChange={e => change({ ...options, extraVoyages: Number(e.target.value) })}>
          {[1, 2, 3].map(n => <option key={n} value={n}>{n} 航次</option>)}
        </select>
      </label>
    </div>;
  },
};
