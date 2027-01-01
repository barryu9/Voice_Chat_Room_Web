import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useGameStore } from '../../../stores/gameStore';
import { formatTime } from '../../../utils/helpers';
import type { GameSpec } from '../types';

export function Tool({ title, children, onClick, active, disabled, accent = '' }: {
  title: string; children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean; accent?: string;
}) {
  return <button type="button" title={title} aria-label={title} aria-pressed={active} data-tip={title} className={'gt-tool ' + accent}
    disabled={disabled} onClick={onClick}>{children}</button>;
}

export function DialogBox({ title, close, children, variant = '' }: {
  title: string; close: () => void; children: ReactNode; variant?: string;
}) {
  const ref = useModalDialog(close);
  const titleId = useId();
  return <div className="gt-shade" onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className={'gt-box ' + variant} tabIndex={-1} role="dialog" aria-modal="true" ref={ref} aria-labelledby={titleId}>
      <div className="gt-box-heading">
        <h2 id={titleId}>{title}</h2>
        <Tool title="关闭" onClick={close}><X /></Tool>
      </div>
      {children}
    </div>
  </div>;
}

export function Emblem({ spec, skill }: { spec: GameSpec; skill: string }) {
  const cell = spec.icons[skill] ?? 0;
  const col = cell % spec.columns;
  return <span className="gt-emblem" aria-hidden style={{
    backgroundSize: spec.columns * 100 + '% 200%',
    backgroundPosition: (col * 100 / (spec.columns - 1)) + '% ' + Math.floor(cell / spec.columns) * 100 + '%',
  }} />;
}

// Use the server clock at reception plus monotonic elapsed time. A suspended
// tab catches up immediately instead of continuing a local decrement loop.
export function Timer({ until }: { until: number }) {
  const received = useGameStore(s => s.receivedAt);
  const server = useGameStore(s => s.view?.now ?? 0);
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!until) return;
    const update = () => refresh(n => n + 1);
    const timer = window.setInterval(update, 250);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [until]);
  if (!until) return null;
  const seconds = Math.max(0, Math.ceil((until - server - (performance.now() - received)) / 1000));
  return <time role="timer" className="gt-timer" data-urgent={seconds <= 8}>{formatTime(seconds)}</time>;
}
