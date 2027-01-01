import { Check, KeyRound, Navigation, WandSparkles } from 'lucide-react';
import type { CaseMap, CaseView } from '../../../types/mystery';

export type Tracking = { marked?:string; track:(at?:string)=>void };

export function leads(profile:CaseView['profile']) {
  if (!profile) return [];
  return [
    ...profile.tasks.map(t => ({ ...t, Icon:KeyRound })),
    ...profile.powers.map(p => ({ ...p, label:p.name, hint:p.text, Icon:WandSparkles })),
  ];
}

// Routing is a private aid. Walking still goes through the regular server
// checks, one tile and one door at a time.
export function pathTo(maps:CaseMap[], current:CaseMap, site?:string) {
  if (!site) return;
  const queue = [[current]];
  const seen = new Set([current.id]);
  for (const path of queue) {
    const last = path[path.length-1];
    const point = last.places.find(p => p.id === site);
    if (point) {
      const next = [current.door,...current.exits ?? []].find(d => d.to === path[1]?.id);
      return { rooms:path.map(r => r.id), target:next || point,
        label:next ? '穿门去' + path[1].title : '调查' + point.name };
    }
    for (const exit of [last.door,...last.exits ?? []]) {
      const room = maps.find(m => m.id === exit.to);
      if (room && !seen.has(room.id)) {
        seen.add(room.id);
        queue.push([...path,room]);
      }
    }
  }
}

export function Itinerary({ profile, marked, track, inactive }: Tracking & {
  profile: NonNullable<CaseView['profile']>; inactive?: boolean;
}) {
  const list = leads(profile);
  return <section className="dr-itinerary" aria-label="私人目标">
    <h4><KeyRound />选做与专长 · {list.filter(t => t.done).length}/{list.length}</h4>
    {list.map(({at,label,hint,place,done,Icon}) => <button key={at} type="button"
      disabled={inactive || done} aria-pressed={marked === at}
      aria-label={(done ? '已完成' : marked === at ? '取消追踪' : '追踪') + label}
      data-lead={at} title={done ? '已完成 · 去背包查看' : hint}
      onClick={() => track(marked === at ? undefined : at)}>
      {done ? <Check /> : <Icon />}
      <span>{label}<small>{place}</small></span>
      {!done && !inactive && <Navigation />}
    </button>)}
  </section>;
}
