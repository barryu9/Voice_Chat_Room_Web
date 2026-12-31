import React, { useEffect, useRef, useState } from 'react';

interface Props {
  label?: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
}

export const StepperInput: React.FC<Props> = ({ value, onChange, min, max, label = '人数上限' }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef(0);
  const repeated = useRef(false);
  const clamp = (next: number) => Math.max(min, Math.min(max, next));

  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  function stepButton(delta: number) {
    return (
      <button
        type="button" aria-label={(delta < 0 ? '减少' : '增加') + label}
        disabled={delta < 0 ? value <= min : value >= max}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          stop();
          repeated.current = false;
          let current = value;
          const repeat = () => {
            repeated.current = true;
            current = clamp(current + delta);
            onChange(current);
            if (current > min && current < max) timer.current = window.setTimeout(repeat, 150);
          };
          timer.current = window.setTimeout(repeat, 500);
        }}
        onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onBlur={stop}
        onClick={event => {
          if (!repeated.current || event.detail === 0) onChange(clamp(value + delta));
        }}
        className="w-7 h-7 shrink-0 flex items-center justify-center text-gray-400 text-sm select-none disabled:opacity-50"
      >{delta < 0 ? '-' : '+'}</button>
    );
  }

  return (
    <div className="stepper-input flex items-center rounded-lg border border-gray-600/50 bg-gray-800/60 overflow-hidden h-8">
      {stepButton(-1)}
      <span className="stepper-divider h-4 shrink-0 bg-gray-600/50" />
      <input
        type="text" inputMode="numeric" role="spinbutton" aria-label={label}
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        value={draft ?? value}
        onChange={event => {
          const next = event.target.value;
          if (!/^\d*$/.test(next)) return;
          setDraft(next);
          if (next) onChange(clamp(Number(next)));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          setDraft(null);
          onChange(clamp(value + (event.key === 'ArrowUp' ? 1 : -1)));
        }}
        className="flex-1 min-w-0 h-7 text-center bg-transparent text-sm text-white outline-none"
      />
      <span className="stepper-divider h-4 shrink-0 bg-gray-600/50" />
      {stepButton(1)}
    </div>
  );
};
