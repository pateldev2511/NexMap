import { useMemo, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import type { Device } from '@/model/types';
import { cableMisfit } from '@/model/portFit';
import { answerFor, otherPorts, type How } from './joining';
import { CABLE_KINDS, cableFacts, cableWords, kindName } from '@/model/cableKind';
import { CABLE_COLORS, colourOfKind } from './cableColors';
import { isPortCabled } from './rackCables';
import { rackAreas } from './areas';
import { estimateCableLengthFt } from './cableLength';
import styles from './RackDesigner.module.css';

export type CableSeedEnd = { deviceId: string; ifaceId?: string };

/**
 * List-first port cabling (eng + design decision). Pick source device+port, dest
 * device+port, color, optional label/length. Fully keyboard-operable; no pixel-hunting.
 */
export function ConnectPortsDialog({
  rackId,
  initialA,
  onClose,
}: {
  rackId: string;
  initialA?: CableSeedEnd;
  onClose: () => void;
}) {
  const s = useProjectStore.getState;
  // Cross-rack capable: every mounted device with ports, from ANY rack. The dialog groups
  // them by rack so a cable can span cabinets.
  const racks = s().racksAll();
  const rackName = useMemo(() => new Map(racks.map((r) => [r.id, r.name])), [racks]);
  const devices = useMemo(
    () => s().devicesAll().filter((d) => d.rackId != null && (d.interfaces?.length ?? 0) > 0),
    [s],
  );
  // devices grouped by rack, current rack first, for the <optgroup> layout.
  const byRack = useMemo(() => {
    const groups = new Map<string, Device[]>();
    for (const d of devices) {
      const k = d.rackId!;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(d);
    }
    return [...groups.entries()].sort(([a], [b]) => (a === rackId ? -1 : b === rackId ? 1 : 0));
  }, [devices, rackId]);
  const cables = s().rackCablesAll();

  const inCurrent = devices.filter((d) => d.rackId === rackId);
  const initialDevice = initialA && devices.some((d) => d.id === initialA.deviceId) ? initialA.deviceId : '';
  const [aDev, setADev] = useState(initialDevice || inCurrent[0]?.id || devices[0]?.id || '');
  const [aPort, setAPort] = useState(initialA?.ifaceId ?? '');
  const [bDev, setBDev] = useState(
    inCurrent.find((d) => d.id !== (initialDevice || inCurrent[0]?.id))?.id
      ?? devices.find((d) => d.id !== (initialDevice || devices[0]?.id))?.id
      ?? devices[0]?.id
      ?? '',
  );
  const [bPort, setBPort] = useState('');
  /** Null: by the kind of cable. */
  const [color, setColor] = useState<string | null>(null);
  const [kind, setKind] = useState('');
  const [wayKey, setWayKey] = useState('');
  const [label, setLabel] = useState('');
  const [lengthFt, setLengthFt] = useState('');
  const [err, setErr] = useState('');

  const misfit = (from: string, devId: string, ifaceId: string) =>
    aDev && from ? cableMisfit((id) => devices.find((d) => d.id === id), { deviceId: aDev, ifaceId: from }, { deviceId: devId, ifaceId }) : null;
  /** The first port decides: a second one it doesn't fit is let go of. */
  const pickA = (v: string) => {
    setWayKey('');
    setAPort(v);
    if (bPort && misfit(v, bDev, bPort)) setBPort('');
  };

  const portsOf = (devId: string): { id: string; name: string; used: boolean }[] => {
    const dev: Device | undefined = devices.find((d) => d.id === devId);
    return (dev?.interfaces ?? []).map((i) => ({
      id: i.id,
      name: i.name,
      used: isPortCabled(cables, devId, i.id),
    })).sort((a, b) => Number(a.used) - Number(b.used) || a.name.localeCompare(b.name));
  };

  const aDevice = devices.find((d) => d.id === aDev);
  const bDevice = devices.find((d) => d.id === bDev);
  const suggestedLabel = aDevice && bDevice ? `${aDevice.name} to ${bDevice.name}` : '';
  const areas = useMemo(() => rackAreas(racks, s().locationsAll()), [racks, s]);
  const apart = !!aDevice && !!bDevice && areas.apart(aDevice.rackId, bDevice.rackId);
  const suggestedLength = aDevice && bDevice ? estimateCableLengthFt(aDevice, bDevice, areas) : null;
  const canUseSuggestions = Boolean(suggestedLabel || suggestedLength != null);

  const useSuggestions = () => {
    if (suggestedLabel && !label.trim()) setLabel(suggestedLabel);
    if (suggestedLength != null && !lengthFt.trim()) setLengthFt(String(suggestedLength));
  };

  // What the two picked ports need, and the cable that belongs there.
  const ends = aPort && bPort ? ({ aEnd: { deviceId: aDev, ifaceId: aPort }, bEnd: { deviceId: bDev, ifaceId: bPort } }) : null;
  const deviceOf = (id: string) => devices.find((d) => d.id === id);
  const typedLength = Number(lengthFt) > 0 ? Number(lengthFt) : undefined;
  const found = ends ? answerFor(deviceOf, ends.aEnd, ends.bEnd, typedLength ?? suggestedLength ?? undefined) : null;
  const ways = found?.is === 'between' ? [...found.ways, ...(found.needed && ends ? otherPorts({ deviceOf, devices: s().devicesAll, racks: () => racks, cables }, ends.aEnd, ends.bEnd) : [])] : [];
  const kept = found?.is === 'between' ? s().joinChoices()[found.case] : undefined;
  const chosen = wayKey || kept || (found?.is === 'between' && found.needed ? ways[0]?.key ?? '' : '');
  const way = ways.find((w) => w.key === chosen);
  const how: How | undefined = chosen === 'as-is' ? { asIs: true } : way && { way };
  const facts = ends ? cableFacts({ ...ends, lengthFt: typedLength, ...(kind || way?.kind ? { kind: kind || way?.kind } : {}) }, deviceOf) : null;
  const shownColor = color ?? (colourOfKind(facts?.kind) || CABLE_COLORS[0]);

  const submit = () => {
    setErr('');
    if (!aDev || !aPort || !bDev || !bPort) {
      setErr('Pick a source and destination port.');
      return;
    }
    const id = s().connectRackCable(
      { deviceId: aDev, ifaceId: aPort },
      { deviceId: bDev, ifaceId: bPort },
      color ?? (colourOfKind(facts?.kind) ? null : CABLE_COLORS[0]),
      label.trim() || undefined,
      lengthFt.trim() && Number.isFinite(Number(lengthFt)) && Number(lengthFt) > 0 ? Number(lengthFt) : undefined,
      how,
      kind || undefined,
    );
    if (id == null) {
      setErr(misfit(aPort, bDev, bPort) ?? (s().joinRefusal() || 'That connection is invalid (same port, or a port is already cabled).'));
      return;
    }
    onClose();
  };

  const PortSelect = ({
    dev,
    setDev,
    port,
    setPort,
    title,
    fits = () => true,
  }: {
    dev: string;
    setDev: (v: string) => void;
    port: string;
    setPort: (v: string) => void;
    title: string;
    fits?: (ifaceId: string) => boolean;
  }) => (
    <div className={styles.field}>
      <label>{title}</label>
      <select value={dev} onChange={(e) => { setDev(e.target.value); setPort(''); }}>
        {byRack.map(([rid, ds]) => (
          <optgroup key={rid} label={rackName.get(rid) ?? 'Rack'}>
            {ds.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </optgroup>
        ))}
      </select>
      <select value={port} onChange={(e) => setPort(e.target.value)}>
        <option value="">Select port…</option>
        {portsOf(dev).map((p) => (
          <option key={p.id} value={p.id} disabled={p.used || !fits(p.id)}>
            {p.name}{p.used ? ' (cabled)' : fits(p.id) ? ' (available)' : ' (does not fit)'}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Connect ports">
        <div className={styles.dhead}>Connect ports</div>
        <div className={styles.dbody}>
          {devices.length < 2 ? (
            <div className={styles.err}>Add at least two devices with ports to the rack first.</div>
          ) : (
            <>
              <PortSelect dev={aDev} setDev={setADev} port={aPort} setPort={pickA} title="From" />
              <PortSelect dev={bDev} setDev={setBDev} port={bPort} setPort={(v) => { setBPort(v); setWayKey(''); }} title="To" fits={(id) => !misfit(aPort, bDev, id)} />
              {found?.is === 'between' && (
                <fieldset className={styles.joinWays}>
                  <legend>{found.needed ? 'Something has to go in between' : 'Cable'}</legend>
                  <p className={styles.fieldHint}>{found.why}</p>
                  {ways.map((w, i) => (
                    <label key={`${w.key}${i}`}>
                      <input type="radio" name="join-way" checked={chosen === w.key} onChange={() => setWayKey(w.key)} />
                      <span><b>{w.title}</b> {w.says}</span>
                    </label>
                  ))}
                  {found.needed ? (
                    <label><input type="radio" name="join-way" checked={chosen === 'as-is'} onChange={() => setWayKey('as-is')} /><span><b>Connect as it is</b> It is marked and listed as a finding.</span></label>
                  ) : (
                    <label><input type="radio" name="join-way" checked={!chosen} onChange={() => setWayKey('')} /><span><b>Not decided</b> NexMap draws a {facts ? cableWords(facts) : 'cable'}.</span></label>
                  )}
                </fieldset>
              )}
              {found?.is === 'fits' && found.caution && <p className={styles.fieldHint} role="note">{found.caution}</p>}
              <div className={styles.field}>
                <label htmlFor="connect-kind">Kind of cable</label>
                <select id="connect-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">{facts?.kind ? `By its ends: ${cableWords(facts)}` : 'By its ends'}</option>
                  {CABLE_KINDS.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
                </select>
              </div>
              <div className={styles.field}>
                <label>Cable color</label>
                <div className={styles.swatches}>
                  {CABLE_COLORS.map((c) => (
                    <button
                      key={c}
                      className={`${styles.swatch} ${shownColor === c ? styles.on : ''}`}
                      style={{ background: c }}
                      aria-label={`color ${c}`}
                      aria-pressed={shownColor === c}
                      onClick={() => setColor(c)}
                    />
                  ))}
                </div>
              </div>
              <div className={styles.field}>
                <label>Label (optional)</label>
                <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={suggestedLabel || 'e.g. uplink'} />
              </div>
              <div className={styles.field}>
                <label>Length in ft (optional — recommended for cross-rack runs)</label>
                <input
                  aria-label="Length in feet"
                  value={lengthFt}
                  onChange={(e) => setLengthFt(e.target.value)}
                  inputMode="numeric"
                  placeholder={suggestedLength != null ? String(suggestedLength) : apart ? 'Not known' : 'e.g. 10'}
                />
                {apart && (
                  <span className={styles.fieldHint}>
                    {areas.areaOf(aDevice.rackId)!.name} and {areas.areaOf(bDevice.rackId)!.name} are different areas, so
                    NexMap can’t estimate this. Measure the way the cable takes, or leave it empty until you know.
                  </span>
                )}
              </div>
              {canUseSuggestions && (
                <div className={styles.fieldHint}>
                  Suggested run: {suggestedLabel || 'selected endpoints'}
                  {suggestedLength != null ? `, ${suggestedLength} ft` : ''}
                  <button className={styles.btn} onClick={useSuggestions}>Use suggestions</button>
                </div>
              )}
              {err && <div className={styles.err}>{err}</div>}
            </>
          )}
        </div>
        <div className={styles.dfoot}>
          <button className={styles.btn} onClick={onClose}>Cancel</button>
          <button
            className={`${styles.btn} ${styles.primary}`}
            onClick={submit}
            disabled={devices.length < 2}
          >
            Connect
          </button>
        </div>
      </div>
    </div>
  );
}
