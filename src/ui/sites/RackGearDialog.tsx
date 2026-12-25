import { useMemo, useState } from 'react';
import { defaultDeviceName } from '@/model/schema';
import type { Device } from '@/model/types';
import { offDiagram } from '@/rack/ontoDiagram';
import { useProjectStore } from '@/store/projectStore';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import dialog from '@/ui/dialogs/ImportDialog.module.css';
import { NexIcon } from '@/ui/icons/NexIcon';
import { count } from './useSites';
import styles from './SiteDialogs.module.css';

/** Which gear from the racks goes on the diagram: the same devices, so nothing is in the design twice. */
export function RackGearDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const rev = useProjectStore((s) => s.rev);
  const { waiting, passive, racks } = useMemo(() => {
    void rev;
    const s = useProjectStore.getState();
    return { ...offDiagram(s.devicesAll()), racks: new Map(s.racksAll().map((r) => [r.id, r.name])) };
  }, [rev]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(waiting.map((d) => d.id)));
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const rows = (list: Device[]) =>
    list
      .filter((d) => !q || [d.name, racks.get(d.rackId ?? ''), defaultDeviceName(d.type)].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => (racks.get(a.rackId ?? '') ?? '').localeCompare(racks.get(b.rackId ?? '') ?? '') || a.name.localeCompare(b.name));
  const all = [...waiting, ...passive];
  const chosen = all.filter((d) => picked.has(d.id));
  const toggle = (ids: string[], on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });

  const group = (title: string, note: string, list: Device[]) => {
    const seen = rows(list);
    const on = seen.filter((d) => picked.has(d.id)).length;
    if (seen.length === 0) return null;
    return (
      <fieldset className={styles.gear}>
        <legend>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={on === seen.length}
              ref={(el) => {
                if (el) el.indeterminate = on > 0 && on < seen.length;
              }}
              onChange={(e) => toggle(seen.map((d) => d.id), e.target.checked)}
            />
            <b>{title}</b>
          </label>
        </legend>
        <p>{note}</p>
        <ul>
          {seen.map((d) => (
            <li key={d.id}>
              <label className={styles.check}>
                <input type="checkbox" checked={picked.has(d.id)} onChange={(e) => toggle([d.id], e.target.checked)} />
                <span>
                  {d.name || 'Unnamed'}
                  <small>
                    {[defaultDeviceName(d.type), racks.get(d.rackId ?? '') ?? 'Not in a rack', d.ru && d.mount !== 'rail' ? `U${d.ru}` : ''].filter(Boolean).join(' · ')}
                  </small>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    );
  };

  return (
    <div className={dialog.overlay} onClick={onClose}>
      <div className={`${dialog.dialog} ${styles.small}`} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={dialog.head}>
          <h2 id={titleId}>Put rack gear on the diagram</h2>
          <button className={dialog.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={`${dialog.body} ${styles.form}`}>
          {all.length === 0 ? (
            <p>Everything in your racks is on the diagram already.</p>
          ) : (
            <>
              <p>It stays in its rack: both designers show the same device. Links come from the cables between them.</p>
              {all.length > 8 && (
                <input
                  type="search"
                  className={styles.search}
                  value={find}
                  placeholder="Find gear by name, rack or type"
                  aria-label="Find gear"
                  onChange={(e) => setFind(e.target.value)}
                />
              )}
              {group('Network gear', 'It belongs on the diagram and is not on it yet.', waiting)}
              {group('Only in the rack', 'Power, panels and shelves. What you choose is on both from then on.', passive)}
              {rows(all).length === 0 && <p>No gear matches “{find.trim()}”.</p>}
            </>
          )}
        </div>
        <div className={dialog.foot}>
          <button className={dialog.btn} onClick={onClose}>
            {all.length === 0 ? 'Close' : 'Cancel'}
          </button>
          {all.length > 0 && (
            <button
              className={`${dialog.btn} ${dialog.primary}`}
              disabled={chosen.length === 0}
              onClick={() => {
                onClose();
                useProjectStore.getState().addToDiagram(chosen.map((d) => d.id));
              }}
            >
              Add {count(chosen.length, 'device')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
