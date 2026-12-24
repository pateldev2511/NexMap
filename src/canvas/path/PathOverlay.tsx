import { memo } from 'react';
import type { Device, Link } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';
import { pairKey, pathD, type Pt } from '../connector';
import { drawnLine } from '../linkScene';
import { placeDevice } from '../sprites';
import { GRID_SIZE } from '../viewport';
import { isoProjectPx, type IsoTile } from '../iso';
import { vlanLooks } from '@/model/vlanLook';
import { usePathStore } from './pathStore';
import styles from './Path.module.css';

/** An arrowhead on each leg long enough, past the middle so there-and-back don't collide. */
function arrows(pts: readonly Pt[]): string {
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 26) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const at = (along: number, side: number) =>
      `${(a.x + (b.x - a.x) * 0.62 + ux * along - uy * side).toFixed(1)} ${(a.y + (b.y - a.y) * 0.62 + uy * along + ux * side).toFixed(1)}`;
    d += `M${at(8, 0)}L${at(-6, 7)}L${at(-3, 0)}L${at(-6, -7)}Z`;
  }
  return d;
}

/** The found route, drawn over the links it uses. Lives in the scene, under the devices. */
export const PathLine = memo(function PathLine({ iso }: { iso: boolean }) {
  const route = usePathStore((s) => s.route);
  useProjectStore((s) => (route ? s.rev : 0)); // follow the devices when they move
  const flow = useProjectStore((s) => s.flowMode);
  if (!route || flow || route.linkIds.length === 0) return null;
  const st = useProjectStore.getState();
  const legs: Pt[][] = [];
  const vlans = vlanLooks(st.vlansAll(), st.linksAll());
  const pairs = new Map<string, Link[]>();
  for (const l of st.linksAll()) (pairs.get(pairKey(l)) ?? pairs.set(pairKey(l), []).get(pairKey(l))!).push(l);
  route.linkIds.forEach((id, i) => {
    const l = st.getLink(id);
    const a = l && st.getDevice(l.sourceId);
    const b = l && st.getDevice(l.targetId);
    if (!l || !a || !b) return;
    const group = pairs.get(pairKey(l)) ?? [l];
    const pts = drawnLine(l, group, a, b, iso, vlans);
    legs.push(l.sourceId === route.deviceIds[i] ? pts : [...pts].reverse());
  });
  const d = legs.map(pathD).join(' ');
  return (
    <g className={`${styles.route} ${styles[route.verdict]}`} data-testid="path-route" data-verdict={route.verdict}>
      <path className={styles.casing} d={d} />
      <path className={styles.line} d={d} />
      <path className={styles.arrow} d={legs.map(arrows).join('')} />
    </g>
  );
});

/** Hop numbers on the devices along the route, above everything else in the scene. */
export const PathStops = memo(function PathStops({ iso }: { iso: IsoTile | null }) {
  const route = usePathStore((s) => s.route);
  useProjectStore((s) => (route ? s.rev : 0));
  const flow = useProjectStore((s) => s.flowMode);
  if (!route || flow || route.deviceIds.length === 0) return null;
  const stops = new Map<string, number[]>();
  route.deviceIds.forEach((id, i) => stops.set(id, [...(stops.get(id) ?? []), i + 1]));
  const corner = (d: Device) => {
    let x = d.x + d.width / 2;
    let y = d.y + d.height / 2;
    if (iso) ({ x, y } = isoProjectPx(x, y, GRID_SIZE, iso));
    const { box } = placeDevice(d, iso ? 'iso' : 'hero', x, y);
    return { x: box.x - 9, y: box.y - 9 };
  };
  return (
    <g className={`${styles.route} ${styles[route.verdict]}`} data-testid="path-stops">
      {[...stops].map(([id, at]) => {
        const d = useProjectStore.getState().getDevice(id);
        if (!d) return null;
        const p = corner(d);
        const text = at.join(' · ');
        const w = Math.max(20, text.length * 6.5 + 10);
        return (
          <g key={id} className={styles.stop}>
            <rect x={p.x - w / 2} y={p.y - 10} width={w} height={20} rx={10} />
            <text x={p.x} y={p.y + 4}>
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
});

/** What a click does while an end is being picked. */
export function PathPickHint() {
  const picking = usePathStore((s) => s.picking);
  const stop = usePathStore((s) => s.stopPick);
  if (!picking) return null;
  return (
    <div className={styles.hint} role="status" data-canvas-chrome>
      <span>
        Click the device the path <b>{picking === 'from' ? 'starts from' : 'goes to'}</b>
      </span>
      <button onClick={stop}>Cancel (Esc)</button>
    </div>
  );
}
