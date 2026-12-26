import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { downloadBlob } from '@/io/export/raster';
import { useProjectStore } from '@/store/projectStore';
import { announce } from '@/ui/announce';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from '@/ui/dialogs/useModalDialog';
import shell from '@/ui/dialogs/ImportDialog.module.css';
import { areaKey } from '@/rack/areas';
import { hasPicture } from '@/model/logo';
import { useBrand } from '@/ui/logo/useBrand';
import { labelLogo } from './labelLogo';
import { buildLabels, type LabelItem, FIELD_CHOICES, labelIndex, type LabelFields, type LabelKind, type LabelScope } from './labelContent';
import { planJob, type LabelJob, type LabelPage, type PlacedLabel } from './labelLayout';
import { labelsPdf } from './labelPdf';
import { pageSvg, qrCache } from './labelRender';
import { loadLabelSettings, saveLabelSettings, stockById, type LabelSettings } from './labelSettings';
import { clampNum, SHEETS, sheetProblem, TAPES, type CustomSheet, type SheetStock } from './labelStock';
import { printPages } from './printLabels';
import styles from './LabelDialog.module.css';

const KINDS: { key: LabelKind; label: string; one: string; many: string }[] = [
  { key: 'cables', label: 'Cables', one: 'cable', many: 'cables' },
  { key: 'devices', label: 'Devices', one: 'device', many: 'devices' },
  { key: 'ports', label: 'Patch panels', one: 'patch panel port', many: 'patch panel ports' },
];
const COPY_UNIT: Record<LabelKind, string> = { cables: 'per cable end', devices: 'per device', ports: 'per port' };
/** CSS pixels per millimetre: "100%" on screen is about life size. */
const PX_MM = 96 / 25.4;
const TAPES_SHOWN = 12;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const fileSafe = (s: string) => s.replace(/[/\\:*?"<>|]+/g, '-').trim() || 'labels';

/** A number box that lets you type freely and only passes on values in range. */
function NumberField({ id, value, min, max, step = 1, unit, onChange, ariaLabel }: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Math.round(value * 100) / 100);
  return (
    <span className={styles.num}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={draft ?? shown}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = e.target.valueAsNumber;
          if (Number.isFinite(v) && v >= min && v <= max) onChange(step === 1 ? Math.round(v) : v);
        }}
        onBlur={() => {
          const v = draft === null || draft.trim() === '' ? NaN : Number(draft);
          if (Number.isFinite(v)) onChange(clampNum(step === 1 ? Math.round(v) : v, min, max, value));
          setDraft(null);
        }}
      />
      {unit && <span className={styles.unit}>{unit}</span>}
    </span>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={styles.seg} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} className={value === o.key ? styles.on : ''} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span className={styles.fieldLabel}>{label}</span>}
      {children}
      {hint && <p className={styles.hint}>{hint}</p>}
    </div>
  );
}

/** One label on its own, drawn exactly as it prints, with a flag's fold strip marked. */
function LabelPiece({ label, scale, qr, tape }: { label: PlacedLabel; scale: number; qr: ReturnType<typeof qrCache>; tape?: boolean }) {
  const url = useMemo(
    () => svgUrl(pageSvg({ w: label.w, h: label.h, labels: [{ ...label, x: 0, y: 0 }] }, qr)),
    [label, qr],
  );
  return (
    <div className={tape ? styles.tapePiece : styles.piece} style={{ width: label.w * scale, height: label.h * scale }}>
      <img src={url} alt="" draggable={false} />
      {label.wrap && (
        <span className={styles.wrap} style={{ left: label.wrap.x * scale, width: label.wrap.w * scale }}>
          <span>around the cable</span>
        </span>
      )}
    </div>
  );
}

