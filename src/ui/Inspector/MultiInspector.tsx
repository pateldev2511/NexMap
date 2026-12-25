import { useRef, useState } from 'react';
import { MIXED, carried, setOnAll, shared, toggleVlan } from '@/model/bulkEdit';
import type { Device, Link } from '@/model/types';
import { vlanLooks } from '@/model/vlanLook';
import { MODELS, ROLES, VENDORS } from '@/lib/deviceCatalog';
import { useProjectStore } from '@/store/projectStore';
import { PlaceSelect } from '@/ui/PlaceSelect';
import { BelongsField } from './BelongsField';
import { ComboBox } from './ComboBox';
import vlanStyles from './LinkVlans.module.css';
import styles from './Inspector.module.css';

/**
 * Several things selected: set a field on all of them at once. A field shows the value they
 * share, or says they differ; nothing changes until something is picked or typed. Every change
 * is one undo step. With devices selected, the connections between them can be set too.
 */
export function MultiInspector({ devices, links, between }: { devices: Device[]; links: Link[]; between: boolean }) {
  const editEach = useProjectStore((s) => s.editEach);
  const setDevices = (patch: Partial<Device>) => editEach('device', setOnAll(devices, patch));
  const setLinks = (patch: Partial<Link>) => editEach('link', setOnAll(links, patch));
  const st = useProjectStore.getState();
  const placed = shared(devices, 'locationId');
  const looks = vlanLooks(st.vlansAll(), st.linksAll());
  const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  return (
    <>
      {devices.length < 2 && links.length === 0 && (
        <div className={styles.empty}>Drag to move them together, or press Delete to remove them.</div>
      )}
      {devices.length > 1 && (
        <div className={styles.group}>
          <div className={styles.groupTitle}>{many(devices.length, 'device')}</div>
          <TextField label="Vendor" value={shared(devices, 'vendor')} options={VENDORS} onSet={(vendor) => setDevices({ vendor })} />
          <TextField label="Model" value={shared(devices, 'model')} options={MODELS} onSet={(model) => setDevices({ model })} />
          <TextField label="Role" value={shared(devices, 'role')} options={ROLES} onSet={(role) => setDevices({ role })} />
          <Choice
            label="Status"
            value={devices.every((d) => (d.status ?? 'active') === (devices[0]!.status ?? 'active')) ? (devices[0]!.status ?? 'active') : MIXED}
            options={[['active', 'Active'], ['planned', 'Planned'], ['maintenance', 'Maintenance'], ['decommissioned', 'Decommissioned']]}
            onSet={(v) => setDevices({ status: v === 'active' ? undefined : (v as Device['status']) })}
          />
          <TextField label="Location" value={shared(devices, 'location')} options={[]} onSet={(location) => setDevices({ location })} />
          {st.locationsAll().length > 0 && (
            <div className={styles.field}>
              <label>Place</label>
              <PlaceSelect
                value={placed === MIXED ? undefined : placed}
                none={placed === MIXED ? 'They differ' : 'Not set'}
                label="Place of all"
                onChange={(locationId) => setDevices({ locationId })}
              />
            </div>
          )}
          <div className={styles.field}>
            <label>Belongs</label>
            <BelongsField devices={devices} className={styles.stack} buttonClass={styles.inlineBtn} />
          </div>
          <TextField label="Owner" value={shared(devices, 'owner')} options={[]} onSet={(owner) => setDevices({ owner })} />
        </div>
      )}
      {links.length > 0 && (
        <div className={styles.group}>
          <div className={styles.groupTitle}>
            {many(links.length, 'connection')}
            {between ? ' between them' : ''}
          </div>
          {looks.size > 0 && (
            <div className={styles.field}>
              <label>VLANs carried</label>
              <div className={vlanStyles.chips} role="group" aria-label="VLANs on all of them">
                {[...looks.values()].map((v) => {
                  const on = carried(links, v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={vlanStyles.chip}
                      aria-pressed={on === 'some' ? 'mixed' : on === 'all'}
                      title={on === 'some' ? 'On some of them. Click to add it to all.' : undefined}
                      onClick={() => editEach('link', toggleVlan(links, v.id, on !== 'all'))}
                    >
                      <i style={{ background: v.color }} />
                      {v.id}
                      {v.name && <span>{v.name}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <Choice
            label="VLAN lines"
            value={links.every((l) => !!l.splitVlans === !!links[0]!.splitVlans) ? (links[0]!.splitVlans ? 'split' : 'one') : MIXED}
            options={[['one', 'One line'], ['split', 'One line per VLAN']]}
            onSet={(v) => setLinks({ splitVlans: v === 'split' ? true : undefined })}
          />
          <TextField label="Bandwidth" value={shared(links, 'bandwidth')} options={['1G', '2.5G', '10G', '25G', '40G', '100G']} onSet={(bandwidth) => setLinks({ bandwidth })} />
          <TextField label="Type" value={shared(links, 'linkType')} options={['ethernet', 'fiber', 'wireless', 'vpn']} onSet={(linkType) => setLinks({ linkType })} />
          <Choice
            label="Routing"
            value={links.every((l) => (l.routing ?? 'straight') === (links[0]!.routing ?? 'straight')) ? (links[0]!.routing ?? 'straight') : MIXED}
            options={[['straight', 'Straight'], ['orthogonal', 'Right angles'], ['curved', 'Curved']]}
            onSet={(v) => setLinks({ routing: v as Link['routing'] })}
          />
        </div>
      )}
    </>
  );
}

/** Free text with suggestions, applied when it is finished rather than letter by letter. */
function TextField({
  label,
  value,
  options,
  onSet,
}: {
  label: string;
  value: string | undefined | typeof MIXED;
  options: readonly string[];
  onSet: (value: string | undefined) => void;
}) {
  const now = value === MIXED ? '' : (value ?? '');
  // The latest text, for a commit in the same tick as the change (picking a suggestion).
  const typed = useRef<string | null>(null);
  const [draft, show] = useState<string | null>(null);
  const setDraft = (d: string | null) => {
    typed.current = d;
    show(d);
  };
  return (
    <div className={styles.field}>
      <label>{label}</label>
      <ComboBox
        value={draft ?? now}
        options={options}
        placeholder={value === MIXED ? 'They differ' : ''}
        ariaLabel={`${label} of all`}
        onChange={setDraft}
        onCommit={() => {
          const d = typed.current;
          setDraft(null);
          // Leaving a field that says "they differ" untouched must not blank them all.
          if (d !== null && d.trim() !== now) onSet(d.trim() || undefined);
        }}
      />
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  onSet,
}: {
  label: string;
  value: string | typeof MIXED;
  options: readonly (readonly [string, string])[];
  onSet: (value: string) => void;
}) {
  return (
    <div className={styles.field}>
      <label>{label}</label>
      <select aria-label={`${label} of all`} value={value === MIXED ? '' : value} onChange={(e) => e.target.value && onSet(e.target.value)}>
        {value === MIXED && <option value="">They differ</option>}
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

