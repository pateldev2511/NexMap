import { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { defaultDeviceName } from '@/model/schema';
import type { Device } from '@/model/types';
import type { ChangeGroup, MergeChange, PastedDevice, PastedOutput } from '@/io/import/mergePlan';
import type { MergeReviewState } from './useMergeReview';
import { WarningLine } from './WarningLine';
import shared from './ImportDialog.module.css';
import styles from './MergeReview.module.css';

const GROUPS: { id: ChangeGroup; title: string; hint: string }[] = [
  { id: 'conflict', title: 'Conflicts', hint: 'Your design says something else. Tick the ones to replace.' },
  { id: 'changed', title: 'Changed', hint: 'The same thing, with more detail.' },
  { id: 'new', title: 'New', hint: 'Adds what is missing. Nothing is replaced.' },
];
const ROWS = 40;
const DEVICES = 8;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function count(changes: readonly MergeChange[], t: 'addDevice' | 'addLink'): number {
  return changes.reduce((n, c) => n + c.ops.filter((o) => o.t === t).length, 0);
}

/** What pasted command output would do to the open design, for the user to tick. */
export function MergeReview({ name, pasted, review }: { name: string; pasted: PastedOutput; review: MergeReviewState }) {
  const { changes, picked } = review;
  const devices = useMemo(
    () => [...useProjectStore.getState().devicesAll()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [],
  );
  const newDevices = count(picked, 'addDevice');
  const newLinks = count(picked, 'addLink');
  const updated = new Set(
    picked.flatMap((c) => c.ops.flatMap((o) => (o.t === 'device' ? [o.id] : o.t === 'port' || o.t === 'addPort' ? [o.deviceId] : []))),
  );
  const existing = devices.filter((d) => updated.has(d.id)).length;
  const inferred = picked.filter((c) => c.ops.some((o) => o.t === 'addLink' && o.link.inferred)).length;

  return (
    <>
      <div className={shared.summary}>
        <strong>{name}</strong> — will import <strong>{newDevices}</strong> device{newDevices === 1 ? '' : 's'} and{' '}
        <strong>{newLinks}</strong> link{newLinks === 1 ? '' : 's'}
        {existing > 0 && (
          <>
            , and update <strong>{existing}</strong> you already have
          </>
        )}
        .
      </div>
      {inferred > 0 && (
        <div className={shared.summary}>
          {inferred} of the links {inferred === 1 ? 'is' : 'are'} inferred from ARP: they show which addresses were
          seen, not how they are cabled.
        </div>
      )}
      {pasted.warnings.length > 0 && (
        <div className={shared.warnings}>
          {pasted.warnings.slice(0, 30).map((w, i) => (
            <WarningLine key={i} text={w} />
          ))}
        </div>
      )}

      {pasted.devices.length > 0 && <DeviceMatches pasted={pasted} review={review} devices={devices} />}

      {pasted.devices.length > 0 && changes.length === 0 && (
        <p className={styles.calm}>Nothing to change. Your design already matches this output.</p>
      )}
      {GROUPS.map((g) => (
        <Group key={g.id} {...g} changes={changes.filter((c) => c.group === g.id)} review={review} />
      ))}
    </>
  );
}

const BY = {
  name: 'Same name',
  serial: 'Same serial number',
  address: 'Same address',
  selection: 'Selected on the canvas',
} as const;

function DeviceMatches({ pasted, review, devices }: { pasted: PastedOutput; review: MergeReviewState; devices: Device[] }) {
  const [all, setAll] = useState(false);
  const byId = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);
  // Devices that need a decision first, then those already in the design, then the rest.
  const rows = useMemo(() => {
    const rank = (d: PastedDevice) => {
      const m = review.matches.get(d.key);
      return m?.by === 'ambiguous' ? 0 : d.facts && m?.target === 'new' && devices.length ? 1 : m?.by ? 2 : 3;
    };
    return [...pasted.devices].sort((a, b) => rank(a) - rank(b));
  }, [pasted, review.matches, devices.length]);
  if (devices.length === 0) return null;
  const shown = all ? rows : rows.slice(0, DEVICES);

  return (
    <section className={styles.group} aria-label="Devices in this paste">
      <h3 className={styles.title}>Devices in this paste</h3>
      <div className={styles.matches}>
        {shown.map((d) => {
          const m = review.matches.get(d.key);
          const target = review.targets.get(d.key) ?? 'new';
          const automatic = target === m?.target;
          const note =
            m?.by === 'ambiguous' && automatic
              ? m.candidates.length === 1
                ? 'Another device in this paste matches the same one. Choose which it is.'
                : `${m.candidates.length} devices match. Choose one.`
              : automatic && m?.by && m.by !== 'ambiguous'
                ? BY[m.by]
                : '';
          return (
            <div key={d.key} className={styles.match}>
              <span className={styles.matchName} title={d.name}>
                {d.name}
              </span>
              <TargetSelect
                label={`Where ${d.name} goes`}
                value={target}
                onChange={(t) => review.setTarget(d.key, t)}
                devices={devices}
                byId={byId}
                candidates={m?.by === 'ambiguous' ? m.candidates : []}
              />
              <span className={m?.by === 'ambiguous' && automatic ? styles.ask : styles.muted}>{note}</span>
            </div>
          );
        })}
      </div>
      {rows.length > shown.length && (
        <button type="button" className={shared.linkBtn} onClick={() => setAll(true)}>
          Show all {rows.length} devices
        </button>
      )}
    </section>
  );
}

const optionText = (d: Device) => {
  const extra = d.managementIp || (d.name === defaultDeviceName(d.type) ? '' : defaultDeviceName(d.type));
  return `${d.name || 'Unnamed'}${extra ? ` (${extra})` : ''}`;
};

/** Options for the whole design are only built for the select in use: there may be thousands. */
function TargetSelect({
  label,
  value,
  onChange,
  devices,
  byId,
  candidates,
}: {
  label: string;
  value: string;
  onChange: (target: string) => void;
  devices: Device[];
  byId: Map<string, Device>;
  candidates: string[];
}) {
  const [open, setOpen] = useState(false);
  const current = byId.get(value);
  const likely = candidates.flatMap((id) => byId.get(id) ?? []);
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={value}
      onFocus={() => setOpen(true)}
      onMouseDown={() => setOpen(true)}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="new">Add as a new device</option>
      <option value="skip">Leave out</option>
      {likely.length > 0 && (
        <optgroup label="Same name">
          {likely.map((d) => (
            <option key={d.id} value={d.id}>
              {optionText(d)}
            </option>
          ))}
        </optgroup>
      )}
      {open ? (
        <optgroup label="In your design">
          {devices
            .filter((d) => !candidates.includes(d.id))
            .map((d) => (
              <option key={d.id} value={d.id}>
                {optionText(d)}
              </option>
            ))}
        </optgroup>
      ) : (
        current && !candidates.includes(value) && <option value={value}>{optionText(current)}</option>
      )}
    </select>
  );
}

