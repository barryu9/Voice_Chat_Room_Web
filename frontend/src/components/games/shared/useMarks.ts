import { useEffect, useState } from 'react';
import { markPrefix as prefix } from '../../../services/gameService';
import type { GameView } from '../../../types/game';
import type { Mark } from '../types';

type Marks = Record<number, Mark>;

function loadMarks(key: string, game: GameView) {
  const result: Marks = {};
  if (!game.me.role) return result;
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || '{}');
    for (const { no } of game.seats) {
      const item = data?.[no];
      if (no !== game.me.no && typeof item?.role === 'string' && typeof item?.note === 'string') {
        result[no] = { role: item.role.slice(0, 12), note: item.note.slice(0, 48) };
      }
    }
  } catch { /* A private note need not survive a blocked storage API. */ }
  return result;
}

export function useMarks(game: GameView) {
  // The room component is keyed by deal id. A rematch starts with an
  // entirely new notebook. No store, socket action or analytics gets a copy.
  const roomPrefix = prefix + JSON.stringify([game.roomId]) + '_';
  const key = roomPrefix + game.id + '_' + game.me.no;
  const [marks, setMarks] = useState<Marks>(() => loadMarks(key, game));
  useEffect(() => {
    try {
      for (const oldKey of Object.keys(sessionStorage)) {
        if (oldKey.startsWith(roomPrefix) && oldKey !== key) sessionStorage.removeItem(oldKey);
      }
    } catch { /* No storage available. */ }
  }, [key, roomPrefix]);

  function write(no: number, mark: Mark | null) {
    const next = { ...marks };
    if (mark && (mark.role || mark.note)) next[no] = mark;
    else delete next[no];
    setMarks(next);
    try {
      if (Object.keys(next).length) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch { /* Keep in component memory only. */ }
  }
  return { marks, write };
}
