import { useState } from 'react';
import { describeWork } from '@/persistence/draft';
import type { RecoverableDraft } from '@/persistence/usePersistence';
import styles from '@/ui/firstrun/FirstRun.module.css';
import { CardLogo } from '@/ui/logo/LogoPlaces';
import { useModalDialog } from './useModalDialog';

/**
 * Crash-recovery prompt (design review DA-DES-2.4). Lists every project with autosaved work,
 * the newest first, with WHAT it holds and when, so nothing is lost without a word: each can
 * be recovered or discarded, and whatever is left alone is offered again next time. The counts
 * come from the same "meaningful work" rule that decides a draft is worth offering (#20), so a
 * rack-only or notes-only draft reads as "1 rack", not "0 devices · 0 links".
 */
export function RecoveryDialog({
  drafts,
  leaveLabel,
  onRecover,
  onDiscard,
  onLeave,
}: {
  drafts: readonly RecoverableDraft[];
  /** What going on without them is called: "Start fresh", or "Not now" over an open project. */
  leaveLabel: string;
  onRecover: (projectId: string) => void;
  onDiscard: (projectId: string) => void;
  onLeave: () => void;
}) {
  /** The copy whose Discard is being confirmed. */
  const [sure, setSure] = useState<string | null>(null);
  // No onClose: this one must be answered, so Escape doesn't dismiss it.
  const { titleId, dialogProps } = useModalDialog();
  const many = drafts.length > 1;
  return (
    <div className={styles.overlay}>
      <div className={styles.card} {...dialogProps}>
        <h1 id={titleId} className={styles.title}>Recover your work?</h1>
        <p className={styles.tagline}>
          {many
            ? `This browser kept autosaved copies of ${drafts.length} projects.`
            : 'We found an autosaved copy from a previous session.'}
        </p>
        <ul className={styles.drafts}>
          {drafts.map(({ draft, inUse }, i) => {
            const id = draft.projectId;
            const name = draft.name || 'Untitled project';
            const label = many ? { 'aria-label': `${inUse ? 'Open view-only' : 'Recover'}: ${name}` } : {};
            return (
              <li key={id} className={styles.draft}>
                {/* Not of a project with a password: that shows nothing of itself until it is opened. */}
                {!draft.protected && <CardLogo doc={draft.doc} />}
                <div className={styles.draftText}>
                  <strong>{name}</strong>
                  <span>
                    {describeWork(draft.doc)} · saved {new Date(draft.updatedAt).toLocaleString()}
                  </span>
                  {inUse ? (
                    <span>Open in another tab. You can look at it here, but not change it.</span>
                  ) : (
                    <span>{draft.inFile ? `Also saved in ${draft.inFile}` : 'Not saved to a file'}</span>
                  )}
                </div>
                {sure === id ? (
                  <div className={styles.draftBtns} role="group" aria-label={`Discard ${name}?`}>
                    <span className={styles.localNote}>This can’t be undone.</span>
                    <button className={styles.openBtn} autoFocus onClick={() => { setSure(null); onDiscard(id); }}>
                      Discard for good
                    </button>
                    <button className={styles.openBtn} onClick={() => setSure(null)}>
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className={styles.draftBtns}>
                    <button
                      className={`${styles.openBtn} ${i === 0 ? styles.primary : ''}`}
                      onClick={() => onRecover(id)}
                      {...label}
                    >
                      {inUse ? 'Open view-only' : 'Recover'}
                    </button>
                    <button
                      className={styles.openBtn}
                      onClick={() => setSure(id)}
                      disabled={inUse}
                      title={inUse ? 'Open in another tab. Close it there to discard this copy.' : undefined}
                      {...(many ? { 'aria-label': `Discard: ${name}` } : {})}
                    >
                      Discard
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className={styles.row} style={{ marginTop: 0 }}>
          <button className={styles.openBtn} onClick={onLeave}>
            {leaveLabel}
          </button>
          <span className={styles.localNote}>
            {many ? 'What you leave here is kept and offered again next time.' : 'It is kept, and offered again next time.'}
          </span>
        </div>
      </div>
    </div>
  );
}