function Tick({ checked, mixed, label, onChange }: { checked: boolean; mixed?: boolean; label: string; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!mixed;
  }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)} />;
}

function Group({
  id,
  title,
  hint,
  changes,
  review,
}: {
  id: ChangeGroup;
  title: string;
  hint: string;
  changes: MergeChange[];
  review: MergeReviewState;
}) {
  const [all, setAll] = useState(false);
  const sections = useMemo(() => {
    const m = new Map<string, MergeChange[]>();
    for (const c of changes) {
      const list = m.get(c.section);
      if (list) list.push(c);
      else m.set(c.section, [c]);
    }
    // VLANs and links stay in sight however many devices there are.
    const shared = (name: string) => Number(name !== 'VLANs' && name !== 'Links');
    return [...m].sort((a, b) => (m.size > ROWS ? shared(a[0]) - shared(b[0]) : 0));
  }, [changes]);
  if (changes.length === 0) return null;
  const on = changes.filter(review.isOn).length;
  return (
    <section className={`${styles.group} ${styles[id]}`} aria-label={title}>
      <header className={styles.head}>
        <Tick
          checked={on === changes.length}
          mixed={on > 0 && on < changes.length}
          label={`All ${title.toLowerCase()}`}
          onChange={(v) => review.setOn(changes, v)}
        />
        <h3 className={styles.title}>{title}</h3>
        <span className={styles.count}>
          {on === changes.length ? on : `${on} of ${changes.length}`}
        </span>
        <span className={styles.muted}>{hint}</span>
      </header>
      {(all ? sections : sections.slice(0, ROWS)).map(([name, list]) => (
        <Section key={name} name={name} group={title} changes={list} review={review} />
      ))}
      {!all && sections.length > ROWS && (
        <button type="button" className={`${shared.linkBtn} ${styles.moreSections}`} onClick={() => setAll(true)}>
          Show {sections.length - ROWS} more
        </button>
      )}
    </section>
  );
}

function Section({ name, group, changes, review }: { name: string; group: string; changes: MergeChange[]; review: MergeReviewState }) {
  const [all, setAll] = useState(false);
  const on = changes.filter(review.isOn).length;
  const shown = all ? changes : changes.slice(0, ROWS);
  const picked = useMemo(() => new Set(review.picked.map((c) => c.id)), [review.picked]);
  const single = changes.length === 1 && changes[0]!.label === 'New device';
  return (
    <div className={styles.section}>
      {!single && (
        <label className={styles.sectionHead}>
          <Tick
            checked={on === changes.length}
            mixed={on > 0 && on < changes.length}
            label={`${group}: all of ${name}`}
            onChange={(v) => review.setOn(changes, v)}
          />
          <span className={styles.sectionName}>{name}</span>
          <span className={styles.muted}>{plural(changes.length, 'item')}</span>
        </label>
      )}
      {shown.map((c) => {
        const ticked = review.isOn(c);
        const blocked = ticked && !picked.has(c.id);
        return (
          <label key={c.id} className={`${styles.row} ${single ? styles.solo : ''} ${name === 'Links' ? styles.wide : ''} ${ticked && !blocked ? '' : styles.off}`}>
            <Tick checked={ticked} label={`${single ? name : c.label}`} onChange={(v) => review.setOn([c], v)} />
            <span className={styles.label}>{single ? name : c.label}</span>
            <span className={styles.value}>
              {c.from !== undefined && (
                <>
                  <span className={styles.from}>{c.from || 'blank'}</span>
                  <span className={styles.arrow} aria-label="becomes">
                    →
                  </span>
                </>
              )}
              <span className={styles.to}>{c.to}</span>
              {blocked && <span className={styles.ask}> Needs a device you left out</span>}
            </span>
            {c.source && <span className={styles.source}>{c.source}</span>}
          </label>
        );
      })}
      {changes.length > shown.length && (
        <button type="button" className={`${shared.linkBtn} ${styles.more}`} onClick={() => setAll(true)}>
          Show all {changes.length}
        </button>
      )}
    </div>
  );
}
