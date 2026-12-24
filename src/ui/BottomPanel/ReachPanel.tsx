import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { defaultDeviceName } from '@/model/schema';
import type { Device } from '@/model/types';
import {
  REACH_SCOPE_NOTE,
  traceReachability,
  type ReachCheck,
  type ReachLevel,
  type ReachVerdict,
} from '@/sim/reachability';
import { usePathStore, type PathEnd } from '@/canvas/path/pathStore';
import { NexIcon } from '@/ui/icons/NexIcon';
import { ComboBox } from '../Inspector/ComboBox';
import styles from './ReachPanel.module.css';

/**
 * Path check tab: "can A reach B?". All the answering is done by traceReachability;
 * this component only picks the two ends (from a list, or by clicking devices on the
 * canvas), shows the result, and hands the route to the canvas to draw. Pickers reuse the Inspector ComboBox over unique option labels
 * ("Name · IP · type"); duplicates get a " (#2)" suffix so every label maps to one id.
 */

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const EXAMPLE_DEVICE_CAP = 2000;

const VERDICT: Record<ReachVerdict, { label: string; icon: string; cls: string }> = {
  reachable: { label: 'Reachable', icon: '✓', cls: 'ok' },
  likely: { label: 'Likely', icon: '≈', cls: 'warn' },
  blocked: { label: 'Blocked', icon: '✕', cls: 'err' },
  'no-path': { label: 'No path', icon: '∅', cls: 'err' },
};

const LEVEL: Record<ReachLevel, { icon: string; cls: string; word: string }> = {
  fail: { icon: '✕', cls: 'err', word: 'Problem' },
  warn: { icon: '!', cls: 'warn', word: 'Warning' },
  info: { icon: 'i', cls: 'info', word: 'Note' },
  ok: { icon: '✓', cls: 'ok', word: 'OK' },
};
const LEVEL_ORDER: ReachLevel[] = ['fail', 'warn', 'info', 'ok'];

const nameOf = (d: Device) => d.name.trim() || defaultDeviceName(d.type);

function ipOf(d: Device): string {
  return d.managementIp?.trim() || d.interfaces?.find((i) => i.ip?.trim())?.ip?.trim() || '';
}

interface Option {
  id: string;
  label: string;
}

/** Sorted devices with unique, human-readable labels. */
function buildOptions(devices: readonly Device[]): Option[] {
  const sorted = [...devices].sort(
    (a, b) => collator.compare(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1),
  );
  const seen = new Map<string, number>();
  return sorted.map((d) => {
    const parts = [nameOf(d), ipOf(d), d.role?.trim() || defaultDeviceName(d.type)].filter(Boolean);
    const base = parts.join(' · ');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { id: d.id, label: n === 1 ? base : `${base} (#${n})` };
  });
}

/** Deterministic "interesting" pair: the farthest device (by hops) from the first end-user. */
function examplePair(
  options: readonly Option[],
  devices: ReadonlyMap<string, Device>,
  links: readonly { sourceId: string; targetId: string }[],
): [string, string] | null {
  if (devices.size < 2 || devices.size > EXAMPLE_DEVICE_CAP) return null;
  const adj = new Map<string, string[]>();
  for (const l of links) {
    if (l.sourceId === l.targetId || !devices.has(l.sourceId) || !devices.has(l.targetId)) continue;
    (adj.get(l.sourceId) ?? adj.set(l.sourceId, []).get(l.sourceId)!).push(l.targetId);
    (adj.get(l.targetId) ?? adj.set(l.targetId, []).get(l.targetId)!).push(l.sourceId);
  }
  const linked = options.filter((o) => adj.has(o.id));
  if (linked.length < 2) return null;
  const start =
    linked.find((o) => devices.get(o.id)?.type === 'end-user') ?? (linked[0] as Option);
  const dist = new Map<string, number>([[start.id, 0]]);
  const queue = [start.id];
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h]!;
    for (const v of adj.get(u) ?? []) {
      if (dist.has(v)) continue;
      dist.set(v, dist.get(u)! + 1);
      queue.push(v);
    }
  }
  let best: string | null = null;
  let bestD = 0;
  for (const o of options) {
    const d = dist.get(o.id) ?? 0;
    if (d > bestD) {
      best = o.id;
      bestD = d;
    }
  }
  return best ? [start.id, best] : null;
}

interface PickerProps {
  label: string;
  /** The chosen device id, or '' for none. */
  value: string;
  options: readonly Option[];
  selectedId: string | null;
  onPick: (id: string) => void;
  /** Waiting for a click on the canvas to choose this end. */
  picking: boolean;
  onPickOnCanvas: () => void;
}

