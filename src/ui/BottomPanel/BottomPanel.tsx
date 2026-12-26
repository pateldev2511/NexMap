import { Fragment, memo, useEffect, useRef, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { onDialogRequest, requestDialog } from '@/ui/appEvents';
import { useGuided } from '@/ui/guided';
import { ReachPanel } from './ReachPanel';
import { getPanelOpen, setPanelOpen } from '@/lib/prefs';
import { NexIcon } from '@/ui/icons/NexIcon';
import { DEVICE_TYPES, clampRackUnits, defaultDeviceName } from '@/model/schema';
import { suggestRules } from '@/model/ruleSuggest';
import { ruleFixes, ruleFixLabel, type RuleSupport } from '@/model/ruleStakes';
import { loadRulesFile, saveRulesFile } from '@/ui/rulesFileActions';
import {
  countedDevices,
  customRuleLabel,
  explainOffenders,
  hasMinimum,
  isCustomRuleRestorable,
  resolveSubnetRef,
  violationTodo,
  vlanRefId,
} from '@/model/invariants';
import type { CustomRuleSpec } from '@/model/types';
import { severityRank } from '@/model/validate';
import { vlanLooks } from '@/model/vlanLook';
import type { Device, Link, Rack, Subnet, ValidationIssue, Vlan } from '@/model/types';
import { canonicalIp, stripPrefix } from '@/lib/ipcidr';
import { subnetUsage, type SubnetUsage } from '@/lib/ipam';
import type { Reconciliation } from '@/rack/reconcile';
import { pathRedundancy, soundness } from '@/lib/health';
import { isParked } from '@/model/parked';
import styles from './BottomPanel.module.css';

/**
 * Collapsible bottom data panel (design review DA-DES-4.2). MVP tabs: Inventory,
 * Links, Validation. Every row/issue jumps to its object on the canvas
 * (DA-DES-2.5) via focusObject. Collapsed by default so the canvas leads.
 */
type Tab = 'inventory' | 'links' | 'ipplan' | 'vlans' | 'racks' | 'cabling' | 'validation' | 'health' | 'rules' | 'reach';

/** A table field to focus once its tab renders — what opening a finding asks for. */
interface Reveal {
  id: string;
  field: string;
  tick: number;
}

/**
 * The IP Plan / VLAN field each finding is about, so opening it lands on the input
 * to repair (and that input stays marked until the finding clears).
 */
const FINDING_FIELD: Record<string, 'cidr' | 'gateway' | 'vlanId'> = {
  'invalid-subnet-cidr': 'cidr',
  'ipv6-subnet-unsupported': 'cidr',
  'overlapping-subnet': 'cidr',
  'subnet-no-gateway': 'gateway',
  'subnet-gateway-invalid': 'gateway',
  'subnet-gateway-outside': 'gateway',
  'subnet-gateway-unusable': 'gateway',
  'duplicate-vlan': 'vlanId',
  'invalid-vlan-range': 'vlanId',
};

/** The first finding on one object's field, for the table's invalid marker. */
function fieldIssue(issues: ValidationIssue[], id: string, field: string): string | undefined {
  return issues.find((i) => FINDING_FIELD[i.code] === field && i.objectIds.includes(id))?.message;
}

/** A device's address fields holding `address` (canonical): "mgmt" or a port's id. */
function addressFields(device: Device, address: string): { key: string; label: string }[] {
  const same = (ip?: string) => !!ip?.trim() && (canonicalIp(ip) ?? stripPrefix(ip)) === address;
  const out = same(device.managementIp) ? [{ key: 'mgmt', label: 'management IP' }] : [];
  for (const iface of device.interfaces ?? []) {
    if (same(iface.ip)) out.push({ key: iface.id, label: iface.name || 'port' });
  }
  return out;
}

/**
 * Focus the Inspector field (data-address-field) once the device's Inspector has
 * rendered — a few frames at most; if the Inspector is collapsed, the device is
 * still selected and centered, which is the canvas jump everything else gets.
 */
let addressFocusFrame: number | null = null;

/** Stops a pending focus retry (a newer request, or the panel unmounting). */
function cancelAddressFocus(): void {
  if (addressFocusFrame != null) cancelAnimationFrame(addressFocusFrame);
  addressFocusFrame = null;
}

function focusAddressField(deviceId: string, key: string): void {
  cancelAddressFocus();
  const selector = `[data-address-field="${deviceId}:${key}"]`;
  let tries = 0;
  const attempt = () => {
    addressFocusFrame = null;
    const el = document.querySelector<HTMLInputElement>(selector);
    if (el) {
      el.focus();
      el.select();
    } else if (++tries < 10) addressFocusFrame = requestAnimationFrame(attempt);
  };
  addressFocusFrame = requestAnimationFrame(attempt);
}


/** The open tab, also one that a finding or the palette opened, is in sight in its row. */
const showTab = (tab: HTMLButtonElement | null) => tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

export function BottomPanel() {
  // Open/closed survives reloads (M3c). Collapsed, the tab strip stays as a
  // rail whose per-tab counts ARE the validation badge — issues never hide.
  const [open, setOpenState] = useState(() => getPanelOpen('bottom', false));
  const setOpen = (v: boolean | ((o: boolean) => boolean)) =>
    setOpenState((o) => {
      const next = typeof v === 'function' ? v(o) : v;
      setPanelOpen('bottom', next);
      return next;
    });
  const [tab, setTab] = useState<Tab>('validation');
  useEffect(() => cancelAddressFocus, []);
  // The command palette's "Check a path" opens this panel on its tab.
  useEffect(
    () =>
      onDialogRequest((r) => {
        if (r.dialog !== 'path-check') return;
        setTab('reach');
        setOpenState(true);
        setPanelOpen('bottom', true);
      }),
    [],
  );
  useProjectStore((s) => s.rev); // refresh on model change
  const issues = useProjectStore((s) => s.issues);
  const store = useProjectStore.getState;
  // Risk colours belong to the question "what's fragile here?". Always on, they painted
  // almost every link of a simple tree amber, and a finished diagram looked broken.
  useEffect(() => {
    store().setShowHealth(open && tab === 'health');
    return () => store().setShowHealth(false);
  }, [open, tab, store]);

  const devices = store().devicesAll();
  const links = store().linksAll();
  const subnets = store().subnetsAll();
  const vlans = store().vlansAll();
  const racks = store().racksAll();
  const health = useProjectStore((s) => s.health);
  // Derived on demand — nothing about the physical/logical delta is persisted.
  const cabling = store().reconcileCabling();
  const cablingFindings = cabling.unbacked.length + cabling.undocumented.length;
  const invariantViolations = useProjectStore((s) => s.invariantViolations);
  const errorCount = issues.filter(
    (i) => i.severity === 'error' || i.severity === 'critical',
  ).length;
  const [reveal, setReveal] = useState<Reveal | null>(null);
  // The guided example asks for its finding: open on it, with the keyboard on it.
  const [focusFinding, setFocusFinding] = useState(false);
  const asked = useGuided((s) => s.asks);
  useEffect(() => {
    if (!asked || !useGuided.getState().take()) return;
    setReveal(null);
    setTab('validation');
    // For this visit: how the panel was left stays remembered.
    setOpenState(true);
    setFocusFinding(true);
  }, [asked]);

  /**
   * Open the object a finding is about, where it can be repaired: a subnet or VLAN
   * row in its own tab (focused on the field at fault), a device's address field in
   * the Inspector, otherwise the device/link on the canvas (rack findings point at
   * their devices, so they land there too).
   */
  const openFinding = (issue: ValidationIssue, id: string, addressKey?: string) => {
    const tabFor: Tab | null = subnets.some((x) => x.id === id)
      ? 'ipplan'
      : vlans.some((x) => x.id === id)
        ? 'vlans'
        : null;
    if (tabFor) {
      setTab(tabFor);
      const field = FINDING_FIELD[issue.code] ?? (tabFor === 'ipplan' ? 'cidr' : 'vlanId');
      setReveal((r) => ({ id, field, tick: (r?.tick ?? 0) + 1 }));
      return;
    }
    store().focusObject(id);
    const device = store().getDevice(id);
    const key = addressKey ?? (device && issue.address ? addressFields(device, issue.address)[0]?.key : undefined);
    if (key) focusAddressField(id, key);
  };

  const tabs: { key: Tab; label: string; count: number; err?: boolean }[] = [
    { key: 'inventory', label: 'Inventory', count: devices.length },
    { key: 'links', label: 'Links', count: links.length },
    { key: 'ipplan', label: 'IP Plan', count: subnets.length },
    { key: 'vlans', label: 'VLANs', count: vlans.length },
    { key: 'racks', label: 'Racks', count: racks.length },
    { key: 'cabling', label: 'Cabling', count: cablingFindings },
    { key: 'validation', label: 'Validation', count: issues.length, err: errorCount > 0 },
    { key: 'health', label: 'Health', count: health.issues.length },
    { key: 'rules', label: 'Rules', count: invariantViolations.length, err: invariantViolations.length > 0 },
    { key: 'reach', label: 'Path check', count: 0 },
  ];

  return (
    <div className={styles.panel} data-demote="panel">
      <div className={styles.tabs}>
        {tabs.map((t) => (
          <button
            key={t.key}
            className={`${styles.tab} ${open && tab === t.key ? styles.active : ''}`}
            ref={open && tab === t.key ? showTab : undefined}
            data-tab={t.key}
            aria-expanded={open && tab === t.key}
            onClick={() => {
              setReveal(null); // a finding's focus request is spent once you move on
              setFocusFinding(false);
              if (open && tab === t.key) setOpen(false);
              else {
                setTab(t.key);
                setOpen(true);
              }
            }}
          >
            {t.label}
            {t.count > 0 && (
              <span className={`${styles.count} ${t.err ? styles.err : ''}`}>
                {t.count}
              </span>
            )}
          </button>
        ))}
        <button
          className={styles.collapseBtn}
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Collapse panel' : 'Expand panel'}
        >
          <NexIcon name={open ? 'chevron-down' : 'chevron-up'} />
        </button>
      </div>
      {open && (
        <div className={styles.body}>
          {tab === 'inventory' && <InventoryTable devices={devices} />}
          {tab === 'links' && <LinksTable links={links} />}
          {tab === 'ipplan' && (
            <SubnetTable subnets={subnets} vlans={vlans} issues={issues} reveal={reveal} />
          )}
          {tab === 'vlans' && <VlanTable vlans={vlans} issues={issues} reveal={reveal} />}
          {tab === 'racks' && <RackTable racks={racks} devices={devices} />}
          {tab === 'cabling' && <CablingPanel reconciliation={cabling} />}
          {tab === 'validation' && <ValidationList issues={issues} onOpen={openFinding} focusFirst={focusFinding} onFocused={() => setFocusFinding(false)} />}
          {tab === 'health' && <HealthPanel devices={devices} links={links} />}
          {tab === 'rules' && <RulesPanel />}
          {tab === 'reach' && <ReachPanel />}
        </div>
      )}
    </div>
  );
}

/**
 * Cabling: the delta between what was DESIGNED (`links[]`) and what is actually
 * PATCHED (`rackCables[]` + pass-throughs). See rack/reconcile.ts.
 *
 * Quiet by default on purpose. Only links whose both endpoints are rack-mounted are
 * in scope, so a diagram drawn without racks reports nothing rather than flagging
 * every link as un-cabled.
 */
function CablingPanel({ reconciliation }: { reconciliation: Reconciliation }) {
  const focus = useProjectStore((s) => s.focusObject);
  const selectPort = useProjectStore((s) => s.selectPort);
  const store = useProjectStore.getState;
  const { backed, unbacked, undocumented, power, outOfScope, danglingCables } =
    reconciliation;

  const nothingInScope =
    backed.length + unbacked.length === 0 && undocumented.length === 0 && power.length === 0;
  if (nothingInScope) {
    return (
      <div className={styles.empty}>
        {outOfScope > 0
          ? `Nothing to compare yet — ${outOfScope} link${outOfScope === 1 ? '' : 's'} ${
              outOfScope === 1 ? 'connects' : 'connect'
            } gear that is not rack-mounted. Mount devices in the Rack designer and cable their ports to check the diagram against the patching.`
          : 'Nothing to compare yet. Mount devices in the Rack designer and cable their ports to check the diagram against the patching.'}
      </div>
    );
  }

  const linkName = (id: string) => {
    const l = store().getLink(id);
    if (!l) return '(missing link)';
    const src = store().getDevice(l.sourceId)?.name ?? '(missing)';
    const tgt = store().getDevice(l.targetId)?.name ?? '(missing)';
    return l.name ? `${l.name} · ${src} → ${tgt}` : `${src} → ${tgt}`;
  };

  return (
    <div className={styles.cabling}>
      <div className={styles.cablingSummary}>
        <span>
          <strong>{backed.length}</strong> documented and patched
        </span>
        <span>
          <strong>{unbacked.length}</strong> designed, not cabled
        </span>
        <span>
          <strong>{undocumented.length}</strong> cabled, not documented
        </span>
        {power.length > 0 && (
          <span title="End-to-end power feeds from a UPS or PDU outlet. Not a discrepancy — power is not drawn in the logical topology.">
            <strong>{power.length}</strong> power {power.length === 1 ? 'feed' : 'feeds'}
          </span>
        )}
        {danglingCables > 0 && (
          <span title="Cables that are not part of any complete end-to-end path">
            <strong>{danglingCables}</strong> going nowhere
          </span>
        )}
        {outOfScope > 0 && (
          <span
            className={styles.cablingMuted}
            title="Links whose endpoints are not both rack-mounted, so there is no physical layer to compare against"
          >
            {outOfScope} out of scope
          </span>
        )}
      </div>

      {unbacked.length > 0 && (
        <>
          <div className={styles.cablingHead}>Designed, not cabled</div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Link</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {unbacked.map((u) => (
                <tr key={u.linkId} className={styles.row} onClick={() => focus(u.linkId)}>
                  <td>{linkName(u.linkId)}</td>
                  <td style={{ color: 'var(--chrome-fg-muted)' }}>
                    {u.reason === 'no-cable'
                      ? 'No cabling on either end yet'
                      : 'Cabling exists but does not join these two'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {undocumented.length > 0 && (
        <>
          <div className={styles.cablingHead}>Cabled, not documented</div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th>Hops</th>
              </tr>
            </thead>
            <tbody>
              {undocumented.map((c) => (
                <tr
                  key={`${c.a.deviceId}:${c.a.ifaceId}-${c.b.deviceId}:${c.b.ifaceId}`}
                  className={styles.row}
                  onClick={() => {
                    // Jump to the near end AND open its port scope, so the trace is
                    // one click away rather than something to go hunting for.
                    focus(c.a.deviceId);
                    selectPort(c.a.deviceId, c.a.ifaceId);
                  }}
                >
                  <td>{store().portLabel(c.a.deviceId, c.a.ifaceId)}</td>
                  <td>{store().portLabel(c.b.deviceId, c.b.ifaceId)}</td>
                  <td>{c.hops}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {unbacked.length === 0 && undocumented.length === 0 && (
        <div className={styles.empty}>
          Every in-scope link is backed by real cabling, and every circuit is
          documented.
        </div>
      )}
    </div>
  );
}

function InventoryTable({ devices }: { devices: Device[] }) {
  const focus = useProjectStore((s) => s.focusObject);
  if (devices.length === 0) return <div className={styles.empty}>No devices yet.</div>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Name</th>
          <th>Type</th>
          <th>Vendor</th>
          <th>Model</th>
          <th>Role</th>
          <th>Location</th>
          <th>IP</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        {devices.map((d) => (
          <tr key={d.id} className={styles.row} onClick={() => focus(d.id)}>
            <td>{d.name}</td>
            <td>{defaultDeviceName(d.type)}</td>
            <td>{d.vendor ?? ''}</td>
            <td>{d.model ?? ''}</td>
            <td>{d.role ?? ''}</td>
            <td>{d.location ?? ''}</td>
            <td>{d.managementIp ? stripPrefix(d.managementIp) : ''}</td>
            <td>{d.notes ?? ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LinksTable({ links }: { links: Link[] }) {
  const focus = useProjectStore((s) => s.focusObject);
  const store = useProjectStore.getState;
  if (links.length === 0) return <div className={styles.empty}>No links yet.</div>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Name</th>
          <th>Source</th>
          <th>Src iface</th>
          <th>Target</th>
          <th>Tgt iface</th>
          <th>Type</th>
          <th>Bandwidth</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {links.map((l) => {
          const src = store().getDevice(l.sourceId);
          const tgt = store().getDevice(l.targetId);
          const broken = !src || !tgt;
          return (
            <tr key={l.id} className={styles.row} onClick={() => focus(l.id)}>
              <td>{l.name ?? '—'}</td>
              <td>{src?.name ?? '(missing)'}</td>
              <td>{l.sourceInterface ?? ''}</td>
              <td>{tgt?.name ?? '(missing)'}</td>
              <td>{l.targetInterface ?? ''}</td>
              <td>{l.linkType ?? ''}</td>
              <td>{l.bandwidth ?? ''}</td>
              <td
                style={{ color: broken ? 'var(--sev-error)' : 'var(--chrome-fg-muted)' }}
              >
                {broken ? 'broken' : 'ok'}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Cell({
  value,
  onCommit,
  type = 'text',
  placeholder,
  label,
  invalid,
  focusTick,
}: {
  value: string;
  onCommit: (v: string) => void;
  type?: string;
  placeholder?: string;
  label?: string;
  /** The validation finding on this field, if any — marks it until it's fixed. */
  invalid?: string;
  /** Bumped by a finding's open action: focus this field (and select its text). */
  focusTick?: number;
}) {
  const endEdit = useProjectStore((s) => s.endEdit);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusTick) return;
    const el = ref.current;
    el?.scrollIntoView?.({ block: 'nearest' });
    el?.focus();
    el?.select();
  }, [focusTick]);
  return (
    <input
      ref={ref}
      className={`${styles.cellInput}${invalid ? ` ${styles.cellInvalid}` : ''}`}
      type={type}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      // data-tip, not title: the tooltip layer migrates a title once and would
      // keep showing the old finding after it clears.
      data-tip={invalid}
      onChange={(e) => onCommit(e.target.value)}
      onBlur={endEdit}
    />
  );
}

/** Compact subnet utilization bar (Stage 1 IPAM). */
function UsageBar({ usage }: { usage: SubnetUsage }) {
  const pct = Math.round(usage.utilization * 100);
  const tone =
    usage.exhausted || pct >= 90 ? 'high' : pct >= 70 ? 'mid' : 'low';
  return (
    <div className={styles.usage} title={`${usage.used} of ${usage.capacity} hosts used`}>
      <div className={styles.usageBar}>
        <div
          className={`${styles.usageFill} ${styles[`usage_${tone}`]}`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <span className={styles.usageText}>
        {usage.used}/{usage.capacity}
      </span>
    </div>
  );
}

function SubnetTable({
  subnets,
  vlans,
  issues,
  reveal,
}: {
  subnets: Subnet[];
  vlans: Vlan[];
  issues: ValidationIssue[];
  reveal: Reveal | null;
}) {
  const tickFor = (id: string, field: string) =>
    reveal && reveal.id === id && reveal.field === field ? reveal.tick : undefined;
  const update = useProjectStore((s) => s.updateSubnet);
  const del = useProjectStore((s) => s.deleteSubnet);
  const add = useProjectStore((s) => s.addSubnet);
  const ipKey = useProjectStore((s) =>
    s.devicesAll().map((d) => d.managementIp ?? '').join(','),
  );
  const usedIps = ipKey.split(',').filter(Boolean);
  const set = (sub: Subnet, key: keyof Subnet, val: string | number | undefined) =>
    update(
      sub.id,
      { [key]: sub[key] } as Partial<Subnet>,
      { [key]: val } as Partial<Subnet>,
    );
  return (
    <div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>CIDR</th>
            <th>Name</th>
            <th>Gateway</th>
            <th>VLAN</th>
            <th>Usage</th>
            <th>Zone</th>
            <th>Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {subnets.map((sn) => (
            <tr key={sn.id}>
              <td>
                <Cell
                  value={sn.cidr}
                  onCommit={(v) => set(sn, 'cidr', v)}
                  placeholder="10.0.0.0/24"
                  label="Subnet CIDR"
                  invalid={fieldIssue(issues, sn.id, 'cidr')}
                  focusTick={tickFor(sn.id, 'cidr')}
                />
              </td>
              <td>
                <Cell value={sn.name ?? ''} onCommit={(v) => set(sn, 'name', v)} />
              </td>
              <td>
                <Cell
                  value={sn.gateway ?? ''}
                  onCommit={(v) => set(sn, 'gateway', v)}
                  placeholder="10.0.0.1"
                  label="Gateway"
                  invalid={fieldIssue(issues, sn.id, 'gateway')}
                  focusTick={tickFor(sn.id, 'gateway')}
                />
              </td>
              <td>
                <Cell
                  value={sn.vlanId != null ? String(sn.vlanId) : ''}
                  onCommit={(v) => set(sn, 'vlanId', v ? Number(v) : undefined)}
                  placeholder="—"
                />
              </td>
              <td>
                {(() => {
                  const usage = subnetUsage(sn.cidr, usedIps, { gateway: sn.gateway });
                  return usage ? <UsageBar usage={usage} /> : <span>—</span>;
                })()}
              </td>
              <td>
                <Cell value={sn.zone ?? ''} onCommit={(v) => set(sn, 'zone', v)} />
              </td>
              <td>
                <Cell value={sn.notes ?? ''} onCommit={(v) => set(sn, 'notes', v)} />
              </td>
              <td>
                <button
                  className={styles.rowDelete}
                  onClick={() => del(sn.id)}
                  aria-label="Delete subnet"
                >
                  <NexIcon name="close" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className={styles.addRow} onClick={() => add('10.0.0.0/24')}>
        <NexIcon name="plus" />
        <span>Add subnet</span>
      </button>
      <button
        className={styles.addRow}
        onClick={() => requestDialog({ dialog: 'subnet-calc', cidr: subnets[0]?.cidr })}
        title="Work out ranges, split a network, or plan subnets by size"
      >
        <NexIcon name="search" />
        <span>Subnet calculator</span>
      </button>
      {vlans.length > 0 && subnets.length === 0 && (
        <span style={{ fontSize: 11, color: 'var(--chrome-fg-muted)', marginLeft: 8 }}>
          Tip: link a subnet to a VLAN by its ID.
        </span>
      )}
    </div>
  );
}

function VlanTable({
  vlans,
  issues,
  reveal,
}: {
  vlans: Vlan[];
  issues: ValidationIssue[];
  reveal: Reveal | null;
}) {
  const update = useProjectStore((s) => s.updateVlan);
  const del = useProjectStore((s) => s.deleteVlan);
  const add = useProjectStore((s) => s.addVlan);
  const set = (v: Vlan, key: keyof Vlan, val: string | number) =>
    update(v.id, { [key]: v[key] } as Partial<Vlan>, { [key]: val } as Partial<Vlan>);
  const looks = vlanLooks(vlans, []);
  const nextId = (vlans.reduce((m, v) => Math.max(m, v.vlanId), 0) || 0) + 1;
  return (
    <div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Color</th>
            <th>VLAN ID</th>
            <th>Name</th>
            <th>Zone</th>
            <th>Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {vlans.map((v) => (
            <tr key={v.id}>
              <td>
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.exec(looks.get(v.vlanId)?.color ?? '')?.[0] ?? '#64748b'}
                  onChange={(e) => set(v, 'color', e.target.value)}
                  onBlur={() => useProjectStore.getState().endEdit()}
                  aria-label={`Color of VLAN ${v.vlanId} on connections`}
                  style={{ width: 28, height: 20, padding: 0, border: 0, background: 'none', cursor: 'pointer' }}
                />
              </td>
              <td>
                <Cell
                  type="number"
                  value={String(v.vlanId)}
                  onCommit={(x) => set(v, 'vlanId', Number(x))}
                  label="VLAN ID"
                  invalid={fieldIssue(issues, v.id, 'vlanId')}
                  focusTick={reveal?.id === v.id ? reveal.tick : undefined}
                />
              </td>
              <td>
                <Cell value={v.name} onCommit={(x) => set(v, 'name', x)} />
              </td>
              <td>
                <Cell value={v.zone ?? ''} onCommit={(x) => set(v, 'zone', x)} />
              </td>
              <td>
                <Cell value={v.notes ?? ''} onCommit={(x) => set(v, 'notes', x)} />
              </td>
              <td>
                <button
                  className={styles.rowDelete}
                  onClick={() => del(v.id)}
                  aria-label="Delete VLAN"
                >
                  <NexIcon name="close" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className={styles.addRow} onClick={() => add(nextId, `VLAN ${nextId}`)}>
        <NexIcon name="plus" />
        <span>Add VLAN</span>
      </button>
    </div>
  );
}

function RackTable({ racks, devices }: { racks: Rack[]; devices: Device[] }) {
  const update = useProjectStore((s) => s.updateRack);
  const del = useProjectStore((s) => s.deleteRack);
  const add = useProjectStore((s) => s.addRack);
  const focus = useProjectStore((s) => s.focusObject);
  const set = (r: Rack, key: keyof Rack, val: string | number) =>
    update(r.id, { [key]: r[key] } as Partial<Rack>, { [key]: val } as Partial<Rack>);
  // An optional limit: blank (or ≤ 0) clears it, so the check simply isn't made.
  const setLimit = (r: Rack, key: 'depthMm' | 'maxWatts' | 'maxWeightKg', raw: string) => {
    const n = Number(raw);
    update(r.id, { [key]: r[key] }, { [key]: raw.trim() === '' || !(n > 0) ? undefined : n });
  };
  return (
    <div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Rack</th>
            <th>RU height</th>
            <th title="Usable mounting depth, front rail to rear">Depth (mm)</th>
            <th>Power cap (W)</th>
            <th>Weight cap (kg)</th>
            <th>Site</th>
            <th>Mounted</th>
            <th>Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {racks.map((r) => {
            const mounted = devices.filter((d) => d.rackId === r.id);
            return (
              <tr key={r.id}>
                <td>
                  <Cell value={r.name} onCommit={(v) => set(r, 'name', v)} />
                </td>
                <td>
                  <Cell
                    type="number"
                    value={String(r.ruHeight)}
                    onCommit={(v) => set(r, 'ruHeight', clampRackUnits(v))}
                  />
                </td>
                <td>
                  <Cell type="number" value={r.depthMm != null ? String(r.depthMm) : ''} onCommit={(v) => setLimit(r, 'depthMm', v)} />
                </td>
                <td>
                  <Cell type="number" value={r.maxWatts != null ? String(r.maxWatts) : ''} onCommit={(v) => setLimit(r, 'maxWatts', v)} />
                </td>
                <td>
                  <Cell
                    type="number"
                    value={r.maxWeightKg != null ? String(r.maxWeightKg) : ''}
                    onCommit={(v) => setLimit(r, 'maxWeightKg', v)}
                  />
                </td>
                <td>
                  <Cell value={r.site ?? ''} onCommit={(v) => set(r, 'site', v)} />
                </td>
                <td>
                  {mounted.length === 0 ? (
                    <span style={{ color: 'var(--chrome-fg-muted)' }}>—</span>
                  ) : (
                    mounted.map((d, i) => (
                      <span key={d.id}>
                        <a
                          style={{ color: 'var(--accent)', cursor: 'pointer' }}
                          onClick={() => focus(d.id)}
                        >
                          {d.name}@U{d.ru ?? '?'}
                        </a>
                        {i < mounted.length - 1 ? ', ' : ''}
                      </span>
                    ))
                  )}
                </td>
                <td>
                  <Cell value={r.notes ?? ''} onCommit={(v) => set(r, 'notes', v)} />
                </td>
                <td>
                  <button
                    className={styles.rowDelete}
                    onClick={() => del(r.id)}
                    aria-label="Delete rack"
                  >
                    <NexIcon name="close" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button className={styles.addRow} onClick={() => add(`Rack ${racks.length + 1}`)}>
        <NexIcon name="plus" />
        <span>Add rack</span>
      </button>
    </div>
  );
}

/**
 * Validation codes with a safe, deterministic Conductor remedy, and the store
 * action that applies it. Each action fixes every issue of its kind in one
 * undoable move, so the button on any instance resolves the whole category.
 * Codes absent here (invalid IP/CIDR, VLAN range, overlaps, rack collisions,
 * oversubscription, orphaned device) need a human decision — no button.
 */
const CONDUCTOR_FIX: Record<string, { label: string; title: string; run: () => void }> = {
  'duplicate-ip': {
    label: 'Resolve',
    title: 'Re-address devices that share an IP',
    run: () => useProjectStore.getState().deduplicateIps(),
  },
  'duplicate-name': {
    label: 'Resolve',
    title: 'Rename devices that share a name',
    run: () => useProjectStore.getState().deduplicateNames(),
  },
  'duplicate-vlan': {
    label: 'Resolve',
    title: 'Renumber VLANs that share an 802.1Q ID',
    run: () => useProjectStore.getState().deduplicateVlans(),
  },
  'device-no-name': {
    label: 'Name it',
    title: 'Label unnamed devices from their type',
    run: () => useProjectStore.getState().nameUnnamedDevices(),
  },
  'ip-outside-subnet': {
    label: 'Add subnet',
    title: 'Draw a /24 to cover addresses outside every subnet',
    run: () => useProjectStore.getState().coverOrphanIps(),
  },
  'subnet-no-gateway': {
    label: 'Assign',
    title: 'Adopt an in-range router/firewall as the gateway',
    run: () => useProjectStore.getState().assignGateways(),
  },
  'missing-endpoint': {
    label: 'Prune',
    title: 'Remove links that point at a missing device',
    run: () => useProjectStore.getState().pruneDanglingLinks(),
  },
  'dangling-interface': {
    label: 'Clear ref',
    title: 'Clear link references to a removed interface',
    run: () => useProjectStore.getState().clearDanglingIfaces(),
  },
};

/** One affected object of a finding: what to open, and how to name it on its chip. */
interface FindingTarget {
  id: string;
  label: string;
  addressKey?: string;
}

/**
 * Every object a finding touches, named. A duplicate IP lists each field holding the
 * address (two ports of one device included); other multi-object findings list
 * each object once. Single-object findings get no chips — the message opens it.
 */
function findingTargets(issue: ValidationIssue): FindingTarget[] {
  const st = useProjectStore.getState();
  if (issue.code === 'duplicate-ip' && issue.address) {
    return issue.objectIds.flatMap((id) => {
      const d = st.getDevice(id);
      if (!d) return [];
      return addressFields(d, issue.address!).map((f) => ({
        id,
        label: `${d.name || 'Unnamed'} · ${f.label}`,
        addressKey: f.key,
      }));
    });
  }
  if (issue.objectIds.length < 2) return [];
  const subnets = new Map(st.subnetsAll().map((x) => [x.id, x]));
  const vlans = new Map(st.vlansAll().map((x) => [x.id, x]));
  return issue.objectIds.map((id) => {
    const sn = subnets.get(id);
    const v = vlans.get(id);
    const label = sn
      ? sn.name || sn.cidr
      : v
        ? `${v.name} (${v.vlanId})`
        : (st.getDevice(id)?.name ?? st.getLink(id)?.name ?? 'Link');
    return { id, label };
  });
}

function ValidationList({
  issues,
  onOpen,
  focusFirst = false,
  onFocused,
}: {
  issues: ValidationIssue[];
  onOpen: (issue: ValidationIssue, id: string, addressKey?: string) => void;
  /** Put the keyboard on the first finding once it is there, then say so. */
  focusFirst?: boolean;
  onFocused?: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = focusFirst && list.current?.querySelector<HTMLButtonElement>('button[data-finding]');
    if (!first) return; // none yet: again when they come
    first.focus();
    onFocused?.();
  }, [focusFirst, issues.length, onFocused]);
  if (issues.length === 0) {
    return (
      <div className={styles.cleanState}>
        <NexIcon name="check" />
        <span>No validation issues - your design looks clean.</span>
      </div>
    );
  }
  const sorted = [...issues].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity),
  );
  const fixableCount = issues.filter((i) => CONDUCTOR_FIX[i.code]).length;
  return (
    <div ref={list}>
      {fixableCount > 1 && (
        <div className={styles.fixAllRow}>
          <span className={styles.fixAllLabel}>
            {fixableCount} issue{fixableCount === 1 ? '' : 's'} Conductor can fix automatically
          </span>
          <button
            type="button"
            className={styles.fixBtn}
            title="Run every safe Conductor remedy at once"
            onClick={() => useProjectStore.getState().fixAllSafeIssues()}
          >
            Fix all safe issues
          </button>
        </div>
      )}
      {sorted.map((i) => {
        const targets = findingTargets(i);
        const first: FindingTarget | null =
          targets[0] ?? (i.objectIds[0] ? { id: i.objectIds[0], label: '' } : null);
        return (
          <div key={i.id} className={styles.issue}>
            <span
              className={`${styles.sev} ${
                i.severity === 'error' || i.severity === 'critical'
                  ? styles.sevError
                  : i.severity === 'warn'
                    ? styles.sevWarn
                    : styles.sevInfo
              }`}
            >
              {i.severity.toUpperCase()}
            </span>
            <span className={styles.issueBody}>
              {first ? (
                <button
                  type="button"
                  data-finding
                  className={styles.issueMsg}
                  title={FINDING_FIELD[i.code] ? 'Open the field to fix' : 'Show on the canvas'}
                  onClick={() => onOpen(i, first.id, first.addressKey)}
                >
                  {i.message}
                </button>
              ) : (
                <span className={styles.issueMsg}>{i.message}</span>
              )}
              {targets.length > 1 && (
                <span className={styles.issueTargets}>
                  {targets.map((t) => (
                    <button
                      key={`${t.id}:${t.addressKey ?? ''}`}
                      type="button"
                      className={styles.issueChip}
                      onClick={() => onOpen(i, t.id, t.addressKey)}
                    >
                      {t.label}
                    </button>
                  ))}
                </span>
              )}
            </span>
            {i.code === 'cabled-not-drawn' && (
              <button
                type="button"
                className={styles.fixBtn}
                title="Put them on the diagram, linked the way they are cabled"
                onClick={() => useProjectStore.getState().addToDiagram(i.objectIds)}
              >
                Put on the diagram
              </button>
            )}
            {i.fixes && (
              <button type="button" className={styles.fixBtn} title="Choose what goes in between" onClick={() => requestDialog({ dialog: 'join', ...i.fixes })}>
                Put right…
              </button>
            )}
            {CONDUCTOR_FIX[i.code] && (
              <button
                type="button"
                className={styles.fixBtn}
                title={CONDUCTOR_FIX[i.code]!.title}
                onClick={() => CONDUCTOR_FIX[i.code]!.run()}
              >
                {CONDUCTOR_FIX[i.code]!.label}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Rules — declarative invariants. Each row is a goal the design can declare; once
 * declared, Conductor shows live whether it's met and, if not, lets you jump to
 * the offending objects, and restore it when Conductor has a safe remedy.
 */
function RulesPanel() {
  useProjectStore((s) => s.rev); // re-evaluate on model change
  const enabled = useProjectStore((s) => s.invariantsEnabled);
  const violations = useProjectStore((s) => s.invariantViolations);
  const toggleInvariant = useProjectStore((s) => s.toggleInvariant);
  const restoreInvariant = useProjectStore((s) => s.restoreInvariant);
  const restoreAllInvariants = useProjectStore((s) => s.restoreAllInvariants);
  const customRules = useProjectStore((s) => s.customRules);
  const select = useProjectStore((s) => s.select);
  const invariants = useProjectStore.getState().invariantsAll();
  const byId = new Map(violations.map((v) => [v.id, v]));
  const declared = enabled.size + customRules.length;
  const restorableById = new Map<string, boolean>([
    ...invariants.map((inv) => [inv.id, inv.restorable] as const),
    ...customRules.map((r) => [r.id, isCustomRuleRestorable(r)] as const),
  ]);
  const restorableViolations = violations.filter((v) => restorableById.get(v.id)).length;
  // For each met rule, the devices it can't lose (computed with validation).
  const supports = useProjectStore((s) => s.ruleSupports);
  // Which broken rules have their "why" list open. Opening also selects the offenders.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={styles.rules}>
      <div className={`${styles.rulesIntro} ${styles.rulesIntroRow}`}>
        <span>
          {declared === 0
            ? 'Declare a rule and Conductor holds your design to it as you edit.'
            : `${declared} rule${declared === 1 ? '' : 's'} declared · ${violations.length} not met`}
        </span>
        <span className={styles.rulesFileActions}>
          {declared > 0 && (
            <button onClick={saveRulesFile} title="Download these rules to load into another design">
              Save rules as file
            </button>
          )}
          <button onClick={loadRulesFile} title="Take the rules from a .nexrules file or another .nexmap design">
            Load rules…
          </button>
        </span>
      </div>
      {restorableViolations > 1 && (
        <div className={styles.restoreAllRow}>
          <span className={styles.restoreAllLabel}>
            {restorableViolations} declared rules Conductor can restore
          </span>
          <button
            className={styles.ruleRestore}
            onClick={() => restoreAllInvariants()}
            title="Restore every violated rule that has a remedy"
          >
            Restore all
          </button>
        </div>
      )}
      <QuickFixAllRow />
      {invariants.map((inv) => {
        const on = enabled.has(inv.id);
        const v = byId.get(inv.id);
        const expanded = !!v && on && open.has(inv.id);
        const held = on && !v ? supports.get(inv.id) : undefined;
        return (
          <Fragment key={inv.id}>
            <div className={styles.ruleRow}>
              <label className={styles.ruleToggle} title={on ? 'Retract this rule' : 'Declare this rule'}>
                <input type="checkbox" checked={on} onChange={() => toggleInvariant(inv.id)} />
              </label>
              <div className={styles.ruleText}>
                <div className={styles.ruleLabel}>{inv.label}</div>
                <div className={styles.ruleDesc}>{inv.description}</div>
              </div>
              {on && <EnforceToggle id={inv.id} label={inv.label} />}
              <div className={styles.ruleStatus}>
                {!on ? (
                  <span className={styles.ruleOff}>not declared</span>
                ) : v ? (
                  <div className={styles.ruleActions}>
                    <button
                      className={styles.ruleCount}
                      onClick={() => {
                        select(v.objectIds);
                        toggle(inv.id);
                      }}
                      aria-expanded={expanded}
                      title="Select the objects that break this rule, and show why"
                    >
                      {violationTodo(v)} {expanded ? '▾' : '▸'}
                    </button>
                    {inv.restorable && (
                      <button
                        className={styles.ruleRestore}
                        onClick={() => restoreInvariant(inv.id)}
                        title="Let Conductor restore this rule"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                ) : (
                  <MetStatus supports={held} open={open.has(inv.id)} onToggle={() => toggle(inv.id)} />
                )}
              </div>
            </div>
            {expanded && <OffenderList violationId={inv.id} objectIds={v.objectIds} />}
            {held && open.has(inv.id) && <SupportList supports={held} />}
          </Fragment>
        );
      })}
      <CustomRulesSection open={open} toggle={toggle} supports={supports} />
      <SuggestedRules />
    </div>
  );
}

/**
 * Suggested rules — what the design already does, offered as rules to lock in
 * (see ruleSuggest.ts). Each is true right now; declaring it makes Conductor hold
 * the line when a later edit would break it. Hidden when there's nothing to offer.
 */
/**
 * "N quick fixes … Apply all": links to draw and links to cut for the rules Restore
 * won't touch. Its own component so the planning runs once per validation pass,
 * not on every drag frame the Rules panel re-renders for.
 */
const QuickFixAllRow = memo(function QuickFixAllRow() {
  useProjectStore((s) => s.ruleCheckRev);
  const violations = useProjectStore((s) => s.invariantViolations);
  const enabled = useProjectStore((s) => s.invariantsEnabled);
  const customRules = useProjectStore((s) => s.customRules);
  const applyAllRuleFixes = useProjectStore((s) => s.applyAllRuleFixes);
  const quickFixes =
    violations.length > 0
      ? ruleFixes(useProjectStore.getState().ruleContext(), { invariants: enabled, customRules }, { max: 50 }).length
      : 0;
  if (quickFixes < 2) return null;
  return (
    <div className={styles.restoreAllRow}>
      <span className={styles.restoreAllLabel}>{quickFixes} quick fixes for broken connectivity and isolation rules</span>
      <button
        className={styles.ruleRestore}
        onClick={() => applyAllRuleFixes()}
        title="Draw and cut every suggested link, as one undo step"
      >
        Apply all
      </button>
    </div>
  );
});

const SuggestedRules = memo(function SuggestedRules() {
  // Re-suggest after each validation pass — not per drag frame or keystroke (`rev`).
  useProjectStore((s) => s.ruleCheckRev);
  const enabled = useProjectStore((s) => s.invariantsEnabled);
  const customRules = useProjectStore((s) => s.customRules);
  const toggleInvariant = useProjectStore((s) => s.toggleInvariant);
  const addCustomRule = useProjectStore((s) => s.addCustomRule);
  const st = useProjectStore.getState();
  const suggestions = suggestRules(
    st.ruleContext(),
    { invariants: enabled, customRules },
  );
  if (suggestions.length === 0) return null;
  return (
    <div className={styles.customRules}>
      <div className={styles.customHeader}>Suggested from your design</div>
      {suggestions.map((sg) => (
        <div key={sg.key} className={styles.ruleRow}>
          <div className={styles.ruleText}>
            <div className={styles.ruleLabel}>{sg.label}</div>
            <div className={styles.ruleDesc}>True now. Lock it in so an edit can't quietly break it.</div>
          </div>
          <div className={styles.ruleStatus}>
            <button
              className={styles.ruleRestore}
              onClick={() =>
                sg.builtInId
                  ? toggleInvariant(sg.builtInId)
                  : addCustomRule(sg.rule!.kind, sg.rule!.fromRole, sg.rule!.target, sg.rule!.min)
              }
              title="Declare this rule"
            >
              Lock in
            </button>
          </div>
        </div>
      ))}
    </div>
  );
});

/**
 * Custom rules — authored, role-based invariants. List the design's rules with
 * live status and a remove control, and offer a compact author row: "Every <role>
 * connects to ≥<n> <role>" / "must not reach <role>" / "lives in <subnet>" /
 * "at least <n> <role>". Placement (re-addressing) and count (twinning) are
 * restorable; Conductor won't invent or cut links, so connectivity and isolation
 * flag only.
 */
function CustomRulesSection({
  open,
  toggle,
  supports,
}: {
  open: ReadonlySet<string>;
  toggle: (id: string) => void;
  supports: ReadonlyMap<string, RuleSupport[]>;
}) {
  useProjectStore((s) => s.rev); // re-evaluate on model change
  const customRules = useProjectStore((s) => s.customRules);
  const violations = useProjectStore((s) => s.invariantViolations);
  const addCustomRule = useProjectStore((s) => s.addCustomRule);
  const removeCustomRule = useProjectStore((s) => s.removeCustomRule);
  const setCustomRuleMin = useProjectStore((s) => s.setCustomRuleMin);
  const restoreInvariant = useProjectStore((s) => s.restoreInvariant);
  const select = useProjectStore((s) => s.select);
  const byId = new Map(violations.map((v) => [v.id, v]));
  const roles = [
    ...new Set(
      useProjectStore
        .getState()
        .devicesAll()
        .map((d) => d.role?.trim())
        .filter((r): r is string => !!r),
    ),
  ];
  const subnets = useProjectStore.getState().subnetsAll();
  const subnetRefs = [...new Set(subnets.map((s) => s.name?.trim() || s.cidr))];
  // "VLAN n" targets for the placement form, labelled with the VLAN's name.
  const vlanNames = new Map(useProjectStore.getState().vlansAll().map((v) => [v.vlanId, v.name.trim()]));
  const vlanRefs = [...new Set(subnets.map((s) => s.vlanId).filter((id): id is number => !!id))].sort((a, b) => a - b);
  const describe = (r: CustomRuleSpec): string => {
    if (r.kind === 'placement') {
      const vlan = vlanRefId(r.subnet);
      const targets = resolveSubnetRef(r.subnet, subnets);
      const n = targets.length;
      if (vlan !== null) {
        return n === 0
          ? `No subnet is on VLAN ${vlan} yet`
          : n === 1
            ? `Management IP in “${targets[0]!.name?.trim() || targets[0]!.cidr}”, and any tagged port on VLAN ${vlan}`
            : `Management IP in any of VLAN ${vlan}’s ${n} subnets, and any tagged port on VLAN ${vlan}`;
      }
      return n === 0 ? `No subnet named “${(r.subnet ?? '').trim()}” yet` : 'Management IP sits in this subnet';
    }
    if (r.kind === 'naming') {
      return `Names fit “${(r.pattern ?? '').trim()}” · # is a number, * anything · by role or device type`;
    }
    return r.kind === 'isolation'
      ? 'No path through links'
      : r.kind === 'count'
        ? `${countedDevices(r.fromRole, useProjectStore.getState().devicesAll()).length} now · by role or device type`
        : 'Role-based connectivity';
  };
  const [kind, setKind] = useState<CustomRuleSpec['kind']>('connectivity');
  const [fromRole, setFromRole] = useState('');
  const [toRole, setToRole] = useState('');
  const [min, setMin] = useState('2');
  const counting = kind === 'count';
  const naming = kind === 'naming';
  // Count and naming rules pick devices by role OR type.
  const byKind = counting || naming;
  const canAdd =
    fromRole.trim() !== '' &&
    (counting || toRole.trim() !== '') &&
    (kind !== 'connectivity' && !counting ? true : Number(min) >= 1);
  const submit = () => {
    if (!canAdd) return;
    addCustomRule(kind, fromRole, counting ? '' : toRole, Number(min));
    setFromRole('');
    setToRole('');
    setMin('2');
  };

  return (
    <div className={styles.customRules}>
      <div className={styles.customHeader}>Custom rules</div>
      {customRules.map((r) => {
        const v = byId.get(r.id);
        const expanded = !!v && open.has(r.id);
        const held = v ? undefined : supports.get(r.id);
        return (
          <Fragment key={r.id}>
            <div className={styles.ruleRow}>
              <div className={styles.ruleText}>
                <div className={styles.ruleLabel}>
                  {customRuleLabel(r)}
                  {hasMinimum(r.kind) && (
                    <span className={styles.ruleStep}>
                      <button
                        onClick={() => setCustomRuleMin(r.id, r.min - 1)}
                        disabled={r.min <= 1}
                        aria-label={`Lower the minimum to ${r.min - 1}`}
                        title="Loosen: one fewer"
                      >
                        −
                      </button>
                      <button
                        onClick={() => setCustomRuleMin(r.id, r.min + 1)}
                        aria-label={`Raise the minimum to ${r.min + 1}`}
                        title="Tighten: one more"
                      >
                        +
                      </button>
                    </span>
                  )}
                </div>
                <div className={styles.ruleDesc}>{describe(r)}</div>
              </div>
              <EnforceToggle id={r.id} label={customRuleLabel(r)} />
              <div className={styles.ruleStatus}>
                {v ? (
                  <div className={styles.ruleActions}>
                    {v.shortfall !== undefined ? (
                      // Broken by absence: nothing to select or explain, just the gap.
                      <span className={styles.ruleCount} title={`${v.shortfall} more needed`}>
                        {violationTodo(v)}
                      </span>
                    ) : (
                      <button
                        className={styles.ruleCount}
                        onClick={() => {
                          select(v.objectIds);
                          toggle(r.id);
                        }}
                        aria-expanded={expanded}
                        title="Select the objects that break this rule, and show why"
                      >
                        {violationTodo(v)} {expanded ? '▾' : '▸'}
                      </button>
                    )}
                    {isCustomRuleRestorable(r) && (
                      <button
                        className={styles.ruleRestore}
                        onClick={() => restoreInvariant(r.id)}
                        title={
                          r.kind === 'count'
                            ? 'Add copies of an existing one, wired the same'
                            : r.kind === 'naming'
                              ? `Rename them to “${r.pattern}”, next free number first`
                              : vlanRefId(r.subnet) !== null
                              ? `Re-address into VLAN ${vlanRefId(r.subnet)} and retag ports on another VLAN`
                              : 'Re-address these devices into the subnet'
                        }
                      >
                        Restore
                      </button>
                    )}
                  </div>
                ) : (
                  <MetStatus supports={held} open={open.has(r.id)} onToggle={() => toggle(r.id)} />
                )}
              </div>
              <button
                className={styles.ruleRemove}
                onClick={() => removeCustomRule(r.id)}
                title="Remove this rule"
                aria-label="Remove rule"
              >
                ×
              </button>
            </div>
            {expanded && <OffenderList violationId={r.id} objectIds={v.objectIds} />}
            {held && open.has(r.id) && <SupportList supports={held} />}
          </Fragment>
        );
      })}
      <div className={styles.customAdd}>
        <span className={styles.customAddLabel}>{counting ? 'At least' : 'Every'}</span>
        {counting && (
          <input
            className={styles.customNum}
            type="number"
            min={1}
            value={min}
            onChange={(e) => setMin(e.target.value)}
            aria-label="minimum"
          />
        )}
        <input
          list={byKind ? 'nx-kinds' : 'nx-roles'}
          className={styles.customInput}
          placeholder={byKind ? 'role or type' : 'role'}
          value={fromRole}
          onChange={(e) => setFromRole(e.target.value)}
          aria-label="from role"
        />
        <select
          className={styles.customKind}
          value={kind}
          onChange={(e) => setKind(e.target.value as CustomRuleSpec['kind'])}
          aria-label="rule kind"
        >
          <option value="connectivity">connects to ≥</option>
          <option value="isolation">must not reach</option>
          <option value="placement">lives in subnet / VLAN</option>
          <option value="count">exist (count)</option>
          <option value="naming">is named like</option>
        </select>
        {kind === 'connectivity' && (
          <input
            className={styles.customNum}
            type="number"
            min={1}
            value={min}
            onChange={(e) => setMin(e.target.value)}
            aria-label="minimum"
          />
        )}
        {!counting && (
          <input
            list={kind === 'placement' ? 'nx-subnets' : naming ? undefined : 'nx-roles'}
            className={styles.customInput}
            placeholder={kind === 'placement' ? 'subnet or VLAN n' : naming ? 'FW-# (# = number)' : 'role'}
            value={toRole}
            onChange={(e) => setToRole(e.target.value)}
            aria-label={kind === 'placement' ? 'subnet' : naming ? 'name pattern' : 'to role'}
          />
        )}
        <button className={styles.ruleRestore} disabled={!canAdd} onClick={submit}>
          Add
        </button>
        <datalist id="nx-roles">
          {roles.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <datalist id="nx-kinds">
          {[...new Set([...roles, ...DEVICE_TYPES])].map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <datalist id="nx-subnets">
          {subnetRefs.map((r) => (
            <option key={r} value={r} />
          ))}
          {vlanRefs.map((id) => (
            <option key={`vlan-${id}`} value={`VLAN ${id}`}>
              {vlanNames.get(id) || `VLAN ${id}`}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  );
}

/**
 * Enforce a declared rule: while on, an edit that would break it is taken back
 * (see the store's rule guard). A lock that reads pressed/unpressed, not just colour.
 */
function EnforceToggle({ id, label }: { id: string; label: string }) {
  const on = useProjectStore((s) => s.rulesEnforced.has(id));
  const toggleEnforced = useProjectStore((s) => s.toggleEnforced);
  return (
    <button
      className={`${styles.ruleEnforce} ${on ? styles.ruleEnforceOn : ''}`}
      onClick={() => toggleEnforced(id)}
      aria-pressed={on}
      aria-label={`Enforce ${label}`}
      title={on ? 'Enforced: edits that would break this rule are taken back. Click to only flag them.' : 'Enforce: take back any edit that would break this rule'}
    >
      <NexIcon name="lock" />
      {on && <span>enforced</span>}
    </button>
  );
}

/**
 * A met rule's status: "met", plus — when some devices can't be lost without
 * breaking it — "held up by N", which selects them and lists what each delete
 * would leave.
 */
function MetStatus({
  supports,
  open,
  onToggle,
}: {
  supports: readonly RuleSupport[] | undefined;
  open: boolean;
  onToggle: () => void;
}) {
  const select = useProjectStore((s) => s.select);
  return (
    <div className={styles.ruleActions}>
      <span className={styles.ruleMet}>
        <NexIcon name="check" /> met
      </span>
      {supports && supports.length > 0 && (
        <button
          className={styles.ruleHeld}
          onClick={() => {
            select(supports.map((s) => s.deviceId));
            onToggle();
          }}
          aria-expanded={open}
          title="Select the devices this rule can't lose, and show what deleting each would leave"
        >
          held up by {supports.length} {open ? '▾' : '▸'}
        </button>
      )}
    </div>
  );
}

/** The devices under a met rule: delete any one and the rule breaks. */
function SupportList({ supports }: { supports: readonly RuleSupport[] }) {
  const focusObject = useProjectStore((s) => s.focusObject);
  return (
    <ul className={styles.why} aria-label="Devices this rule depends on">
      {supports.map((s) => (
        <li key={s.deviceId}>
          <button className={styles.whyRow} onClick={() => focusObject(s.deviceId)} title="Show on the canvas">
            <span className={styles.whyName}>{s.name}</span>
            <span className={styles.whyReason}>Delete it and the rule breaks ({s.detail})</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The "why" under a broken rule: each offender with what about it breaks the rule
 * ("10.10.0.21 is in “Office”, not “CCTV”"). Clicking one focuses it on the canvas.
 */
const OffenderList = memo(function OffenderList({
  violationId,
  objectIds,
}: {
  violationId: string;
  objectIds: string[];
}) {
  // Reasons and fixes follow each validation pass — not every drag frame (`rev`).
  useProjectStore((s) => s.ruleCheckRev);
  const customRules = useProjectStore((s) => s.customRules);
  const invariants = useProjectStore((s) => s.invariantsEnabled);
  const focusObject = useProjectStore((s) => s.focusObject);
  const st = useProjectStore.getState();
  const ctx = st.ruleContext();
  const offenders = explainOffenders(violationId, objectIds, ctx, customRules);
  // A connectivity rule's fix is a link, an isolation rule's a cut: offer the ones that
  // close the gap without breaking anything else that holds. You click; Conductor
  // never rewires on its own. Same fixes as the Inspector and ⌘K (ruleFixes).
  const applyRuleFix = useProjectStore((s) => s.applyRuleFix);
  const fixes = ruleFixes(ctx, { invariants, customRules }, { ruleId: violationId });
  return (
    <ul className={styles.why} aria-label="Why this rule is broken">
      {offenders.map((o) => (
        <li key={o.id} className={styles.whyItem}>
          <button className={styles.whyRow} onClick={() => focusObject(o.id)} title="Show on the canvas">
            <span className={styles.whyName}>{o.name}</span>
            <span className={styles.whyReason}>{o.reason}</span>
          </button>
          {fixes
            .filter((f) => f.deviceId === o.id)
            .map((f) => (
              <button
                key={f.key}
                className={styles.whyFix}
                onClick={() => applyRuleFix(f)}
                title={f.kind === 'connect' ? `Draw a link from ${o.name} to ${f.targetName}` : `Delete the link ${f.linkLabel}`}
              >
                {ruleFixLabel(f)}
              </button>
            ))}
        </li>
      ))}
    </ul>
  );
});

/**
 * The path-redundancy line for a checked pair. It is re-derived from the diagram as
 * it stands on every render, so removing a link, adding a backup, deleting an
 * endpoint or undoing any of it updates the verdict instead of leaving a stale one.
 */
function redundancyText(
  devices: Device[],
  links: Link[],
  checked: { a: string; b: string; aName: string; bName: string },
): string {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const gone = [checked.a, checked.b].filter((id) => !byId.has(id));
  if (gone.length > 0) {
    const names = gone.map((id) => (id === checked.a ? checked.aName : checked.bName));
    return `${names.join(' and ')} ${gone.length === 1 ? 'was' : 'were'} removed — pick two devices and check again.`;
  }
  const { paths, criticalLinkIds } = pathRedundancy(devices, links, checked.a, checked.b);
  if (paths === 0) return 'No path between them.';
  if (paths > 1) return `${paths} edge-disjoint paths — redundant; no single link cut separates them.`;
  const linkById = new Map(links.map((l) => [l.id, l]));
  const names = criticalLinkIds.map((id) => {
    const l = linkById.get(id)!;
    return `${byId.get(l.sourceId)?.name ?? '?'} – ${byId.get(l.targetId)?.name ?? '?'}`;
  });
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '');
  return `1 path — no redundancy: losing ${names.length === 1 ? 'the link' : 'any of'} ${shown} separates them.`;
}

function HealthPanel({ devices, links }: { devices: Device[]; links: Link[] }) {
  const health = useProjectStore((s) => s.health);
  const focus = useProjectStore((s) => s.focusObject);
  const readOnly = useProjectStore((s) => s.readOnly);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  // The pair last checked (names kept so a deleted endpoint can still be named).
  const [checked, setChecked] = useState<{ a: string; b: string; aName: string; bName: string } | null>(null);

  const drawn = devices.filter((d) => !isParked(d));
  const said = soundness(health.score, drawn, links);
  /** What would help most, as advice: a weak point is no fault. */
  const canBackUp = (i: ValidationIssue) => {
    const d = i.code === 'spof' && !readOnly ? devices.find((x) => x.id === i.objectIds[0]) : undefined;
    // A second provider is a decision of its own.
    return d && !['isp', 'cloud'].includes(d.type) ? d : null;
  };

  const nameOf = (id: string) => devices.find((d) => d.id === id)?.name ?? id;
  const run = () => {
    if (!a || !b || a === b) return;
    setChecked({ a, b, aName: nameOf(a), bName: nameOf(b) });
  };

  return (
    <div className={styles.health}>
      <div className={styles.healthScore}>
        <span className={`${styles.scoreBadge} ${styles[`sound_${said.tone}`]}`}>{health.score}</span>
        <span className={styles.scoreLabel}>
          <b>Topology soundness: {said.word}.</b> {said.says}{health.scanDerived ? ' Some links are scan-inferred.' : ''}
          {health.criticalLinkPairs.length > 0 &&
            ' Amber links have no backup path (shown while this tab is open).'}
        </span>
      </div>

      {health.issues.length === 0 ? (
        <div className={styles.cleanState}>
          <NexIcon name="check" />
          <span>No topology-health concerns — no single points of failure or fragmentation.</span>
        </div>
      ) : (
        <div>
          {[...health.issues]
            .sort((x, y) => severityRank(y.severity) - severityRank(x.severity))
            .map((i) => (
              <div
                key={i.id}
                className={styles.issue}
                onClick={() => i.objectIds[0] && focus(i.objectIds[0])}
              >
                {i.code === 'spof' ? (
                  <span className={`${styles.sev} ${styles.sevAdvice}`}>ADVICE</span>
                ) : (
                  <span className={`${styles.sev} ${i.severity === 'warn' ? styles.sevWarn : styles.sevInfo}`}>{i.severity.toUpperCase()}</span>
                )}
                <span className={styles.issueMsg}>{i.message}</span>
                {canBackUp(i) && (
                  <button
                    className={styles.fixBtn}
                    title="A second one beside it, connected to the same neighbours. One undo takes it back."
                    onClick={(e) => { e.stopPropagation(); useProjectStore.getState().addRedundantTwin(i.objectIds[0]!); useProjectStore.getState().runValidation(); }}
                  >
                    Add a backup
                  </button>
                )}
              </div>
            ))}
        </div>
      )}

      <div className={styles.redundancy}>
        <span className={styles.redundancyTitle}>Path redundancy</span>
        <select value={a} onChange={(e) => { setA(e.target.value); setChecked(null); }} aria-label="From device">
          <option value="">From…</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <select value={b} onChange={(e) => { setB(e.target.value); setChecked(null); }} aria-label="To device">
          <option value="">To…</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <button className={styles.addRow} onClick={run} disabled={!a || !b || a === b}>
          Check
        </button>
        <span className={styles.redundancyResult} role="status">
          {checked ? redundancyText(devices, links, checked) : ''}
        </span>
      </div>
    </div>
  );
}
