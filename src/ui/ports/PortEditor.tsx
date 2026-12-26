import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  addGroup, addPart, CONNECTOR_KINDS, duplicatePart, editPart, hasParts, isSupplyBay, lostPorts, MAX_GROUP, MAX_SUPPLIES, movePort, PART_LABEL, PART_PRESETS,
  partPreset, portsOf, REDUNDANCY_LABEL, removePart, renumber, reshape, shiftPart, suppliesOf, supplyFeeds, withParts, type Build,
} from '@/model/parts';
import { modulesForPort, moduleName } from '@/model/modules';
import type { Device, DevicePart, Redundancy } from '@/model/types';
import { DEVICE_LAYOUTS, freshLayout, layoutsFor } from '@/rack/deviceLayouts';
import { catalogForDevice } from '@/rack/rackCatalog';
import { partRects, toMm } from '@/rack/partLayout';
import { deviceFaceParts, RACK_ART_DEFS } from '@/rack/rackDeviceArt';
import { applyLayout } from '@/model/parts';
import type { Rect } from '@/rack/rackLayout';
import { useProjectStore } from '@/store/projectStore';
import { announce } from '@/ui/announce';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import shared from '@/ui/dialogs/ImportDialog.module.css';
import styles from './PortEditor.module.css';

type Side = 'front' | 'rear';
const FACE_W = 580;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const EMPTY: ReadonlySet<string> = new Set();

/** The face of a device at its natural size: 30 px for a U. */
const faceRect = (d: Pick<Device, 'ruSpan' | 'bay'>): Rect => ({ x: 0, y: 0, w: d.bay === 'left' || d.bay === 'right' ? FACE_W / 2 : FACE_W, h: Math.max(1, d.ruSpan ?? 1) * 30 });

/**
 * Ports and parts of a device: its front and its back as they are, with everything on them to
 * move, change, add and take out. Every edit goes straight into the design as one undo step, and
 * nothing that is cabled goes without being asked about first.
 */
