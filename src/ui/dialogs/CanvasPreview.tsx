import { useCardOptions, useSetting } from '@/lib/settings';
import styles from './SettingsDialog.module.css';

const W = 520;
const H = 132;

/** A device as the canvas draws it: box, leader and name card. */
function Device({ x, y, name, ip, note }: { x: number; y: number; name: string; ip: string; note?: string }) {
  const { scale, descriptions, ips } = useCardOptions();
  const lines = [
    { text: name, className: styles.pvName },
    ...(ips ? [{ text: ip, className: styles.pvIp }] : []),
    ...(note && descriptions ? [{ text: note, className: styles.pvNote }] : []),
  ];
  const w = Math.max(...lines.map((l) => l.text.length)) * 6 + 18;
  const h = 9 + lines.length * 12;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g transform={`translate(0 -17) scale(${scale})`}>
        <rect className={styles.pvCard} x={-w / 2} y={-h} width={w} height={h} rx={6} />
        {lines.map((l, i) => (
          <text key={i} className={l.className} y={-h + 13 + i * 12} textAnchor="middle">
            {l.text}
          </text>
        ))}
      </g>
      <rect className={styles.pvDevice} x={-24} y={-11} width={48} height={22} rx={5} />
      <circle className={styles.pvLed} cx={-15} cy={0} r={2.2} />
      <path className={styles.pvVents} d="M-6 -4h22M-6 0h22M-6 4h22" />
    </g>
  );
}

/** The canvas settings, shown on a tiny diagram: the real one is behind this dialog. */
export function CanvasPreview() {
  const grid = useSetting('grid');
  const routing = useSetting('linkStyle');
  const arrow = useSetting('linkArrow');
  const interfaces = useSetting('showInterfaces');
  const a = { x: 96, y: 84 };
  const b = { x: 416, y: 108 };
  return (
    <svg
      className={styles.preview}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Preview of the canvas settings"
    >
      <defs>
        <pattern id="pv-grid" width={16} height={16} patternUnits="userSpaceOnUse">
          {grid === 'lines' ? (
            <path d="M16 0H0V16" fill="none" stroke="var(--grid-ink)" />
          ) : (
            <circle cx={1} cy={1} r={1} fill="var(--grid-ink)" />
          )}
        </pattern>
        <marker id="pv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="var(--chrome-fg-muted)" />
        </marker>
      </defs>
      {grid !== 'none' && <rect width={W} height={H} fill="url(#pv-grid)" />}
      <path
        className={styles.pvLink}
        d={
          routing === 'orthogonal'
            ? `M${a.x + 26} ${a.y}H245Q256 ${a.y} 256 ${a.y + 11}V${b.y - 11}Q256 ${b.y} 267 ${b.y}H${b.x - 26}`
            : routing === 'curved'
              ? `M${a.x + 26} ${a.y}C256 ${a.y} 256 ${b.y} ${b.x - 26} ${b.y}`
              : `M${a.x + 26} ${a.y}L${b.x - 26} ${b.y}`
        }
        markerEnd={arrow === 'none' ? undefined : 'url(#pv-arrow)'}
        markerStart={arrow === 'both' ? 'url(#pv-arrow)' : undefined}
      />
      {interfaces && (
        <>
          <text className={styles.pvIface} x={148} y={a.y - 4}>
            gi0/1
          </text>
          <text className={styles.pvIface} x={364} y={b.y - (routing === 'straight' ? 8 : 4)} textAnchor="end">
            eth0
          </text>
        </>
      )}
      <Device {...a} name="Core switch" ip="10.0.0.1" note="Main closet" />
      <Device {...b} name="Server" ip="10.0.0.20" />
    </svg>
  );
}
