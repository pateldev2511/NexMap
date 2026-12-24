import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Device, Link } from '@/model/types';
import type { VlanLook } from '@/model/vlanLook';
import { NO_TAG, type GroupTag } from '@/model/colourBy';
import type { Projection } from '@/store/projectStore';
import { useCardOptions, useSetting } from '@/lib/settings';
import { deriveLinkStroke, pairKey, signalColor, type StrokeHealth } from './connector';
import { bundleArt, bundles, placeLabels, solidBoxes, type BundleArt, type LabelBox, type LinkArt, type LinkArtOptions } from './linkArt';
import { canvasLinkOptions } from './linkScene';
import { stripes } from './colour/tagArt';
import colourStyles from './colour/Colour.module.css';
import styles from './Canvas.module.css';

/** Every flowing link repaints every frame, moving or not; a big design can't afford that. */
const MAX_FLOWING_LINKS = 40;
/** Past this many, cables lose their highlight: too small to see, and one path less each. */
const MAX_GLOSSY_LINKS = 150;

/** Up to this many bundles, every label is placed again on every frame of a drag. */
const MAX_PLACED_LIVE = 60;

/** Deterministic per-link phase offset (ms) so the flowing signal packets don't pulse in lockstep. */
function flowPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0x3ff;
  return -(h * 2); // negative delay → already mid-cycle on first paint
}

interface LinkViewProps {
  link: Link;
  art: LinkArt;
  /** The only connection between its two devices. */
  sole: boolean;
  sel: boolean;
  dimmed: boolean;
  flows: boolean;
  glossy: boolean;
  health: StrokeHealth | null;
  /** "Color by" only: the groups it is in. It replaces the link's own colour, not a health one. */
  tag?: GroupTag;
  onLinkDown: (e: React.PointerEvent, id: string) => void;
}

/** One connection. Memoized on its own drawing, so dragging a device redraws only its cables. */
const LinkView = memo(function LinkView({
  link: l,
  art,
  sole,
  sel,
  dimmed,
  flows,
  glossy,
  health,
  tag,
  onLinkDown,
}: LinkViewProps) {
  const stroke = deriveLinkStroke(tag ? { ...l, color: undefined } : l, health, sole);
  // A split connection keeps its VLAN colours, so trouble shows as a glow around it.
  const warning = art.strands.some((s) => s.vlan) && !l.color ? stroke.color : null;
  if (tag?.marks.length === 1) stroke.color ??= `var(--cb-${tag.marks[0]!.hue})`;
  else if (!tag) stroke.color ??= art.color ?? null;
  return (
    <g className={`${styles.cable} ${dimmed ? styles.dimmed : ''}`} data-link={l.id}>
      {tag &&
        stripes(tag.marks).map((s, i) => (
          <path
            key={i}
            className={colourStyles.band}
            d={art.d}
            style={{ stroke: `var(--cb-${s.hue})` }}
            strokeDasharray={s.dash}
            strokeDashoffset={s.offset}
          />
        ))}
      {(sel || warning) && (
        <path className={styles.linkGlow} d={art.d} style={{ strokeWidth: stroke.width + 7, stroke: sel ? undefined : warning! }} />
      )}
      <path className={styles.linkHit} d={art.d} onPointerDown={(e) => onLinkDown(e, l.id)} />
      {art.strands.map((s, i) => {
        const color = s.vlan?.color ?? (sel ? 'var(--accent)' : (stroke.color ?? undefined));
        const width = sel ? s.width + 0.5 : s.width;
        return (
          <g key={i} style={color ? { color } : undefined}>
            {s.shade && <path className={styles.linkShadow} d={s.shade} style={{ strokeWidth: width + 2 }} />}
            <path className={styles.linkCasing} d={s.d} style={{ strokeWidth: width + 3.5 }} />
            <path
              className={`${styles.link} ${sel ? styles.selected : ''}`}
              d={s.d}
              data-strand={s.vlan?.id ?? ''}
              style={{ strokeWidth: width }}
              strokeDasharray={stroke.dashed ? `${width * 2 + 3} ${width + 3.5}` : undefined}
            />
            {flows && <Traffic d={s.d} width={width} color={signalColor({ ...stroke, color: color ?? null }, false)} phase={flowPhase(`${l.id}${i}`)} />}
            {glossy && !stroke.dashed && width >= 2 && (
              <path className={styles.linkGloss} d={s.d} style={{ strokeWidth: width * 0.34 }} />
            )}
            {s.heads && <path className={styles.linkHead} d={s.heads} />}
            {s.plugs.map((p, k) => (
              <circle key={k} className={styles.linkPlug} cx={p.x} cy={p.y} r={p.r} />
            ))}
          </g>
        );
      })}
    </g>
  );
});