export function PortEditor({ deviceId, others = [], onClose }: { deviceId: string; /** More devices that a layout chosen here is for. */ others?: readonly string[]; onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const rev = useProjectStore((s) => s.rev);
  const [canUndo, canRedo, readOnly] = [useProjectStore((s) => s.canUndo), useProjectStore((s) => s.canRedo), useProjectStore((s) => s.readOnly)];
  const store = useProjectStore.getState;
  const stored = useMemo(() => {
    void rev;
    return store().getDevice(deviceId);
  }, [rev, deviceId, store]);
  // What is drawn and edited: a device without parts is shown as the parts it would become.
  const device = useMemo<Device | undefined>(() => stored && (hasParts(stored) ? stored : { ...stored, ...withParts(stored) }), [stored]);
  const [side, setSide] = useState<Side>(() => (stored?.interfaces?.some((i) => i.side !== 'rear') || !stored?.interfaces?.length ? 'front' : 'rear'));
  const [picked, setPicked] = useState<string | null>(null);
  const [tab, setTab] = useState<'parts' | 'layouts'>(() => (stored?.interfaces?.length || hasParts(stored ?? {}) ? 'parts' : 'layouts'));
  /** An edit that would take cabled ports with it, waiting for a yes. */
  const [ask, setAsk] = useState<{ label: string; text: string; run: () => void } | null>(null);

  const cabled = useMemo(() => {
    void rev;
    const used = new Set<string>();
    for (const c of store().rackCablesAll()) for (const e of [c.aEnd, c.bEnd]) if (e.deviceId === deviceId) used.add(e.ifaceId);
    for (const l of store().linksAll()) {
      if (l.sourceId === deviceId && l.sourceIfaceId) used.add(l.sourceIfaceId);
      if (l.targetId === deviceId && l.targetIfaceId) used.add(l.targetIfaceId);
    }
    return used;
  }, [rev, deviceId, store]);

  if (!device || !stored) {
    return (
      <div className={shared.overlay} onClick={onClose}>
        <div {...dialogProps} className={shared.dialog} onClick={(e) => e.stopPropagation()}>
          <div className={shared.head}><h2 id={titleId}>Ports and parts</h2></div>
          <div className={shared.body}><p>That device is no longer in the design.</p><button className={styles.btn} onClick={onClose}>Close</button></div>
        </div>
      </div>
    );
  }
  const locked = readOnly || !!stored.locked;
  const parts = device.parts ?? [];
  const here = parts.filter((p) => (p.side ?? 'front') === side);
  const part = parts.find((p) => p.id === picked) ?? null;

  function apply(next: Build, label: string, more?: Partial<Device>) {
    if (locked) return;
    const gone = lostPorts(stored!, next).filter((i) => cabled.has(i.id));
    const run = () => {
      store().buildDevice(deviceId, next, label, more);
      announce(`${label}.`);
      setAsk(null);
    };
    if (gone.length === 0) return run();
    setAsk({
      label,
      text: `${gone.slice(0, 4).map((i) => i.name).join(', ')}${gone.length > 4 ? ` and ${gone.length - 4} more` : ''} ${gone.length === 1 ? 'is' : 'are'} in use. ${gone.length === 1 ? 'Its cable and connection go' : 'Their cables and connections go'} with ${gone.length === 1 ? 'it' : 'them'}. Undo brings everything back.`,
      run,
    });
  }

  function add(key: string) {
    const preset = partPreset(key);
    if (!preset) return;
    const made = addPart(device!, preset, side);
    if (!made) return announce(preset.kind === 'supply' ? `A device has at most ${MAX_SUPPLIES} supplies.` : 'That is more ports than one device can have.');
    apply(made, `Add ${preset.label}`);
    setPicked(made.partId);
  }

  /** As many supplies as asked for: copies of the last one, or fewer from the end. */
  function setSupplies(n: number) {
    let d: Device = device!;
    for (let have = suppliesOf(d).length; have < n; have++) {
      const last = suppliesOf(d)[have - 1];
      const made = last ? duplicatePart(d, last.id) : addPart(d, partPreset('psu-800')!, 'rear');
      if (!made) break;
      d = { ...d, ...made };
    }
    for (let own = suppliesOf(d); own.length > n; own = suppliesOf(d)) d = { ...d, ...removePart(d, own[own.length - 1]!.id, false) };
    apply({ parts: d.parts, interfaces: d.interfaces }, count(n, 'power supply', 'power supplies'));
  }

  const face = faceRect(device);
  const supplies = suppliesOf(device);

  return (
    <div className={shared.overlay} onClick={onClose}>
      <div {...dialogProps} className={`${shared.dialog} ${styles.dialog}`} onClick={(e) => e.stopPropagation()} data-testid="port-editor">
        <div className={`${shared.head} ${styles.head}`}>
          <h2 id={titleId}>Ports and parts · {device.name}</h2>
          <div className={styles.tools}>
            <button className={styles.btn} disabled={!canUndo || locked} onClick={() => store().undo()}>Undo</button>
            <button className={styles.btn} disabled={!canRedo || locked} onClick={() => store().redo()}>Redo</button>
            <button className={shared.close} aria-label="Close" onClick={onClose}><NexIcon name="close" /></button>
          </div>
        </div>
        <div className={styles.faceWrap}>
          <div className={styles.actions} style={{ marginTop: 0 }}>
            {(['front', 'rear'] as const).map((s) => (
              <button key={s} className={`${styles.btn} ${side === s ? styles.on : ''}`} aria-pressed={side === s} onClick={() => { setSide(s); setPicked(null); }}>
                {s === 'front' ? 'Front' : 'Back'} · {parts.filter((p) => (p.side ?? 'front') === s).length}
              </button>
            ))}
            <span className={styles.hint} style={{ margin: 0, alignSelf: 'center' }}>
              {count(device.interfaces?.length ?? 0, 'port')}. {locked ? 'This device is locked.' : 'Drag a part to move it, or a port onto another place.'}
            </span>
          </div>
          {stored.mount === 'rail' ? (
            <p className={styles.hint}>A strip in the side channel shows its outlets down its length, in the order they have below.</p>
          ) : <Face device={device} face={side} rect={face} picked={picked} cabled={cabled} locked={locked}
            onPick={setPicked}
            onMovePart={(id, at) => {
              // The others keep the place they have now, or they would close up behind it.
              const rects = partRects(device, face, side);
              let next: Device = device;
              for (const r of rects) {
                if (!r.part.id) continue;
                const to = r.part.id === id ? toMm(device, face, at) : r.part.x === undefined ? toMm(device, face, r.rect) : null;
                if (to) next = { ...next, ...editPart(next, r.part.id, to) };
              }
              apply({ parts: next.parts, interfaces: next.interfaces }, 'Move a part');
            }}
            onMovePort={(id, to) => apply(movePort(device, id, to), 'Move a port')}
          />}
        </div>
        <div className={styles.main}>
          <div className={styles.list}>
            <div className={styles.actions} style={{ marginTop: 0 }}>
              <button className={`${styles.btn} ${tab === 'parts' ? styles.on : ''}`} aria-pressed={tab === 'parts'} onClick={() => setTab('parts')}>Parts</button>
              <button className={`${styles.btn} ${tab === 'layouts' ? styles.on : ''}`} aria-pressed={tab === 'layouts'} onClick={() => setTab('layouts')}>Layouts</button>
            </div>
            <h3>On the {side === 'front' ? 'front' : 'back'}</h3>
            {here.length === 0 && <p className={styles.hint}>Nothing yet. Add a group of ports or a part, or take a ready-made layout.</p>}
            {here.map((p) => (
              <button key={p.id} className={styles.row} aria-pressed={picked === p.id} onClick={() => { setPicked(picked === p.id ? null : p.id); setTab('parts'); }}>
                <span>{p.name?.trim() || PART_LABEL[p.kind] || 'Part'}</span>
                <small>{p.kind === 'bay' ? 'empty' : p.kind === 'supply' ? `${p.watts ? `${p.watts} W` : 'supply'}` : p.kind === 'fans' ? 'fan' : count(portsOf(device, p.id).length, 'port')}</small>
              </button>
            ))}
            {!locked && (
              <>
                <h3>Add to the {side === 'front' ? 'front' : 'back'}</h3>
                <div className={styles.field}>
                  <select aria-label="Add a part" data-tour="parts-add" value="" onChange={(e) => add(e.target.value)}>
                    <option value="">Add a part…</option>
                    {PART_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                </div>
                <GroupForm onAdd={(g, name) => { const made = addGroup(device, g, side, name); apply(made, `Add ${count(g.count, 'port')}`); setPicked(made.partId); }} />
              </>
            )}
            <h3>Power supplies</h3>
            <div className={styles.fields}>
              <label className={styles.field}>
                How many
                <select value={supplies.length} disabled={locked} onChange={(e) => setSupplies(Number(e.target.value))}>
                  {Array.from({ length: MAX_SUPPLIES + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                </select>
              </label>
              {supplies.length > 1 && (
                <label className={styles.field}>
                  Backed up
                  <select value={stored.redundancy ?? ''} disabled={locked} onChange={(e) => apply(withParts(device), 'Set how supplies back each other up', { redundancy: (e.target.value || undefined) as Redundancy | undefined })}>
                    <option value="">By their feeds</option>
                    {(Object.keys(REDUNDANCY_LABEL) as Redundancy[]).map((r) => <option key={r} value={r}>{REDUNDANCY_LABEL[r]}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>
          <div className={styles.detail}>
            {ask && (
              <div className={styles.warn} role="alertdialog" aria-label={ask.label}>
                <span>{ask.text}</span>
                <div className={styles.tools}>
                  <button className={`${styles.btn} ${styles.danger}`} autoFocus onClick={ask.run}>Do it, and drop {ask.text.startsWith('1') ? 'it' : 'the cables'}</button>
                  <button className={styles.btn} onClick={() => setAsk(null)}>Keep everything</button>
                </div>
              </div>
            )}
            {tab === 'layouts' ? (
              <Layouts device={stored} others={others} locked={locked} cabled={cabled} />
            ) : part ? (
              <PartDetail key={part.id} device={device} part={part} locked={locked} cabled={cabled} apply={apply} onPick={setPicked} onSide={setSide} />
            ) : (
              <p className={styles.hint}>Pick a part in the drawing or in the list to change it. Green dots are ports in use.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The drawing, with its parts to pick and drag and its ports to move. */
function Face({ device, face, rect, picked, cabled, locked, onPick, onMovePart, onMovePort }: {
  device: Device;
  face: Side;
  rect: Rect;
  picked: string | null;
  cabled: ReadonlySet<string>;
  locked: boolean;
  onPick: (id: string | null) => void;
  onMovePart: (id: string, at: { x: number; y: number }) => void;
  onMovePort: (id: string, to: { partId: string; before?: string }) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ part?: string; port?: string; dx: number; dy: number; x: number; y: number; moved: boolean } | null>(null);
  const rects = useMemo(() => partRects(device, rect, face), [device, rect, face]);
  const art = useMemo(() => RACK_ART_DEFS + deviceFaceParts(device, rect, face).join(''), [device, rect, face]);
  const at = (e: ReactPointerEvent) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: p.y };
  };
  const inside = (r: Rect, p: { x: number; y: number }, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
  const over = drag?.port && drag.moved ? rects.find((r) => inside(r.rect, drag, 3)) : undefined;
  const overPort = over?.ports.find((q) => inside(q, drag!, 1));

  const down = (e: ReactPointerEvent, what: { part: string; port?: string }) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const p = at(e);
    const r = rects.find((x) => x.part.id === what.part)!;
    const wasPicked = picked === what.part;
    onPick(what.part);
    // On glass the first touch only picks, so that a finger can still scroll the drawing.
    if (locked || (e.pointerType !== 'mouse' && !wasPicked)) return;
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ ...(what.port ? { port: what.port } : { part: what.part }), dx: p.x - r.rect.x, dy: p.y - r.rect.y, ...p, moved: false });
  };
  const move = (e: ReactPointerEvent) => {
    if (!drag) return;
    const p = at(e);
    setDrag({ ...drag, ...p, moved: drag.moved || Math.hypot(p.x - drag.x, p.y - drag.y) > 1.5 });
  };
  const up = () => {
    if (!drag) return;
    if (drag.moved && drag.part) onMovePart(drag.part, { x: drag.x - drag.dx, y: drag.y - drag.dy });
    if (drag.moved && drag.port && over?.part.id && overPort?.ifaceId !== drag.port) onMovePort(drag.port, { partId: over.part.id, ...(overPort ? { before: overPort.ifaceId } : {}) });
    setDrag(null);
  };
  const moving = rects.find((r) => r.part.id === drag?.part);
  return (
    <svg
      ref={svg}
      className={styles.face}
      viewBox={`-12 -3 ${rect.w + 24} ${rect.h + 6}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${face === 'front' ? 'Front' : 'Back'} of ${device.name}: ${rects.map((r) => r.part.name || PART_LABEL[r.part.kind]).join(', ') || 'nothing on it'}`}
      onPointerDown={() => onPick(null)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => e.key === 'Escape' && setDrag(null)}
    >
      <g dangerouslySetInnerHTML={{ __html: art }} />
      {rects.map((r) => (
        <g key={r.part.id || 'loose'} data-part={r.part.id}>
          <rect x={r.rect.x - 1.5} y={r.rect.y - 1.5} width={r.rect.w + 3} height={r.rect.h + 3} rx={2} className={picked === r.part.id || over === r ? styles.partOn : styles.part} onPointerDown={(e) => down(e, { part: r.part.id })} />
          {r.ports.map((q) => (
            <g key={q.ifaceId}>
              <rect data-edit-port={q.ifaceId} x={q.x} y={q.y} width={q.w} height={q.h} rx={1} className={overPort === q ? `${styles.port} ${styles.portOver}` : styles.port} onPointerDown={(e) => down(e, { part: r.part.id, port: q.ifaceId })}>
                <title>{q.name}</title>
              </rect>
              {cabled.has(q.ifaceId) && <circle className={styles.cabled} cx={q.x + q.w - 1.4} cy={q.y + 1.4} r={1.7} />}
            </g>
          ))}
        </g>
      ))}
      {moving && drag?.moved && <rect x={drag.x - drag.dx} y={drag.y - drag.dy} width={moving.rect.w} height={moving.rect.h} rx={2} fill="var(--accent)" fillOpacity={0.35} stroke="var(--accent)" pointerEvents="none" />}
      {drag?.port && drag.moved && <circle cx={drag.x} cy={drag.y} r={4} fill="#f59e0b" pointerEvents="none" />}
    </svg>
  );
}

function GroupForm({ onAdd }: { onAdd: (g: { count: number; kind: string; speed: string; pattern: string; from: number }, name: string) => void }) {
  const [g, set] = useState({ count: '8', kind: 'RJ45', speed: '1G', pattern: 'Gi1/0/{n}', from: '1', name: '' });
  const n = Math.floor(Number(g.count));
  const ok = Number.isFinite(n) && n >= 1 && n <= MAX_GROUP;
  const text = (k: keyof typeof g) => ({ value: g[k], onChange: (e: { target: { value: string } }) => set({ ...g, [k]: e.target.value }) });
  return (
    <details style={{ marginTop: 8 }}>
      <summary className={styles.hint}>Add a group of ports…</summary>
      <form className={styles.fields} style={{ marginTop: 8, gridTemplateColumns: '1fr 1fr' }} onSubmit={(e) => { e.preventDefault(); if (ok) onAdd({ count: n, kind: g.kind, speed: g.speed, pattern: g.pattern || '{n}', from: Math.max(0, Math.floor(Number(g.from)) || 0) }, g.name.trim()); }}>
        <label className={styles.field}>How many<input type="number" min={1} max={MAX_GROUP} {...text('count')} /></label>
        <label className={styles.field}>Connector<input list="port-kinds" {...text('kind')} /></label>
        <label className={styles.field}>Speed<input list="port-speeds" {...text('speed')} /></label>
        <label className={styles.field}>First number<input type="number" min={0} {...text('from')} /></label>
        <label className={styles.field} style={{ gridColumn: '1 / -1' }}>Names, {'{n}'} is the number<input {...text('pattern')} /></label>
        <label className={styles.field} style={{ gridColumn: '1 / -1' }}>Written beside it (optional)<input {...text('name')} /></label>
        <button className={`${styles.btn} ${styles.on}`} disabled={!ok} type="submit">Add ports</button>
      </form>
      <Lists />
    </details>
  );
}
/** What the connector and speed fields offer; anything else can be typed. */
function Lists() {
  return (
    <>
      <datalist id="port-kinds">{CONNECTOR_KINDS.map((k) => <option key={k} value={k} />)}</datalist>
      <datalist id="port-speeds">{['100M', '1G', '2.5G', '5G', '10G', '25G', '40G', '50G', '100G', '200G', '400G'].map((k) => <option key={k} value={k} />)}</datalist>
    </>
  );
}

function PartDetail({ device, part, locked, cabled, apply, onPick, onSide }: {
  device: Device;
  part: DevicePart;
  locked: boolean;
  cabled: ReadonlySet<string>;
  apply: (next: Build, label: string) => void;
  onPick: (id: string | null) => void;
  onSide: (s: Side) => void;
}) {
  const ports = portsOf(device, part.id);
  const what = part.name?.trim() || PART_LABEL[part.kind] || 'Part';
  const [kinds, speeds] = [new Set(ports.map((i) => i.kind ?? '')), new Set(ports.map((i) => i.speed ?? ''))];
  const patch = (p: Partial<Omit<DevicePart, 'id'>>, label: string) => apply(editPart(device, part.id, p), label);
  /** A field that is written when it is left, and only when it changed. */
  const typed = (value: string, write: (v: string) => void, more: Record<string, unknown> = {}) => ({
    defaultValue: value, disabled: locked, ...more,
    onBlur: (e: { currentTarget: { value: string } }) => { if (e.currentTarget.value.trim() !== value.trim()) write(e.currentTarget.value.trim()); },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); },
  });
  const isBlank = part.kind === 'bay' || part.kind === 'fans';
  const feed = supplyFeeds(device).find((f) => f.part.id === part.id)?.feed;
  const setPort = (id: string, change: Partial<Device['interfaces'] extends (infer I)[] | undefined ? I : never>, label: string) =>
    apply({ parts: withParts(device).parts, interfaces: (device.interfaces ?? []).map((i) => (i.id === id ? clean({ ...i, ...change }) : i)) }, label);

  return (
    <>
      <h3>{PART_LABEL[part.kind] ?? 'Part'}{part.kind === 'bay' ? (isSupplyBay(part) ? ' for a power supply' : ' for a card') : ''}</h3>
      <div className={styles.fields}>
        <label className={styles.field}>Written beside it<input key={`n${part.name}`} {...typed(part.name ?? '', (v) => patch({ name: v }, 'Rename a part'))} /></label>
        <label className={styles.field}>
          Side
          <select value={part.side ?? 'front'} disabled={locked} onChange={(e) => { const s = e.target.value as Side; patch({ side: s === 'rear' ? 'rear' : undefined, x: undefined, y: undefined }, 'Move a part to the other side'); onSide(s); }}>
            <option value="front">Front</option>
            <option value="rear">Back</option>
          </select>
        </label>
        {!isBlank && (
          <>
            <label className={styles.field}>Ports<input key={`c${ports.length}`} type="number" min={0} max={MAX_GROUP} {...typed(String(ports.length), (v) => v !== '' && apply(reshape(device, part.id, { count: Number(v) }), 'Change the number of ports'))} /></label>
            <label className={styles.field}>Connector<input key={`k${[...kinds].join()}`} list="port-kinds" placeholder={kinds.size > 1 ? 'Several' : 'Not said'} {...typed(kinds.size === 1 ? [...kinds][0]! : '', (v) => apply(reshape(device, part.id, { kind: v }), 'Change the connector'))} /></label>
            {part.kind !== 'supply' && <label className={styles.field}>Speed<input key={`s${[...speeds].join()}`} list="port-speeds" placeholder={speeds.size > 1 ? 'Several' : 'Not said'} {...typed(speeds.size === 1 ? [...speeds][0]! : '', (v) => apply(reshape(device, part.id, { speed: v }), 'Change the speed'))} /></label>}
            {ports.length > 1 && (
              <label className={styles.field}>
                Rows
                <select value={part.rows ?? ''} disabled={locked} onChange={(e) => patch({ rows: e.target.value ? Number(e.target.value) : undefined }, 'Change the rows')}>
                  <option value="">By number</option>
                  {[1, 2, 3, 4].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            )}
          </>
        )}
        {part.kind === 'supply' && (
          <>
            <label className={styles.field}>Gives up to, W<input key={`w${part.watts}`} type="number" min={0} {...typed(part.watts ? String(part.watts) : '', (v) => patch({ watts: Number(v) > 0 ? Number(v) : undefined }, 'Set what a supply gives'))} /></label>
            <label className={styles.field}>
              Feed
              <select value={feed} disabled={locked} onChange={(e) => patch({ feed: e.target.value as 'A' | 'B' }, `Put a supply on feed ${e.target.value}`)}>
                <option value="A">A</option>
                <option value="B">B</option>
              </select>
            </label>
            <label className={styles.check}><input type="checkbox" checked={!!part.hotSwap} disabled={locked} onChange={(e) => patch({ hotSwap: e.target.checked || undefined }, 'Set hot-swap')} />Hot-swap</label>
          </>
        )}
      </div>
      {!locked && (
        <div className={styles.actions}>
          <button className={styles.btn} onClick={() => apply(shiftPart(device, part.id, -1), 'Move a part')}>◀ Earlier</button>
          <button className={styles.btn} onClick={() => apply(shiftPart(device, part.id, 1), 'Move a part')}>Later ▶</button>
          <button className={styles.btn} disabled={part.x === undefined} title="Let NexMap place it again" onClick={() => patch({ x: undefined, y: undefined }, 'Place a part by itself')}>Auto place</button>
          <button className={styles.btn} onClick={() => { const made = duplicatePart(device, part.id); if (made) { apply(made, `Duplicate ${what}`); onPick(made.partId); } else announce('There is no room for another one.'); }}>Duplicate</button>
          {ports.length > 1 && <Renumber pattern={part.pattern ?? guess(ports[0]!.name)} onDone={(p, from) => apply(renumber(device, part.id, p, from), 'Number the ports again')} />}
          <button className={`${styles.btn} ${styles.danger}`} onClick={() => { apply(removePart(device, part.id), `Take out ${what}`); onPick(null); }}>{part.kind === 'bay' ? 'Remove bay' : part.kind === 'ports' ? 'Delete' : 'Take out'}</button>
        </div>
      )}
      {part.x !== undefined && (
        <div className={styles.fields}>
          <label className={styles.field}>From the left, mm<input key={`x${part.x}`} type="number" min={0} step={1} {...typed(String(part.x), (v) => patch({ x: Math.max(0, Number(v) || 0) }, 'Move a part'))} /></label>
          <label className={styles.field}>From the top, mm<input key={`y${part.y}`} type="number" min={0} step={1} {...typed(String(part.y ?? 0), (v) => patch({ y: Math.max(0, Number(v) || 0) }, 'Move a part'))} /></label>
        </div>
      )}
      {ports.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>Its ports</h3>
          <table className={styles.ports}>
            <thead><tr><th>Name</th><th>Connector</th><th>Speed</th><th>Module</th><th /></tr></thead>
            <tbody>
              {ports.map((i, n) => {
                const modules = modulesForPort({ device, iface: i });
                return (
                  <tr key={i.id}>
                    <td><input key={`n${i.name}`} aria-label={`Name of port ${n + 1}`} {...typed(i.name, (v) => v && setPort(i.id, { name: v }, 'Rename a port'))} /></td>
                    <td><input key={`k${i.kind}`} aria-label={`Connector of ${i.name}`} list="port-kinds" {...typed(i.kind ?? '', (v) => setPort(i.id, { kind: v || undefined }, 'Change a connector'))} /></td>
                    <td><input key={`s${i.speed}`} aria-label={`Speed of ${i.name}`} list="port-speeds" {...typed(i.speed ?? '', (v) => setPort(i.id, { speed: v || undefined }, 'Change a speed'))} /></td>
                    <td>
                      {(modules.length > 0 || i.module) && (
                        <select aria-label={`Module in ${i.name}`} value={i.module ?? ''} disabled={locked} onChange={(e) => setPort(i.id, { module: e.target.value || undefined }, e.target.value ? 'Put a module in' : 'Take a module out')}>
                          <option value="">Empty</option>
                          {i.module && !modules.some((m) => m.key === i.module) && <option value={i.module}>{moduleName(i)}</option>}
                          {modules.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {cabled.has(i.id) && <span title="In use">● </span>}
                      <button className={styles.icon} disabled={locked || n === 0} aria-label={`Move ${i.name} earlier`} onClick={() => apply(movePort(device, i.id, { partId: part.id, before: ports[n - 1]!.id }), 'Move a port')}>▲</button>
                      <button className={styles.icon} disabled={locked || n === ports.length - 1} aria-label={`Move ${i.name} later`} onClick={() => apply(movePort(device, i.id, { partId: part.id, ...(ports[n + 2] ? { before: ports[n + 2]!.id } : {}) }), 'Move a port')}>▼</button>
                      <button className={styles.icon} disabled={locked} aria-label={`Delete ${i.name}`} onClick={() => apply({ parts: withParts(device).parts, interfaces: (device.interfaces ?? []).filter((x) => x.id !== i.id) }, 'Delete a port')}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <Lists />
    </>
  );
}
const guess = (name: string) => name.replace(/\d+(?!.*\d)/, '{n}');
function clean<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as T;
}

function Renumber({ pattern, onDone }: { pattern: string; onDone: (pattern: string, from: number) => void }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState(pattern);
  const [from, setFrom] = useState('1');
  if (!open) return <button className={styles.btn} onClick={() => { setP(pattern); setOpen(true); }}>Renumber…</button>;
  return (
    <form className={styles.tools} onSubmit={(e) => { e.preventDefault(); onDone(p || '{n}', Math.max(0, Math.floor(Number(from)) || 0)); setOpen(false); }}>
      <label className={styles.field}>Names<input value={p} autoFocus onChange={(e) => setP(e.target.value)} /></label>
      <label className={styles.field} style={{ width: 80 }}>From<input type="number" min={0} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <button className={`${styles.btn} ${styles.on}`}>Renumber</button>
      <button type="button" className={styles.btn} onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

/** Ready-made layouts, those of this design, and keeping this one for others. */
function Layouts({ device, others, locked, cabled }: { device: Device; others: readonly string[]; locked: boolean; cabled: ReadonlySet<string> }) {
  const rev = useProjectStore((s) => s.rev);
  const store = useProjectStore.getState;
  const [all, setAll] = useState(false);
  const [name, setName] = useState('');
  const [toLike, setToLike] = useState(false);
  const like = useMemo(() => {
    void rev;
    return store().devicesAll().filter((d) => d.id !== device.id && d.type === device.type && (!device.model || d.model === device.model) && !others.includes(d.id));
  }, [rev, device, others, store]);
  const saved = useMemo(() => {
    void rev;
    return store().portLayouts();
  }, [rev, store]);
  const fitting = layoutsFor(device.type, Math.max(1, device.ruSpan ?? 1), catalogForDevice(device)?.id);
  const shown = all ? DEVICE_LAYOUTS : fitting;
  const ids = [device.id, ...others, ...(toLike ? like.map((d) => d.id) : [])];
  const use = (layout: Parameters<ReturnType<typeof store>['applyPortLayout']>[1], label: string) => {
    const n = store().applyPortLayout(ids, layout, label);
    announce(n > 1 ? `${label} given to ${n} devices.` : `${label} is in use.`);
  };
  const preview = (layout: ReturnType<typeof freshLayout>, span: number) => {
    const d = { ...device, name: '', vendor: undefined, model: undefined, ruSpan: span, bay: undefined, mount: undefined, status: undefined, extra: undefined, ...applyLayout({ ...device, interfaces: [], parts: undefined }, layout, EMPTY) };
    const h = span * 30;
    const back = !layout.parts.some((p) => p.side !== 'rear') || layout.parts.filter((p) => p.side === 'rear').length > 2;
    return <svg viewBox={`0 0 ${FACE_W} ${h}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: RACK_ART_DEFS + deviceFaceParts(d, { x: 0, y: 0, w: FACE_W, h }, back ? 'rear' : 'front', true).join('') }} />;
  };
  return (
    <>
      <p className={styles.hint} style={{ marginTop: 0 }}>
        A layout sets the ports and parts of {others.length ? count(others.length + 1, 'device') : device.name}. Ports in use keep their cables, addresses and VLANs{cabled.size ? '; those that find no place stay in a block of their own' : ''}.
      </p>
      {like.length > 0 && !locked && <label className={styles.check} style={{ margin: '8px 0' }}><input type="checkbox" checked={toLike} onChange={(e) => setToLike(e.target.checked)} />Also give it to {count(like.length, `other ${device.model ? device.model : device.type.replace(/-/g, ' ')}`, `others ${device.model ? `of ${device.model}` : 'of this type'}`)}</label>}
      {saved.length > 0 && <h3 style={{ marginTop: 12 }}>Kept in this design</h3>}
      <div className={styles.layouts}>
        {saved.map((l) => (
          <div key={l.id} style={{ display: 'grid', gap: 4 }}>
            <button className={styles.layout} disabled={locked} onClick={() => use(l, l.name)}>
              {preview(l, Math.max(1, l.ruSpan ?? 1))}
              <b>{l.name}</b>
              <small>{count(l.interfaces.length, 'port')}, {count(l.parts.length, 'part')}</small>
            </button>
            {!locked && <button className={styles.btn} onClick={() => store().deletePortLayout(l.id)} aria-label={`Delete the layout ${l.name}`}>Delete</button>}
          </div>
        ))}
      </div>
      <h3>Ready-made</h3>
      {shown.length === 0 && <p className={styles.hint}>There is none for this type yet. Show all of them, or compose your own.</p>}
      <div className={styles.layouts}>
        {shown.map((l) => (
          <button key={l.key} className={styles.layout} disabled={locked} data-layout={l.key} onClick={() => use(freshLayout(l), l.label)}>
            {preview(freshLayout(l), l.span)}
            <b>{l.label}</b>
            <small>{l.about}</small>
          </button>
        ))}
      </div>
      <button className={styles.btn} style={{ marginTop: 10 }} onClick={() => setAll(!all)}>{all ? 'Only those for this type' : `Show all ${DEVICE_LAYOUTS.length}`}</button>
      {!locked && (
        <form className={styles.actions} onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; store().savePortLayout(device.id, name); announce(`Kept ${name.trim()} in this design.`); setName(''); }}>
          <label className={styles.field}>Keep this one for others, as<input value={name} maxLength={80} placeholder={`${device.model || device.name} layout`} onChange={(e) => setName(e.target.value)} /></label>
          <button className={styles.btn} style={{ alignSelf: 'end' }} disabled={!name.trim()}>Keep layout</button>
        </form>
      )}
    </>
  );
}