function DevicePicker({ label, value, options, selectedId, onPick, picking, onPickOnCanvas }: PickerProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const current = options.find((o) => o.id === value);
  const labels = useMemo(() => options.map((o) => o.label), [options]);

  const setBoth = (v: string | null) => {
    draftRef.current = v;
    setDraft(v);
  };
  const onChange = (text: string) => {
    const exact = options.find((o) => o.label.toLowerCase() === text.trim().toLowerCase());
    if (exact) {
      setBoth(null);
      onPick(exact.id);
    } else setBoth(text);
  };
  const onCommit = useCallback(() => {
    const text = draftRef.current;
    if (text === null) return;
    const q = text.trim().toLowerCase();
    if (!q) onPick('');
    else {
      const hits = options.filter((o) => o.label.toLowerCase().includes(q));
      if (hits.length === 1) onPick(hits[0]!.id);
    }
    draftRef.current = null;
    setDraft(null);
  }, [options, onPick]);

  return (
    <div className={styles.pickerRow}>
      <span className={styles.pickerLabel} aria-hidden="true">
        {label}
      </span>
      <div className={styles.pickerField}>
        <ComboBox
          value={draft ?? current?.label ?? ''}
          options={labels}
          placeholder="Search name, IP or role"
          ariaLabel={`${label} device`}
          onChange={onChange}
          onCommit={onCommit}
        />
      </div>
      <button
        type="button"
        className={`${styles.pickBtn} ${picking ? styles.picking : ''}`}
        onClick={onPickOnCanvas}
        aria-pressed={picking}
        aria-label={`Pick ${label} on the canvas`}
        title={picking ? 'Click a device on the canvas, or press again to cancel' : `Pick ${label} on the canvas`}
      >
        <NexIcon name="target" />
      </button>
      {selectedId && selectedId !== value && (
        <button
          type="button"
          className={styles.smallBtn}
          onClick={() => onPick(selectedId)}
          aria-label={`Use the selected device as ${label}`}
        >
          use selected
        </button>
      )}
    </div>
  );
}

