import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Focus, Minus, Plus } from 'lucide-react';
import { gamePoint } from '../../../utils/gameViewport';
import type { Spot } from './inspection';
import { camera, framing } from './Perspective';

type XY = { x:number; y:number };
type Box = { width:number; height:number };
type Shot = Box & { left:number; top:number };
const clamp = (value:number, low:number, high:number) => Math.max(low,Math.min(high,value));
const mid = (a:XY,b:XY) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const distance = (a:XY,b:XY) => Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));

function project(bounds:Box, ratio:number, width:number, left:number, top:number):Shot {
  const height = width/ratio;
  const offset = (size:number, span:number, value:number) =>
    size <= span ? (span-size)/2 : clamp(value,span-size,0);
  return { width,height,left:offset(width,bounds.width,left),top:offset(height,bounds.height,top) };
}

// Keep a single close-up inside its painted panel if all active targets
// fit. A split interaction or a manual pan may still use the entire sheet.
function panelCenter(center:number, span:number, cells:number) {
  const size=100/cells;
  if (span+1>=size) return center;
  const edge=Math.floor(center/size)*size;
  const pad=span/2+.5;
  return clamp(center,edge+pad,edge+size-pad);
}

// Frame all currently available actions. A manual view lasts only for this
// step and viewport, so a second object can never open off screen.
export function useInspectionView(zoom:number, targets:Spot[], step:string, allowFull = false, art = '') {
  const panels=art.startsWith('campus');
  const ratio=art==='campusUpper' || art==='campusGround' ? 1.5 : 1672/941;
  const surface = useRef<HTMLDivElement>(null);
  const [bounds,measure] = useState<Box>({width:0,height:0});
  const [manual,move] = useState<{key:string; shot:Shot}>();
  const pointers = useRef(new Map<number,XY>());
  const origin = useRef<XY>();
  const moved = useRef(false);
  const {width,height} = bounds;
  const key = [art,step,allowFull,width,height,...targets.map(t=>t[4])].join('/');
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const update = () => measure({width:el.clientWidth,height:el.clientHeight});
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  },[]);
  useLayoutEffect(() => {
    pointers.current.clear();
    move(undefined);
  },[key]);

  const fit = Math.min(width,height*ratio);
  const center = {x:width/2,y:height/2};
  function automatic() {
    if (!targets.length || !fit) return project(bounds,ratio,fit,0,0);
    const {x,y} = framing(targets);
    const span = Math.max(fit,Math.min(fit*2.28*zoom,width*79/x.size,height*ratio*79/y.size));
    const axis = (dim:typeof x, view:number, cells:number) => {
      if (!panels) return dim.center;
      const preferred=panelCenter(dim.center,view,cells);
      const margin=(view-dim.size)/2;
      return clamp(preferred,dim.center-margin,dim.center+margin);
    };
    const cx=axis(x,width*100/span,3), cy=axis(y,height*100*ratio/span,2);
    return project(bounds,ratio,span,center.x-span*cx/100,center.y-span*cy/(100*ratio));
  }
  const initial = automatic();
  // A multi-object interaction may need a wider frame than a single clue.
  // Never clip its targets, even before the panorama is unlocked.
  const minimum = allowFull ? fit : Math.min(initial.width,fit*1.5);
  const shot = manual?.key === key ? manual.shot : initial;
  const current = useRef(shot);
  current.current = shot;
  const adjust = useCallback((scale:number, from:XY, to = from) => {
    const old = current.current;
    if (!old.width) return;
    const span = clamp(old.width*scale,minimum,fit*5);
    // Keep the same image pixel under the cursor or the midpoint of a pinch.
    const next = project({width,height},ratio,span,to.x-(from.x-old.left)*span/old.width,to.y-(from.y-old.top)*span/old.width);
    if (next.width===old.width && next.left===old.left && next.top===old.top) return;
    current.current = next;
    move({key,shot:next});
  },[fit,height,key,minimum,width,ratio]);
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const wheel = (e:WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? height : 1;
      const scale = Math.exp(-clamp(e.deltaY*unit,-320,320)*.002);
      adjust(scale,gamePoint(el,e.clientX,e.clientY));
    };
    // React's wheel listeners are passive. Stop page scroll only on the artwork.
    el.addEventListener('wheel',wheel,{passive:false});
    return () => el.removeEventListener('wheel',wheel);
  },[adjust,height]);
  type Touch = PointerEvent<HTMLDivElement>;
  const point = (e:Touch) => gamePoint(e.currentTarget,e.clientX,e.clientY);
  const release = (e:Touch) => pointers.current.delete(e.pointerId);
  const handlers = {
    onPointerDown(e:Touch) {
      if (e.button !== 0) return;
      const fingers = pointers.current;
      const p = point(e);
      if (!fingers.size) { moved.current=false; origin.current=p; }
      else moved.current=true;
      fingers.set(e.pointerId,p);
      const target = (e.target as Element).closest('button') ?? e.currentTarget;
      target.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:Touch) {
      const fingers = pointers.current;
      const p = fingers.get(e.pointerId);
      if (!p) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) { release(e); return; }
      const next = point(e);
      if (!moved.current && origin.current && distance(next,origin.current)<7) return;
      moved.current=true;
      const other = [...fingers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) adjust(distance(next,other)/distance(p,other),mid(p,other),mid(next,other));
      else adjust(1,p,next);
      fingers.set(e.pointerId,next);
    },
    onPointerUp:release, onPointerCancel:release, onLostPointerCapture:release,
    onClickCapture(e:React.MouseEvent) {
      if (moved.current && e.detail) { e.preventDefault(); e.stopPropagation(); }
    },
  };
  const reset = () => move(undefined);
  // Some webviews omit click on the first tap after a quick swipe. Handle
  // a primary touch on release and suppress its duplicate compatibility click.
  const handledTouch = useRef(false);
  function control(run:()=>void) {
    return {
      onPointerDown() { handledTouch.current = false; },
      onPointerUp(e:PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.pointerType !== 'touch' ||
            !e.currentTarget.contains(document.elementFromPoint(e.clientX,e.clientY))) return;
        handledTouch.current = true;
        run();
      },
      onClick(e:React.MouseEvent) { if (!e.detail || !handledTouch.current) run(); },
    };
  }
  const resetName = targets.length ? '回到调查点' : '还原全景';
  const controls = <div className="dr-zoom" role="group" aria-label="插画视野">
    <button type="button" title="缩小插画" aria-label="缩小插画" disabled={shot.width<=minimum} {...control(() => adjust(.72,center))}><Minus /></button>
    <button type="button" title={resetName} aria-label={resetName} {...control(reset)}><Focus /></button>
    <button type="button" title="放大插画" aria-label="放大插画" disabled={shot.width>=fit*5} {...control(() => adjust(1.4,center))}><Plus /></button>
  </div>;
  const style = fit ? shot : targets.length ? camera(zoom,targets) : undefined;
  return { surface, handlers, controls, style, reset, adjusted:manual?.key===key };
}
