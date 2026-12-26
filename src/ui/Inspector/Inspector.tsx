import { memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LogoField } from '@/ui/logo/LogoPlaces';
import { useProjectStore } from '@/store/projectStore';
import type { CanvasObject, Device, DeviceType, Interface, Link } from '@/model/types';
import { coupledPartner } from '@/model/coupling';
import { linkMisfit, linkPorts } from '@/model/portFit';
import { linkNote } from '@/model/cableChecks';
import { kindBetween, kindName } from '@/model/cableKind';
import { locationPath } from '@/model/location';
import { NexIcon } from '@/ui/icons/NexIcon';
import { isConfigurable } from '@/io/deviceConfig/syntax';
import { requestDialog } from '@/ui/appEvents';
import { isValidIp, isValidIpWithPrefix, stripPrefix, ipInCidr } from '@/lib/ipcidr';
import { nextFreeHost } from '@/lib/ipam';
import { usedAddresses } from '@/sim/autoAddress';
import { defaultDeviceName } from '@/model/schema';
import {
  bodyText,
  headingText,
  setBody,
  setHeading,
  setSubheading,
  subheadingText,
} from '@/model/callout';
import { VENDORS, MODELS, ROLES } from '@/lib/deviceCatalog';
import { MIN_LINK_WIDTH, MAX_LINK_WIDTH, DEFAULT_LINK_WIDTH } from '@/canvas/connector';
import { parseVlanId, VLAN_MIN, VLAN_MAX } from '@/rack/vlan';
import { catalogForType, catalogById, catalogPatch, catalogSpecLabel } from '@/rack/rackCatalog';
import {
  MIN_ICON_SCALE,
  MAX_ICON_SCALE,
  DEFAULT_ICON_SCALE,
  MIN_LABEL_HEIGHT,
  MAX_LABEL_HEIGHT,
  DEFAULT_LABEL_HEIGHT,
} from '@/canvas/nodeCard';
import { PairPorts } from '@/ui/PairPorts';
import { PlaceSelect } from '@/ui/PlaceSelect';
import { positiveOrNone } from '@/rack/numberField';
import { PortTrace } from './PortTrace';
import { deleteStakes, deviceStakes, ruleFixes, ruleFixLabel } from '@/model/ruleStakes';
import { RichTextEditor } from './RichTextEditor';
import { BelongsField } from './BelongsField';
import { ComboBox } from './ComboBox';
import { MultiInspector } from './MultiInspector';
import { LinkVlans } from './LinkVlans';
import styles from './Inspector.module.css';

/**
 * Properties inspector (design review DA-DES-4.1). Grouped fields, MVP subset
 * (~8 device fields), undoable edits with inline validation. Single selection →
 * full detail; multi → count + shared delete; empty → project properties.
 */

const DEVICE_TYPES: DeviceType[] = [
  'router',
  'switch',
  'firewall',
  'access-point',
  'wireless-controller',
  'server',
  'storage',
  'load-balancer',
  'end-user',
  'printer',
  'iot',
  'isp',
  'cloud',
  'vm',
  'container',
  'rack',
  'patch-panel',
  'ups',
  'camera',
  'laptop',
  'ip-phone',
  'mobile',
  'modem',
  'nas',
  'vpc',
  'cloud-subnet',
  'internet-gateway',
  'nat-gateway',
  'route-table',
  'security-group',
  'vpn-gateway',
  'k8s',
  'managed-db',
  'object-storage',
  'generic',
];

function ipError(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (v.includes('/')) return isValidIpWithPrefix(v) ? null : 'Not a valid CIDR.';
  return isValidIp(v) ? null : 'Not a valid IP address.';
}

