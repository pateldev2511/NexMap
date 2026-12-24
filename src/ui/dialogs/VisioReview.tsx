import { useEffect, useMemo, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { DEVICE_TYPES, defaultDeviceName } from '@/model/schema';
import { deviceVisual } from '@/canvas/deviceVisuals';
import type { DeviceType } from '@/model/types';
import { planVisio, type StencilChoice, type VisioFile, type VisioPage, type VisioPlan } from '@/io/import/visioImport';
import { WarningLine } from './WarningLine';
import shared from './ImportDialog.module.css';
import styles from './VisioReview.module.css';

const PLAIN = 'Drawn shapes';
const TYPES = [...DEVICE_TYPES].sort((a, b) => defaultDeviceName(a).localeCompare(defaultDeviceName(b)));
const s = (n: number) => (n === 1 ? '' : 's');

/** Choose pages and check what each stencil becomes before a Visio drawing is imported. */
export default function VisioReview({
  name,
  file,
  onPlan,
}: {
  name: string;
  file: VisioFile;
  onPlan: (plan: VisioPlan) => void;
}) {
  const [pages, setPages] = useState<ReadonlySet<string>>(() => {
    // Backgrounds are titles and borders repeated behind every page.
    const wanted = file.pages.filter((p) => !p.background && p.shapes.length > 0);
    return new Set((wanted.length ? wanted : file.pages).map((p) => p.id));
  });
  const [stencils, setStencils] = useState<Record<string, StencilChoice>>({});
  const [notes, setNotes] = useState(true);

  const plan = useMemo(() => {
    const st = useProjectStore.getState();
    const boxes = [...st.devicesAll(), ...st.objectsAll()];
    const origin = boxes.length
      ? {
          x: boxes.reduce((m, b) => Math.min(m, b.x), Infinity),
          y: boxes.reduce((m, b) => Math.max(m, b.y + b.height), -Infinity) + 90,
        }
      : { x: 80, y: 80 };
    return planVisio(file, { pages, stencils, notes, layerId: st.defaultLayerId(), origin });
  }, [file, pages, stencils, notes]);
  useEffect(() => onPlan(plan), [onPlan, plan]);

  const names = useMemo(() => {
    const have = new Set(useProjectStore.getState().devicesAll().map((d) => d.name.trim().toLowerCase()));
    return plan.devices.filter((d) => have.has(d.name.trim().toLowerCase())).length;
  }, [plan]);

  const rows = useMemo(() => {
    const m = new Map<string, { count: number; types: Set<DeviceType>; known: boolean; sample: string }>();
    for (const p of file.pages) {
      if (!pages.has(p.id)) continue;
      for (const d of p.shapes) {
        if (d.kind !== 'device') continue;
        const row = m.get(d.master) ?? { count: 0, types: new Set(), known: d.known, sample: d.name };
        row.count++;
        row.types.add(d.type);
        m.set(d.master, row);
      }
    }
    return [...m].sort((a, b) => Number(a[1].known) - Number(b[1].known) || b[1].count - a[1].count);
  }, [file, pages]);

  const toggle = (id: string, on: boolean) => {
    const next = new Set(pages);
    if (on) next.add(id);
    else next.delete(id);
    setPages(next);
  };
  const pictures = plan.objects.length;
  const tips = [
    ...file.warnings,
    plan.loose > 0
      ? `${plan.loose} line${s(plan.loose)} ${plan.loose === 1 ? "isn't" : "aren't"} glued in the drawing, so ${plan.loose === 1 ? 'it was' : 'they were'} joined to the shape${s(plan.loose)} ${plan.loose === 1 ? 'it touches' : 'they touch'}.`
      : '',
    plan.dangling > 0 ? `${plan.dangling} connector${s(plan.dangling)} with a loose end ${plan.dangling === 1 ? 'is' : 'are'} left out.` : '',
    plan.cut > 0 ? `${plan.cut.toLocaleString('en-US')} shapes are over the limit and left out. Import fewer pages at a time.` : '',
    names > 0
      ? `${names} of these names already exist in your design. They will be added as separate devices.`
      : '',
  ].filter(Boolean);

  return (
    <>
      <div className={shared.summary}>
        <strong>{name}</strong> — will import <strong>{plan.devices.length}</strong> device{s(plan.devices.length)} and{' '}
        <strong>{plan.links.length}</strong> link{s(plan.links.length)}
        {pictures > 0 && (
          <>
            , with <strong>{pictures}</strong> frame{s(pictures)} and note{s(pictures)}
          </>
        )}
        .
      </div>
      {tips.length > 0 && (
        <div className={shared.warnings}>
          {tips.slice(0, 30).map((t, i) => (
            <WarningLine key={i} text={t} />
          ))}
        </div>
      )}

      <section aria-label="Pages" className={styles.block}>
        <div className={styles.blockHead}>
          <h3 className={styles.title}>Pages</h3>
          {file.pages.length > 2 && (
            <span className={styles.quick}>
              <button type="button" className={shared.linkBtn} onClick={() => setPages(new Set(file.pages.map((p) => p.id)))}>
                All
              </button>
              <button type="button" className={shared.linkBtn} onClick={() => setPages(new Set())}>
                None
              </button>
            </span>
          )}
        </div>
        <div className={styles.pages}>
          {file.pages.map((p) => {
            const on = pages.has(p.id);
            const n = p.shapes.filter((x) => x.kind === 'device').length;
            return (
              <label key={p.id} className={`${styles.page} ${on ? styles.on : ''}`}>
                <Thumb page={p} />
                <span className={styles.pageName}>
                  <input type="checkbox" checked={on} aria-label={p.name} onChange={(e) => toggle(p.id, e.target.checked)} />
                  <span title={p.name}>{p.name}</span>
                </span>
                <span className={styles.muted}>
                  {p.background ? 'Background' : `${n} device${s(n)}, ${p.links.length} link${s(p.links.length)}`}
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {rows.length > 0 && (
        <section aria-label="Shapes" className={styles.block}>
          <h3 className={styles.title}>What the shapes are</h3>
          <div className={styles.stencils}>
            {rows.map(([master, r]) => {
              const only = r.types.size === 1 ? [...r.types][0]! : undefined;
              const label = master || PLAIN;
              return (
                <div key={master} className={styles.stencil}>
                  <span className={styles.stencilName} title={r.known ? label : `${label}, for example “${r.sample}”`}>
                    {label} <span className={styles.muted}>× {r.count}</span>
                  </span>
                  <select
                    className={styles.select}
                    aria-label={`${label} become`}
                    value={(Object.hasOwn(stencils, master) && stencils[master]) || 'auto'}
                    onChange={(e) => setStencils((m) => ({ ...m, [master]: e.target.value as StencilChoice }))}
                  >
                    <option value="auto">
                      {only ? (only === 'generic' ? 'Generic device' : defaultDeviceName(only)) : 'Decide from the text'}
                    </option>
                    <option value="skip">Leave out</option>
                    <optgroup label="Always">
                      {TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t === 'generic' ? 'Generic device' : defaultDeviceName(t)}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <label className={styles.option}>
        <input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} />
        Bring in frames and text as zones and notes
      </label>
    </>
  );
}

const W = 150;
const H = 84;
const PAD = 8;

/** A tiny map of the page, so pages are told apart by their shape and not just their name. */
function Thumb({ page }: { page: VisioPage }) {
  const art = useMemo(() => {
    const shapes = page.shapes.slice(0, 600);
    if (!shapes.length) return null;
    const x0 = Math.min(...shapes.map((d) => d.x - d.w / 2));
    const x1 = Math.max(...shapes.map((d) => d.x + d.w / 2));
    const y0 = Math.min(...shapes.map((d) => d.y - d.h / 2));
    const y1 = Math.max(...shapes.map((d) => d.y + d.h / 2));
    const k = Math.min((W - PAD * 2) / Math.max(x1 - x0, 0.1), (H - PAD * 2) / Math.max(y1 - y0, 0.1));
    const ox = (W - (x1 - x0) * k) / 2;
    const oy = (H - (y1 - y0) * k) / 2;
    const at = (d: { x: number; y: number }) => ({ x: ox + (d.x - x0) * k, y: oy + (d.y - y0) * k });
    const pos = new Map(shapes.map((d) => [d.id, at(d)]));
    return { shapes, k, at, pos };
  }, [page]);
  return (
    <svg className={styles.thumb} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      {art && (
        <>
          {art.shapes
            .filter((d) => d.kind === 'zone')
            .map((d) => {
              const p = art.at(d);
              return (
                <rect
                  key={d.id}
                  className={styles.zone}
                  x={p.x - (d.w * art.k) / 2}
                  y={p.y - (d.h * art.k) / 2}
                  width={d.w * art.k}
                  height={d.h * art.k}
                  rx={2}
                />
              );
            })}
          {art.shapes
            .filter((d) => d.kind === 'note')
            .map((d) => {
              const p = art.at(d);
              return <rect key={d.id} className={styles.note} x={p.x - 7} y={p.y - 1.2} width={14} height={2.4} rx={1.2} />;
            })}
          {page.links.slice(0, 800).map((l, i) => {
            const a = art.pos.get(l.a);
            const b = art.pos.get(l.b);
            return a && b && <line key={i} className={styles.wire} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
          })}
          {art.shapes
            .filter((d) => d.kind === 'device')
            .map((d) => {
              const p = art.at(d);
              const r = Math.max(2, Math.min(5, (Math.min(d.w, d.h) * art.k) / 2));
              return <rect key={d.id} x={p.x - r * 1.3} y={p.y - r} width={r * 2.6} height={r * 2} rx={1} fill={deviceVisual(d.type).accent} />;
            })}
        </>
      )}
    </svg>
  );
}