/** The whole sheet with its die-cut outlines. The first sheet is also the start picker. */
function SheetPreview({ stock, page, first, start, scale, qr, onStart, onHover }: {
  stock: SheetStock;
  page: LabelPage;
  first: boolean;
  start: number;
  scale: number;
  qr: ReturnType<typeof qrCache>;
  onStart: (slot: number) => void;
  onHover: (slot: number | null) => void;
}) {
  const url = useMemo(() => svgUrl(pageSvg(page, qr)), [page, qr]);
  const [over, setOver] = useState<number | null>(null);
  const slotAt = (e: React.MouseEvent): number | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * page.w - stock.left;
    const y = ((e.clientY - r.top) / r.height) * page.h - stock.top;
    const col = Math.floor(x / stock.pitchX);
    const row = Math.floor(y / stock.pitchY);
    if (col < 0 || row < 0 || col >= stock.cols || row >= stock.rows) return null;
    if (x - col * stock.pitchX > stock.labelW || y - row * stock.pitchY > stock.labelH) return null;
    return row * stock.cols + col + 1;
  };
  const point = (slot: number | null) => {
    setOver(slot);
    onHover(slot);
  };
  const filled = useMemo(() => new Set(page.labels.map((l) => l.slot)), [page]);
  const cells = [];
  for (let slot = 1; slot <= stock.cols * stock.rows; slot++) {
    const x = stock.left + ((slot - 1) % stock.cols) * stock.pitchX;
    const y = stock.top + Math.floor((slot - 1) / stock.cols) * stock.pitchY;
    const used = first && slot < start;
    cells.push(
      <rect
        key={slot}
        x={x}
        y={y}
        width={stock.labelW}
        height={stock.labelH}
        rx={Math.min(2, stock.labelH * 0.1)}
        className={`${styles.cell} ${used ? styles.used : ''} ${over === slot && first ? styles.over : ''} ${!used && !filled.has(slot) ? styles.free : ''}`}
      />,
    );
  }
  return (
    <div
      className={`${styles.sheet} ${first ? styles.pick : ''}`}
      style={{ width: page.w * scale, height: page.h * scale }}
      data-testid="label-sheet"
      onMouseMove={(e) => {
        const slot = slotAt(e);
        if (slot !== over) point(slot);
      }}
      onMouseLeave={() => point(null)}
      onClick={(e) => {
        const slot = slotAt(e);
        if (first && slot) onStart(slot);
      }}
    >
      <img src={url} alt="" draggable={false} />
      <svg viewBox={`0 0 ${page.w} ${page.h}`} aria-hidden="true">{cells}</svg>
    </div>
  );
}

