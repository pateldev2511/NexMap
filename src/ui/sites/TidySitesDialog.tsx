import { useMemo, useState } from 'react';
import { tidySites } from '@/canvas/tidyUp';
import { isParked } from '@/model/parked';
import { NO_SITE, SITE_LEVELS, levelInfo, usefulLevel, type SiteLevel } from '@/model/sites';
import { useProjectStore } from '@/store/projectStore';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import dialog from '@/ui/dialogs/ImportDialog.module.css';
import { NexIcon } from '@/ui/icons/NexIcon';
import { count, useSites } from './useSites';
import styles from './SiteDialogs.module.css';

/** Keep the devices of each site together: which places count, and what is drawn round them. */
export function TidySitesDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [level, setLevel] = useState<SiteLevel>(() => {
    const s = useProjectStore.getState();
    return s.siteLevel ?? s.openedSite?.level ?? usefulLevel({ devices: s.devicesAll(), racks: s.racksAll(), locations: s.locationsAll() });
  });
  const [redo, setRedo] = useState(false);
  const [frames, setFrames] = useState(true);
  const { cards } = useSites(level);
  const info = levelInfo(level);
  const sites = cards.filter((c) => c.key !== NO_SITE && c.devices.length > 0);
  const loose = cards.find((c) => c.key === NO_SITE)?.devices.length ?? 0;
  const locked = useMemo(() => {
    const s = useProjectStore.getState();
    return s.devicesAll().filter((d) => !isParked(d) && (d.locked || s.isLayerLocked(d.layerId))).length;
  }, []);

  return (
    <div className={dialog.overlay} onClick={onClose}>
      <div className={`${dialog.dialog} ${styles.small}`} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={dialog.head}>
          <h2 id={titleId}>Tidy up by site</h2>
          <button className={dialog.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={`${dialog.body} ${styles.form}`}>
          <p>Puts the devices of each site together, the sites side by side, and leads the links between them round the others.</p>
          <label className={styles.row}>
            <span>Keep together</span>
            <select value={level} onChange={(e) => setLevel(e.target.value as SiteLevel)}>
              {SITE_LEVELS.map((l) => (
                <option key={l.key} value={l.key}>
                  Each {l.one.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={frames} onChange={(e) => setFrames(e.target.checked)} />
            <span>Draw a frame with its name round each</span>
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
            <span>
              Arrange the inside again too
              <small>Otherwise a {info.one.toLowerCase()} whose devices already stand together stays as you drew it.</small>
            </span>
          </label>
          <p className={styles.note} role="status">
            {sites.length === 0
              ? `No device on the diagram has a ${info.one.toLowerCase()} yet. Set its Place in the Inspector first.`
              : [
                  `${count(sites.length, info.one.toLowerCase(), info.many.toLowerCase())}, ${count(sites.reduce((n, s) => n + s.devices.length, 0), 'device')}.`,
                  loose > 0 && `${count(loose, 'device')} without one ${loose === 1 ? 'goes' : 'go'} beside them.`,
                  locked > 0 && `${count(locked, 'locked device')} ${locked === 1 ? 'stays' : 'stay'} in place.`,
                  'It is one step to undo.',
                ]
                  .filter(Boolean)
                  .join(' ')}
          </p>
        </div>
        <div className={dialog.foot}>
          <button className={dialog.btn} onClick={onClose}>
            Cancel
          </button>
          <button
            className={`${dialog.btn} ${dialog.primary}`}
            disabled={sites.length === 0}
            onClick={() => {
              useProjectStore.getState().showSites(null);
              onClose();
              tidySites({ level, redo, frames });
            }}
          >
            Tidy up
          </button>
        </div>
      </div>
    </div>
  );
}
