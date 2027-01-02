import { showToast } from '../../common/Toast';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Check, Clock, FileKey, Film, MapPin, Notebook, ShieldQuestion, Sparkles, Ticket } from 'lucide-react';
import type { GameOptions } from '../../../types/game';
import type { TableController } from '../types';
import { StoryText } from './StoryText';
import { Bag } from './Bag';
import { DialogBox, Emblem } from '../shared/Primitives';

type Props = { table: TableController };
export function CaseRules({ table }: Props) {
  const { game, open, busy, send } = table;
  const [draft, change] = useState<GameOptions>();
  const [error, warn] = useState('');
  const editable = game.owner === game.me.no && game.phase === 'lobby';
  const value = editable && draft ? draft : game.options;
  const count = game.seats.filter(s => !s.bot).length;
  const close = () => open(null);
  const schema = game.schema;
  if (!schema?.script) return null;
  function duration(s:number) {
    return s < 60 ? s + ' 秒' : Math.floor(s/60)+' 分'+(s%60 ? s%60+' 秒' : '');
  }
  async function save() {
    const invalid = schema?.clocks.find(c => !Number.isInteger(value.clocks[c.key]) ||
      value.clocks[c.key] < c.min || value.clocks[c.key] > c.max);
    if (invalid) return warn(invalid.title + '需设为 ' + invalid.min + ' 至 ' + invalid.max + ' 秒');
    if (await send({ action: 'configure', options: value })) {
      showToast('房规已应用，本机下次开同一剧本时沿用', 'success');
      close();
    }
  }
  return <DialogBox title="本桌房规" close={close} variant="dr-rules">
    <h3><Film />{schema.script.title} · {game.kind === 'campus' ? '中等难度' : game.kind === 'inn' ? '进阶本' : '新手本'}</h3>
    <fieldset disabled={!editable || busy}>
      <label>游戏人数<select aria-label="游戏人数" value={value.size}
        onChange={e => change({ ...value, size: Number(e.target.value) })}>
        {schema.presets.map(p => <option key={p.size} value={p.size} disabled={p.size < count}>{p.size} 人局</option>)}
      </select></label>
      <p>{schema.script.cast.slice(0, value.size).map(p => p.name).join(' · ')}</p>
      {schema.clocks.map(c => <label key={c.key}>{c.title} <small>{duration(c.min)}–{duration(c.max)}</small>
        <input type="number" aria-label={c.title} min={c.min} max={c.max} value={value.clocks[c.key] || ''}
          onChange={e => change({ ...value, clocks: { ...value.clocks, [c.key]: Number(e.target.value) } })} />
        秒
      </label>)}
      <p>探索和讨论可申请加时 3 分钟，存活玩家过半同意即可。全桌每 2 分钟可发起一次。</p>
      <label>剧情演出与集合过场自由开麦<input type="checkbox" checked={!!value.stageTalk}
        onChange={e => change({...value,stageTalk:e.target.checked})} /></label>
      <label>读本期间自由开麦<input type="checkbox" checked={!!value.readTalk}
        onChange={e => change({...value,readTalk:e.target.checked})} /></label>
      <p>演出包括开幕、每幕剧情和集合过场。开启后，存活玩家可自由交谈，台词仍由朗读者推进。幽灵和出局者仅旁听。</p>
      <label>隐藏调查完成标记<input type="checkbox" checked={!!value.hideChecked}
        onChange={e => change({...value,hideChecked:e.target.checked})} /></label>
      {game.kind !== 'mystery' && <label>答错三次可查看解法<input type="checkbox" checked={value.puzzleHelp !== false}
        onChange={e => change({...value,puzzleHelp:e.target.checked})} /></label>}
      {schema.script.votes.length ? <label>第 {schema.script.votes.join('、')} 幕后可投票<input type="checkbox" checked={!!value.interim}
        onChange={e => change({ ...value, interim: e.target.checked })} /></label> : <p>本剧本只在最后一幕投票。</p>}
    </fieldset>
    {editable ? <>
      <p>本机分剧本记忆房规。修改会取消换角请求、练习席和准备状态。</p>
      {error && <p role="alert">{error}</p>}
      <div className="gt-actions">
        <button className="gt-btn" disabled={busy} onClick={() => {
          change(schema.presets.find(p => p.size === value.size)!);
          warn('');
        }}>恢复推荐</button>
        <button className="gt-btn gt-primary" disabled={busy} onClick={save}>应用房规</button>
      </div>
    </> : <p>开局前由桌主设置，最后一幕一定会投票。</p>}
  </DialogBox>;
}

export function CastPage({ table }: Props) {
  const { game, spec } = table;
  return <>
    <h3>角色图鉴</h3>
    <p>探索时可以看到每人的角色。阵营、秘密和个人任务只发给本人。</p>
    {game.schema?.script?.cast.map((c, i) => <div className="dr-cast-member" key={c.id}>
      <Emblem spec={spec} skill={c.id} />
      <section><strong>{c.name} · {c.job}</strong>{i >= game.options.size && <small>本局未登场</small>}
        <p>{c.bio}</p>{c.ability && <small>专长 · {c.ability}</small>}</section>
    </div>)}
  </>;
}

export function CaseFinal({ table }: Props) {
  const end = table.game.me.drama?.resolution;
  if (!end) return null;
  return <section className="dr-final">
    <h3>{end.title}</h3><p>{end.story}</p>
    <p>{end.culprit} 号 · 凶手{end.tasks && ' · 选做任务 ' + end.tasks.filter(t => t.done).length + ' / ' + end.tasks.length}</p>
    {end.tasks?.map(t => <p key={t.label}>{t.done ? '已完成' : '未完成'} · {t.label}</p>)}
    <details><summary>查看完整真相</summary>{end.truth.map(t => <p key={t}>{t}</p>)}</details>
  </section>;
}

