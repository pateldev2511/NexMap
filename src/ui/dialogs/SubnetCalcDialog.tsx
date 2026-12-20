import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { createSubnet } from '@/model/schema';
import { cidrsOverlap } from '@/lib/ipcidr';
import { planVlsm, splitSubnet, subnetInfo, summarizeCidrs, type VlsmRequest } from '@/lib/subnetCalc';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from './useModalDialog';
import styles from './SubnetCalcDialog.module.css';

type TabId = 'calc' | 'split' | 'plan';

const TABS: { id: TabId; label: string }[] = [
  { id: 'calc', label: 'Calculate' },
  { id: 'split', label: 'Split' },
  { id: 'plan', label: 'Plan (VLSM)' },
];

const DEFAULT_CIDR = '192.168.1.0/24';
const MAX_CHILDREN = 256;
const FREE_SHOWN = 6;

const n = (v: number) => v.toLocaleString();
const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;

const INVALID_MSG =
  'That doesn’t look like a valid IPv4 address range. Try an address and a size, like 192.168.1.0/24.';

interface PlanRow {
  id: number;
  name: string;
  hosts: string;
}

/**
 * Subnet calculator: look up a range, split it into equal pieces, or plan unequal
 * subnets (VLSM). All address math lives in lib/subnetCalc; this is only the face.
 * Bulk adds go through importSemantics, so each is exactly one undo step.
 */