export function ReachPanel() {
  const rev = useProjectStore((s) => s.rev);
  const selection = useProjectStore((s) => s.selection);
  const select = useProjectStore((s) => s.select);
  const focusObject = useProjectStore((s) => s.focusObject);

  const model = useMemo(() => {
    const st = useProjectStore.getState();
    const devices = st.devicesAll();
    return {
      devices,
      byId: new Map(devices.map((d) => [d.id, d] as const)),
      links: st.linksAll(),
      subnets: st.subnetsAll(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rev` is the model-change signal
  }, [rev]);

  const options = useMemo(() => buildOptions(model.devices), [model.devices]);

  const selectedDevices = useMemo(
    () => [...selection].filter((id) => model.byId.has(id)),
    [selection, model.byId],
  );

  const [fromId, setFromId] = useState(() => {
    const ids = [...useProjectStore.getState().selection].filter((id) =>
      useProjectStore.getState().devicesAll().some((d) => d.id === id),
    );
    return ids.length === 2 ? ids[0]! : '';
  });
  const [toId, setToId] = useState(() => {
    const ids = [...useProjectStore.getState().selection].filter((id) =>
      useProjectStore.getState().devicesAll().some((d) => d.id === id),
    );
    return ids.length === 2 ? ids[1]! : '';
  });

  // A deleted device clears its picker.
  useEffect(() => {
    if (fromId && !model.byId.has(fromId)) setFromId('');
    if (toId && !model.byId.has(toId)) setToId('');
  }, [fromId, toId, model.byId]);

  const result = useMemo(
    () =>
      fromId && toId && model.byId.has(fromId) && model.byId.has(toId)
        ? traceReachability(fromId, toId, model)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `model` is rebuilt exactly when rev changes
    [fromId, toId, model],
  );

  // The canvas draws the answer while this tab is open.
  const setRoute = usePathStore((s) => s.setRoute);
  useEffect(() => {
    setRoute(
      result && result.hops.length > 1
        ? { verdict: result.verdict, deviceIds: result.hops.map((h) => h.deviceId), linkIds: result.linkIds }
        : null,
    );
  }, [result, setRoute]);
  useEffect(
    () => () => {
      usePathStore.getState().setRoute(null);
      usePathStore.getState().stopPick();
    },
    [],
  );

  const picking = usePathStore((s) => s.picking);
  // Picking one end moves on to the other when that one is still open.
  const chosen = useRef({ from: '', to: '' });
  chosen.current = { from: fromId, to: toId };
  const pickOnCanvas = (end: PathEnd) => {
    const { picking: now, startPick, stopPick } = usePathStore.getState();
    if (now === end) return stopPick();
    startPick(end, (at, id) => {
      (at === 'from' ? setFromId : setToId)(id);
      chosen.current = { ...chosen.current, [at]: id };
      return at === 'from' && !chosen.current.to ? 'to' : at === 'to' && !chosen.current.from ? 'from' : null;
    });
  };

  const example = useMemo(
    () => examplePair(options, model.byId, model.links),
    [options, model.byId, model.links],
  );

  const lone = selectedDevices.length === 1 ? selectedDevices[0]! : null;
  const checks = useMemo(() => {
    const out = new Map<ReachLevel, ReachCheck[]>();
    for (const c of result?.checks ?? []) out.set(c.level, [...(out.get(c.level) ?? []), c]);
    return out;
  }, [result]);

  const showOnCanvas = () => {
    if (!result) return;
    select([...new Set([...result.hops.map((h) => h.deviceId), ...result.linkIds])]);
  };

  const v = result ? VERDICT[result.verdict] : null;
  // A device traced to itself isn't a finding, so it gets no verdict badge.
  const sameDevice = !!fromId && fromId === toId;

  return (
    <div className={styles.reach} data-testid="reach-panel">
      <section className={styles.question} aria-label="Path question">
        <DevicePicker label="From" value={fromId} options={options} selectedId={lone} onPick={setFromId} picking={picking === 'from'} onPickOnCanvas={() => pickOnCanvas('from')} />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.smallBtn}
            onClick={() => {
              setFromId(toId);
              setToId(fromId);
            }}
            aria-label="Swap From and To"
            title="Swap From and To"
          >
            ⇄ Swap
          </button>
          {selectedDevices.length === 2 && (
            <button
              type="button"
              className={styles.smallBtn}
              onClick={() => {
                setFromId(selectedDevices[0]!);
                setToId(selectedDevices[1]!);
              }}
            >
              Use selection
            </button>
          )}
        </div>
        <DevicePicker label="To" value={toId} options={options} selectedId={lone} onPick={setToId} picking={picking === 'to'} onPickOnCanvas={() => pickOnCanvas('to')} />
      </section>

      <section className={styles.answer} aria-label="Path answer">
        {!result || !v ? (
          <div className={styles.empty}>
            <p>
              Pick two devices to see whether traffic could get from one to the other, which way
              it would go, and what might stop it.
            </p>
            <div className={styles.emptyActions}>
              <button type="button" className={styles.smallBtn} onClick={() => pickOnCanvas(fromId ? 'to' : 'from')}>
                Pick on the canvas
              </button>
              {example && (
                <button
                  type="button"
                  className={styles.smallBtn}
                  onClick={() => {
                    setFromId(example[0]);
                    setToId(example[1]);
                  }}
                >
                  Try an example
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className={styles.verdictRow} role="status" aria-live="polite">
              {!sameDevice && (
                <span className={`${styles.badge} ${styles[v.cls]}`}>
                  <span aria-hidden="true">{v.icon}</span> {v.label}
                </span>
              )}
              <span className={styles.headline}>{result.headline}</span>
            </div>

            {result.hops.length > 0 && (
              <div className={styles.trailRow}>
                <ol className={styles.trail} aria-label="Path">
                  {result.hops.map((h, k) => {
                    const next = result.hops[k + 1];
                    return (
                      <li key={`${h.deviceId}-${k}`} className={styles.hop}>
                        {h.inPort && <span className={styles.port}>[{h.inPort}]</span>}
                        <button
                          type="button"
                          className={styles.chip}
                          onClick={() => focusObject(h.deviceId)}
                          title="Show on the canvas"
                        >
                          {h.name}
                          {h.routes && (
                            <span
                              className={styles.routes}
                              role="img"
                              aria-label="routes between networks"
                              title="Routes between networks"
                            >
                              routes
                            </span>
                          )}
                        </button>
                        {next?.outPort && <span className={styles.port}>[{next.outPort}]</span>}
                        {next && (
                          <span className={styles.arrow} aria-hidden="true">
                            →
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <button type="button" className={styles.smallBtn} onClick={showOnCanvas}>
                  Select route
                </button>
              </div>
            )}

            {LEVEL_ORDER.map((lvl) => {
              const list = checks.get(lvl);
              if (!list?.length) return null;
              return (
                <ul key={lvl} className={styles.checks} aria-label={`${LEVEL[lvl].word} checks`}>
                  {list.map((c, i) => (
                    <li key={`${c.code}-${i}`} className={styles.check}>
                      <span
                        className={`${styles.level} ${styles[LEVEL[lvl].cls]}`}
                        role="img"
                        aria-label={LEVEL[lvl].word}
                      >
                        {LEVEL[lvl].icon}
                      </span>
                      {c.objectIds.length > 0 ? (
                        <button
                          type="button"
                          className={styles.checkBtn}
                          onClick={() => select(c.objectIds)}
                          title="Select what this is about"
                        >
                          {c.text}
                        </button>
                      ) : (
                        <span>{c.text}</span>
                      )}
                    </li>
                  ))}
                </ul>
              );
            })}

            {result.hops.length > 1 && (
              <p className={styles.muted}>
                {result.disjointPaths >= 2
                  ? `${result.disjointPaths} independent paths`
                  : result.disjointPaths === 1
                    ? 'Only one path'
                    : ''}
              </p>
            )}
          </>
        )}
        <p className={styles.fine}>{REACH_SCOPE_NOTE}</p>
      </section>
    </div>
  );
}
