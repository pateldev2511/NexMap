import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { keyboardRouter } from '@/input/router';
import styles from './ContextMenu.module.css';

export interface MenuItem {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  separatorBefore?: boolean;
}

/**
 * Lightweight canvas context menu (Phase 1). Positioned at the cursor, dismisses
 * on outside click / Escape / scroll. Items are computed by the caller based on
 * what's under the pointer (device vs empty canvas).
 */
export function ContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    // Escape via the router's OVERLAY layer — the menu is the innermost
    // thing, so it closes before any gesture/mode/selection Escape runs.
    const unregister = keyboardRouter.registerOverlay((e) => {
      if (e.key === 'Escape') {
        onClose();
        return true;
      }
      return false;
    });
    window.addEventListener('mousedown', onDown);
    window.addEventListener('wheel', onClose, { passive: true });
    return () => {
      unregister();
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('wheel', onClose);
    };
  }, [onClose]);

  // For a keyboard and a screen reader: the first command has the focus, the arrows move along,
  // and what had it before gets it back.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menu = ref.current;
    menu?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    return () => {
      const at = document.activeElement;
      if ((!at || at === document.body || menu?.contains(at)) && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === 'Tab') onClose();
    if (to === undefined || all.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    all[(to + all.length) % all.length]!.focus();
  };

  // Keep the menu on-screen, whatever its size turned out to be.
  const [size, setSize] = useState({ w: 200, h: items.length * 30 + 8 });
  useLayoutEffect(() => {
    const b = ref.current?.getBoundingClientRect();
    if (b?.width) setSize({ w: b.width, h: b.height });
  }, [items]);
  const left = Math.max(8, Math.min(x, window.innerWidth - size.w - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - size.h - 8));

  return (
    <div ref={ref} className={styles.menu} style={{ left, top }} role="menu" onKeyDown={onKeyDown}>
      {items.map((item, i) => (
        <div key={i}>
          {item.separatorBefore && <div className={styles.sep} />}
          <button
            className={styles.item}
            disabled={item.disabled}
            onClick={() => {
              item.onClick();
              onClose();
            }}
            role="menuitem"
          >
            <span>{item.label}</span>
            {item.shortcut && <span className={styles.shortcut}>{item.shortcut}</span>}
          </button>
        </div>
      ))}
    </div>
  );
}