export function SubnetCalcDialog({
  onClose,
  initialCidr,
}: {
  onClose: () => void;
  initialCidr?: string;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const baseId = useId();
  const rev = useProjectStore((s) => s.rev);

  const existing = useMemo(() => {
    void rev;
    return useProjectStore
      .getState()
      .subnetsAll()
      .map((s) => ({ name: s.name, cidr: s.cidr, norm: subnetInfo(s.cidr)?.cidr ?? s.cidr }));
  }, [rev]);
  const existingNorm = useMemo(() => new Set(existing.map((e) => e.norm)), [existing]);

  const [start] = useState(() => initialCidr?.trim() || existing[0]?.cidr || DEFAULT_CIDR);
  const [tab, setTab] = useState<TabId>('calc');
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ calc: null, split: null, plan: null });

  // Calculate
  const [calcCidr, setCalcCidr] = useState(start);
  // Split
  const [splitCidr, setSplitCidr] = useState(start);
  const [splitInto, setSplitInto] = useState<number | null>(null);
  // Plan
  const [planCidr, setPlanCidr] = useState(start);
  const [avoid, setAvoid] = useState(true);
  const nextId = useRef(3);
  const [rows, setRows] = useState<PlanRow[]>([
    { id: 1, name: 'Staff', hosts: '100' },
    { id: 2, name: 'Guests', hosts: '50' },
  ]);
  const focusNew = useRef(false);

  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const inputs = document.querySelectorAll<HTMLInputElement>(`[data-plan-name="${baseId}"]`);
    inputs[inputs.length - 1]?.focus();
  }, [rows.length, baseId]);

  function commitSubnets(items: { cidr: string; name?: string }[]) {
    useProjectStore
      .getState()
      .importSemantics(items.map((i) => createSubnet(i.cidr, i.name ? { name: i.name } : {})), []);
  }
  const flash = (msg: string) => useProjectStore.getState().setFlash(msg);

  // ---- Calculate ----
  const calcInfo = useMemo(() => subnetInfo(calcCidr.trim()), [calcCidr]);
  const calcOverlaps = useMemo(
    () =>
      calcInfo
        ? existing.filter((e) => e.norm !== calcInfo.cidr && cidrsOverlap(calcInfo.cidr, e.cidr))
        : [],
    [calcInfo, existing],
  );
  const calcDup = calcInfo ? existingNorm.has(calcInfo.cidr) : false;

  function addCalc() {
    if (!calcInfo || calcDup) return;
    commitSubnets([{ cidr: calcInfo.cidr }]);
    flash(`Added ${calcInfo.cidr} to the IP plan.`);
  }

  // ---- Split ----
  const splitInfo = useMemo(() => subnetInfo(splitCidr.trim()), [splitCidr]);
  const splitOptions = useMemo(() => {
    if (!splitInfo) return [];
    const out: { prefix: number; label: string }[] = [];
    for (let p = splitInfo.prefix + 1; p <= Math.min(32, splitInfo.prefix + 8); p++) {
      const count = 2 ** (p - splitInfo.prefix);
      if (count > MAX_CHILDREN) break;
      const hosts = subnetInfo(`${splitInfo.network}/${p}`)?.usableHosts ?? 0;
      out.push({ prefix: p, label: `/${p} — ${plural(count, 'subnet')} of ${plural(hosts, 'host')}` });
    }
    return out;
  }, [splitInfo]);
  const splitPrefix =
    splitOptions.find((o) => o.prefix === splitInto)?.prefix ??
    (splitOptions[1] ?? splitOptions[0])?.prefix ??
    null;
  const children = useMemo(
    () =>
      splitInfo && splitPrefix !== null
        ? (splitSubnet(splitInfo.cidr, splitPrefix, MAX_CHILDREN) ?? []).map((c) => {
            const info = subnetInfo(c);
            return {
              cidr: c,
              range: info?.firstHost && info.lastHost ? `${info.firstHost} – ${info.lastHost}` : 'no usable hosts',
              inPlan: existingNorm.has(c),
            };
          })
        : [],
    [splitInfo, splitPrefix, existingNorm],
  );
  const missing = children.filter((c) => !c.inPlan);

  function addSplit() {
    if (missing.length === 0) return;
    commitSubnets(missing.map((c) => ({ cidr: c.cidr })));
    const skipped = children.length - missing.length;
    flash(
      `Added ${plural(missing.length, 'subnet')} from ${splitInfo?.cidr ?? ''}` +
        (skipped ? ` (${n(skipped)} already in the plan)` : '') +
        '.',
    );
  }

  // ---- Plan ----
  const planInfo = useMemo(() => subnetInfo(planCidr.trim()), [planCidr]);
  const requests = useMemo(() => {
    const out: VlsmRequest[] = [];
    rows.forEach((r, i) => {
      if (r.hosts.trim() === '') return;
      out.push({ name: r.name.trim() || `Network ${i + 1}`, hosts: Number(r.hosts) });
    });
    return out;
  }, [rows]);
  // Planning INSIDE a subnet that's already in the IP plan (the usual way in: the
  // calculator opens on the first one) must not treat that subnet, or one that
  // contains it, as taken: that would leave no room at all.
  const reserved = useMemo(() => {
    if (!avoid) return [];
    const parent = planInfo?.cidr;
    return existing
      .filter((e) => !parent || (e.norm !== parent && summarizeCidrs([e.norm, parent]) !== e.norm))
      .map((e) => e.cidr);
  }, [avoid, existing, planInfo]);
  const plan = useMemo(
    () => (planInfo ? planVlsm(planInfo.cidr, requests, reserved) : null),
    [planInfo, requests, reserved],
  );

  function setRow(id: number, patch: Partial<PlanRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function addRow() {
    focusNew.current = true;
    setRows((rs) => [...rs, { id: nextId.current++, name: '', hosts: '' }]);
  }
  function addPlan() {
    if (!plan || plan.allocations.length === 0) return;
    commitSubnets(plan.allocations.map((a) => ({ cidr: a.cidr, name: a.name })));
    flash(`Added ${plural(plan.allocations.length, 'subnet')} from the plan for ${planInfo?.cidr ?? ''}.`);
    onClose();
  }

  // ---- Tabs ----
  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    let next = i;
    if (e.key === 'ArrowRight') next = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    else return;
    e.preventDefault();
    const t = TABS[next]!;
    setTab(t.id);
    tabRefs.current[t.id]?.focus();
  }

  const tabId = (t: TabId) => `${baseId}-tab-${t}`;
  const panelId = (t: TabId) => `${baseId}-panel-${t}`;

  const calcRows: [string, string][] = calcInfo
    ? [
        ['Network address', calcInfo.network],
        ['Broadcast address', calcInfo.broadcast ?? 'none (too small to have one)'],
        ['Subnet mask', calcInfo.netmask],
        ['Wildcard mask', calcInfo.wildcard],
        ['First usable host', calcInfo.firstHost ?? 'none'],
        ['Last usable host', calcInfo.lastHost ?? 'none'],
        ['Usable hosts', n(calcInfo.usableHosts)],
        ['Total addresses', n(calcInfo.totalAddresses)],
      ]
    : [];

  const freeList = plan?.free ?? [];
  const usedPct = plan && plan.totalAddresses > 0 ? (plan.usedAddresses / plan.totalAddresses) * 100 : 0;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 id={titleId}>Subnet calculator</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>

        <div role="tablist" aria-label="Calculator tools" className={styles.tabs}>
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              id={tabId(t.id)}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              aria-controls={panelId(t.id)}
              tabIndex={tab === t.id ? 0 : -1}
              className={`${styles.tab} ${tab === t.id ? styles.tabActive : ''}`}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className={styles.body}>
          {tab === 'calc' && (
            <div role="tabpanel" id={panelId('calc')} aria-labelledby={tabId('calc')}>
              <p className={styles.help}>
                Type an address range to see its first and last usable addresses and how many devices it can hold.
              </p>
              <label className={styles.field}>
                <span>Address range (CIDR)</span>
                <input
                  className={styles.mono}
                  value={calcCidr}
                  onChange={(e) => setCalcCidr(e.target.value)}
                  placeholder={DEFAULT_CIDR}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={!calcInfo}
                />
              </label>
              {!calcInfo ? (
                <p className={styles.error} role="alert">
                  {INVALID_MSG}
                </p>
              ) : (
                <>
                  {calcInfo.cidr !== calcCidr.trim() && (
                    <p className={styles.note}>
                      Shown as <span className={styles.mono}>{calcInfo.cidr}</span>, the start of that range.
                    </p>
                  )}
                  <dl className={styles.grid}>
                    {calcRows.map(([k, v]) => (
                      <div key={k} className={styles.cell}>
                        <dt>{k}</dt>
                        <dd className={styles.mono}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {calcDup && (
                    <p className={styles.note}>This range is already in your IP plan.</p>
                  )}
                  {calcOverlaps.length > 0 && (
                    <p className={styles.warn} role="status">
                      Overlaps {plural(calcOverlaps.length, 'subnet')} already in your IP plan:{' '}
                      {calcOverlaps.map((o, i) => (
                        <span key={`${o.cidr}-${i}`}>
                          {i > 0 && ', '}
                          {o.name ? `${o.name} ` : ''}
                          <span className={styles.mono}>({o.cidr})</span>
                        </span>
                      ))}
                      .
                    </p>
                  )}
                </>
              )}
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={!calcInfo || calcDup}
                  onClick={addCalc}
                >
                  Add to IP plan
                </button>
              </div>
            </div>
          )}

          {tab === 'split' && (
            <div role="tabpanel" id={panelId('split')} aria-labelledby={tabId('split')}>
              <p className={styles.help}>
                Cut one big range into equal smaller ones, for example one /24 into four /26 subnets.
              </p>
              <div className={styles.row2}>
                <label className={styles.field}>
                  <span>Range to split</span>
                  <input
                    className={styles.mono}
                    value={splitCidr}
                    onChange={(e) => setSplitCidr(e.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={!splitInfo}
                  />
                </label>
                <label className={styles.field}>
                  <span>Split into</span>
                  <select
                    value={splitPrefix ?? ''}
                    onChange={(e) => setSplitInto(Number(e.target.value))}
                    disabled={splitOptions.length === 0}
                  >
                    {splitOptions.map((o) => (
                      <option key={o.prefix} value={o.prefix}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!splitInfo ? (
                <p className={styles.error} role="alert">
                  {INVALID_MSG}
                </p>
              ) : splitOptions.length === 0 ? (
                <p className={styles.note}>A /32 is a single address and can’t be split further.</p>
              ) : (
                <>
                  <ul className={styles.list} aria-label="Resulting subnets">
                    {children.map((c) => (
                      <li key={c.cidr} className={styles.listRow}>
                        <span className={styles.mono}>{c.cidr}</span>
                        <span className={`${styles.mono} ${styles.muted}`}>{c.range}</span>
                        {c.inPlan && <span className={styles.badge}>already in plan</span>}
                      </li>
                    ))}
                  </ul>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.primary}
                      disabled={missing.length === 0}
                      onClick={addSplit}
                    >
                      Add all {n(missing.length)} to IP plan
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'plan' && (
            <div role="tabpanel" id={panelId('plan')} aria-labelledby={tabId('plan')}>
              <p className={styles.help}>
                Say how many devices each network needs. We fit them into your range from biggest to smallest, so
                little space is wasted.
              </p>
              <label className={styles.field}>
                <span>Range to plan inside</span>
                <input
                  className={styles.mono}
                  value={planCidr}
                  onChange={(e) => setPlanCidr(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={!planInfo}
                />
              </label>

              <div className={styles.planRows} role="group" aria-label="Networks needed">
                {rows.map((r, i) => (
                  <div key={r.id} className={styles.planRow}>
                    <input
                      aria-label={`Network ${i + 1} name`}
                      data-plan-name={baseId}
                      placeholder="Name"
                      value={r.name}
                      onChange={(e) => setRow(r.id, { name: e.target.value })}
                    />
                    <input
                      aria-label={`Network ${i + 1} hosts needed`}
                      className={styles.mono}
                      inputMode="numeric"
                      placeholder="Hosts"
                      value={r.hosts}
                      onChange={(e) => setRow(r.id, { hosts: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && i === rows.length - 1) {
                          e.preventDefault();
                          addRow();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={styles.ghost}
                      aria-label={`Remove network ${i + 1}`}
                      onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button type="button" className={styles.ghost} onClick={addRow}>
                  Add a network
                </button>
              </div>

              <label className={styles.check}>
                <input type="checkbox" checked={avoid} onChange={(e) => setAvoid(e.target.checked)} />
                <span>Avoid subnets already in my IP plan</span>
              </label>

              {!planInfo ? (
                <p className={styles.error} role="alert">
                  {INVALID_MSG}
                </p>
              ) : plan ? (
                <>
                  {plan.allocations.length > 0 ? (
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th scope="col">Name</th>
                            <th scope="col">Subnet</th>
                            <th scope="col">Usable hosts</th>
                            <th scope="col">Spare</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.allocations.map((a, i) => (
                            <tr key={`${a.cidr}-${i}`}>
                              <td>{a.name}</td>
                              <td className={styles.mono}>{a.cidr}</td>
                              <td>{n(a.usableHosts)}</td>
                              <td>{n(a.spare)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className={styles.note}>Enter how many hosts each network needs to see a plan.</p>
                  )}
                  {plan.unplaced.length > 0 && (
                    <div className={styles.warn} role="status">
                      <strong>Doesn’t fit:</strong>
                      <ul>
                        {plan.unplaced.map((u, i) => (
                          <li key={`${u.name}-${i}`}>
                            {u.name} ({Number.isFinite(u.hosts) ? n(u.hosts) : u.hosts} hosts)
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className={styles.free}>
                    <span>Free: </span>
                    {freeList.length === 0 ? (
                      'none left'
                    ) : (
                      <>
                        <span className={styles.mono}>{freeList.slice(0, FREE_SHOWN).join(', ')}</span>
                        {freeList.length > FREE_SHOWN && ` +${n(freeList.length - FREE_SHOWN)} more`}
                      </>
                    )}
                    {` — ${n(plan.usedAddresses)} of ${n(plan.totalAddresses)} addresses used`}
                  </p>
                  <div className={styles.bar} aria-hidden="true">
                    <div className={styles.barUsed} style={{ width: `${usedPct}%` }} />
                  </div>
                </>
              ) : null}

              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={!plan || plan.allocations.length === 0}
                  onClick={addPlan}
                >
                  Add {n(plan?.allocations.length ?? 0)} subnets to IP plan
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
