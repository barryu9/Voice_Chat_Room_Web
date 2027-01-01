import { useState } from 'react';
import { Bookmark, Check, Plus, RefreshCw, Trash2, UsersRound } from 'lucide-react';
import type { GameKind, GameOptions, GameSchema, Role, Skill } from '../../../types/game';
import { gameCatalog } from '../../../utils/gameCatalog';
import { preferences } from '../../../utils/preferences';
import { showToast } from '../../common/Toast';
import type { TableController } from '../types';
import { DialogBox, Emblem, Tool } from './Primitives';
import { limits } from './PrivateCard';

interface Template { name: string; options: GameOptions }

function loadTemplates(storageKey: string, schema: GameSchema, kind: GameKind): Template[] {
  try {
    const list = JSON.parse(preferences.getItem(storageKey) ?? '[]');
    if (!Array.isArray(list)) return [];
    // Keep templates for larger rooms. Saving a six-seat setup must not
    // discard the twelve-seat setup saved in a different channel.
    const { min, max } = gameCatalog[kind];
    return list.slice(0, 12).filter(({ name, options }: Template) =>
      typeof name === 'string' && Number.isInteger(options?.size) && options.size >= min && options.size <= max &&
      Array.isArray(options.roles) && options.roles.length <= options.size &&
      options.roles.every((r: Role) => typeof r.name === 'string' && typeof r.unique === 'boolean' &&
        Number.isInteger(r.count) && Number.isInteger(r.limit) && schema.skills.some(s => s.id === r.skill)) &&
      schema.clocks.every(c => Number.isInteger(options.clocks?.[c.key])));
  } catch { return []; }
}

function setupIssue(options: GameOptions, schema: GameSchema) {
  const names = new Set<string>();
  for (const [i, role] of options.roles.entries()) {
    const name = role.name.trim();
    if (!/^[\p{Script=Han}A-Za-z0-9]{1,8}$/u.test(name)) return '职业 ' + (i + 1) + ' 需用 1 至 8 个汉字、字母或数字命名';
    if (names.has(name)) return '「' + name + '」重名，同职业请直接调整人数';
    if (name === '存疑' || schema.skills.some(skill => skill.id !== role.skill && skill.title === name)) {
      return '「' + name + '」与其他能力或标注重名';
    }
    names.add(name);
  }
  for (const clock of schema.clocks) {
    const seconds = options.clocks[clock.key];
    if (!Number.isInteger(seconds) || seconds < clock.min || seconds > clock.max) {
      return clock.title + '需要 ' + clock.min + ' 至 ' + clock.max + ' 秒';
    }
  }
  return '';
}

function NumericChoice({ label, value, min, max, set }: {
  label: string; value: number; min: number; max: number; set: (n: number) => void;
}) {
  return <select value={value} onChange={e => set(Number(e.target.value))} aria-label={label}>
    {Array.from({ length: max - min + 1 }, (_, i) => <option key={i} value={i + min}>
      {i + min ? (i + min) + (min ? ' 人' : ' 次') : '不限次'}
    </option>)}
  </select>;
}

function fromSkill(skill: Skill, count = 1): Role {
  return { skill: skill.id, name: skill.title, side: skill.side, limit: 0, unique: !!skill.unique, count };
}

