import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// One shared hint layer keeps labels outside scrolling popovers and modal clipping.
export function IconHints() {
  const [hint, setHint] = useState<{ el: HTMLElement; label: string }>();
  const bubble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    let current: HTMLElement | null = null;
    const hide = () => { current = null; clearTimeout(timer); setHint(undefined); };
    const show = (e: PointerEvent | FocusEvent) => {
      if ('pointerType' in e && e.pointerType === 'touch') return;
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('button, [data-tip], [role="button"]') : null;
      if (el === current) return;
      hide();
      if (!el || !el.querySelector('svg') && !el.dataset.tip) return;
      if (e.type === 'focusin' && !el.matches(':focus-visible')) return;
      const label = el.dataset.tip || el.title || el.getAttribute('aria-label') || el.textContent?.trim();
      if (!label) return;
      current = el;
      timer = window.setTimeout(() => {
        if (el.isConnected && !el.closest('[inert]')) setHint({ el, label });
      }, 230);
    };
    const leave = (e: PointerEvent) => {
      if (current && (!(e.relatedTarget instanceof Node) || !current.contains(e.relatedTarget))) hide();
    };
    document.addEventListener('pointerover', show);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusin', show);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', show);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusin', show);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);
  useLayoutEffect(() => {
    if (!hint || !bubble.current) return;
    const { top, bottom, left, width } = hint.el.getBoundingClientRect();
    const box = bubble.current;
    box.style.left = Math.max(8, Math.min(left + (width - box.offsetWidth) / 2, innerWidth - box.offsetWidth - 8)) + 'px';
    box.style.top = (top > box.offsetHeight + 14 ? top - box.offsetHeight - 7 : bottom + 7) + 'px';
  }, [hint]);
  return hint ? <div ref={bubble} aria-hidden className="icon-hint">{hint.label}</div> : null;
}
