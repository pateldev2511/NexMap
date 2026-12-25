import { memo } from 'react';
import { portCenter, type PortTarget } from './portHit';
import { portKey } from './portSnap';

/**
 * While a cable is in hand: which jacks can take it. Free = solid green dot, taken = hollow
 * grey ring, so the difference does not rest on colour alone. Memoized — the pointer moves
 * every frame, these don't. Ports the plug doesn't fit are dimmed instead.
 */
export const PortDots = memo(function PortDots({
  ports,
  used,
  misfits,
}: {
  ports: readonly PortTarget[];
  used: ReadonlyMap<string, string>;
  misfits: readonly PortTarget[];
}) {
  const out = new Set(misfits.map(portKey));
  return (
    <g pointerEvents="none" data-testid="port-dots">
      {misfits.map((p) => (
        <rect key={`x-${portKey(p)}`} data-testid="port-misfit" x={p.x} y={p.y} width={p.w} height={p.h} rx={1} fill="#0b1220" opacity={0.62} />
      ))}
      {ports.map((p) => {
        if (out.has(portKey(p))) return null;
        const c = portCenter(p);
        const r = Math.min(p.w, p.h) * 0.24;
        return used.has(portKey(p)) ? (
          <circle key={portKey(p)} cx={c.x} cy={c.y} r={r} fill="none" stroke="#94a3b8" strokeWidth={1.1} opacity={0.7} />
        ) : (
          <circle key={portKey(p)} cx={c.x} cy={c.y} r={r} fill="#4ade80" stroke="#052e16" strokeWidth={0.6} />
        );
      })}
    </g>
  );
});