function RulesForm({ table, schema }: { table: TableController; schema: GameSchema }) {
  const { game, spec, send, busy, open } = table;
  const storageKey = 'vc_table_templates_v1_' + game.kind;
  const [draft, change] = useState(game.options);
  const [templates, setTemplates] = useState(() => loadTemplates(storageKey, schema, game.kind));
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const editable = game.phase === 'lobby' && game.owner === game.me.no;
  const options = editable ? draft : game.options;
  const total = options.roles.reduce((n, role) => n + role.count, 0);
  const people = game.seats.filter(s => !s.bot).length;
  const issue = people > options.size ? '座位数不能少于已入座玩家' :
    total !== options.size ? '职业人数需与座位数一致 · ' + total + ' / ' + options.size : setupIssue(options, schema);
  const Extra = spec.ExtraRules;
  const close = () => open(null);
  function update(index: number, changes: Partial<Role>) {
    change({ ...options, roles: options.roles.map((role, i) => i === index ? { ...role, ...changes } : role) });
    setError('');
  }
  function replace(next: GameOptions) {
    change(next);
    setError('');
  }
  function add(skill: Skill) {
    const role = fromSkill(skill);
    for (let i = 2; options.roles.some(r => r.name === role.name); ++i) role.name = skill.title + i;
    change({ ...options, roles: [...options.roles, role] });
  }
  function persist(next: Template[]) {
    setTemplates(next);
    preferences.setItem(storageKey, JSON.stringify(next));
    setError('');
  }
  function save() {
    const label = name.trim();
    if (issue) return;
    if (!label) return setError('请填写模板名');
    if (templates.some(t => t.name === label)) return setError('同名模板已存在，请换个名字');
    if (templates.length >= 12) return setError('本机最多保存 12 个模板');
    persist([...templates, { name: label, options }]);
    setName('');
    showToast('配局模板已保存在此浏览器', 'success');
  }
  async function apply() {
    if (await send({ action: 'configure', options })) {
      showToast('房规已更新，请重新准备', 'success');
      close();
    }
  }

  return <DialogBox title={editable ? '调整房规' : '本桌房规'} close={close} variant="gt-options">
    <div className="gt-rules-body">
      <div className="gt-row">
        <h3><UsersRound />{options.size} 人局</h3>
        {editable && <>
          <select value={options.size} aria-label="游戏人数" onChange={e => {
            const preset = schema.presets.find(p => p.size === Number(e.target.value));
            if (preset) replace(preset);
          }}>{schema.presets.map(p => <option key={p.size} value={p.size}
            disabled={p.size < people}>{p.size} 人</option>)}</select>
          <button type="button" className="gt-btn" onClick={() => replace(schema.presets.find(p => p.size === options.size)!)}>
            <RefreshCw />推荐配置</button>
        </>}
      </div>
      <p className="gt-sub">{spec.options(options)}</p>
      {editable && <p className="gt-hint">切换人数会载入推荐配置。应用后本机按玩法记忆房规，并移除练习席、取消准备。</p>}
      <div className="gt-deck">
        {options.roles.map((role, i) => {
          const skill = schema.skills.find(s => s.id === role.skill)!;
          return <div key={i} className="gt-role-row">
            <Emblem spec={spec} skill={role.skill} />
            <div className="gt-role-fields">
              {editable ? <div className="gt-row">
                <input type="text" value={role.name} maxLength={8} aria-label={'职业名 ' + (i + 1)}
                  onChange={e => update(i, { name: e.target.value })} />
                <select aria-label={'能力 ' + (i + 1)} value={role.skill} onChange={e => {
                  const next = schema.skills.find(s => s.id === e.target.value)!;
                  update(i, { ...fromSkill(next, role.count), name: role.name === skill.title ? next.title : role.name });
                }}>{schema.skills.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
                <NumericChoice label={role.name + '人数'} min={1} max={options.size} value={role.count}
                  set={count => update(i, { count })} />
                <Tool title={'移除' + role.name} onClick={() => change({ ...options, roles: options.roles.filter((_, n) => n !== i) })}>
                  <Trash2 /></Tool>
              </div> : <h4>{role.name} × {role.count} {limits(role, skill.editable)}</h4>}
              <p>{skill.side} · {skill.text}</p>
              {editable && skill.editable && <div className="gt-row">
                <NumericChoice label={role.name + '次数'} min={0} max={9} value={role.limit} set={limit => update(i, { limit })} />
                <label><input type="checkbox" checked={role.unique}
                  onChange={e => update(i, { unique: e.target.checked })} />不可连续选同一人</label>
              </div>}
            </div>
          </div>;
        })}
      </div>
      {editable && <div className="gt-row gt-add">
        {schema.skills.map(skill => <button key={skill.id} className="gt-btn"
          disabled={options.roles.length >= options.size} onClick={() => add(skill)}><Plus />{skill.title}</button>)}
      </div>}
      <div className="gt-clocks">
        {schema.clocks.map(c => <label key={c.key}>{c.title}
          {editable ? <input type="number" min={c.min} max={c.max} value={options.clocks[c.key] || ''}
            onChange={e => change({ ...options, clocks: { ...options.clocks, [c.key]: Number(e.target.value) } })} />
            : <strong>{options.clocks[c.key]}</strong>} 秒
        </label>)}
      </div>
      {editable && Extra && <Extra options={options} change={change} />}
      {editable && <details className="gt-template">
        <summary>本机模板 · {templates.length} / 12</summary>
        <div className="gt-row">
          <input type="text" placeholder="模板名" aria-label="模板名" maxLength={18} value={name}
            onChange={e => setName(e.target.value)} />
          <button type="button" className="gt-btn" disabled={!!issue} onClick={save}><Bookmark />保存模板</button>
        </div>
        {templates.map(t => <div className="gt-row" key={t.name}>
          <button type="button" className="gt-btn" disabled={t.options.size < people || !schema.presets.some(p => p.size === t.options.size)}
            title={t.options.size < people ? '模板人数少于已入座人数' : !schema.presets.some(p => p.size === t.options.size) ? '模板超过本桌容量' : '载入本机模板'}
            onClick={() => replace(t.options)}>
            载入 {t.name} · {t.options.size} 人</button>
          <Tool title={'删除模板 ' + t.name} onClick={() => persist(templates.filter(v => v !== t))}><Trash2 /></Tool>
        </div>)}
      </details>}
    </div>
    {editable && <div className="gt-rule-save">
      <span role="status">{issue || error || '已配齐 ' + total + ' / ' + options.size}</span>
      <button type="button" className="gt-btn gt-primary" onClick={apply} disabled={busy || !!issue}>
        <Check />应用房规</button>
    </div>}
  </DialogBox>;
}

export function TableRules({ table }: { table: TableController }) {
  return table.game.schema ? <RulesForm table={table} schema={table.game.schema} />
    : <DialogBox title="本桌房规" close={() => table.open(null)}>正在同步职业资料…</DialogBox>;
}
