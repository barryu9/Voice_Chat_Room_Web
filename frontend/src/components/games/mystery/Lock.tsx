import { useState } from 'react';
import { ChevronDown, ChevronUp, LockKeyhole } from 'lucide-react';
import type { TableController } from '../types';
import { DialogBox } from '../shared/Primitives';
import { Lanterns, Sigil } from './Items';
import { clueSound, gesture } from './effects';
import { Evidence } from './Journal';

export function Lock({ table, close }: { table: TableController; close: () => void }) {
  const [answer, type] = useState('');
  const drama = table.game.me.drama!;
  const detail = drama.detail!;
  const lock = drama.challenge!;
  const wheels = answer.padEnd(lock.digits, '0').split('');
  function turn(index: number, direction: number) {
    clueSound('inspect');
    gesture('dial');
    wheels[index] = String((Number(wheels[index]) + 10 + direction) % 10);
    type(wheels.join(''));
  }
  return <DialogBox title="机关 · 推演" close={close} variant="dr-lock">
    <p>{lock.question}</p>
    {lock.id === 'timer' && <Lanterns />}
    <div className="dr-dials">
      {wheels.map((digit, i) => <div key={i}>
        <button type="button" title={'第 ' + (i+1) + ' 位加一'} onClick={() => turn(i, 1)}><ChevronUp /></button>
        <b key={digit}>{digit}</b>
        <button type="button" title={'第 ' + (i+1) + ' 位减一'} onClick={() => turn(i, -1)}><ChevronDown /></button>
      </div>)}
    </div>
    <form onSubmit={e => {
      e.preventDefault();
      if (answer.length !== lock.digits) return;
      void table.send({ action:'solve', clue:lock.id, step:detail.step, at:detail.at, answer });
    }}>
      <input aria-label="机关答案" inputMode="numeric" maxLength={lock.digits} autoComplete="off" value={answer}
        placeholder="拨轮或键入数字" onChange={e => { gesture('dial'); type(e.target.value.normalize('NFKC').replace(/\D/g,'')); }} />
      <button className="gt-btn gt-primary" disabled={table.busy || answer.length !== lock.digits}><LockKeyhole />解锁</button>
    </form>
    {!!lock.mistakes && <p role="status">第 {lock.mistakes} 次未解开，3 秒后可重试。{lock.hint}</p>}
    {lock.solution && <details className="dr-solution">
      <summary>查看推演过程与答案</summary>
      <p>{lock.solution.steps}</p><strong>答案　{lock.solution.answer}</strong>
    </details>}
    <div className="dr-materials">
      {lock.materials.map(id => drama.evidence!.find(c => c.id === id)).map(c => c &&
        <div key={c.id}><Sigil id={c.id} /><p><b>{c.title}</b>　{c.text}</p></div>)}
    </div>
    <details><summary>翻阅背包</summary><Evidence table={table} /></details>
  </DialogBox>;
}
