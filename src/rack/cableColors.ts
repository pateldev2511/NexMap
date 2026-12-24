/** Plain names for cable colours: for screen readers, and for labels printed in black. */

/** The palette's own names (CABLE_COLORS hexes). */
const NAMES: Record<string, string> = {
  '#2563eb': 'blue',
  '#16a34a': 'green',
  '#dc2626': 'red',
  '#f59e0b': 'amber',
  '#7c3aed': 'violet',
  '#06b6d4': 'cyan',
  '#6b7280': 'gray',
  '#111827': 'black',
};

/** A name for any `#rrggbb`: the palette's own, else the nearest everyday one. Anything else comes back as is. */
export function cableColorName(hex: string): string {
  const key = hex.trim().toLowerCase();
  const known = Object.hasOwn(NAMES, key) ? NAMES[key] : undefined;
  if (known) return known;
  if (!/^#[0-9a-f]{6}$/.test(key)) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(key.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const light = (max + min) / 2;
  if (light < 0.12) return 'black';
  if (light > 0.94) return 'white';
  if (d < 0.12) return 'gray';
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  if (h >= 15 && h < 48 && light < 0.36) return 'brown';
  if (h < 15 || h >= 345) return light > 0.7 ? 'pink' : 'red';
  if (h < 36) return 'orange';
  if (h < 48) return 'amber';
  if (h < 70) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'cyan';
  if (h < 252) return 'blue';
  if (h < 290) return 'violet';
  return 'pink';
}