function DeviceInspector({ device }: { device: Device }) {
  const updateDevice = useProjectStore((s) => s.updateDevice);
  const endEdit = useProjectStore((s) => s.endEdit);

  function set<K extends keyof Device>(key: K, value: Device[K]) {
    updateDevice(
      device.id,
      { [key]: device[key] } as Partial<Device>,
      {
        [key]: value,
      } as Partial<Device>,
    );
  }

  /** Fill vendor/model/power/weight/depth from a known catalog model in one undoable edit.
   *  Deliberately does NOT change a placed device's U-span or rewire ports (safe). */
  function applyModel(id: string) {
    const m = catalogById(id);
    if (!m) return;
    const { before, after } = catalogPatch(device, m);
    updateDevice(device.id, before, after);
    endEdit();
  }

  // Locations are picked from the list on the left; without one there is nothing to pick.
  const placed = useProjectStore((s) => s.locationsAll().length > 0);
  const rackPlace = useProjectStore((s) => {
    const at = s.racksAll().find((r) => r.id === device.rackId)?.locationId;
    return at ? locationPath(s.locationsAll(), at) : '';
  });

  const mgmtErr = ipError(device.managementIp);
  const subnetCount = useProjectStore((s) => s.subnetsAll().length);

  /** Allocate the lowest free host from the first subnet with room. */
  function suggestIp() {
    const st = useProjectStore.getState();
    const subnets = st.subnetsAll();
    // Avoid every address in use elsewhere — other devices' management IPs AND
    // every per-port interface IP (this device's own ports included).
    const others = usedAddresses(st.devicesAll().filter((d) => d.id !== device.id)).concat(
      (device.interfaces ?? []).map((i) => i.ip).filter((ip): ip is string => !!ip),
    );
    for (const subnet of subnets) {
      const host = nextFreeHost(subnet.cidr, others, { gateway: subnet.gateway });
      if (host) {
        set('managementIp', host);
        endEdit();
        return;
      }
    }
  }

  return (
    <>
      <div className={styles.group}>
        <div className={styles.groupTitle}>Identity</div>
        <Field label="Name">
          <input
            value={device.name}
            onChange={(e) => set('name', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Type">
          <select
            value={device.type}
            onChange={(e) => {
              set('type', e.target.value as DeviceType);
              endEdit();
            }}
          >
            {DEVICE_TYPES.map((t) => (
              <option key={t} value={t}>
                {defaultDeviceName(t)}
              </option>
            ))}
          </select>
        </Field>
        {catalogForType(device.type).length > 0 && (
          <Field label="Hardware model">
            <select
              value=""
              aria-label="Apply a catalog model"
              title="Fill vendor, power, weight and depth from a known model"
              onChange={(e) => { if (e.target.value) applyModel(e.target.value); }}
            >
              <option value="">Apply a known model…</option>
              {catalogForType(device.type).map((m) => (
                <option key={m.id} value={m.id}>{m.vendor} {m.model} ({catalogSpecLabel(m)})</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Vendor">
          <ComboBox
            value={device.vendor ?? ''}
            options={VENDORS}
            placeholder="Pick or type a vendor"
            ariaLabel="Vendor"
            onChange={(v) => set('vendor', v)}
            onCommit={endEdit}
          />
        </Field>
        <Field label="Model">
          <ComboBox
            value={device.model ?? ''}
            options={MODELS}
            placeholder="Pick or type a model"
            ariaLabel="Model"
            onChange={(v) => set('model', v)}
            onCommit={endEdit}
          />
        </Field>
        <Field label="Role">
          <ComboBox
            value={device.role ?? ''}
            options={ROLES}
            placeholder="Pick or type a role"
            ariaLabel="Role"
            onChange={(v) => set('role', v)}
            onCommit={endEdit}
          />
        </Field>
      </div>

      <RuleStakes deviceId={device.id} />

      <div className={styles.group}>
        <div className={styles.groupTitle}>Appearance</div>
        <Field label="Icon size">
          <div className={styles.ipRow}>
            <input
              type="range"
              min={MIN_ICON_SCALE}
              max={MAX_ICON_SCALE}
              step={0.05}
              value={device.iconScale ?? DEFAULT_ICON_SCALE}
              onChange={(e) => set('iconScale', Number(e.target.value))}
              onPointerUp={endEdit}
              aria-label="Icon size"
              style={{ flex: '1 1 auto' }}
            />
            <span
              style={{ minWidth: 40, textAlign: 'right', fontSize: 11, color: 'var(--chrome-fg-muted)' }}
            >
              {Math.round((device.iconScale ?? DEFAULT_ICON_SCALE) * 100)}%
            </span>
          </div>
        </Field>
        <Field label="Label height">
          <div className={styles.ipRow}>
            <input
              type="range"
              min={MIN_LABEL_HEIGHT}
              max={MAX_LABEL_HEIGHT}
              step={2}
              value={device.labelHeight ?? DEFAULT_LABEL_HEIGHT}
              onChange={(e) => set('labelHeight', Number(e.target.value))}
              onPointerUp={endEdit}
              aria-label="Label height"
              style={{ flex: '1 1 auto' }}
            />
            <span
              style={{ minWidth: 40, textAlign: 'right', fontSize: 11, color: 'var(--chrome-fg-muted)' }}
            >
              {Math.round(device.labelHeight ?? DEFAULT_LABEL_HEIGHT)}px
            </span>
          </div>
        </Field>
      </div>

      <div className={styles.group}>
        <div className={styles.groupTitle}>Network</div>
        <Field label="Management IP" error={mgmtErr}>
          <div className={styles.ipRow}>
            <input
              className={mgmtErr ? styles.invalid : ''}
              data-address-field={`${device.id}:mgmt`}
              value={device.managementIp ?? ''}
              placeholder="10.0.0.1 or 10.0.0.1/24"
              onChange={(e) => set('managementIp', e.target.value)}
              onBlur={endEdit}
            />
            <button
              type="button"
              className={styles.suggestBtn}
              onClick={suggestIp}
              disabled={subnetCount === 0}
              title={
                subnetCount === 0
                  ? 'Add a subnet (IP Plan) to suggest an address'
                  : 'Suggest the next free host from your subnets'
              }
            >
              Suggest
            </button>
          </div>
        </Field>
        {isConfigurable(device) && (
          <button
            type="button"
            className={styles.configBtn}
            title="Starter configuration for this device, from the diagram"
            onClick={() => requestDialog({ dialog: 'configs', deviceId: device.id })}
          >
            Config…
          </button>
        )}
      </div>

      <InterfacesSection device={device} />

      <RackFields device={device} set={set} endEdit={endEdit} />

      <div className={styles.group}>
        <div className={styles.groupTitle}>Lifecycle & asset</div>
        <Field label="Status">
          <select
            value={device.status ?? 'active'}
            onChange={(e) => set('status', (e.target.value === 'active' ? undefined : e.target.value) as Device['status'])}
            onBlur={endEdit}
          >
            <option value="active">Active</option>
            <option value="planned">Planned</option>
            <option value="maintenance">Maintenance</option>
            <option value="decommissioned">Decommissioned</option>
          </select>
        </Field>
        <Field label="Serial">
          <input value={device.serial ?? ''} onChange={(e) => set('serial', e.target.value)} onBlur={endEdit} />
        </Field>
        <Field label="Asset tag">
          <input value={device.assetTag ?? ''} onChange={(e) => set('assetTag', e.target.value)} onBlur={endEdit} />
        </Field>
        <Field label="Owner">
          <input value={device.owner ?? ''} onChange={(e) => set('owner', e.target.value)} onBlur={endEdit} />
        </Field>
        <Field label="Warranty expiry">
          <input type="date" value={device.warrantyExpiry ?? ''} onChange={(e) => set('warrantyExpiry', e.target.value)} onBlur={endEdit} />
        </Field>
        <Field label="Price (USD)">
          <input
            type="number"
            min={0}
            step="any"
            aria-label="Price (USD)"
            title="For one of these. The bill of materials adds them up."
            value={device.priceUsd ?? ''}
            onChange={(e) => set('priceUsd', positiveOrNone(e.target.value))}
            onBlur={endEdit}
          />
        </Field>
      </div>

      <div className={styles.group}>
        <div className={styles.groupTitle}>Location & Notes</div>
        <Field label="Location">
          <input
            value={device.location ?? ''}
            onChange={(e) => set('location', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        {placed && (
          <Field label="Place">
            <PlaceSelect
              value={device.locationId}
              none={rackPlace ? `Where its rack is: ${rackPlace}` : 'Not set'}
              label="Place in Locations"
              onChange={(at) => useProjectStore.getState().setDeviceLocation(device.id, at)}
            />
          </Field>
        )}
        <Field label="Belongs">
          <BelongsField devices={[device]} className={styles.stack} buttonClass={styles.inlineBtn} />
        </Field>
        <Field label="Description">
          <RichTextEditor
            value={device.descriptionHtml ?? ''}
            onChange={(html) => set('descriptionHtml', html)}
            onCommit={endEdit}
          />
        </Field>
        <Field label="Notes">
          <textarea
            value={device.notes ?? ''}
            onChange={(e) => set('notes', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
      </div>
    </>
  );
}

/**
 * What the declared rules make of this device: the rules it breaks (and why), and
 * the rules that hold only because of it — what a delete would break. Shown only
 * once the design declares rules, so the Inspector stays lean until then.
 */
const RuleStakes = memo(function RuleStakes({ deviceId }: { deviceId: string }) {
  // Re-read after each validation pass — not per drag frame or keystroke (`rev`).
  useProjectStore((s) => s.ruleCheckRev);
  const invariants = useProjectStore((s) => s.invariantsEnabled);
  const customRules = useProjectStore((s) => s.customRules);
  const enforced = useProjectStore((s) => s.rulesEnforced);
  if (invariants.size === 0 && customRules.length === 0) return null;
  const st = useProjectStore.getState();
  const ctx = st.ruleContext();
  const { breaks, holdsUp } = deviceStakes(deviceId, ctx, { invariants, customRules });
  // Quick fixes for what this device breaks (same as the Rules tab and ⌘K).
  const fixes = breaks.length > 0 ? ruleFixes(ctx, { invariants, customRules }, { onlyDevice: deviceId }) : [];
  return (
    <div className={styles.group} aria-label="Declared rules">
      <div className={styles.groupTitle}>Rules</div>
      {breaks.length === 0 && holdsUp.length === 0 && (
        <div className={styles.stakeNone}>Meets every declared rule, and none depends on it.</div>
      )}
      {holdsUp.length > 0 && st.deletable([deviceId]).deviceIds.length === 0 && (
        <div className={styles.stakeNone}>Locked, so Delete leaves it in place — this is what losing it would do.</div>
      )}
      {breaks.map((b) => (
        <div key={b.id} className={`${styles.stake} ${styles.stakeBreaks}`}>
          <div className={styles.stakeLabel}>
            <span aria-hidden="true">✕ </span>Breaks {b.label}
          </div>
          <div className={styles.stakeDetail}>{b.detail}</div>
          {fixes.some((f) => f.ruleId === b.id) && (
            <div className={styles.stakeFixes}>
              {fixes
                .filter((f) => f.ruleId === b.id)
                .map((f) => (
                  <button key={f.key} className={styles.stakeFix} onClick={() => st.applyRuleFix(f)}>
                    {ruleFixLabel(f)}
                  </button>
                ))}
            </div>
          )}
        </div>
      ))}
      {holdsUp.map((h) => (
        <div key={h.id} className={`${styles.stake} ${styles.stakeHolds}`}>
          <div className={styles.stakeLabel}>
            <span aria-hidden="true">◆ </span>Holds up {h.label}
            {enforced.has(h.id) && <span className={styles.stakeEnforced}> · enforced</span>}
          </div>
          <div className={styles.stakeDetail}>
            {enforced.has(h.id)
              ? `Deleting it would break the rule (${h.detail}), so the delete will be blocked.`
              : `Delete it and the rule breaks (${h.detail}).`}
          </div>
        </div>
      ))}
    </div>
  );
});

/**
 * What deleting this link — or a whole multi-selection — would do to the declared
 * rules, before you press Delete: which held rules break, whether it's the group
 * that holds one up ("neither firewall alone; both together"), and whether an
 * enforced rule means the delete will be blocked. Hidden until a rule is declared.
 */
const DeleteStakes = memo(
  DeleteStakesImpl,
  // A fresh ids array per parent render is the same selection: compare by content.
  (a, b) => a.noun === b.noun && a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i]),
);

function DeleteStakesImpl({ ids, noun }: { ids: readonly string[]; noun: string }) {
  // Re-read after each validation pass — not per drag frame or keystroke (`rev`).
  useProjectStore((s) => s.ruleCheckRev);
  const invariants = useProjectStore((s) => s.invariantsEnabled);
  const customRules = useProjectStore((s) => s.customRules);
  const enforced = useProjectStore((s) => s.rulesEnforced);
  if (invariants.size === 0 && customRules.length === 0) return null;
  const st = useProjectStore.getState();
  // Preview what Delete would really remove: locked things stay put.
  const { deviceIds, linkIds, objectIds } = st.deletable(ids);
  const locked = ids.length - deviceIds.length - linkIds.length - objectIds.length;
  const stakes = deleteStakes([...deviceIds, ...linkIds], st.ruleContext(), { invariants, customRules });
  return (
    <div className={styles.group} aria-label="Declared rules">
      <div className={styles.groupTitle}>Rules</div>
      {locked > 0 && (
        <div className={styles.stakeNone}>
          {locked === ids.length
            ? `Locked, so Delete leaves ${ids.length === 1 ? 'it' : 'them'} in place.`
            : `${locked} locked — Delete leaves ${locked === 1 ? 'it' : 'them'}; this counts only the rest.`}
        </div>
      )}
      {stakes.length === 0 && locked < ids.length && (
        <div className={styles.stakeNone}>Deleting {noun} breaks no declared rule.</div>
      )}
      {stakes.map((st) => (
        <div key={st.id} className={`${styles.stake} ${styles.stakeHolds}`}>
          <div className={styles.stakeLabel}>
            <span aria-hidden="true">◆ </span>Deleting {noun} breaks {st.label}
            {enforced.has(st.id) && <span className={styles.stakeEnforced}> · enforced</span>}
          </div>
          <div className={styles.stakeDetail}>
            {st.detail}
            {st.together && ' — none of them alone holds it up; together they do'}
            {enforced.has(st.id) ? '. The delete will be blocked.' : '.'}
          </div>
        </div>
      ))}
    </div>
  );
}

function InterfacesSection({ device }: { device: Device }) {
  const addInterface = useProjectStore((s) => s.addInterface);
  const updateInterface = useProjectStore((s) => s.updateInterface);
  const deleteInterface = useProjectStore((s) => s.deleteInterface);
  const selectPort = useProjectStore((s) => s.selectPort);
  const endEdit = useProjectStore((s) => s.endEdit);
  const subnetCount = useProjectStore((s) => s.subnetsAll().length);
  const interfaces = device.interfaces ?? [];

  /**
   * Suggest the next free host for one port. Prefers the device's management
   * subnet (so ports line up with the device, matching bulk auto-address), then
   * falls back to the first subnet with room. Avoids every address already in use.
   */
  function suggestIfaceIp(ifaceId: string) {
    const st = useProjectStore.getState();
    const used = usedAddresses(st.devicesAll());
    const mgmt = device.managementIp ? stripPrefix(device.managementIp) : null;
    const subnets = mgmt
      ? [...st.subnetsAll()].sort(
          (a, b) => (ipInCidr(mgmt, a.cidr) ? 0 : 1) - (ipInCidr(mgmt, b.cidr) ? 0 : 1),
        )
      : st.subnetsAll();
    for (const subnet of subnets) {
      const host = nextFreeHost(subnet.cidr, used, { gateway: subnet.gateway });
      if (host) {
        updateInterface(device.id, ifaceId, { ip: host });
        endEdit();
        return;
      }
    }
  }

  return (
    <div className={styles.group}>
      <div className={styles.groupTitle}>Interfaces</div>
      {interfaces.length === 0 && (
        <div className={styles.ifaceEmpty}>
          No interfaces yet. Add ports to attach links to specific endpoints.
        </div>
      )}
      {interfaces.map((iface) => (
        <div key={iface.id} className={styles.ifaceRow}>
          <button
            type="button"
            className={styles.ifaceTrace}
            onClick={() => selectPort(device.id, iface.id)}
            aria-label={`Trace port ${iface.name}`}
            title="Show this port's physical path"
          >
            ▸
          </button>
          <input
            value={iface.name}
            placeholder="Gi0/1"
            aria-label="Interface name"
            onChange={(e) => updateInterface(device.id, iface.id, { name: e.target.value })}
            onBlur={endEdit}
          />
          <input
            className={styles.ifaceSpeed}
            value={iface.speed ?? ''}
            placeholder="speed"
            aria-label="Interface speed"
            onChange={(e) => updateInterface(device.id, iface.id, { speed: e.target.value })}
            onBlur={endEdit}
          />
          <input
            className={styles.ifaceVlan}
            value={iface.vlan ?? ''}
            type="number"
            min={VLAN_MIN}
            max={VLAN_MAX}
            placeholder="VLAN"
            aria-label="Port VLAN id"
            title="Access VLAN (1–4094)"
            onChange={(e) => updateInterface(device.id, iface.id, { vlan: parseVlanId(e.target.value) })}
            onBlur={endEdit}
          />
          <input
            className={`${styles.ifaceIp}${ipError(iface.ip) ? ` ${styles.invalid}` : ''}`}
            data-address-field={`${device.id}:${iface.id}`}
            value={iface.ip ?? ''}
            placeholder="port IP"
            aria-label="Interface IP"
            title={ipError(iface.ip) ?? 'Per-port IP address'}
            onChange={(e) =>
              updateInterface(device.id, iface.id, { ip: e.target.value || undefined })
            }
            onBlur={endEdit}
          />
          <button
            type="button"
            className={styles.ifaceSuggest}
            onClick={() => suggestIfaceIp(iface.id)}
            disabled={subnetCount === 0}
            aria-label={`Suggest IP for ${iface.name}`}
            title={
              subnetCount === 0
                ? 'Add a subnet (IP Plan) to suggest an address'
                : 'Suggest the next free host (prefers this device’s management subnet)'
            }
          >
            +IP
          </button>
          <button
            type="button"
            className={styles.ifaceDel}
            onClick={() => deleteInterface(device.id, iface.id)}
            aria-label={`Delete interface ${iface.name}`}
            title="Delete interface"
          >
            <NexIcon name="close" />
          </button>
        </div>
      ))}
      <button type="button" className={styles.ifaceAdd} onClick={() => addInterface(device.id)}>
        <NexIcon name="plus" />
        <span>Add interface</span>
      </button>
      <button type="button" className={styles.ifaceAdd} onClick={() => requestDialog({ dialog: 'ports', deviceId: device.id })}>
        <NexIcon name="plug" />
        <span>Ports and parts…</span>
      </button>
      <PairPorts device={device} className={styles.ifaceAdd} />
    </div>
  );
}

function IfacePicker({
  device,
  value,
  fallbackLabel,
  misfit,
  onChange,
}: {
  device: Device | undefined;
  value: string | undefined;
  fallbackLabel: string | undefined;
  /** Why this port can't meet the one at the other end; the text is for a port still to be added. */
  misfit: (port: { id?: string; name: string }) => string | null;
  onChange: (value: string) => void;
}) {
  const interfaces = device?.interfaces ?? [];
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={!device}>
      <option value="">{fallbackLabel ? `(none — was "${fallbackLabel}")` : '(none)'}</option>
      {interfaces.map((i) => (
        <option key={i.id} value={i.id} disabled={i.id !== value && misfit(i) !== null}>
          {i.name}
          {misfit(i) ? ' (does not fit)' : ''}
        </option>
      ))}
      <option value="__add" disabled={misfit({ name: `eth${interfaces.length}` }) !== null}>+ Add interface…</option>
    </select>
  );
}

export function RackFields({
  device,
  set,
  endEdit,
}: {
  device: Device;
  set: <K extends keyof Device>(key: K, value: Device[K]) => void;
  endEdit: () => void;
}) {
  // racksAll() allocates a fresh array per call; compare element-wise or this
  // re-renders on every store mutation.
  const racks = useProjectStore(useShallow((s) => s.racksAll()));
  if (racks.length === 0) return null;
  return (
    <div className={styles.group}>
      <div className={styles.groupTitle}>Rack placement</div>
      <Field label="Rack">
        <select
          value={device.rackId ?? ''}
          onChange={(e) => {
            set('rackId', e.target.value || undefined);
            endEdit();
          }}
        >
          <option value="">— none —</option>
          {racks.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      {device.rackId && (
        <>
          <Field label="Position (U)">
            <input
              type="number"
              value={device.ru ?? 1}
              onChange={(e) => set('ru', Number(e.target.value))}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Height (U)">
            <input
              type="number"
              value={device.ruSpan ?? 1}
              onChange={(e) => set('ruSpan', Number(e.target.value))}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Power feed">
            <select
              value={device.powerFeed ?? 'A'}
              aria-label="Power feed"
              title="Which power feed this device cords into (A+B = redundant PSUs)"
              onChange={(e) => { useProjectStore.getState().bulkUpdateDevices([device.id], { powerFeed: e.target.value as Device['powerFeed'] }); endEdit(); }}
            >
              <option value="A">Feed A (single)</option>
              <option value="B">Feed B (single)</option>
              <option value="AB">A + B (redundant)</option>
            </select>
          </Field>
        </>
      )}
    </div>
  );
}

function LinkInspector({ link }: { link: Link }) {
  const updateLink = useProjectStore((s) => s.updateLink);
  const endEdit = useProjectStore((s) => s.endEdit);
  const source = useProjectStore((s) => s.getDevice(link.sourceId));
  const target = useProjectStore((s) => s.getDevice(link.targetId));

  const addInterface = useProjectStore((s) => s.addInterface);

  function set<K extends keyof Link>(key: K, value: Link[K]) {
    updateLink(
      link.id,
      { [key]: link[key] } as Partial<Link>,
      { [key]: value } as Partial<Link>,
    );
  }

  /**
   * Assign (or clear) an endpoint's interface. Sets the id reference AND mirrors the
   * interface name into the free-text label so connector labels and CSV export stay in
   * sync. "__add" mints a new interface on the device and assigns it. One undoable edit.
   */
  function setEndpointIface(end: 'source' | 'target', value: string) {
    const device = end === 'source' ? source : target;
    if (!device) return;
    const idKey = end === 'source' ? 'sourceIfaceId' : 'targetIfaceId';
    const labelKey = end === 'source' ? 'sourceInterface' : 'targetInterface';
    let ifaceId: string | undefined = value || undefined;
    if (value === '__add') {
      ifaceId = addInterface(device.id) ?? undefined;
    }
    // Read fresh state so a just-added interface's name is found.
    const fresh = useProjectStore.getState().getDevice(device.id);
    const name = ifaceId ? fresh?.interfaces?.find((i) => i.id === ifaceId)?.name : undefined;
    updateLink(
      link.id,
      { [idKey]: link[idKey], [labelKey]: link[labelKey] } as Partial<Link>,
      { [idKey]: ifaceId, [labelKey]: name } as Partial<Link>,
    );
    endEdit();
  }

  const misfitAt = (end: 'source' | 'target') => (p: { id?: string; name: string }) =>
    linkMisfit((id) => (id === link.sourceId ? source : target), {
      ...link,
      ...(end === 'source'
        ? { sourceIfaceId: p.id, sourceInterface: p.name }
        : { targetIfaceId: p.id, targetInterface: p.name }),
    });

  const deviceOf = (id: string) => (id === link.sourceId ? source : id === link.targetId ? target : undefined);
  const ends = linkPorts(deviceOf, link);
  const worked = ends ? kindBetween(...ends) : undefined;
  const note = linkNote(link, deviceOf);

  return (
    <>
      <div className={styles.group}>
        <div className={styles.groupTitle}>Link</div>
        {note && (
          <div className={styles.joinNote} role="note">
            <span>{note.text}</span>
            {note.fixable && <button type="button" className={styles.ifaceAdd} onClick={() => requestDialog({ dialog: 'join', linkId: link.id })}>Put right…</button>}
          </div>
        )}
        <Field label="Name">
          <input
            value={link.name ?? ''}
            onChange={(e) => set('name', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Type">
          <input
            value={link.linkType ?? ''}
            placeholder={worked ? kindName(worked) : 'ethernet, fiber…'}
            onChange={(e) => set('linkType', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Bandwidth">
          <input
            value={link.bandwidth ?? ''}
            placeholder="1G, 10G…"
            onChange={(e) => set('bandwidth', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
      </div>

      <DeleteStakes ids={[link.id]} noun="this link" />
      <div className={styles.group}>
        <div className={styles.groupTitle}>Connector</div>
        <Field label="Line">
          <select
            value={link.style ?? 'solid'}
            onChange={(e) => {
              set('style', e.target.value as 'solid' | 'dashed');
              endEdit();
            }}
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
          </select>
        </Field>
        <Field label="Arrows">
          <select
            value={link.arrow ?? 'end'}
            onChange={(e) => {
              set('arrow', e.target.value as 'none' | 'end' | 'both');
              endEdit();
            }}
          >
            <option value="none">None</option>
            <option value="end">End</option>
            <option value="both">Both ends</option>
          </select>
        </Field>
        <Field label="Routing">
          <select
            value={link.routing ?? 'straight'}
            onChange={(e) => {
              set('routing', e.target.value as Link['routing']);
              endEdit();
            }}
          >
            <option value="straight">Straight</option>
            <option value="orthogonal">Orthogonal (elbow)</option>
            <option value="curved">Curved</option>
          </select>
        </Field>
        <Field label="Auto-route">
          <button
            type="button"
            className={styles.suggestBtn}
            onClick={() => useProjectStore.getState().rerouteSelectedLinks()}
            title="Route this connector around other devices"
          >
            Route around obstacles
          </button>
        </Field>
        <Field label="Color">
          <div className={styles.ipRow}>
            <input
              type="color"
              value={link.color ?? '#4a5a72'}
              onChange={(e) => set('color', e.target.value)}
              onBlur={endEdit}
              aria-label="Link color"
            />
            <button
              type="button"
              className={styles.suggestBtn}
              disabled={!link.color}
              onClick={() => {
                set('color', undefined);
                endEdit();
              }}
              title="Clear the color: it follows the VLAN it carries, or a health warning"
            >
              Auto
            </button>
          </div>
        </Field>
        <Field label="Width">
          <div className={styles.ipRow}>
            <input
              type="range"
              min={MIN_LINK_WIDTH}
              max={MAX_LINK_WIDTH}
              step={0.5}
              value={link.width ?? DEFAULT_LINK_WIDTH}
              onChange={(e) => set('width', Number(e.target.value))}
              onPointerUp={endEdit}
              aria-label="Link thickness"
              style={{ flex: '1 1 auto' }}
            />
            <span style={{ minWidth: 34, textAlign: 'right', fontSize: 11, color: 'var(--chrome-fg-muted)' }}>
              {(link.width ?? DEFAULT_LINK_WIDTH).toFixed(1)}px
            </span>
          </div>
        </Field>
        <Field label="Label position">
          <div className={styles.ipRow}>
            <input
              type="range"
              min={5}
              max={95}
              step={1}
              value={Math.round((link.labelAt ?? 0.5) * 100)}
              onChange={(e) => set('labelAt', Number(e.target.value) / 100)}
              onPointerUp={endEdit}
              onBlur={endEdit}
              aria-label="Label position along the link"
              style={{ flex: '1 1 auto' }}
            />
            <button
              type="button"
              className={styles.suggestBtn}
              disabled={link.labelAt === undefined}
              onClick={() => {
                set('labelAt', undefined);
                endEdit();
              }}
              title="Put the label wherever it covers nothing"
            >
              Auto
            </button>
          </div>
        </Field>
        <button
          type="button"
          className={styles.suggestBtn}
          style={{ padding: '5px 10px' }}
          onClick={() => useProjectStore.getState().applyLinkLook(link.id)}
          title="Give every connection this line, arrow, routing and width"
        >
          Use this look for all connections
        </button>
        {(link.waypoints?.length ?? 0) > 0 && (
          <Field label="Waypoints">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className={styles.readonly}>{link.waypoints!.length}</span>
              <button
                className={styles.openBtn ?? ''}
                style={{
                  border: '1px solid var(--chrome-border)',
                  background: 'transparent',
                  color: 'var(--chrome-fg)',
                  borderRadius: 5,
                  padding: '3px 8px',
                  fontSize: 11,
                }}
                onClick={() => {
                  set('waypoints', []);
                  endEdit();
                }}
              >
                Clear
              </button>
            </div>
          </Field>
        )}
      </div>
      <div className={styles.group}>
        <div className={styles.groupTitle}>Endpoints</div>
        <Field label="Source">
          <div className={styles.readonly}>{source?.name ?? '(missing)'}</div>
        </Field>
        <Field label="Source interface">
          <IfacePicker
            device={source}
            value={link.sourceIfaceId}
            fallbackLabel={link.sourceInterface}
            misfit={misfitAt('source')}
            onChange={(v) => setEndpointIface('source', v)}
          />
        </Field>
        <Field label="Target">
          <div className={styles.readonly}>{target?.name ?? '(missing)'}</div>
        </Field>
        <Field label="Target interface">
          <IfacePicker
            device={target}
            value={link.targetIfaceId}
            fallbackLabel={link.targetInterface}
            misfit={misfitAt('target')}
            onChange={(v) => setEndpointIface('target', v)}
          />
        </Field>
      </div>
      <div className={styles.group}>
        <div className={styles.groupTitle}>VLAN / Trunk</div>
        <LinkVlans link={link} />
        <Field label="Mode">
          <select
            value={link.mode ?? ''}
            onChange={(e) => {
              set('mode', (e.target.value || undefined) as Link['mode']);
              endEdit();
            }}
          >
            <option value="">—</option>
            <option value="access">Access</option>
            <option value="trunk">Trunk</option>
          </select>
        </Field>
        <Field label="VLANs as text">
          <input
            value={link.vlan ?? ''}
            placeholder="10,20,30"
            onChange={(e) => set('vlan', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Native VLAN">
          <input
            value={link.nativeVlan ?? ''}
            placeholder="1"
            onChange={(e) => set('nativeVlan', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="LACP / port-channel">
          <input
            value={link.lacp ?? ''}
            placeholder="Po1"
            onChange={(e) => set('lacp', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Circuit ID">
          <input
            value={link.circuitId ?? ''}
            onChange={(e) => set('circuitId', e.target.value)}
            onBlur={endEdit}
          />
        </Field>
      </div>
    </>
  );
}

function ObjectInspector({ object }: { object: CanvasObject }) {
  const updateObject = useProjectStore((s) => s.updateObject);
  const endEdit = useProjectStore((s) => s.endEdit);
  // Patch form: keyof CanvasObject is only the common keys, so take a partial.
  function set(after: Record<string, unknown>) {
    const before: Record<string, unknown> = {};
    const o = object as unknown as Record<string, unknown>;
    for (const k of Object.keys(after)) before[k] = o[k];
    updateObject(
      object.id,
      before as Partial<CanvasObject>,
      after as Partial<CanvasObject>,
    );
  }
  return (
    <div className={styles.group}>
      <div className={styles.groupTitle}>
        {object.kind === 'text'
          ? 'Text'
          : object.kind === 'image'
            ? 'Image / underlay'
            : 'Shape / Zone'}
      </div>
      {object.kind === 'text' && (
        <>
          <Field label="Heading">
            <input
              value={headingText(object.blocks)}
              placeholder="(optional title)"
              onChange={(e) => set({ blocks: setHeading(object.blocks, e.target.value) })}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Subheading">
            <input
              value={subheadingText(object.blocks)}
              placeholder="(optional subtitle)"
              onChange={(e) => set({ blocks: setSubheading(object.blocks, e.target.value) })}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Body">
            <textarea
              value={bodyText(object.blocks)}
              onChange={(e) => set({ blocks: setBody(object.blocks, e.target.value) })}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Font size">
            <input
              type="number"
              value={object.fontSize ?? 14}
              onChange={(e) => set({ fontSize: Number(e.target.value) })}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Color">
            <input
              type="color"
              value={object.color ?? '#1c2733'}
              onChange={(e) => {
                set({ color: e.target.value });
                endEdit();
              }}
            />
          </Field>
        </>
      )}
      {object.kind === 'shape' && (
        <>
          <Field label="Label">
            <input
              value={object.label ?? ''}
              onChange={(e) => set({ label: e.target.value })}
              onBlur={endEdit}
            />
          </Field>
          <Field label="Shape">
            <select
              value={object.shape}
              onChange={(e) => {
                set({ shape: e.target.value });
                endEdit();
              }}
            >
              <option value="rect">Rectangle</option>
              <option value="ellipse">Ellipse</option>
            </select>
          </Field>
          <Field label="Fill">
            <input
              type="color"
              value={object.fill ?? '#2563eb'}
              onChange={(e) => {
                set({ fill: e.target.value });
                endEdit();
              }}
            />
          </Field>
          <Field label="Border">
            <input
              type="color"
              value={object.stroke ?? '#2563eb'}
              onChange={(e) => {
                set({ stroke: e.target.value });
                endEdit();
              }}
            />
          </Field>
        </>
      )}
      {object.kind === 'image' && (
        <Field label="Opacity">
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={object.opacity ?? 1}
            onChange={(e) => {
              set({ opacity: Number(e.target.value) });
              endEdit();
            }}
          />
        </Field>
      )}
    </div>
  );
}

function ProjectInspector() {
  const projectName = useProjectStore((s) => s.projectName);
  const rename = useProjectStore((s) => s.renameProject);
  const endEdit = useProjectStore((s) => s.endEdit);
  return (
    <div className={styles.group}>
      <div className={styles.groupTitle}>Project</div>
      <Field label="Name">
        <input
          value={projectName}
          onChange={(e) => rename(projectName, e.target.value)}
          onBlur={endEdit}
        />
      </Field>
      <LogoField />
      <div className={styles.empty} style={{ padding: '4px 0' }}>
        Select a device or link to edit its properties.
      </div>
    </div>
  );
}

/**
 * The PORT scope (schema v5) — Patchbox's third inspector level, below Rack and
 * Device. Shows what the port IS (name, media, speed, VLAN, face) and, more
 * importantly, where it actually GOES.
 */
function PortInspector({ device, iface }: { device: Device; iface: Interface }) {
  useProjectStore((s) => s.rev);
  const s = useProjectStore.getState;
  const updateInterface = useProjectStore((s) => s.updateInterface);
  const endEdit = useProjectStore((s) => s.endEdit);

  const trace = s().tracePort(device.id, iface.id);
  const partner = coupledPartner(device, iface);
  // A `throughTo` that is set but does not resolve is a validation error; say so
  // here too rather than rendering a blank where a pass-through should be.
  const brokenCoupling = iface.throughTo != null && partner === undefined;

  return (
    <>
      <div className={styles.group}>
        <div className={styles.groupTitle}>Port</div>
        <Field label="Name">
          <input
            value={iface.name}
            placeholder="Gi0/1"
            aria-label="Port name"
            onChange={(e) => updateInterface(device.id, iface.id, { name: e.target.value })}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Media / kind">
          <input
            value={iface.kind ?? ''}
            placeholder="RJ45, LC/UPC, SFP+"
            aria-label="Media / kind"
            onChange={(e) => updateInterface(device.id, iface.id, { kind: e.target.value })}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Speed">
          <input
            value={iface.speed ?? ''}
            placeholder="1G, 10G"
            aria-label="Port speed"
            onChange={(e) => updateInterface(device.id, iface.id, { speed: e.target.value })}
            onBlur={endEdit}
          />
        </Field>
        <Field label="Access VLAN">
          <input
            type="number"
            min={VLAN_MIN}
            max={VLAN_MAX}
            value={iface.vlan ?? ''}
            placeholder="1–4094"
            aria-label="Port access VLAN"
            onChange={(e) =>
              updateInterface(device.id, iface.id, { vlan: parseVlanId(e.target.value) })
            }
            onBlur={endEdit}
          />
        </Field>
        <Field label="Notes">
          <input
            value={iface.notes ?? ''}
            placeholder="What it connects"
            aria-label="Port notes"
            onChange={(e) =>
              updateInterface(device.id, iface.id, { notes: e.target.value || undefined })
            }
            onBlur={endEdit}
          />
        </Field>
        <Field label="Face">
          <select
            value={iface.side ?? 'front'}
            aria-label="Port face"
            onChange={(e) =>
              updateInterface(device.id, iface.id, {
                side: e.target.value as Interface['side'],
              })
            }
          >
            <option value="front">Front</option>
            <option value="rear">Rear</option>
          </select>
        </Field>
        {(partner || brokenCoupling) && (
          <Field label="Pass-through">
            {partner ? (
              <button
                type="button"
                className={styles.ifaceAdd}
                onClick={() => s().selectPort(device.id, partner.id)}
                title="Jump to the coupled port on the other face"
              >
                <span>↔ {partner.name}</span>
              </button>
            ) : (
              <div className={styles.fieldError}>
                Wired through to a port that does not resolve — see Validation.
              </div>
            )}
          </Field>
        )}
      </div>

      <div className={styles.group}>
        <div className={styles.groupTitle}>Physical path</div>
        <PortTrace result={trace} currentIfaceId={iface.id} />
      </div>
    </>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label>{label}</label>
      {children}
      {error && <div className={styles.fieldError}>{error}</div>}
    </div>
  );
}

export function Inspector() {
  // rev drives refresh when the selected object's fields change.
  useProjectStore((s) => s.rev);
  const selection = useProjectStore((s) => s.selection);
  const selectedPort = useProjectStore((s) => s.selectedPort);
  const store = useProjectStore.getState;
  const ids = [...selection];

  let body: React.ReactNode;
  let head = 'Project';
  let sub = '';

  // PORT scope first. Resolved defensively: the referenced device or interface can
  // vanish (delete, undo, a reloaded file), and a stale ref must fall through to the
  // next scope rather than render an empty panel.
  const portDevice = selectedPort ? store().getDevice(selectedPort.deviceId) : undefined;
  const portIface = selectedPort
    ? portDevice?.interfaces?.find((i) => i.id === selectedPort.ifaceId)
    : undefined;

  if (portDevice && portIface) {
    head = portIface.name || 'Port';
    sub = store().portLabel(portDevice.id, portIface.id) || portDevice.name;
    body = <PortInspector device={portDevice} iface={portIface} />;
  } else if (ids.length === 0) {
    body = <ProjectInspector />;
  } else if (ids.length === 1) {
    const id = ids[0]!;
    const device = store().getDevice(id);
    if (device) {
      head = device.name || defaultDeviceName(device.type);
      sub = defaultDeviceName(device.type);
      body = <DeviceInspector device={device} />;
    } else {
      const link = store().getLink(id);
      const object = store().getObject(id);
      if (link) {
        head = link.name || 'Link';
        sub = 'Connection';
        body = <LinkInspector link={link} />;
      } else if (object) {
        head =
          object.kind === 'text'
            ? 'Text note'
            : object.kind === 'image'
              ? 'Image underlay'
              : object.label || 'Shape';
        sub =
          object.kind === 'text'
            ? 'Note'
            : object.kind === 'image'
              ? 'Underlay'
              : 'Zone / shape';
        body = <ObjectInspector object={object} />;
      } else {
        body = <ProjectInspector />;
      }
    }
  } else {
    const devices = ids.flatMap((id) => store().getDevice(id) ?? []);
    const links = ids.flatMap((id) => store().getLink(id) ?? []);
    const between = store()
      .linksAll()
      .filter((l) => selection.has(l.sourceId) && selection.has(l.targetId));
    head = `${ids.length} selected`;
    body = (
      <>
        <MultiInspector key={ids.join()} devices={devices} links={links.length ? links : between} between={links.length === 0} />
        <DeleteStakes ids={ids} noun="these" />
      </>
    );
  }

  return (
    <div className={styles.inspector}>
      <div className={styles.header}>
        {head}
        {sub && <span className={styles.subhead}> · {sub}</span>}
      </div>
      <div className={styles.scroll}>{body}</div>
    </div>
  );
}
