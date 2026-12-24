import { useState } from 'react';
import type { Link } from '@/model/types';
import { carriedVlans } from '@/canvas/linkArt';
import { vlanLooks } from '@/model/vlanLook';
import { VLAN_MAX, VLAN_MIN } from '@/rack/vlan';
import { useProjectStore } from '@/store/projectStore';
import styles from './LinkVlans.module.css';

/** "40", "40 Servers", "vlan 40: Servers" → an id and what to call it. */
export function parseNewVlan(text: string): { id: number; name: string } | null {
  const m = /^\s*(?:vlan\s*)?(\d{1,4})(?:[\s:,-]+(.*))?$/i.exec(text);
  const id = m ? Number(m[1]) : NaN;
  if (!(id >= VLAN_MIN && id <= VLAN_MAX)) return null;
  return { id, name: (m![2] ?? '').trim().slice(0, 60) };
}

/**
 * The VLANs a connection carries, picked from the design's own list, and whether to draw each
 * as a line of its own. Typing "40 Servers" adds a VLAN the design doesn't have yet.
 */
export function LinkVlans({ link }: { link: Link }) {
  const updateLink = useProjectStore((s) => s.updateLink);
  const endEdit = useProjectStore((s) => s.endEdit);
  const addVlan = useProjectStore((s) => s.addVlan);
  useProjectStore((s) => s.rev);
  const [draft, setDraft] = useState('');
  const st = useProjectStore.getState();
  const table = st.vlansAll();
  const looks = vlanLooks(table, st.linksAll());
  const { ids, exact } = carriedVlans(link, looks);
  const offered = [...new Set([...table.map((v) => v.vlanId), ...ids])]
    .filter((id) => id >= VLAN_MIN && id <= VLAN_MAX)
    .sort((a, b) => a - b);

  const carry = (next: number[]) => {
    const list = [...new Set(next)].sort((a, b) => a - b);
    const after: Partial<Link> = { vlan: list.length ? list.join(',') : undefined };
    // Several VLANs on one connection is a trunk; say so unless the user already chose.
    if (list.length > 1 && !link.mode) after.mode = 'trunk';
    updateLink(link.id, { vlan: link.vlan, mode: link.mode }, { mode: link.mode, ...after });
    endEdit();
  };
  const parsed = parseNewVlan(draft);
  const add = () => {
    if (!parsed) return;
    if (!table.some((v) => v.vlanId === parsed.id)) addVlan(parsed.id, parsed.name || `VLAN ${parsed.id}`);
    carry([...ids, parsed.id]);
    setDraft('');
  };

  return (
    <div className={styles.root}>
      {offered.length > 0 && (
        <div className={styles.chips} role="group" aria-label="VLANs carried">
          {offered.map((id) => {
            const v = looks.get(id);
            const on = ids.includes(id);
            return (
              <button
                key={id}
                type="button"
                className={styles.chip}
                aria-pressed={on}
                // A list this can't rewrite ("1-4094", a name) stays as typed.
                disabled={ids.length > 0 && !exact}
                onClick={() => carry(on ? ids.filter((x) => x !== id) : [...ids, id])}
              >
                <i style={{ background: v?.color }} />
                {id}
                {v?.name && <span>{v.name}</span>}
              </button>
            );
          })}
        </div>
      )}
      <form
        className={styles.add}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={draft}
          placeholder="Add a VLAN: 40 Servers"
          aria-label="Add a VLAN to this connection"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={!parsed || (ids.length > 0 && !exact)}>
          Add
        </button>
      </form>
      <label className={styles.split}>
        <input
          type="checkbox"
          checked={!!link.splitVlans}
          disabled={ids.length < 2 && !link.splitVlans}
          onChange={(e) => {
            updateLink(link.id, { splitVlans: link.splitVlans }, { splitVlans: e.target.checked || undefined });
            endEdit();
          }}
        />
        <span>
          One line per VLAN
          <small>{ids.length < 2 ? 'Pick two or more VLANs first' : 'Each in its own color, with its name'}</small>
        </span>
      </label>
    </div>
  );
}
