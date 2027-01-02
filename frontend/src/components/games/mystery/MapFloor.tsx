import { useEffect, useRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import type { CaseMap, Point } from '../../../types/mystery';
import { drawRoom } from './theaterPixels';
import { drawCampus } from './campusPixels';
import { drawInn } from './innPixels';
import { details } from './pixelDetails';

export function at(p: Point, map: CaseMap, shift = 0) {
  return { left: (p.x + .5 + shift) * 100 / map.tiles[0].length + '%',
    top: (p.y + .5) * 100 / map.tiles.length + '%' };
}

// Exploration and the case atlas share one grid, including the furniture.
export function MapFloor({ map, inn, ...props }: ComponentPropsWithoutRef<'canvas'> & {
  map: CaseMap; inn: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    if (map.id.startsWith('campus')) return drawCampus(canvas.current,map);
    (inn ? drawInn : drawRoom)(canvas.current, map);
    details(canvas.current, map);
  }, [map, inn]);
  return <>
    <canvas ref={canvas} {...props} />
    {map.body && !props['aria-hidden'] && <span className="dr-body" style={at(map.body,map)}
      role="img" aria-label={map.body.name + '的遗体 · ' + map.body.location}>
      {map.body.name} · 遗体
    </span>}
  </>;
}
