import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { CASES, type Between, type Way } from '@/model/between';
import type { How } from '@/rack/joining';
import { useModalDialog } from './dialogs/useModalDialog';
import styles from './JoinWindow.module.css';

/**
 * Two ports that one plain cable doesn't join: why, and what is really used for it, best first.
 * One press on a way does it. Opens beside the place where the cable was let go, and as a sheet
 * from below on a phone. Never on top of another window.
 */
export function JoinWindow({
  found,
  count = 1,
  at,
  error,
  onChoose,
  onClose,
}: {
  found: Between;
  /** How many cables this answer is for. */
  count?: number;
  /** Where the pointer was, in the window. */
  at?: { x: number; y: number } | null;
  /** Why the last choice couldn't be done. */
  error?: string | null;
  onChoose: (how: How, remember: boolean) => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [remember, setRemember] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = dialogProps.ref.current;
    if (!at || !el) return;
    const put = () => {
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const clamp = (v: number, most: number) => Math.max(12, Math.min(v, most - 12));
      // To the right of the port when there is room, so that both ends stay in sight.
      const left = at.x + 24 + w < window.innerWidth ? at.x + 24 : at.x - 24 - w;
      setPlace({ left: clamp(left, window.innerWidth - w), top: clamp(at.y - 60, window.innerHeight - h) });
    };
    put();
    // Its height changes when the font arrives, and the window can be resized.
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(put);
    seen?.observe(el);
    window.addEventListener('resize', put);
    return () => {
      seen?.disconnect();
      window.removeEventListener('resize', put);
    };
    // The ref keeps its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, found]);
  /** The tap that put the cable down still sends its click, which must not choose anything here. */
  const pressed = useRef(false);
  const meant = (e: MouseEvent) => pressed.current || e.detail === 0;
  // Nothing takes the focus before it has its place and can be seen.
  const placed = !at || place !== null;
  useLayoutEffect(() => {
    if (placed) list.current?.querySelector('button')?.focus();
  }, [found, placed]);

  const arrows = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...(list.current?.querySelectorAll('button') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]!.focus();
  };
  const choose = (way: Way) => onChoose({ way }, remember && !way.port);
  const best = found.ways.findIndex((w) => !w.port);

  return (
    <div
      className={`${styles.veil} ${at ? styles.beside : ''}`}
      data-testid="join-window"
      onPointerDownCapture={() => { pressed.current = true; }}
      onClickCapture={(e) => { if (!meant(e)) { e.preventDefault(); e.stopPropagation(); } }}
      onClick={onClose}
    >
      <div {...dialogProps} className={styles.card} onClick={(e) => e.stopPropagation()} style={at ? { left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' } : undefined}>
          <div className={styles.head}>
            <h2 id={titleId}>{count > 1 ? `${count} cables need something in between` : found.needed ? 'What goes in between?' : 'How do you want to join them?'}</h2>
            <p>{found.why}{count > 1 ? ' The others are of the same kind.' : ''}</p>
          </div>
          <div className={styles.ways} ref={list} onKeyDown={arrows} role="group" aria-label="Ways to join them">
            {found.ways.map((w, i) => (
              <button key={`${w.key}-${i}`} type="button" className={styles.way} data-way={w.key} onClick={() => choose(w)}>
                <b>{w.title}{i === best && found.ways.length > 1 && <em>The usual one</em>}</b>
                <span>{w.says}</span>
              </button>
            ))}
          </div>
          {error && <p className={styles.err} role="alert">{error}</p>}
          <label className={styles.keep}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Don’t ask again in this design for: {CASES[found.case].charAt(0).toLowerCase() + CASES[found.case].slice(1)}. You can take it back under Cables.</span>
          </label>
          <div className={styles.foot}>
            {found.needed && <button type="button" onClick={() => onChoose({ asIs: true }, remember)} title="Kept, marked and listed as a finding">Connect as it is</button>}
            <button type="button" onClick={onClose}>Cancel</button>
          </div>
      </div>
    </div>
  );
}
