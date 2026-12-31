import React, { useEffect, useState } from 'react';

interface Toast {
  id: number;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

let toastId = 0;
const listeners: Set<(toast: Toast) => void> = new Set();
const MAX_VISIBLE_TOASTS = 3;

export function showToast(message: string, type: Toast['type'] = 'info') {
  const toast: Toast = { id: ++toastId, message, type };
  listeners.forEach((fn) => fn(toast));
}

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const handler = (toast: Toast) => {
      setToasts((prev) => [...prev.filter((item) => item.message !== toast.message || item.type !== toast.type), toast].slice(-MAX_VISIBLE_TOASTS));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 4000);
    };
    listeners.add(handler);
    return () => { listeners.delete(handler); };
  }, []);

  const colors: Record<string, string> = {
    info: 'toast-info',
    success: 'toast-success',
    warning: 'toast-warning',
    error: 'toast-error',
  };

  return (
    <div className="pointer-events-none fixed top-20 sm:top-4 left-1/2 -translate-x-1/2 z-[80] flex w-max max-w-[calc(100vw-2rem)] flex-col items-center gap-2" aria-live="polite" aria-atomic="true">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`${colors[t.type]} theme-toast max-w-full break-words px-4 py-2.5 rounded-xl shadow-lg text-sm animate-in slide-in-from-right-2 fade-in`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
};
