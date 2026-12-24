import { useEffect, useRef, useState } from 'react';
import type { DeviceType } from '@/model/types';
import { DEVICE_TYPES, defaultDeviceName } from '@/model/schema';
import { keyboardRouter } from '@/input/router';
import { DeviceThumb } from './DeviceSprite';
import styles from './QuickCreateMenu.module.css';

/**
 * In-canvas device picker (M4b/M4c): opened by double-clicking empty canvas
 * or by dropping a connection on empty space (FigJam's quick-create). Small,
 * keyboard-first, closes on Escape or click-away, never a full dialog. Typing narrows it
 * to the matching devices, out of every kind there is.
 */
export const QUICK_CREATE_TYPES: DeviceType[] = [
  'router',
  'switch',
  'firewall',
  'server',
  'access-point',
  'load-balancer',
  'storage',
  'end-user',
  'cloud',
];

/** Devices whose name has a word starting with `q`, then those that merely contain it. */
export function matchingTypes(q: string): DeviceType[] {
  const rank = (t: DeviceType) => {
    const name = defaultDeviceName(t).toLowerCase();
    if (` ${name}`.includes(` ${q}`) || ` ${t.replace(/-/g, ' ')}`.includes(` ${q}`)) return 0;
    return name.includes(q) ? 1 : 2;
  };
  return [...DEVICE_TYPES]
    .filter((t) => rank(t) < 2)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, QUICK_CREATE_TYPES.length);
}

export function QuickCreateMenu({
  left,
  top,
  vw,
  vh,
  title,
  onPick,
  onClose,
}: {
  left: number;
  top: number;
  vw: number;
  vh: number;
  title: string;
  onPick: (type: DeviceType) => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const types = q ? matchingTypes(q) : QUICK_CREATE_TYPES;

  // Clamp inside the canvas (estimated box; small enough that estimate ≈ real).
  // Coarse pointers get 44px rows (see the CSS) — the estimate must match or
  // the clamp lets the taller menu run off-screen.
  const coarse =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const W = coarse ? 200 : 176;
  const H = 74 + QUICK_CREATE_TYPES.length * (coarse ? 44 : 34);
  const cl = Math.max(8, Math.min(left, vw - W - 8));
  const ct = Math.max(8, Math.min(top, vh - H - 8));

  useEffect(() => {
    // On touch, focusing the box would raise the keyboard over the menu.
    menuRef.current?.querySelector<HTMLElement>(coarse ? 'button' : 'input')?.focus();
    // On close (pick, Escape, click-away) the focused button unmounts, which
    // would strand keyboard focus at document.body — hand it back to the
    // canvas container instead.
    const surface = menuRef.current?.closest<HTMLElement>('[data-canvas-surface]');
    return () => surface?.focus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Router overlay while open: without this, Delete/Cmd+Z/tool-mode keys fall
  // through to the canvas BEHIND the menu (deleting the selection, popping the
  // history entry the pending pick depends on). Escape closes here even if
  // focus escaped the menu. Returning true only stops the ROUTER — the menu's
  // own React handlers and native button activation are unaffected. Tab stays
  // free so keyboard users can leave.
  useEffect(() => {
    return keyboardRouter.registerOverlay((e) => {
      if (e.key === 'Escape') {
        onClose();
        return true;
      }
      return e.key !== 'Tab';
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {/* click-away backdrop — a stray click closes, it never creates */}
      <div className={styles.backdrop} onPointerDown={onClose} />
      <div
        ref={menuRef}
        className={styles.menu}
        style={{ left: cl, top: ct }}
        data-canvas-chrome
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const items = [...(menuRef.current?.querySelectorAll('button') ?? [])];
            if (items.length === 0) return;
            const i = items.indexOf(document.activeElement as HTMLButtonElement);
            const next =
              e.key === 'ArrowDown'
                ? (i + 1) % items.length
                : (Math.max(i, 0) - 1 + items.length) % items.length;
            items[next]?.focus();
          }
        }}
      >
        <div className={styles.title}>{title}</div>
        <input
          className={styles.filter}
          value={query}
          placeholder="Type to find"
          aria-label="Find a device type"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && types[0]) {
              e.preventDefault();
              onPick(types[0]);
            }
          }}
        />
        <div className={styles.items} role="menu" aria-label={title}>
          {types.map((t) => (
            <button key={t} role="menuitem" onClick={() => onPick(t)}>
              <DeviceThumb type={t} width={34} height={24} />
              {defaultDeviceName(t)}
            </button>
          ))}
        </div>
        {types.length === 0 && <div className={styles.none}>No device matches.</div>}
      </div>
    </>
  );
}