/**
 * Traffic on a cable: pulses with a fading tail, running source → target. Three dash patterns
 * on one clock, each shorter and brighter, their front ends level.
 */
function Traffic({ d, width, color, phase }: { d: string; width: number; color: string; phase: number }) {
  return (
    <g className={styles.traffic} style={{ color }}>
      {[
        { len: 20, w: width + 1.4, o: 0.24 },
        { len: 11, w: width + 0.4, o: 0.5 },
        { len: 3.5, w: Math.max(2, width * 0.9), o: 1 },
      ].map((p, i) => (
        <path
          key={i}
          className={`${styles.linkFlow} ${i === 2 ? styles.linkFlowHead : ''}`}
          d={d}
          strokeDasharray={`${p.len} ${72 - p.len}`}
          style={
            { strokeWidth: p.w, strokeOpacity: p.o, animationDelay: `${phase}ms`, '--flow-from': `${p.len - 20}px` } as React.CSSProperties
          }
        />
      ))}
    </g>
  );
}

/** A label or port name. Clicking it is clicking its cable, only easier to hit. */
const LinkLabel = memo(function LinkLabel({
  box,
  sel,
  dimmed,
  onLinkDown,
}: {
  box: LabelBox;
  sel: boolean;
  dimmed: boolean;
  onLinkDown: (e: React.PointerEvent, id: string) => void;
}) {
  const port = box.kind === 'port';
  return (
    <g
      className={`${port ? styles.ifaceLabel : styles.linkLabel} ${sel ? styles.labelSelected : ''} ${dimmed ? styles.labelDimmed : ''}`}
      style={box.color ? { color: box.color } : undefined}
      data-link-label={box.linkId}
      onPointerDown={(e) => onLinkDown(e, box.linkId)}
    >
      {box.leader && (
        <>
          <path className={styles.labelLeader} d={box.leader.d} />
          <circle className={styles.labelDot} cx={box.leader.dot.x} cy={box.leader.dot.y} r={2.8} />
        </>
      )}
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={port ? 3.5 : box.rows.length > 1 ? 7 : box.h / 2} />
      {box.rows.map((row, r) => (
        <text key={r} y={row.y}>
          {row.runs.map((run, i) => (
            <tspan
              key={i}
              x={run.x + (run.chip ? 12 : 0)}
              className={`${run.bold ? styles.labelBold : ''} ${run.muted ? styles.labelMuted : ''} ${run.mono ? styles.labelMono : ''}`}
            >
              {run.text}
            </tspan>
          ))}
        </text>
      ))}
      {box.rows.map((row, r) =>
        row.runs.map(
          (run, i) =>
            run.chip && (
              <rect key={`${r}.${i}`} className={styles.labelChip} x={run.x} y={row.y - 8} width={8} height={8} rx={2.5} style={{ fill: run.chip }} />
            ),
        ),
      )}
    </g>
  );
});

interface LinkLayerProps {
  links: Link[];
  /** On-screen devices: labels keep clear of them. */
  devices: Device[];
  getDevice: (id: string) => Device | undefined;
  selection: ReadonlySet<string>;
  health: StrokeHealth | null;
  projection: Projection;
  vlans: ReadonlyMap<number, VlanLook>;
  tags?: ReadonlyMap<string, GroupTag>;
  lit?: ReadonlySet<string>;
  /** In the whole design, not just in view: zooming in must not switch the flow on. */
  totalLinks: number;
  onLinkDown: (e: React.PointerEvent, id: string) => void;
  /** Drawn over the cables and under their labels. Pass a constant. */
  children?: ReactNode;
}

interface Kept {
  options: LinkArtOptions;
  links: Link[];
  a: Device;
  b: Device;
  art: BundleArt;
}

/**
 * Every connection in view and its label. Memoized (W1c): all props hold identity across
 * viewport frames, so pan and zoom never re-render it. It holds only viewport-invariant
 * geometry; the selected link's handles are scale-dependent and live in Canvas.
 */
