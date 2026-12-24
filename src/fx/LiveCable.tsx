/**
 * The cable in your hand: a cord that hangs under its own weight with a plug on the end.
 *
 * Shared by the network canvas and both rack canvases. Coordinates are the host SVG's
 * user space; `unit` is 1/scale so strokes, plug and label keep a constant SCREEN size.
 *
 * The swing is a damped spring written straight to the DOM from one rAF loop — no React
 * render per frame — and the loop parks itself as soon as the cord settles. With effects
 * off (or reduced motion) the cord simply tracks the pointer.
 */
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { motionOn } from './fx';
import styles from './fx.module.css';

export interface Pt {
  x: number;
  y: number;
}

/** loose: nothing under it · ready: will connect · blocked: refused · unplug: will remove */
export type CableState = 'loose' | 'ready' | 'blocked' | 'unplug';

interface Props {
  from: Pt;
  to: Pt;
  state: CableState;
  color: string;
  unit: number;
  label?: string | null;
  testId?: string;
}

const STATE_COLOR: Record<CableState, string | null> = {
  loose: null,
  ready: '#16a34a',
  blocked: '#dc2626',
  unplug: '#f59e0b',
};

function cord(from: Pt, belly: Pt, to: Pt): string {
  return `M ${from.x} ${from.y} Q ${belly.x} ${belly.y} ${to.x} ${to.y}`;
}

/** Where the cord's belly rests: mid-span, pulled down more the longer the run. */
function restBelly(from: Pt, to: Pt, unit: number): Pt {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  // Gravity can't bend a plumb-vertical run, so give steep ones a little sideways slack.
  const steep = len ? Math.abs(to.y - from.y) / len : 0;
  return {
    x: (from.x + to.x) / 2 + steep ** 2 * Math.min(70 * unit, len * 0.22),
    y: (from.y + to.y) / 2 + Math.min(120 * unit, 14 * unit + len * 0.28),
  };
}

export function LiveCable({ from, to, state, color, unit, label, testId }: Props) {
  const root = useRef<SVGGElement>(null);
  const plug = useRef<SVGGElement>(null);
  const sim = useRef<{ belly: Pt; vel: Pt; head: Pt } | null>(null);
  const goal = useRef({ from, to, unit });
  const raf = useRef(0);
  const last = useRef(0);

  const paint = () => {
    const s = sim.current;
    if (!s) return;
    const { from: f, unit: u } = goal.current;
    const d = cord(f, s.belly, s.head);
    root.current?.querySelectorAll('path[data-cord]').forEach((p) => p.setAttribute('d', d));
    const deg = (Math.atan2(s.head.y - s.belly.y, s.head.x - s.belly.x) * 180) / Math.PI;
    plug.current?.setAttribute(
      'transform',
      `translate(${s.head.x} ${s.head.y}) rotate(${deg}) scale(${u})`,
    );
  };

  const step = (now: number) => {
    raf.current = 0;
    const s = sim.current;
    if (!s) return;
    const dt = Math.min(0.032, (now - last.current) / 1000 || 0.016);
    last.current = now;
    const { from: f, to: t, unit: u } = goal.current;
    // Head eases onto its target quickly — this is what reads as the magnet pulling.
    const pull = 1 - Math.exp(-dt * 38);
    s.head = { x: s.head.x + (t.x - s.head.x) * pull, y: s.head.y + (t.y - s.head.y) * pull };
    const rest = restBelly(f, s.head, u);
    s.vel.x += ((rest.x - s.belly.x) * 190 - s.vel.x * 15) * dt;
    s.vel.y += ((rest.y - s.belly.y) * 190 - s.vel.y * 15) * dt;
    s.belly = { x: s.belly.x + s.vel.x * dt, y: s.belly.y + s.vel.y * dt };
    const settled =
      Math.hypot(s.vel.x, s.vel.y) < 2 * u &&
      Math.hypot(rest.x - s.belly.x, rest.y - s.belly.y) < 0.4 * u &&
      Math.hypot(t.x - s.head.x, t.y - s.head.y) < 0.2 * u;
    if (settled) {
      s.head = t;
      s.belly = restBelly(f, t, u);
      s.vel = { x: 0, y: 0 };
    }
    paint();
    if (!settled) raf.current = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    goal.current = { from, to, unit };
    const s = sim.current;
    if (!s || !motionOn()) {
      sim.current = { head: to, belly: restBelly(from, to, unit), vel: { x: 0, y: 0 } };
      paint();
      return;
    }
    if (!raf.current) {
      last.current = performance.now();
      raf.current = requestAnimationFrame(step);
    }
    // step/paint read everything through refs; only the goal drives this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.x, from.y, to.x, to.y, unit]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const tint = STATE_COLOR[state];
  const labelW = (label?.length ?? 0) * 6.4 + 18;
  return (
    <g ref={root} pointerEvents="none" data-testid={testId} data-state={state}>
      <path data-cord="" fill="none" stroke="#020617" strokeOpacity={0.18} strokeWidth={9 * unit} strokeLinecap="round" />
      <path data-cord="" fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={6 * unit} strokeLinecap="round" />
      <path data-cord="" fill="none" stroke={color} strokeWidth={4 * unit} strokeLinecap="round" />
      <circle cx={from.x} cy={from.y} r={5 * unit} fill={color} stroke="#fff" strokeWidth={1.5 * unit} />
      {tint && (
        <g transform={`translate(${to.x} ${to.y}) scale(${unit})`}>
          <circle className={styles.halo} r={15} fill={tint} fillOpacity={0.16} stroke={tint} strokeWidth={2} />
        </g>
      )}
      <g ref={plug}>
        {/* boot, clear body, contacts — points along +x, into the jack */}
        <rect x={-15} y={-4} width={8} height={8} rx={2} fill={color} />
        <rect x={-8} y={-6} width={13} height={12} rx={2} fill="#e8eef5" stroke="#475569" strokeWidth={1} />
        <path d="M1 -4v8M3.2 -4v8M-1.2 -4v8" stroke="#d4a017" strokeWidth={1} fill="none" />
        <path d="M-7 -6l7 -2.6" stroke="#94a3b8" strokeWidth={1.6} strokeLinecap="round" fill="none" />
      </g>
      {label && (
        <g transform={`translate(${to.x} ${to.y}) scale(${unit}) translate(20 -34)`}>
          <rect width={labelW} height={22} rx={11} fill="#0f172a" fillOpacity={0.94} stroke={tint ?? '#334155'} />
          <text x={9} y={15} fontSize={11} fontWeight={600} fontFamily="var(--font-ui)" fill="#f8fafc" textLength={labelW - 18} lengthAdjust="spacingAndGlyphs">
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

/** One-shot "it clicked in": a ring at each end and a pulse of light down the run. */
export const PlugFlash = memo(function PlugFlash({
  d,
  a,
  b,
  color,
  unit,
  rings = true,
}: {
  /** Off for bulk runs, where dozens of overlapping rings are just a blob. */
  rings?: boolean;
  d: string;
  a: Pt;
  b: Pt;
  color: string;
  unit: number;
}) {
  return (
    <g pointerEvents="none" className={styles.flash} aria-hidden="true">
      <path className={styles.surge} d={d} pathLength={1} fill="none" stroke="#fff" strokeWidth={3 * unit} strokeLinecap="round" />
      {rings && [a, b].map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${p.y}) scale(${unit})`}>
          <circle className={styles.ring} r={18} fill="none" stroke={color} strokeWidth={3} />
        </g>
      ))}
    </g>
  );
});
