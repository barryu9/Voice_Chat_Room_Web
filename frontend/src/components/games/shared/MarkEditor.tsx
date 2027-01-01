import { useState } from 'react';
import { Check, CircleHelp, Flag, Trash2 } from 'lucide-react';
import type { Mark, TableController } from '../types';
import { DialogBox, Emblem } from './Primitives';

export function MarkEditor({ table, seat, save }: {
  table: TableController; seat: number; save: (seat: number, mark: Mark | null) => void;
}) {
  const { game, marks, spec } = table;
  const [role, setRole] = useState(marks[seat]?.role ?? '');
  const [note, setNote] = useState(marks[seat]?.note ?? '');
  const who = game.seats.find(s => s.no === seat);
  const close = () => table.open(null);
  function submit(value: Mark | null) {
    save(seat, value);
    close();
  }
  const tags = game.me.drama ? ['凶手', '平民', '存疑'].map(name => ({ name, skill: '' }))
    : [...game.options.roles, { name: '存疑', skill: '' }];
  return <DialogBox title={'标注 ' + seat + ' 号 · ' + who?.nickname} close={close} variant="gt-mark-box">
    <form onSubmit={e => { e.preventDefault(); submit({ role, note: note.trim() }); }}>
      <p className="gt-sub"><Flag size={14} /> 仅自己可见，本局结束后可在复盘中对照。</p>
      <div className="gt-tag-choices">
        {tags.map(r => <button type="button" key={r.name} aria-pressed={role === r.name}
          onClick={() => setRole(role === r.name ? '' : r.name)} title={'标为' + r.name} aria-label={'标为' + r.name}>
          {r.skill ? <Emblem spec={spec} skill={r.skill} /> : <CircleHelp />}
          {r.name}
        </button>)}
      </div>
      <label>私人备注<input type="text" maxLength={48} value={note} placeholder="记下发言或线索"
        onChange={e => setNote(e.target.value)} /></label>
      <div className="gt-actions">
        <button type="button" className="gt-btn" disabled={!marks[seat]} onClick={() => submit(null)}><Trash2 />清除标注</button>
        <button type="submit" className="gt-btn gt-primary"><Check />保存标注</button>
      </div>
    </form>
  </DialogBox>;
}