export const LinkLayer = memo(function LinkLayer({
  links,
  devices,
  getDevice,
  selection,
  health,
  projection,
  vlans,
  tags,
  lit: litLinks,
  totalLinks,
  onLinkDown,
  children,
}: LinkLayerProps) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __linkLayerRenders?: number }).__linkLayerRenders =
      ((globalThis as { __linkLayerRenders?: number }).__linkLayerRenders ?? 0) + 1;
  }
  const iso = projection === 'iso';
  const interfaces = useSetting('showInterfaces');
  const cards = useCardOptions();
  const options = useMemo(
    () => canvasLinkOptions({ iso, vlans, interfaces, cards }),
    [iso, vlans, interfaces, cards],
  );

  // A bundle is worked out again only when one of its own devices or links changed.
  const kept = useRef(new Map<string, Kept>());
  const next = new Map<string, Kept>();
  const all: BundleArt[] = [];
  for (const [key, group] of bundles(links)) {
    const a = getDevice(group[0]!.sourceId);
    const b = getDevice(group[0]!.targetId);
    if (!a || !b) continue;
    let k = kept.current.get(key);
    if (!k || k.options !== options || k.a !== a || k.b !== b || k.links.length !== group.length || k.links.some((l, i) => l !== group[i]))
      k = { options, links: group, a, b, art: bundleArt(key, group, a, b, options) };
    next.set(key, k);
    all.push(k.art);
  }
  kept.current = next;

  // Dragging in a big design: only the labels on moving cables are placed again, and the rest
  // hold still. Once it stops, everything is placed afresh around where things ended up.
  const placed = useRef<{ art: readonly BundleArt[]; labels: Map<string, LabelBox[]>; partial: boolean }>({ art: [], labels: new Map(), partial: false });
  const [settled, settle] = useState(0);
  const lastSettled = useRef(settled);
  let keep: Map<string, LabelBox[]> | undefined;
  if (all.length > MAX_PLACED_LIVE && settled === lastSettled.current) {
    const same = new Set(placed.current.art);
    keep = new Map();
    for (const b of all) if (same.has(b)) keep.set(b.key, placed.current.labels.get(b.key) ?? []);
    if (keep.size === 0) keep = undefined;
  }
  lastSettled.current = settled;
  const labels = placeLabels(all, () => solidBoxes(devices, options), keep);
  placed.current = { art: all, labels, partial: !!keep };
  useEffect(() => {
    if (!placed.current.partial) return;
    const t = window.setTimeout(() => settle((n) => n + 1), 180);
    return () => window.clearTimeout(t);
  });
  const touchesSelection = (l: Link) => selection.has(l.id) || selection.has(l.sourceId) || selection.has(l.targetId);
  const flowsAll = totalLinks <= MAX_FLOWING_LINKS;
  const flowsSelected =
    !flowsAll && selection.size > 0 && links.filter(touchesSelection).length <= MAX_FLOWING_LINKS;
  // Focus dimming: a link stays lit when it or either of its devices is selected, because
  // those are what the selection connects to.
  const isDim = (l: Link) =>
    !selection.has(l.id) && ((selection.size > 0 && !touchesSelection(l)) || (!!litLinks && !litLinks.has(l.id)));

  return (
    <>
      {links.map((l) => {
        const k = next.get(pairKey(l));
        const art = k?.art.links.get(l.id);
        if (!k || !art) return null;
        return (
          <LinkView
            key={l.id}
            link={l}
            art={art}
            sole={k.links.length === 1}
            sel={selection.has(l.id)}
            dimmed={isDim(l)}
            // Moving packets have a colour of their own, which a color view can't share.
            flows={!tags && projection !== 'blueprint' && (flowsAll || (flowsSelected && touchesSelection(l)))}
            glossy={totalLinks <= MAX_GLOSSY_LINKS && projection !== 'blueprint'}
            tag={tags && (tags.get(l.id) ?? NO_TAG)}
            health={health}
            onLinkDown={onLinkDown}
          />
        );
      })}
      {children}
      {[...next.values()].flatMap(({ art, links: group }) =>
        [...art.ports, ...(labels.get(art.key) ?? [])].map((box, i) => {
          const l = group.find((x) => x.id === box.linkId)!;
          return (
            <LinkLabel
              key={`${art.key}:${i}`}
              box={box}
              sel={selection.has(l.id)}
              dimmed={isDim(l)}
              onLinkDown={onLinkDown}
            />
          );
        }),
      )}
    </>
  );
});
