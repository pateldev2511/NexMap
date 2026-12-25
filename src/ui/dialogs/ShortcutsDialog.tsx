import { useState } from 'react';
import { getConnectMode, setConnectMode, type ConnectMode } from '@/lib/prefs';
import { GUIDE } from '@/lib/links';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from './useModalDialog';
import type { Designer } from '@/model/projectKind';
import { shortcutsFor } from './shortcuts';
import styles from './ImportDialog.module.css';

export function ShortcutsDialog({ designer = 'network', onClose }: { designer?: Designer; onClose: () => void }) {
  const [connect, setConnect] = useState<ConnectMode>(() => getConnectMode());
  const { titleId, dialogProps } = useModalDialog(onClose);
  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 id={titleId}>Keyboard shortcuts{designer === 'network' && <> &amp; settings</>}</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={styles.body}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
            {shortcutsFor(designer).map((g) => (
              <div key={g.title}>
                <div
                  style={{
                    fontSize: 11,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--chrome-fg-muted)',
                    marginBottom: 6,
                  }}
                >
                  {g.title}
                </div>
                {g.items.map(([key, desc]) => (
                  <div
                    key={key + desc}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '3px 0',
                      fontSize: 12,
                    }}
                  >
                    <span style={{ color: 'var(--chrome-fg-muted)' }}>{desc}</span>
                    <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {designer === 'network' && <div
            style={{
              marginTop: 18,
              paddingTop: 14,
              borderTop: '1px solid var(--chrome-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span style={{ fontSize: 12, color: 'var(--chrome-fg-muted)' }}>
              Connect behavior:
            </span>
            <select
              value={connect}
              onChange={(e) => {
                const m = e.target.value as ConnectMode;
                setConnect(m);
                setConnectMode(m);
              }}
              style={{
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid var(--chrome-border)',
                background: 'var(--canvas-bg)',
                color: 'var(--chrome-fg)',
              }}
            >
              <option value="both">Click or drag</option>
              <option value="drag">Drag only</option>
              <option value="click">Click only</option>
            </select>
          </div>}
        </div>
        <div className={styles.foot}>
          <a href={GUIDE} target="_blank" rel="noreferrer noopener" style={{ marginRight: 'auto', fontSize: 13 }}>
            Read the guide
          </a>
          <button className={`${styles.btn} ${styles.primary}`} onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
