import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import { NexIcon } from '@/ui/icons/NexIcon';
import { VideoReel } from '@/ui/deck/VideoReel';
import styles from './HomeOverlays.module.css';

export type LaunchAction = {
  id: string;
  label: string;
  hint: string;
  icon: Parameters<typeof NexIcon>[0]['name'];
  run: () => void;
};

/** Lightbox playing the bundled motion reel. Esc / backdrop / button closes. */
export function ReelLightbox({ onClose }: { onClose: () => void }) {
  const { dialogProps } = useModalDialog(onClose);
  return (
    <div
      className={styles.reelScrim}
      {...dialogProps}
      aria-labelledby={undefined}
      aria-label="NexMap motion reel"
      data-lenis-prevent
      onClick={onClose}
    >
      <div className={styles.reelStage} onClick={(e) => e.stopPropagation()}>
        <VideoReel />
        <button className={styles.reelClose} onClick={onClose} aria-label="Close reel">
          <NexIcon name="close" />
        </button>
      </div>
    </div>
  );
}

/** Command-first quick-launch for the Deck — fuzzy filter, arrow-key nav, Enter to run. */
export function DeckLauncher({
  actions,
  onClose,
}: {
  actions: LaunchAction[];
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const { dialogProps } = useModalDialog(onClose);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return actions;
    return actions.filter((a) => {
      const hay = (a.label + ' ' + a.hint).toLowerCase();
      let i = 0;
      for (const ch of needle) {
        i = hay.indexOf(ch, i);
        if (i === -1) return false;
        i++;
      }
      return true;
    });
  }, [q, actions]);

  useEffect(() => {
    if (sel >= filtered.length) setSel(Math.max(0, filtered.length - 1));
  }, [filtered, sel]);

  function run(a: LaunchAction | undefined) {
    if (!a) return;
    onClose();
    a.run();
  }

  return (
    <div
      className={styles.launchScrim}
      {...dialogProps}
      aria-labelledby={undefined}
      aria-label="Quick launch"
      data-lenis-prevent
      onClick={onClose}
      onKeyDown={(e) => {
        dialogProps.onKeyDown(e);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSel((s) => Math.min(filtered.length - 1, s + 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSel((s) => Math.max(0, s - 1));
        } else if (e.key === 'Enter' && e.target === inputRef.current) {
          e.preventDefault();
          run(filtered[sel]);
        }
      }}
    >
      <div
        className={styles.launchPanel}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.launchInputRow}>
          <NexIcon name="search" />
          <input
            ref={inputRef}
            className={styles.launchInput}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            placeholder="Where to?  Try “network”, “rack”, “open”…"
            aria-label="Quick launch search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={filtered[sel] ? `${listId}-${filtered[sel].id}` : undefined}
          />
          <kbd className={styles.kbd}>ESC</kbd>
        </div>
        <ul id={listId} className={styles.launchList} role="listbox" aria-label="Destinations">
          {filtered.length === 0 && (
            <li className={styles.launchEmpty} role="presentation">
              Nothing matches.
            </li>
          )}
          {filtered.map((a, i) => (
            <li key={a.id} role="presentation">
              <button
                id={`${listId}-${a.id}`}
                tabIndex={-1}
                className={`${styles.launchItem} ${i === sel ? styles.launchItemActive : ''}`}
                onClick={() => run(a)}
                onMouseEnter={() => setSel(i)}
                role="option"
                aria-selected={i === sel}
              >
                <span className={styles.launchItemIcon}>
                  <NexIcon name={a.icon} />
                </span>
                <span className={styles.launchItemLabel}>{a.label}</span>
                <span className={styles.launchItemHint}>{a.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
