import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../../stores/gameStore';
import { useUserStore } from '../../../stores/userStore';
import { walk } from '../../../services/gameService';
import type { CaseMap, Point } from '../../../types/mystery';
import type { TableController } from '../types';

const cardinal = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const keys: Record<string, Point> = {};
['KeyW', 'KeyD', 'KeyS', 'KeyA', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']
  .forEach((code, i) => { keys[code] = cardinal[i % 4]; });

export function same(a: Point, b: Point) { return a.x === b.x && a.y === b.y; }
function valid(map: CaseMap, p: Point) { return map.tiles[p.y]?.[p.x] === '.'; }
function add(p: Point, d: Point) { return { x: p.x + d.x, y: p.y + d.y }; }

// Re-evaluate from the last acknowledged tile, including after a lost ACK.
// Only one cardinal step, never a destination, goes over the network.
function nextStep(map: CaseMap, start: Point, target: Point) {
  const queue: { at: Point; first?: Point }[] = [{ at: start }];
  const seen = new Set([start.y * map.tiles[0].length + start.x]);
  for (const { at, first } of queue) {
    for (const direction of cardinal) {
      const p = add(at, direction);
      if (same(p, target)) return first ?? direction;
      const id = p.y * map.tiles[0].length + p.x;
      if (seen.has(id) || !valid(map, p)) continue;
      seen.add(id);
      queue.push({ at: p, first: first ?? direction });
    }
  }
}

type Go = (p?: Point, interact?: boolean) => void;
export function useWalk(table: TableController, map: CaseMap, alive: boolean, reopen: (p: Point) => void) {
  const [goal, mark] = useState<Point>();
  const current = useRef(table);
  current.current = table;
  const onInteract = useRef(reopen);
  onInteract.current = reopen;
  const go = useRef<Go>(() => {});
  const online = useUserStore(s => s.connectionState === 'connected');
  const { id, epoch, me } = table.game;
  useEffect(() => {
    if (!alive || !online) return;
    let disposed = false;
    let working = false;
    // A doorway mounts a new board, but the last step before entering
    // still counts towards the server's movement interval.
    let ready = performance.now() + 130;
    let hold = '';
    let tap = '';
    let inspect = false;
    let destination: Point | undefined;
    function stop() {
      hold = tap = '';
      inspect = false;
      if (destination) mark(undefined);
      destination = undefined;
    }
    function blocked() {
      return document.hidden || document.querySelector('[aria-modal="true"],.gt[data-reading="true"]');
    }
    async function tick() {
      if (disposed || !(hold || tap || destination || inspect)) return;
      if (blocked()) return stop();
      if (working || current.current.busy) return;
      const { motion, view } = useGameStore.getState();
      const figure = motion?.figures.find(f => f.no === me.no);
      if (motion?.map !== map.id || view?.id !== id || view.epoch !== epoch || !figure) return stop();
      if ((!destination || same(destination, figure)) && inspect && !tap) {
        stop();
        onInteract.current(figure);
        if (view.me.ghost && ![map.door, ...(map.exits || [])].some(d => same(d, figure))) return;
        await current.current.send({ action: view.me.ghost ? 'passage' : 'inspect', step: figure.step });
        return;
      }
      if (destination && same(figure, destination)) return stop();
      if (performance.now() < ready) return;
      const dir = destination ? nextStep(map, figure, destination) : keys[tap || hold];
      if (!dir || !valid(map, add(figure, dir))) return stop();
      ready = performance.now() + 145;
      working = true;
      const result = await walk(view, figure.step, dir);
      working = false;
      if (disposed) return;
      // Queued packets may reach the server less than 100 ms apart. Keep
      // the current intent, so Escape or a new destination still takes priority.
      if (typeof result === 'object') ready = Math.max(ready, performance.now() + result.retryAfterMs);
      else if (!result) stop();
      else if (keys[tap] === dir) tap = '';
    }
    go.current = (p, interact = false) => {
      stop();
      if (p && !valid(map, p)) return;
      destination = p;
      mark(p);
      inspect = interact;
      void tick();
    };
    function down(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
          blocked() || document.querySelector('.audio-popover')) return;
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.closest('input,select,textarea,[role="textbox"]')) return;
      if (e.code === 'Escape') return stop();
      if (!keys[e.code] && e.code !== 'KeyE') return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'KeyE') {
        hold = '';
        destination = undefined;
        mark(undefined);
        inspect = true;
      } else {
        stop();
        hold = tap = e.code;
      }
      void tick();
    }
    function up(e: KeyboardEvent) { if (hold === e.code) hold = ''; }
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up, true);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    const timer = window.setInterval(tick, 35);
    return () => {
      disposed = true;
      go.current = () => {};
      window.clearInterval(timer);
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, [id, epoch, map, alive, online, me.no]);
  const move: Go = (p, interact) => go.current(p, interact);
  return { goal, go: move, enabled: alive && online };
}
