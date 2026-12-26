import { useMemo, useState } from 'react';
import { runExport, type ExportFormat } from '@/io/export';
import { downloadBlob } from '@/io/export/raster';
import { documentBrand, hasPicture } from '@/model/logo';
import { redactDocument } from '@/model/redact';
import { useProjectStore } from '@/store/projectStore';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from './useModalDialog';
import shared from './ImportDialog.module.css';
import styles from './SafeCopyDialog.module.css';

const FORMATS: { key: ExportFormat | 'nexmap'; label: string; hint: string }[] = [
  { key: 'nexmap', label: 'NexMap file', hint: 'They can open and edit it' },
  { key: 'png', label: 'Picture', hint: 'PNG, for a chat or a ticket' },
  { key: 'pdf', label: 'PDF', hint: 'To read or print' },
];
const SAMPLES = 4;

/**
 * "Share a safe copy": the design with its identity removed (see model/redact), for a vendor, a
 * forum or an AI chat. Shows real before-and-after rows, because trust needs seeing.
 */
export function SafeCopyDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [format, setFormat] = useState<(typeof FORMATS)[number]['key']>('nexmap');
  const [hideHardware, setHideHardware] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const projection = useProjectStore((s) => s.projection);
  const rev = useProjectStore((s) => s.rev);

  const { source, made } = useMemo(() => {
    void rev;
    const source = useProjectStore.getState().getDocument();
    return { source, made: redactDocument(source, { hideHardware }, new Date().toISOString()) };
  }, [rev, hideHardware]);
  const samples = useMemo(() => {
    const by = new Map(made.doc.devices.map((d) => [d.name, d]));
    const pick = [...source.devices].sort((a, b) => Number(!!b.managementIp) - Number(!!a.managementIp)).slice(0, SAMPLES);
    return pick.map((d) => ({ id: d.id, from: d, to: by.get(made.names.get(d.id)!)! }));
  }, [source, made]);
  const empty = source.devices.length + source.racks.length === 0;

  const { notes, images, rules } = made.dropped;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const owner = documentBrand(source);
  const left = [owner && (!hasPicture(owner) ? 'the organisation’s name' : owner.organisation ? 'the logo with its name' : 'the logo'), notes && count(notes, 'note'), images && count(images, 'picture'), rules && count(rules, 'rule')].filter(Boolean);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const fileName = 'network-safe-copy';
      const { doc } = made;
      if (format === 'nexmap') {
        downloadBlob(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), `${fileName}.nexmap`);
        setMessage({ ok: true, text: `Saved ${fileName}.nexmap. Your own project is unchanged.` });
      } else {
        const outcome = await runExport(
          { devices: doc.devices, links: doc.links, objects: doc.objects, vlans: doc.vlans, subnets: doc.subnets, racks: doc.racks, projectName: doc.project.name, doc },
          { format, scale: 2, quality: 0.92, pageSize: 'a4', orientation: 'landscape', fileName, background: '#ffffff', includeLabels: true, projection, health: null, colour: null },
        );
        setMessage({ ok: true, text: outcome.warning ?? `Saved ${outcome.fileName}. Your own project is unchanged.` });
      }
    } catch (e) {
      setMessage({ ok: false, text: `Could not make the copy: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={shared.overlay} onClick={onClose}>
      <div className={shared.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={shared.head}>
          <h2 id={titleId}>Share a safe copy</h2>
          <button className={shared.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={shared.body}>
          <p className={styles.lead}>
            The same network with its identity removed, for a vendor, a forum or a colleague. Subnets still match up, so
            problems can still be found. Made on this computer; your project doesn’t change.
          </p>
          {samples.length > 0 && (
            <table className={styles.samples}>
              <thead>
                <tr>
                  <th>Yours</th>
                  <th aria-hidden="true" />
                  <th>In the copy</th>
                </tr>
              </thead>
              <tbody>
                {samples.map(({ id, from, to }) => (
                  <tr key={id}>
                    <td>
                      {from.name} <code>{from.managementIp}</code>
                    </td>
                    <td aria-hidden="true">→</td>
                    <td>
                      {to.name} <code>{to.managementIp}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ul className={styles.list}>
            <li>
              <b>Replaced:</b> device, rack, place, zone and layer names; every IP address.
            </li>
            <li>
              <b>Left out:</b> serial numbers, asset tags, owners, circuit IDs, VLAN and subnet names, cable labels,
              descriptions{left.length > 0 && <> and {left.join(', ')}</>}.
            </li>
            <li>
              <b>Kept:</b> the layout, cabling, port names like Gi0/1, VLAN numbers and speeds.
            </li>
          </ul>
          <label className={styles.check}>
            <input type="checkbox" checked={hideHardware} onChange={(e) => setHideHardware(e.target.checked)} />
            <span>
              Also hide makers and models
              <small>They help someone help you, but also tell a stranger which weaknesses to try.</small>
            </span>
          </label>
          <div className={styles.formats} role="radiogroup" aria-label="Save as">
            {FORMATS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="radio"
                aria-checked={format === f.key}
                className={`${shared.kindBtn} ${format === f.key ? shared.active : ''}`}
                title={f.hint}
                onClick={() => setFormat(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
          {message && (
            <p className={message.ok ? styles.ok : styles.bad} role="status">
              {message.text}
            </p>
          )}
        </div>
        <div className={shared.foot}>
          <button className={shared.btn} onClick={onClose}>
            Close
          </button>
          <button className={`${shared.btn} ${shared.primary}`} onClick={() => void save()} disabled={busy || empty}>
            {busy ? 'Making it…' : 'Save the copy'}
          </button>
        </div>
      </div>
    </div>
  );
}