export function LabelDialog({ rackId, areaId, onClose }: { /** Open on this rack or area; every rack when absent. */ rackId?: string; areaId?: string; onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const uid = useId();
  const store = useProjectStore.getState;
  const rev = useProjectStore((s) => s.rev);
  const selection = useProjectStore((s) => s.selection);
  const projectName = useProjectStore((s) => s.projectName);

  const index = useMemo(() => {
    void rev;
    const s = store();
    return labelIndex({ racks: s.racksAll(), devices: s.devicesAll(), cables: s.rackCablesAll(), locations: s.locationsAll() });
  }, [rev, store]);
  const racks = index.areas.racks;
  const areas = index.areas.areas;
  const selected = useMemo(() => new Set([...selection].filter((id) => index.device.has(id))), [selection, index]);

  const [cfg, setCfg] = useState<LabelSettings>(loadLabelSettings);
  const patch = (p: Partial<LabelSettings>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => saveLabelSettings(cfg), [cfg]);
  const [scopeKey, setScopeKey] = useState(() =>
    rackId && index.rack.has(rackId) ? `rack:${rackId}` : areaId !== undefined && areas.some((a) => areaKey(a) === areaId) ? `area:${areaId}` : racks.length === 0 && selected.size > 0 ? 'selected' : 'all',
  );
  const [start, setStart] = useState(1);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState<'fit' | '1' | '2'>('fit');
  const [hover, setHover] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  // "Saved" is about the file just made, not the next one.
  useEffect(() => setNote(null), [cfg, scopeKey, start]);
  /** Other stock is another sheet in the printer: start it from the top. */
  const freshSheet = () => {
    setStart(1);
    setPageIndex(0);
  };

  const { kind } = cfg;
  const kindInfo = KINDS.find((k) => k.key === kind)!;
  const scopeRack = scopeKey.startsWith('rack:') ? index.rack.get(scopeKey.slice(5)) : undefined;
  const scopeArea = scopeKey.startsWith('area:') ? areas.find((a) => areaKey(a) === scopeKey.slice(5)) : undefined;
  const scope = useMemo((): LabelScope => {
    if (scopeKey === 'selected') return { kind: 'devices', ids: selected };
    if (scopeArea) return { kind: 'area', areaKey: areaKey(scopeArea) };
    return scopeRack ? { kind: 'rack', rackId: scopeRack.id } : { kind: 'all' };
  }, [scopeKey, scopeRack, scopeArea, selected]);

  const stock = stockById(cfg.stock[kind], cfg.custom)!;
  const flag = kind === 'cables' && cfg.style === 'flag';
  const perPage = stock.kind === 'sheet' ? stock.cols * stock.rows : 1;
  const startAt = Math.min(start, perPage);
  const problem = stock.kind === 'sheet' ? sheetProblem(stock) : null;

  // Counts for the tabs come from the same builder as the labels, so they always agree.
  const input = useDeferredValue(useMemo(() => ({ index, scope, fields: cfg.fields, ends: cfg.ends }), [index, scope, cfg.fields, cfg.ends]));
  const all = useMemo(() => {
    const make = (k: LabelKind) => buildLabels(input.index, k, input.scope, input.fields, input.ends);
    return { cables: make('cables'), devices: make('devices'), ports: make('ports') };
  }, [input]);
  const brand = useBrand();
  const [logo, setLogo] = useState<LabelItem['logo']>();
  const wantLogo = cfg.fields.logo && hasPicture(brand);
  useEffect(() => {
    setLogo(undefined);
    if (!wantLogo) return;
    let live = true;
    // Small and once: the same picture is on every label.
    void labelLogo(brand).then((l) => live && setLogo(l ?? undefined), () => undefined);
    return () => void (live = false);
  }, [wantLogo, brand]);
  const items = useMemo(() => (logo && wantLogo ? all[kind].map((i) => ({ ...i, logo })) : all[kind]), [all, kind, logo, wantLogo]);

  const job: LabelJob = useMemo(
    () =>
      planJob(items, {
        stock,
        style: flag ? 'flag' : 'flat',
        cableDia: cfg.cableDia,
        copies: cfg.copies,
        start: startAt,
        tapeLength: cfg.tapeLength,
        nudgeX: cfg.nudgeX,
        nudgeY: cfg.nudgeY,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stock` is rebuilt per render; its inputs are listed
    [items, cfg.stock[kind], cfg.custom, flag, cfg.cableDia, cfg.copies, startAt, cfg.tapeLength, cfg.nudgeX, cfg.nudgeY],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a fresh cache per set of labels
  const qr = useMemo(() => qrCache(), [items]);

  // Tape pieces are shown a screenful at a time; sheets one by one.
  const step = stock.kind === 'tape' ? TAPES_SHOWN : 1;
  const views = Math.max(1, Math.ceil(job.pages / step));
  const view = Math.min(pageIndex, views - 1);
  const shownPages = useMemo(
    () => (job.pages === 0 ? [] : Array.from({ length: Math.min(step, job.pages - view * step) }, (_, i) => job.page(view * step + i))),
    [job, view, step],
  );
  const emptySheet = useMemo((): LabelPage | null => {
    if (stock.kind !== 'sheet') return null;
    return stock.page === 'A4' ? { w: 210, h: 297, labels: [] } : { w: 215.9, h: 279.4, labels: [] };
  }, [stock.kind, stock.kind === 'sheet' && stock.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 480, h: 460 });
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const closeUp = shownPages[0]?.labels.find((l) => l.slot === hover) ?? shownPages[0]?.labels[0];
  const longest = Math.max(1, ...shownPages.map((p) => p.w));
  const sheetPage = shownPages[0] ?? emptySheet;
  const scale =
    zoom !== 'fit'
      ? PX_MM * Number(zoom)
      : stock.kind === 'tape'
        ? Math.min(PX_MM * 1.5, (stage.w - 90) / longest)
        : sheetPage
          ? Math.max(1, Math.min((stage.w - 32) / sheetPage.w, (stage.h - 32) / sheetPage.h))
          : PX_MM;

  const scopeName = scopeKey === 'selected' ? 'selected' : (scopeRack?.name ?? scopeArea?.name ?? (projectName || 'all-racks'));
  const fileName = `${fileSafe(scopeName)}-${kind === 'ports' ? 'port' : kind.slice(0, -1)}-labels.pdf`;
  const setField = (key: keyof LabelFields, on: boolean) => patch({ fields: { ...cfg.fields, [key]: on } });

  async function run(what: 'pdf' | 'print') {
    setBusy(true);
    setNote(null);
    try {
      const title = fileName.replace(/\.pdf$/, '');
      if (what === 'pdf') {
        downloadBlob(await labelsPdf(job.pages, job.page, title), fileName);
        setNote({ tone: 'ok', text: `Saved ${fileName}` });
        announce(`Saved ${fileName}`);
      } else {
        printPages(Array.from({ length: job.pages }, (_, i) => job.page(i)), title);
      }
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message.replace(/[.\s]+$/, '') : 'the browser gave no reason';
      const text = what === 'pdf' ? `Couldn’t make the PDF: ${why}.` : `Couldn’t print: ${why}. Download the PDF and print that instead.`;
      setNote({ tone: 'error', text });
      announce(text);
    } finally {
      setBusy(false);
    }
  }

  const unlabelled = useMemo(() => {
    if (kind !== 'cables' || !cfg.fields.cableLabel) return 0;
    const ids = new Set(items.map((i) => i.id.slice(0, i.id.lastIndexOf(':'))));
    return index.src.cables.filter((c) => ids.has(c.id) && !c.label?.trim()).length;
  }, [kind, cfg.fields.cableLabel, items, index]);
  const tightFlag = flag && stock.kind === 'sheet' && (stock.labelW - Math.PI * cfg.cableDia) / 2 < 12;
  const warnings = [
    problem,
    tightFlag
      ? `This label is too narrow for a flag around a ${cfg.cableDia} mm cable. Pick a wider label or tape.`
      : job.cut > 0
        ? `${plural(job.cut, 'label has', 'labels have')} text shortened or left off. Show less, or use a bigger label.`
        : null,
    job.qrLeftOut > 0 ? `${plural(job.qrLeftOut, 'QR code')} left off: too small to scan at this label size.` : null,
  ].filter((w): w is string => !!w);
  const where = scopeKey === 'selected' ? 'the selected devices' : (scopeRack?.name ?? scopeArea?.name ?? (racks.length ? 'your racks' : 'this project'));
  const sheets = stock.kind === 'sheet' ? ` on ${plural(job.pages, 'sheet')}` : '';
  const custom = (p: Partial<CustomSheet>) => patch({ custom: { ...cfg.custom, ...p } });

  return (
    <div className={shell.overlay} onClick={onClose}>
      <div
        {...dialogProps}
        className={shell.dialog}
        style={{ width: 'min(1040px, 100%)', height: 'min(780px, calc(92vh / var(--ui-zoom, 1)))', maxHeight: 'calc(92vh / var(--ui-zoom, 1))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={shell.head}>
          <h2 id={titleId}>Print labels</h2>
          <button className={shell.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>

        <div className={styles.main}>
          <div className={styles.controls}>
            <div className={styles.kinds} role="group" aria-label="What to label">
              {KINDS.map((k) => (
                <button key={k.key} type="button" aria-pressed={kind === k.key} className={kind === k.key ? styles.on : ''} onClick={() => { patch({ kind: k.key }); freshSheet(); }}>
                  {k.label}
                  <small>{all[k.key].length.toLocaleString()}</small>
                </button>
              ))}
            </div>

            <Field label="Print" htmlFor={`${uid}-scope`}>
              <select id={`${uid}-scope`} value={scopeRack || scopeArea || scopeKey === 'selected' ? scopeKey : 'all'} onChange={(e) => { setScopeKey(e.target.value); setPageIndex(0); }}>
                <option value="all">All racks ({racks.length})</option>
                {areas.length > 0 && (
                  <optgroup label="One room">
                    {areas.map((a) => <option key={areaKey(a)} value={`area:${areaKey(a)}`}>{a.name}</option>)}
                  </optgroup>
                )}
                {racks.length > 0 && (
                  <optgroup label="One rack">
                    {racks.map((r) => <option key={r.id} value={`rack:${r.id}`}>{r.name}</option>)}
                  </optgroup>
                )}
                <option value="selected" disabled={selected.size === 0}>Selected devices ({selected.size})</option>
              </select>
            </Field>

            <Field label="Label stock" htmlFor={`${uid}-stock`}>
              <select id={`${uid}-stock`} value={cfg.stock[kind]} onChange={(e) => { patch({ stock: { ...cfg.stock, [kind]: e.target.value } }); freshSheet(); }}>
                {(['A4', 'Letter'] as const).map((page) => (
                  <optgroup key={page} label={`${page} sheets`}>
                    {SHEETS.filter((s) => s.page === page).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.note}</option>)}
                  </optgroup>
                ))}
                <optgroup label="Label printer tape">
                  {TAPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </optgroup>
                <optgroup label="Other">
                  <option value="custom">My own sheet…</option>
                </optgroup>
              </select>
            </Field>

            {cfg.stock[kind] === 'custom' && (
              <fieldset className={styles.custom}>
                <legend>Sheet measurements</legend>
                <label>Paper
                  <select value={cfg.custom.page} onChange={(e) => custom({ page: e.target.value === 'Letter' ? 'Letter' : 'A4' })}>
                    <option value="A4">A4</option>
                    <option value="Letter">Letter</option>
                  </select>
                </label>
                <span />
                <label>Across<NumberField value={cfg.custom.cols} min={1} max={20} onChange={(v) => custom({ cols: v })} /></label>
                <label>Down<NumberField value={cfg.custom.rows} min={1} max={60} onChange={(v) => custom({ rows: v })} /></label>
                <label>Label width<NumberField value={cfg.custom.labelW} min={8} max={210} step={0.1} unit="mm" onChange={(v) => custom({ labelW: v })} /></label>
                <label>Label height<NumberField value={cfg.custom.labelH} min={5} max={290} step={0.1} unit="mm" onChange={(v) => custom({ labelH: v })} /></label>
                <label>Left margin<NumberField value={cfg.custom.left} min={0} max={100} step={0.1} unit="mm" onChange={(v) => custom({ left: v })} /></label>
                <label>Top margin<NumberField value={cfg.custom.top} min={0} max={100} step={0.1} unit="mm" onChange={(v) => custom({ top: v })} /></label>
                <label>Gap across<NumberField value={cfg.custom.gapX} min={0} max={50} step={0.1} unit="mm" onChange={(v) => custom({ gapX: v })} /></label>
                <label>Gap down<NumberField value={cfg.custom.gapY} min={0} max={50} step={0.1} unit="mm" onChange={(v) => custom({ gapY: v })} /></label>
              </fieldset>
            )}

            <div className={styles.pair}>
              {stock.kind === 'sheet' ? (
                <Field label="Start at label" htmlFor={`${uid}-start`}>
                  <NumberField id={`${uid}-start`} value={startAt} min={1} max={perPage} unit={`of ${perPage}`} onChange={setStart} />
                </Field>
              ) : (
                <Field label="Length" htmlFor={`${uid}-len`}>
                  <span className={styles.inline}>
                    <select id={`${uid}-len`} value={cfg.tapeLength === 'auto' ? 'auto' : 'fixed'} onChange={(e) => patch({ tapeLength: e.target.value === 'auto' ? 'auto' : 50 })}>
                      <option value="auto">Fit text</option>
                      <option value="fixed">Fixed</option>
                    </select>
                    {cfg.tapeLength !== 'auto' && (
                      <NumberField ariaLabel="Label length in millimetres" value={cfg.tapeLength} min={10} max={300} unit="mm" onChange={(v) => patch({ tapeLength: v })} />
                    )}
                  </span>
                </Field>
              )}
              <Field label="Copies" htmlFor={`${uid}-copies`}>
                <NumberField id={`${uid}-copies`} value={cfg.copies} min={1} max={20} unit={COPY_UNIT[kind]} onChange={(v) => patch({ copies: v })} />
              </Field>
            </div>

            {kind === 'cables' && (
              <>
                <div className={styles.pair}>
                  <Field label="Shape">
                    <Segmented label="Label shape" value={cfg.style} options={[{ key: 'flat', label: 'Flat' }, { key: 'flag', label: 'Flag' }]} onChange={(style) => patch({ style })} />
                  </Field>
                  {flag ? (
                    <Field label="Cable thickness" htmlFor={`${uid}-dia`}>
                      <NumberField id={`${uid}-dia`} value={cfg.cableDia} min={1} max={30} step={0.5} unit="mm" onChange={(v) => patch({ cableDia: v })} />
                    </Field>
                  ) : <span />}
                </div>
                {flag && <p className={styles.hint}>Folds around the cable and sticks to itself, with the same text on both faces.</p>}
                {scope.kind !== 'all' && (
                  <Field label="Cable ends">
                    <Segmented label="Cable ends" value={cfg.ends} options={[{ key: 'both', label: 'Both ends' }, { key: 'scope', label: scopeRack ? 'In this rack' : scopeArea ? 'In this room' : 'At the selection' }]} onChange={(ends) => patch({ ends })} />
                  </Field>
                )}
              </>
            )}

            <fieldset className={styles.checks}>
              <legend>Show</legend>
              {FIELD_CHOICES[kind].map((f) => (
                <label key={f.key}>
                  <input type="checkbox" checked={cfg.fields[f.key]} onChange={(e) => setField(f.key, e.target.checked)} />
                  {f.label}
                </label>
              ))}
              <label title="Holds the full path as plain text, such as HQ/28/RK001/SW01/Gi1/0/13. No web link.">
                <input type="checkbox" checked={cfg.fields.qr} onChange={(e) => setField('qr', e.target.checked)} />
                QR code
              </label>
              {hasPicture(brand) && (
                <label>
                  <input type="checkbox" checked={cfg.fields.logo} onChange={(e) => setField('logo', e.target.checked)} />
                  Logo
                </label>
              )}
            </fieldset>
            {cfg.fields.qr && <p className={styles.hint}>The code holds the full path as plain text. It is not a link.</p>}
            {kind === 'ports' && (
              <label className={styles.check}>
                <input type="checkbox" checked={cfg.fields.unused} onChange={(e) => setField('unused', e.target.checked)} />
                Include ports with no cable
              </label>
            )}

            {stock.kind === 'sheet' && (
              <details className={styles.align} open={cfg.nudgeX !== 0 || cfg.nudgeY !== 0 || undefined}>
                <summary>Printer alignment</summary>
                <p className={styles.hint}>If print lands off the labels, measure how far and shift it back.</p>
                <div className={styles.pair}>
                  <Field label="Move right" htmlFor={`${uid}-nx`}>
                    <NumberField id={`${uid}-nx`} value={cfg.nudgeX} min={-10} max={10} step={0.1} unit="mm" onChange={(v) => patch({ nudgeX: v })} />
                  </Field>
                  <Field label="Move down" htmlFor={`${uid}-ny`}>
                    <NumberField id={`${uid}-ny`} value={cfg.nudgeY} min={-10} max={10} step={0.1} unit="mm" onChange={(v) => patch({ nudgeY: v })} />
                  </Field>
                </div>
              </details>
            )}
          </div>

          <div className={styles.preview} role="region" aria-label="Preview">
            {items.length === 0 ? (
              <div className={styles.empty}>
                <NexIcon name={kind === 'cables' ? 'plug' : 'rack'} />
                <b>No {kindInfo.many} in {where}</b>
                <span>
                  {kind === 'cables'
                    ? 'Connect some ports in the Rack designer and their labels appear here.'
                    : kind === 'ports'
                      ? 'Mount a patch panel in a rack, or tick “Include ports with no cable”.'
                      : 'Mount a device in a rack, or select one on the diagram.'}
                </span>
              </div>
            ) : (
              <>
                {stock.kind === 'sheet' && closeUp && (
                  <div className={styles.closeUp}>
                    <LabelPiece label={closeUp} qr={qr} scale={Math.min(8, 300 / closeUp.w, 116 / closeUp.h)} />
                    <span className={styles.caption}>Close-up · {Math.round(closeUp.w * 10) / 10} × {Math.round(closeUp.h * 10) / 10} mm</span>
                  </div>
                )}
                <div className={styles.bar}>
                  <div className={styles.pager}>
                    <button type="button" aria-label="Previous" disabled={view === 0} onClick={() => setPageIndex(view - 1)}>‹</button>
                    <span aria-live="polite">
                      {stock.kind === 'sheet'
                        ? `Sheet ${view + 1} of ${views}`
                        : `Labels ${view * step + 1}-${Math.min(job.total, (view + 1) * step)} of ${job.total.toLocaleString()}`}
                    </span>
                    <button type="button" aria-label="Next" disabled={view >= views - 1} onClick={() => setPageIndex(view + 1)}>›</button>
                  </div>
                  {stock.kind === 'sheet' && view === 0 && <span className={styles.tip}>Part-used sheet? Click the first free label.</span>}
                  <Segmented label="Preview size" value={zoom} options={[{ key: 'fit', label: 'Fit' }, { key: '1', label: '100%' }, { key: '2', label: '200%' }]} onChange={setZoom} />
                </div>
                <div className={styles.stage} ref={stageRef} tabIndex={0} aria-label="Label preview, scrollable">
                  {stock.kind === 'sheet'
                    ? sheetPage && (
                        <SheetPreview stock={stock} page={sheetPage} first={view === 0} start={startAt} scale={scale} qr={qr} onStart={setStart} onHover={setHover} />
                      )
                    : (
                        <ul className={styles.tapes}>
                          {shownPages.map((p, i) => (
                            <li key={i}>
                              <LabelPiece label={p.labels[0]!} qr={qr} scale={scale} tape />
                              <span className={styles.caption}>{p.w} mm</span>
                            </li>
                          ))}
                        </ul>
                      )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className={styles.foot}>
          <div className={styles.status} role="status">
            {note ? (
              <span className={note.tone === 'error' ? styles.error : styles.ok}><NexIcon name={note.tone === 'error' ? 'warning' : 'check'} />{note.text}</span>
            ) : (
              warnings.map((w) => <span key={w} className={styles.warn}><NexIcon name="warning" />{w}</span>)
            )}
            {items.length > 0 && (
              <span className={styles.count} data-testid="label-count">
                <b>{plural(job.total, 'label')}{sheets}</b>
                {job.nextFree && <> · next free label: {job.nextFree}</>}
                {unlabelled > 0 && <> · {plural(unlabelled, 'cable has', 'cables have')} no label text</>}
                {' '}· print at 100%, not “fit to page”
              </span>
            )}
          </div>
          <button className={shell.btn} onClick={() => void run('print')} disabled={busy || job.total === 0 || !!problem}>Print…</button>
          <button className={`${shell.btn} ${shell.primary}`} onClick={() => void run('pdf')} disabled={busy || job.total === 0 || !!problem}>
            {busy ? 'Working…' : 'Download PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
