import { useLayoutEffect, useRef } from 'react';
import { dismissSuccessToasts } from '../components/common/Toast';

const stack: HTMLElement[] = [];
const hidden = new Set<HTMLElement>();

// A confirmation can be a sibling of its parent panel or live in a portal.
// Limit interaction to the most recently opened dialog, keeping toasts live.
function syncBackground() {
  hidden.forEach(el => { el.inert = false; });
  hidden.clear();
  let child = stack[stack.length - 1];
  while (child?.parentElement) {
    const parent = child.parentElement;
    for (const el of Array.from(parent.children)) {
      if (el === child || !(el instanceof HTMLElement) || el.inert || el.matches('[aria-live],script,style')) continue;
      el.inert = true;
      hidden.add(el);
    }
    if (parent === document.body) break;
    child = parent;
  }
}

function focusable(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], [tabindex]',
  )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
    el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
}

export function useModalDialog(onClose: () => void, enabled = true) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!enabled || !dialog) return;
    const previous = document.activeElement;
    dismissSuccessToasts();
    stack.push(dialog);
    syncBackground();
    const initial = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? focusable(dialog)[0] ?? dialog;
    initial.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== dialog || event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== 'Tab') return;
      const items = focusable(dialog);
      const first = items[0] ?? dialog;
      const last = items[items.length - 1] ?? dialog;
      if (!items.some(item => item === document.activeElement) ||
          document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const wasTop = stack[stack.length - 1] === dialog;
      stack.splice(stack.indexOf(dialog), 1);
      syncBackground();
      if (!wasTop) return;
      const parent = stack[stack.length - 1];
      if (previous instanceof HTMLElement && previous.isConnected && (!parent || parent.contains(previous))) {
        previous.focus({ preventScroll: true });
      } else {
        parent?.focus();
      }
    };
  }, [enabled]);

  return dialogRef;
}
