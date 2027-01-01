import { useEffect, useState } from 'react';
import type { TableController } from '../types';
import { sceneSite } from './inspection';
import type { CaseView } from '../../../types/mystery';

type Activity = NonNullable<CaseView['activities']>[number];
function Notice({ table, note, floating }: {table:TableController; note:Activity; floating?:boolean}) {
  const { game } = table;
  const [recent, set] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => set(false),Math.max(0, 6500 - (game.now - note.when)));
    return () => clearTimeout(timer);
  },[note.when,game.now]);
  const actor = game.me.drama?.players?.find(p => p.no === note.no);
  const name = game.schema?.script?.cast.find(c => c.id === actor?.character)?.name;
  const room = game.schema?.script?.maps.find(m => m.places.some(p => p.id === note.at));
  const place = room?.places.find(p => p.id === note.at);
  const spot = sceneSite(note.at, game.round);
  const action = note.spot && spot ? spot[note.spot][4] : note.text;
  const where = room?.title + ' · ' + place?.name;
  if (!recent && floating) return null;
  return <span className={floating ? 'dr-line' : 'dr-doing'} data-actor={note.no}>
    <b>{note.no} 号 {name}</b><small>{where}</small>
    {recent ? action : '刚才 · ' + action}
  </span>;
}
export function ActivityFeed({table, no}: {table:TableController; no?:number}) {
  const list = table.game.me.drama?.activities ?? [];
  if (no !== undefined) {
    const note = list.find(a => a.no === no && a.current);
    return note ? <Notice key={note.when} table={table} note={note}/> : null;
  }
  return <Stream table={table} list={list}/>;
}

const eventId = (a:Activity) => [a.no,a.at,a.when,a.text].join('-');

function Stream({table,list}:{table:TableController;list:Activity[]}) {
  // Keep fast actions readable for their remaining display time even when
  // the other person immediately closes the illustration. Never retain a lock.
  const [trail,remember] = useState<Activity[]>([]);
  const now = table.game.now;
  useEffect(() => {
    remember(previous => {
      const unique = new Map<string,Activity>();
      for (const event of [...list,...previous]) {
        if (now - event.when < 6500) unique.set(eventId(event),event);
      }
      return [...unique.values()].sort((a,b) => b.when-a.when).slice(0,4);
    });
  },[list,now]);
  return <div className="dr-stream" aria-live="polite">{trail.map(a =>
    <Notice floating key={eventId(a)} table={table} note={a}/>)}</div>;
}