export function Evidence({ table }: Props) {
  const drama = table.game.me.drama;
  return <div className="dr-evidence">
    <Bag table={table} />
    {drama?.recap?.slice().reverse().map(r => <details key={r.title}>
      <summary>回看演出 · {r.title}</summary>
      {r.lines.map(([when, text], i) => <p key={i}><strong>{when}</strong>　<StoryText table={table}>{text}</StoryText></p>)}
    </details>)}
    {drama?.reports?.slice().reverse().map(r => <div key={r.round}><h4>第 {r.round} 幕 · 讨论引子</h4><p>{r.text}</p></div>)}
  </div>;
}

export function ScriptPages({ table, initial = 0 }: Props & { initial?: number }) {
  const { game, spec } = table;
  const [tab, select] = useState(initial);
  const page = useRef<HTMLDivElement>(null);
  const offsets = useRef<number[]>([]);
  useLayoutEffect(() => {
    const el = page.current;
    if (el) el.scrollTop = offsets.current[tab] ?? 0;
  }, [tab]);
  const file = game.me.drama?.profile;
  const role = game.me.role;
  const cast = game.schema?.script?.cast.find(c => c.id === role?.skill);
  if (!file || !role || !cast) return null;
  const tabs = [
    ['经历', BookOpen], ['时间线', Clock], ['任务', ShieldQuestion], ['背包', Notebook],
  ] as const;
  const bio = <div className="dr-bio">
    <Emblem skill={role.skill} spec={spec}/>
    <div><h3>{role.name} <small>{cast.job} · {role.side}</small></h3>
      <p className="gt-objective">胜利条件 · {game.objectives.find(o => o.side === role.side)?.text}</p></div>
  </div>;
  return <div className="dr-journal">
    {!table.mobile && bio}
    <nav aria-label="私人剧本">
      {tabs.map(([name, Icon], i) => <button key={name} aria-pressed={tab === i} onClick={() => select(i)}>
        <Icon />{name}{i === 3 && !!game.me.drama?.evidence?.length && <b>{game.me.drama.evidence.length}</b>}
      </button>)}
    </nav>
    <div className="dr-pages" key={tab} tabIndex={0} ref={page}
      onScroll={e => { offsets.current[tab] = e.currentTarget.scrollTop; }}>
      {table.mobile && tab === 0 && bio}
      {tab === 0 && <><button className="dr-relations" onClick={e => e.currentTarget.parentElement?.querySelector('h4.dr-head')?.scrollIntoView({block:'start'})}>
          <BookOpen />我眼中的他们 · {file.impressions.length} 人 ↓</button>
        {file.story.split('\n').map((line,i) => <Fragment key={i}>
          {file.headings?.[i] && <h4>{file.headings[i]}</h4>}
          <p><StoryText table={table}>{line}</StoryText></p>
        </Fragment>)}
        <h4><FileKey />你的秘密</h4><p><StoryText table={table}>{file.secret}</StoryText></p>
        <h4 className="dr-head"><BookOpen />我眼中的他们</h4>
        {file.impressions.map(p => {
          const other = game.schema!.script!.cast.find(c => c.id === p.character)!;
          return <div key={p.no} className="dr-impression"><Emblem spec={spec} skill={p.character} />
            <div><strong>{p.no} 号 · {other.name} · {other.job}</strong><p><StoryText table={table}>{p.text}</StoryText></p></div>
          </div>;
        })}
        <button className="dr-relations" onClick={() => page.current?.scrollTo({top:0})}>回到经历开头 ↑</button>
      </>}
      {tab === 1 && <>{file.timeline.map(([when, what]) => <div className="dr-when" key={when}>
        <b>{when}</b><p><StoryText table={table}>{what}</StoryText></p></div>)}<h4>交谈建议</h4><p><StoryText table={table}>{file.question}</StoryText></p></>}
      {tab === 2 && <>
        <p>两方任务均可跳过。选中「全局地图」里的目标可追踪路线。完成任务后，可以只出示佐证，心声仅自己可见。</p>
        {file.tasks.map(t => <section className="dr-task" key={t.at}>
          <h4>{t.done ? <Check /> : <MapPin />}选做 · {t.label}</h4>
          <small>{t.place} · {t.done ? '已完成' : '在近景点钥匙'}</small>
          <p>{t.reward || t.hint}</p>
          {t.title && <small>可出示 · {t.title}</small>}
        </section>)}
        {file.powers.map(p => <section className="dr-task" key={p.at}>
          <h4>{p.done ? <Check /> : <Sparkles />}专长 · {p.name}</h4>
          <small>{p.place} · {p.done ? '已施展' : '在近景点魔杖'}</small>
          <p>{p.reward || p.text}</p>
        </section>)}
      </>}
      {tab === 3 && <Evidence table={table} />}
    </div>
  </div>;
}

export function Journal({ table }: Props) {
  return <DialogBox title="我的剧本" close={() => table.open(null)} variant="dr-book">
    <ScriptPages table={table} initial={table.game.phase === 'explore' ? 2 : 0} />
  </DialogBox>;
}

export function Curtain({ table }: Props) {
  const { game, busy, send } = table;
  if (!game.solo || !game.until) return null;
  return <button className="gt-fast dr-fast" title="仅限单人练习，跳到下一阶段" disabled={busy}
    onClick={() => send({ action: 'fast' })}><Ticket />快进</button>;
}
