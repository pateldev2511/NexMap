/**
 * Equipment for the 3D room: sheet-metal chassis, rack ears, jacks you can look into,
 * caddies, fans, cages and LEDs.
 *
 * WHERE things go is never decided here. Ports come from `devicePortLayout`, and every
 * other part is read back out of the SVG faceplate itself (`readFace`), so vendor skins —
 * which each lay out their own drives and fans — get correct 3D parts with no second copy
 * of their geometry to drift out of step.
 *
 * Faceplate coordinates are the SVG's: x right, y DOWN, px. World has y up.
 */
import * as THREE from 'three';
import type { Device } from '@/model/types';
import type { PortTarget } from './portHit';
import { portKey } from './portSnap';
import { isCableManager, panelKindFor } from './panelKind';
import { PERFORATION_DEF } from './faceParts';
import { GEAR_TEXTURE_DEFS } from './gearParts';
import { faceStyleFor } from './faceStyle';
import { isFullDepth, slotOf } from './rackModel';
import { Batch, jitter, ledTexture, noPick, paint, perforatedTexture, powderNormal, mergeChunks, type Chunk } from './rack3dKit';

/** How far a rack ear reaches past the 19" faceplate, and where its screw sits. */
export const EAR_W = 16;
export const EAR_HOLE = 11;

/**
 * Gradients for the 3D texture. The SVG art fakes its lighting (sheen, brushed bands, glowing
 * LEDs) because it has to; here the renderer lights the metal, and baked highlights would
 * stay put as the camera moves. Same ids, flat paint. The filters must still pass through.
 */
const FLAT: Record<string, string> = { rkMetal: '#2b2f34', rkBrushed: '#3d4248', rkPatch: '#9ca2a8' };
export const FACE_DEFS = [
  '<defs>',
  ...Object.entries({ ...FLAT, rkRackFrame: '#14181d', rkRackBay: '#111418', rkRail: '#20262d', rkLCD: '#06201f' }).map(
    ([id, c]) => `<linearGradient id="${id}"><stop stop-color="${c}"/></linearGradient>`,
  ),
  '<linearGradient id="rkSheen"><stop stop-color="#fff" stop-opacity="0"/></linearGradient>',
  '<radialGradient id="rkLedG"><stop stop-color="#1c3528"/><stop offset="1" stop-color="#0c1511"/></radialGradient>',
  '<radialGradient id="rkLedA"><stop stop-color="#3a2c14"/><stop offset="1" stop-color="#16110a"/></radialGradient>',
  PERFORATION_DEF,
  '</defs>',
  neutralMetal(GEAR_TEXTURE_DEFS),
].join('');

/**
 * The art draws metal in the UI's slate palette. That suits a diagram; under real lights it
 * makes every black chassis navy, so greyish blues are pulled to charcoal. Accents stay.
 * `bare` strips the paint off the plate: the back of most gear is plain zinc.
 */
export function neutralMetal(art: string, bare = false): string {
  const svg = bare
    ? art.replace(/(<rect [^>]*fill=")[^"]+("[^>]* stroke-width="1"[^.])/, '$1#6e7276$2')
    : art;
  const seen = new Map<string, string>();
  return svg.replace(/"#[0-9a-f]{6}"/gi, (hex) => {
    let out = seen.get(hex);
    if (!out) {
      const hsl = new THREE.Color(hex.slice(1, -1)).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
      const slate = hsl.h > 0.52 && hsl.h < 0.65 && (hsl.s < 0.5 || hsl.l < 0.09);
      out = slate ? `"#${new THREE.Color().setHSL(hsl.h, hsl.s * 0.12, hsl.l, THREE.SRGBColorSpace).getHexString()}"` : hex;
      seen.set(hex, out);
    }
    return out;
  });
}

interface R { x: number; y: number; w: number; h: number }
/** Everything a plug goes into, whether or not the model lists it as a port. */
type SocketKind = 'jack' | 'outlet' | 'outlet19' | 'slot' | 'coupler';
interface Socket extends R { kind: SocketKind; color: string }
/** Sheet-metal parts standing proud of the face. */
interface Relief extends R { fx: 'module' | 'bar' | 'blade' | 'bracket' | 'intake' | 'rail' | 'finger'; color: string }
interface Face {
  /** A user's own photo: nothing on it can be located, so it stays a flat picture. */
  photo: boolean;
  plate: string;
  drives: R[];
  cages: R[];
  sockets: Socket[];
  reliefs: Relief[];
  /** See-through: a shelf has no front above its lip. */
  open: R[];
  inlets: R[];
  psus: R[];
  lcds: R[];
  fans: { x: number; y: number; r: number }[];
  leds: { x: number; y: number; r: number; amber: boolean }[];
}

/** Recover the parts of a faceplate from its art. Unknown art simply yields fewer parts. */
export function readFace(svg: string): Face {
  const num = (tag: string, k: string) => Number(new RegExp(`\\b${k}="(-?[\\d.]+)"`).exec(tag)?.[1] ?? 0);
  const rect = (t: string): R => ({ x: num(t, 'x'), y: num(t, 'y'), w: num(t, 'width'), h: num(t, 'height') });
  const f: Face = { photo: svg.includes('<image'), plate: '#2b323b', drives: [], cages: [], sockets: [], reliefs: [], open: [], inlets: [], psus: [], lcds: [], fans: [], leds: [] };
  const SOCKETS: Record<string, SocketKind> = { jack: 'jack', outlet: 'outlet', optic: 'slot', coupler: 'coupler' };
  const RELIEFS = new Set<string>(['module', 'bar', 'blade', 'bracket', 'intake', 'rail', 'finger']);
  let plated = false;
  for (const [tag] of svg.matchAll(/<rect\b[^>]*>/g)) {
    if (!plated && /stroke-width="1"/.test(tag) && num(tag, 'width') > 10) {
      const fill = /fill="([^"]+)"/.exec(tag)?.[1] ?? '';
      f.plate = FLAT[/url\(#(\w+)\)/.exec(fill)?.[1] ?? ''] ?? (fill.startsWith('#') ? fill : f.plate);
      plated = true;
    }
    const fx = /data-fx="(\w+)"/.exec(tag)?.[1] ?? '';
    const color = /fill="(#[0-9a-f]{6})"/i.exec(tag)?.[1] ?? '#2b323b';
    if (fx === 'drive') f.drives.push(rect(tag));
    else if (fx === 'cage') f.cages.push(rect(tag));
    else if (SOCKETS[fx]) f.sockets.push({ ...rect(tag), kind: tag.includes('data-iec="19"') ? 'outlet19' : SOCKETS[fx], color });
    else if (RELIEFS.has(fx)) f.reliefs.push({ ...rect(tag), fx: fx as Relief['fx'], color });
    else if (fx === 'supply') f.psus.push(rect(tag));
    else if (fx === 'open') f.open.push(rect(tag));
    else if (tag.includes('url(#rkLCD)')) f.lcds.push(rect(tag));
    // The mains inlet of a power supply: the one 14–16 × 10 cut-out the art draws.
    else if (/width="1[46](\.0)?" height="10(\.0)?" rx="1"/.test(tag)) f.inlets.push(rect(tag));
    else if (num(tag, 'width') > 36 && num(tag, 'width') < 62 && num(tag, 'height') > 15) f.psus.push(rect(tag));
  }
  f.psus = f.psus.filter((p) => f.inlets.some((i) => i.x > p.x && i.x + i.w < p.x + p.w && i.y > p.y && i.y < p.y + p.h));
  // A supply brings its own handle; one drawn on top of it would double up.
  f.reliefs = f.reliefs.filter((r) => r.fx !== 'bar' || !f.psus.some((p) => r.x > p.x && r.x < p.x + p.w && r.y > p.y && r.y < p.y + p.h));
  for (const [tag] of svg.matchAll(/<circle\b[^>]*>/g)) {
    const c = { x: num(tag, 'cx'), y: num(tag, 'cy'), r: num(tag, 'r') };
    if (tag.includes('data-fx="fan"')) f.fans.push(c);
    else if (/url\(#rkLed[GA]\)/.test(tag)) f.leds.push({ ...c, amber: tag.includes('rkLedA') });
  }
  return f;
}

/** A faceplate with real holes in it, so a jack is something behind the metal. */
export function faceGeometry(w: number, h: number, holes: readonly R[], inset = 0.7): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (x0: number, y0: number, x1: number, y1: number) => {
    if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) return;
    for (const [x, y] of [[x0, y1], [x1, y1], [x1, y0], [x0, y1], [x1, y0], [x0, y0]] as const) {
      pos.push(x - w / 2, h / 2 - y, 0);
      uv.push(x / w, 1 - y / h);
    }
  };
  const top = inset, bottom = h - inset, left = inset, right = w - inset;
  // Horizontal bands between every hole edge; in each band, the metal between holes.
  const ys = [...new Set([top, bottom, ...holes.flatMap((r) => [r.y, r.y + r.h])])]
    .filter((y) => y >= top && y <= bottom)
    .sort((a, b) => a - b);
  for (let i = 0; i < ys.length - 1; i++) {
    const [y0, y1] = [ys[i]!, ys[i + 1]!];
    const mid = (y0 + y1) / 2;
    let x = left;
    for (const r of holes.filter((q) => q.y < mid && q.y + q.h > mid).sort((a, b) => a.x - b.x)) {
      quad(x, y0, Math.min(right, r.x), y1);
      x = Math.max(x, r.x + r.w);
    }
    quad(x, y0, right, y1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  return g;
}

// ── Repeated parts: one unit shape each, instanced ──────────────────────────
// XY is normalised to the part's own rect (−½..½); Z stays in px.

type Pt = [number, number];
const ring = (ps: readonly Pt[], z: number) => ps.map(([x, y]) => [x, y, z] as const);

/** A socket: flat bezel, walls darkening inward, black back. `mouth` is CCW. */
function socket(b: Batch, outer: R, mouth: readonly Pt[], lip: number, depth: number, bezel: string, wall: string) {
  const { x, y, w, h } = outer;
  const rim: Pt[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const all = [...rim, ...mouth];
  const tris = THREE.ShapeUtils.triangulateShape(rim.map((p) => new THREE.Vector2(...p)), [mouth.map((p) => new THREE.Vector2(...p))]);
  for (const t of tris) b.poly(ring(t.map((i) => all[i]!), lip), [0, 0, 1], bezel);
  rim.forEach((p, i) => {
    const q = rim[(i + 1) % 4]!;
    b.poly([[...p, lip], [...q, lip], [...q, -1], [...p, -1]], [Math.sign(q[1] - p[1]), -Math.sign(q[0] - p[0]), 0], bezel);
  });
  const mid = lip - depth * 0.45;
  mouth.forEach((p, i) => {
    const q = mouth[(i + 1) % mouth.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l, 0] as const;
    b.poly([[...p, lip], [...q, lip], [...q, mid], [...p, mid]], n, wall);
    b.poly([[...p, mid], [...q, mid], [...q, lip - depth], [...p, lip - depth]], n, '#050607');
  });
  for (const t of THREE.ShapeUtils.triangulateShape(mouth.map((p) => new THREE.Vector2(...p)), []))
    b.poly(ring(t.map((i) => mouth[i]!), lip - depth), [0, 0, 1], '#020203');
}

function jackShape(): THREE.BufferGeometry {
  const b = new Batch();
  // 8P8C: wide cavity, two steps down to the latch slot. LEDs live in the strip above.
  const mouth: Pt[] = [
    [-0.13, -0.43], [0.13, -0.43], [0.13, -0.34], [0.25, -0.34], [0.25, -0.24], [0.41, -0.24],
    [0.41, 0.24], [-0.41, 0.24], [-0.41, -0.24], [-0.25, -0.24], [-0.25, -0.34], [-0.13, -0.34],
  ];
  socket(b, { x: -0.52, y: -0.52, w: 1.04, h: 1.04 }, mouth, 0.7, 13, '#1d1f22', '#1c1d20');
  for (let i = 0; i < 8; i++) {
    const x = -0.31 + i * 0.0886;
    b.poly([[x - 0.022, 0.23, -2.4], [x + 0.022, 0.23, -2.4], [x + 0.022, -0.06, -9.5], [x - 0.022, -0.06, -9.5]], [0, -0.35, 0.93], '#9c7628');
  }
  return mergeChunks([b.done()]);
}

/** C13: a keyed well with the contact block standing in the middle of it. */
function outletShape(c19 = false): THREE.BufferGeometry {
  const b = new Batch();
  const mouth: Pt[] = c19
    ? [[-0.34, -0.4], [0.34, -0.4], [0.44, -0.28], [0.44, 0.38], [-0.44, 0.38], [-0.44, -0.28]]
    : [[-0.42, -0.36], [0.42, -0.36], [0.42, 0.14], [0.27, 0.36], [-0.27, 0.36], [-0.42, 0.14]];
  socket(b, { x: -0.52, y: -0.52, w: 1.04, h: 1.04 }, mouth, 0.9, 7, '#232527', '#1d1e20');
  b.box(0, -0.02, -3, 0.58, 0.44, 6, '#26282b', 0.02);
  // A C19's blades lie across, a C13's stand up.
  const [bw, bh] = c19 ? [0.09, 0.03] : [0.028, 0.09];
  for (const [x, y] of [[-0.17, -0.08], [0, 0.07], [0.17, -0.08]] as const)
    b.poly([[x - bw, y - bh, 0.06], [x + bw, y - bh, 0.06], [x + bw, y + bh, 0.06], [x - bw, y + bh, 0.06]], [0, 0, 1], '#020203');
  return mergeChunks([b.done()]);
}

/** Pluggable-optic cage: folded bright steel, two bays, spring fingers round the rim. */
function cageShape(): THREE.BufferGeometry {
  const b = new Batch();
  for (const s of [-1, 1]) {
    const c = s * 0.25;
    socket(b, { x: c - 0.25, y: -0.5, w: 0.5, h: 1 }, [[c - 0.22, -0.36], [c + 0.22, -0.36], [c + 0.22, 0.36], [c - 0.22, 0.36]], 2.2, 17, '#aeb6bf', '#6d747c');
    for (let i = 0; i < 4; i++)
      b.box(c - 0.165 + i * 0.11, 0.47, 1.4, 0.045, 0.1, 2.4, '#d6dbe0');
  }
  return mergeChunks([b.done()]);
}

/** One cage per port: an SFP or QSFP slot, stretched to its rect. */
function slotShape(): THREE.BufferGeometry {
  const b = new Batch();
  socket(b, { x: -0.5, y: -0.5, w: 1, h: 1 }, [[-0.43, -0.36], [0.43, -0.36], [0.43, 0.32], [-0.43, 0.32]], 2.2, 17, '#aeb6bf', '#6d747c');
  for (let i = 0; i < 5; i++) b.box(-0.3 + i * 0.15, 0.46, 1.4, 0.07, 0.09, 2.4, '#d6dbe0');
  return mergeChunks([b.done()]);
}

/** Duplex LC coupler: two square wells with a ceramic sleeve in each. The flange is separate, as it carries the colour. */
function couplerShape(): THREE.BufferGeometry {
  const b = new Batch();
  for (const c of [-0.22, 0.22]) {
    socket(b, { x: c - 0.2, y: -0.34, w: 0.4, h: 0.62 }, [[c - 0.17, -0.3], [c + 0.17, -0.3], [c + 0.17, 0.24], [c - 0.17, 0.24]], 3.2, 7, '#15171a', '#1d2024');
    b.box(c, -0.03, -0.6, 0.12, 0.2, 5, '#e6e9ec', 0.02);
    b.box(c, -0.03, 1.95, 0.05, 0.08, 0.2, '#0a0b0d');
  }
  return mergeChunks([b.done()]);
}

/** Axial fan behind a wire finger guard. Radius 1. */
function fanShape(): THREE.BufferGeometry {
  const b = new Batch();
  const N = 28;
  const band = (r0: number, r1: number, z: number, color: string) => {
    for (let i = 0; i < N; i++) {
      const [a, c] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2];
      const p = (r: number, t: number) => [Math.cos(t) * r, Math.sin(t) * r, z] as const;
      b.poly(r0 > 0 ? [p(r0, a), p(r1, a), p(r1, c), p(r0, c)] : [[0, 0, z], p(r1, a), p(r1, c)], [0, 0, 1], color);
    }
  };
  band(0, 0.99, 0.12, '#040506');
  for (let i = 0; i < 7; i++) {
    // Raked blades: each catches the light differently, so a still fan reads as a fan.
    const t = (i / 7) * Math.PI * 2;
    const p = (r: number, a: number, z: number) => [Math.cos(t + a) * r, Math.sin(t + a) * r, z] as const;
    b.poly([p(0.26, 0, 0.9), p(0.9, 0.22, 0.9), p(0.92, 0.8, 0.25), p(0.3, 0.75, 0.25)], [Math.cos(t + 1.9) * 0.45, Math.sin(t + 1.9) * 0.45, 0.77], '#2c2e32');
  }
  band(0, 0.3, 1, '#1d1e20');
  band(0.24, 0.3, 1.05, '#343a42');
  for (const r of [0.45, 0.63, 0.81]) band(r - 0.018, r + 0.018, 1.7, '#747b83');
  band(0.94, 1.04, 1.8, '#5a6068');
  for (let i = 0; i < 4; i++) {
    const t = Math.PI / 4 + (i * Math.PI) / 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const p = (r: number, k: number) => [c * r - s * k, s * r + c * k, 1.75] as const;
    b.poly([p(0.28, -0.018), p(0.98, -0.018), p(0.98, 0.018), p(0.28, 0.018)], [0, 0, 1], '#747b83');
  }
  return mergeChunks([b.done()]);
}

/** Pan-head cross-recess screw on its cup washer. */
function screwShape(): THREE.BufferGeometry {
  const b = new Batch();
  const N = 14;
  const cone = (r0: number, z0: number, r1: number, z1: number, color: string) => {
    for (let i = 0; i < N; i++) {
      const [a, c] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2];
      const m = (a + c) / 2;
      const p = (r: number, t: number, z: number) => [Math.cos(t) * r, Math.sin(t) * r, z] as const;
      const [dr, dz] = [r0 - r1, z1 - z0];
      const l = Math.hypot(dr, dz) || 1;
      b.poly(r1 > 0 ? [p(r0, a, z0), p(r0, c, z0), p(r1, c, z1), p(r1, a, z1)] : [p(r0, a, z0), p(r0, c, z0), [0, 0, z1]],
        [(Math.cos(m) * dz) / l, (Math.sin(m) * dz) / l, dr / l], color);
    }
  };
  cone(3.7, 0, 3.4, 0.5, '#3c3e41');
  cone(3.4, 0.5, 2.6, 0.6, '#3c3e41');
  cone(2.6, 0.6, 2.45, 1.5, '#c3c9d0');
  cone(2.45, 1.5, 1.7, 2.1, '#d4d9df');
  cone(1.7, 2.1, 0, 2.25, '#d4d9df');
  for (const [w, h] of [[2.3, 0.6], [0.6, 2.3]] as const)
    b.poly([[-w / 2, -h / 2, 2.32], [w / 2, -h / 2, 2.32], [w / 2, h / 2, 2.32], [-w / 2, h / 2, 2.32]], [0, 0, 1], '#101215');
  return mergeChunks([b.done()]);
}

export type SpotKind = SocketKind | 'cage' | 'fan' | 'screw';
/** `shell` is metal deep in the cabinet, where little of the room can be reflected. */
export type SurfaceKind = 'shell' | 'paint' | 'metal' | 'perf' | 'lcd';

/** What one device contributes to the shared batches. Cached until the device changes. */
export interface GearParts {
  surfaces: Partial<Record<SurfaceKind, Chunk>>;
  spots: Record<SpotKind, THREE.Matrix4[]>;
  leds: Led[];
}
export interface Led {
  pos: THREE.Vector3;
  /** Shines toward −z. */
  back: boolean;
  r: number;
  amber: boolean;
  /** Steady power light, disk/traffic activity, or a jack's link light (lit once cabled). */
  role: 'on' | 'busy' | 'link';
  port: string;
}

export interface GearSpec {
  device: Device;
  w: number;
  h: number;
  len: number;
  ports: readonly PortTarget[];
  /** Ports on its back, in the pixels of that face. */
  rearPorts?: readonly PortTarget[];
  front: Face;
  rear: Face | null;
  /** Device-local (face centre plane at +len/2) → rack-room px. */
  matrix: THREE.Matrix4;
}

/** Gear the model counts as shallow that still has a chassis behind its front. */
const isBoxed = (d: Device) => ['kvm', 'pc'].includes(faceStyleFor(d) ?? '');

export function chassisLength(d: Device, fullLength: number): number {
  if (slotOf(d).mount === 'rail') return 40;
  if (isFullDepth(d.type)) return fullLength;
  // A console drawer or a rackmount PC has a body; the model just doesn't reserve the back for it.
  if (isBoxed(d)) return fullLength * 0.5;
  return panelKindFor(d.type) === 'patch' ? 74 : 16;
}

/** Where the plate is cut away: every socket sits behind the metal, not on it. */
export const holesFor = (f: Face): R[] => (f.photo ? [] : [...f.sockets, ...f.cages, ...f.inlets, ...f.open]);


export function buildGear(s: GearSpec): GearParts {
  const { device: d, w, h, len } = s;
  const slot = slotOf(d);
  const kind = panelKindFor(d.type);
  const rail = slot.mount === 'rail';
  const full = isFullDepth(d.type) && !rail;
  const compute = kind === 'server' || kind === 'ups';
  const batch: Record<SurfaceKind, Batch> = { shell: new Batch(), paint: new Batch(), metal: new Batch(), perf: new Batch(), lcd: new Batch() };
  for (const b of Object.values(batch)) b.at.copy(s.matrix);
  const spots: GearParts['spots'] = { jack: [], outlet: [], outlet19: [], slot: [], coupler: [], cage: [], fan: [], screw: [] };
  const leds: Led[] = [];
  const spot = (k: SpotKind, x: number, y: number, z: number, sx = 1, sy = 1, back = false) => {
    const m = new THREE.Matrix4();
    if (back) m.makeRotationY(Math.PI);
    m.scale(new THREE.Vector3(sx, sy, 1)).setPosition(x, y, z);
    spots[k].push(m.premultiply(s.matrix));
  };
  const flipped = s.matrix.elements[0]! < 0;
  const zf = len / 2;
  const plate = s.front.plate;
  const { paint: skin, metal } = batch;

  // Faceplate slab; the textured, holed face is its front. A shelf only has its lip.
  const gap = Math.max(0, ...s.front.open.map((o) => o.h));
  skin.box(0, -gap / 2, zf - 1.5, w, h - gap - 0.5, 3, plate, 0.8, '+z-z');
  if (gap) dressShelf(batch, w, h, h - gap, zf);

  // Body: stops short of the plate all round, so stacked gear shows a real shadow gap.
  const bodyW = rail ? w - 1 : w - 14;
  const bodyH = h - 3;
  const bodyD = len - 4;
  const boxed = isBoxed(d) && !rail;
  if (rail || kind === 'patch' || full || boxed) {
    // Bare galvanised tubs behind painted fronts, which is how nearly all of it is built.
    const zinc = rail || kind === 'ups' ? '#25272a' : compute ? '#8b9095' : kind === 'patch' ? '#4a4e53' : '#6c7176';
    batch.shell.box(0, 0, -1, bodyW, bodyH, bodyD, zinc, 0.9, s.rear ? '+z-z' : '+z'); // open behind each face, so sockets have depth
    if (full || boxed) dressBody(batch, bodyW, bodyH, bodyD, compute, zinc);
  }
  if (kind === 'patch')
    // Rear cable-support bar of a loaded panel.
    metal.tube([[-w / 2 + 14, 0, -zf + 6], [-w / 2 + 20, 0, -zf - 26], [w / 2 - 20, 0, -zf - 26], [w / 2 - 14, 0, -zf + 6]], 2.2, '#8d959d', 24);

  if (!rail) {
    // Ears only reach a rail the device actually touches: half-width gear has one.
    const sides = slot.bay === 'left' ? [-1] : slot.bay === 'right' ? [1] : [-1, 1];
    const us = Math.max(1, Math.round(h / 30));
    for (const e of sides) {
      const x = e * (w / 2 + EAR_W / 2 - 1);
      skin.box(x, 0, zf - 2, EAR_W + 1, h - 1.2, 2, plate, 0.6);
      const sx = e * (w / 2 + EAR_HOLE);
      const rows = us === 1 ? [0] : us === 2 ? [15, -15] : [h / 2 - 15, -h / 2 + 15];
      for (const y of rows) spot('screw', sx, y, zf - 1);
      if (kind === 'server' || kind === 'ups') dressEar(batch, e, w, h, zf, us);
    }
  }
  if (isCableManager(d)) dressManager(batch, w, h, zf);

  const dressFace = (f: Face, ports: readonly PortTarget[], back: boolean) => {
    if (f.photo) return;
    const X = (x: number) => (back ? w / 2 - x : x - w / 2);
    const Y = (y: number) => h / 2 - y;
    const Z = (z: number) => (back ? -zf - z : zf + z);
    const put = (k: SpotKind, r: R) => spot(k, X(r.x + r.w / 2), Y(r.y + r.h / 2), Z(0), r.w, r.h, back);
    const inside = (p: { x: number; y: number }, r: R) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
    for (const q of f.sockets) {
      if (q.kind === 'coupler') dressCoupler(batch, q, X(q.x + q.w / 2), Y(q.y + q.h / 2), Z);
      put(q.kind, q);
    }
    for (const q of f.reliefs) dressRelief(batch, q, X, Y, Z);
    for (const r of f.cages) put('cage', r);
    for (const r of f.inlets) put('outlet', r);
    for (const c of f.fans) spot('fan', X(c.x), Y(c.y), Z(0), c.r, c.r, back);
    for (const r of f.psus) dressSupply(batch, r, X, Y, Z);
    for (const r of f.drives) dressDrive(batch, r, X, Y, Z);
    for (const r of f.lcds) {
      const [cx, cy] = [X(r.x + r.w / 2), Y(r.y + r.h / 2)];
      skin.box(cx, cy, Z(0.4), r.w + 1, r.h + 1, 1.6, '#0b0d10', 0.5);
      const [hw, hh, z] = [r.w / 2 - 0.4, r.h / 2 - 0.4, Z(1.3)];
      const u = back ? -1 : 1;
      batch.lcd.poly([[cx - u * hw, cy - hh, z], [cx + u * hw, cy - hh, z], [cx + u * hw, cy + hh, z], [cx - u * hw, cy + hh, z]], [0, 0, u], '#ffffff', [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // The art gives every plate a power light; a patch panel has no power to show.
    // Jacks get theirs from the port itself: link on the left, traffic on the right.
    const lamp = (l: Face['leds'][number], role: Led['role'], port = '', z = 1) =>
      leds.push({ pos: new THREE.Vector3(X(l.x), Y(l.y), Z(z)).applyMatrix4(s.matrix), back: back !== flipped, r: l.r, amber: l.amber, role, port });
    const wired = f.sockets.filter((q) => q.kind === 'jack' || q.kind === 'slot');
    if (kind !== 'patch')
      for (const p of ports) {
        if (!wired.some((q) => inside({ x: p.x + p.w / 2, y: p.y + p.h / 2 }, q))) continue;
        lamp({ x: p.x + p.w * 0.14, y: p.y + p.h * 0.14, r: 1.2, amber: false }, 'link', portKey(p));
        lamp({ x: p.x + p.w * 0.86, y: p.y + p.h * 0.14, r: 1.2, amber: true }, 'link', portKey(p));
      }
    for (const l of kind === 'patch' ? [] : f.leds) {
      if (ports.some((p) => inside(l, p))) continue;
      const drive = f.drives.some((r) => inside(l, r));
      lamp(l, drive ? 'busy' : 'on', '', drive ? 3.1 : 1);
    }
  };
  dressFace(s.front, s.ports, false);
  if (s.rear) {
    skin.box(0, 0, -zf + 1, w - 2, h - 1.5, 2, s.rear.plate, 0.6, '-z+z');
    dressFace(s.rear, s.rearPorts ?? [], true);
  } else if (full || boxed) skin.box(0, 0, -zf + 1, w - 14, h - 3, 2, '#25272a', 0.6);

  const surfaces: GearParts['surfaces'] = {};
  for (const k of Object.keys(batch) as SurfaceKind[]) {
    const c = batch[k].done();
    if (c.idx.length) surfaces[k] = c;
  }
  return { surfaces, spots, leds };
}

type Batches = Record<SurfaceKind, Batch>;

/** Lid seam, vents, fixings and slide rails: what you see through a side panel. */
function dressBody({ metal, perf, paint: skin }: Batches, w: number, h: number, d: number, compute: boolean, body: string) {
  const top = h / 2;
  const patch = (x0: number, x1: number, z0: number, z1: number) =>
    perf.poly([[x0, top + 0.12, z0], [x1, top + 0.12, z0], [x1, top + 0.12, z1], [x0, top + 0.12, z1]], [0, 1, 0], body);
  patch(-w / 2 + 40, w / 2 - 40, -d / 2 + 18, -d / 2 + 96);
  if (compute) patch(-w / 2 + 40, w / 2 - 40, d / 2 - 60, d / 2 - 22);
  for (const z of [d / 2 - 118, d / 2 - 14]) skin.box(0, top + 0.05, z, w - 2, 0.3, 1.1, '#33383e');
  for (const x of [-w / 2 + 14, 0, w / 2 - 14])
    for (const z of [d / 2 - 126, -d / 2 + 8]) metal.geom(new THREE.CylinderGeometry(1.6, 1.9, 0.9, 10), new THREE.Matrix4().makeTranslation(x, top + 0.4, z), '#c9ced4');
  for (const s of [-1, 1]) {
    const x = s * (w / 2);
    const side = (z0: number, z1: number, hh: number) =>
      perf.poly([[x + s * 0.12, -hh, z0], [x + s * 0.12, -hh, z1], [x + s * 0.12, hh, z1], [x + s * 0.12, hh, z0]], [s, 0, 0], body);
    const hh = Math.max(4, h / 2 - 5);
    if (compute) {
      // Slide: outer channel fixed to the rack, inner member on the chassis.
      metal.box(x + s * 2.4, 0, 0, 4.4, 11, d - 4, '#b7bdc4', 0.8);
      metal.box(x + s * 4.9, 0, 0, 1.2, 5, d - 40, '#878e96', 0.4);
      for (let i = 0; i < 5; i++) skin.box(x + s * 5.2, 0, -d / 2 + 60 + (i * (d - 120)) / 4, 1, 3.4, 16, '#17191c');
      if (h > 70) side(-d / 2 + 30, -d / 2 + 130, hh);
    } else {
      side(d / 2 - 190, d / 2 - 40, hh);
      side(-d / 2 + 40, -d / 2 + 130, hh);
      metal.box(x + s * 1.2, 0, d / 2 - 22, 2.2, Math.min(h - 4, 22), 30, '#5b626a', 0.6);
    }
  }
}

/** The coloured plastic round a coupler's two wells. */
function dressCoupler({ paint: skin }: Batches, r: Socket, cx: number, cy: number, Z: (z: number) => number) {
  const bar = (dx: number, dy: number, w: number, h: number) => skin.box(cx + dx * r.w, cy + dy * r.h, Z(1), r.w * w, r.h * h, 5.2, r.color, 0.4);
  bar(0, 0.39, 1, 0.22);
  bar(0, -0.42, 1, 0.16);
  for (const e of [-1, 1]) bar(e * 0.455, -0.03, 0.09, 0.64);
}

/** Cantilever tray: a vented floor running back from the lip, its sides folded up. */
function dressShelf({ paint: skin, perf }: Batches, w: number, h: number, lip: number, zf: number) {
  const depth = 300;
  const y = lip - h / 2 - 1.2;
  const [z0, z1] = [zf - 3, zf - 3 - depth];
  skin.box(0, y, (z0 + z1) / 2, w - 12, 2, depth, '#34383d', 0.5);
  perf.poly([[-w / 2 + 40, y + 1.15, z1 + 24], [w / 2 - 40, y + 1.15, z1 + 24], [w / 2 - 40, y + 1.15, z0 - 24], [-w / 2 + 40, y + 1.15, z0 - 24]], [0, 1, 0], '#4a4f55');
  const top = h / 2 - 5;
  for (const e of [-1, 1])
    for (const [x, nx] of [[e * (w / 2 - 6), e], [e * (w / 2 - 8), -e]] as const)
      skin.poly([[x, y, z0], [x, top, z0], [x, y + 8, z1], [x, y, z1]], [nx, 0, 0], '#34383d');
}

/** What stands off a faceplate: module rims, pull bars, blade levers, cable fingers. */
function dressRelief({ paint: skin, metal }: Batches, r: Relief, X: (x: number) => number, Y: (y: number) => number, Z: (z: number) => number) {
  const cx = X(r.x + r.w / 2);
  const cy = Y(r.y + r.h / 2);
  const rim = (color: string, t: number, d: number, m: Batch) => {
    for (const y of [cy + r.h / 2 - t / 2, cy - r.h / 2 + t / 2]) m.box(cx, y, Z(d / 2), r.w, t, d, color, 0.3);
    for (const x of [cx - r.w / 2 + t / 2, cx + r.w / 2 - t / 2]) m.box(x, cy, Z(d / 2), t, r.h, d, color, 0.3);
  };
  const lever = (y: number, h: number, w: number, color: string) => {
    const out = Math.max(w, h) > 20 ? 8 : 4;
    metal.box(cx, y, Z(out), w, h, 2.4, color, 0.8);
    const long = w > h;
    for (const e of [-1, 1])
      metal.box(cx + (long ? e * (w / 2 - 1.6) : 0), y + (long ? 0 : e * (h / 2 - 1.6)), Z(out / 2), long ? 2 : w * 0.7, long ? h * 0.7 : 2, out, color, 0.4);
  };
  switch (r.fx) {
    case 'bar':
      lever(cy, r.h, r.w, r.color);
      break;
    case 'blade':
      rim('#4a5058', 1.1, 2.6, skin);
      for (const k of [0.049, 0.942]) lever(Y(r.y + r.h * k), r.h * 0.042, r.w * 0.78, '#a7aeb6');
      break;
    case 'bracket':
      rim('#b4bac1', 1.2, 1.6, metal);
      break;
    case 'rail':
      metal.box(cx, cy, Z(1.4), r.w, r.h, 3, '#a7aeb6', 0.6);
      break;
    case 'finger':
      skin.box(cx, cy, Z(8), r.w, r.h, 16, '#303439', 0.8);
      break;
    default:
      rim(r.fx === 'intake' ? '#2a2e33' : '#5a6068', 1, 2, skin);
  }
}

/** Pull handles on tall chassis, thumb latches on 1U. */
function dressEar({ metal, paint: skin }: Batches, e: number, w: number, h: number, zf: number, us: number) {
  const x = e * (w / 2 + 4.5);
  if (us === 1) {
    skin.box(e * (w / 2 + 3), 0, zf + 2.6, 7, h - 7, 6, '#1d1e20', 1.6);
    metal.box(e * (w / 2 + 3), 0, zf + 6, 3.2, h - 15, 1.2, '#7d8791', 0.5);
    return;
  }
  const span = Math.min(h * 0.62, 84) / 2;
  const out = zf + 17;
  metal.tube([[x, span, zf - 1], [x, span, zf + 9], [x, span - 6, out], [x, 0, out], [x, 6 - span, out], [x, -span, zf + 9], [x, -span, zf - 1]], 2.5, '#c2c8cf', 26, 9);
  for (const y of [span, -span]) metal.geom(new THREE.CylinderGeometry(4.2, 4.6, 2, 14), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, zf), '#9aa2aa');
}

/** Horizontal cable manager: a run of D-rings standing off the plate. */
function dressManager({ metal }: Batches, w: number, h: number, zf: number) {
  const r = h / 2 - 3;
  for (let i = 0; i < 6; i++) {
    const x = -w / 2 + 92 + (i * (w - 130)) / 5;
    metal.tube([[x, r, zf - 1], [x, r, zf + 22], [x, r - 5, zf + 31], [x, 0, zf + 33], [x, 5 - r, zf + 31], [x, -r, zf + 22], [x, -r, zf - 1]], 1.7, '#2f3134', 22, 7);
  }
}

/** Hot-swap supply: the module's own sheet-metal rim, a pull handle and its release tab. */
function dressSupply({ paint: skin, metal }: Batches, r: R, X: (x: number) => number, Y: (y: number) => number, Z: (z: number) => number) {
  const [x0, x1] = [X(r.x), X(r.x + r.w)];
  const [y0, y1] = [Y(r.y + r.h), Y(r.y)];
  const mx = (x0 + x1) / 2;
  for (const y of [y0, y1]) metal.box(mx, y, Z(0.8), r.w, 1.2, 2.2, '#a4a9ae', 0.4);
  for (const x of [x0, x1]) metal.box(x, (y0 + y1) / 2, Z(0.8), 1.2, r.h, 2.2, '#a4a9ae', 0.4);
  const hx = X(r.x + r.w - 7);
  const s = Math.min(9, r.h * 0.34);
  const my = (y0 + y1) / 2;
  metal.tube([[hx, my + s, Z(0)], [hx, my + s, Z(8)], [hx, my + s - 3, Z(12)], [hx, my, Z(13)], [hx, my - s + 3, Z(12)], [hx, my - s, Z(8)], [hx, my - s, Z(0)]], 1.3, '#1d2024', 18, 6);
  skin.box(X(r.x + 5), my, Z(1.4), 3, Math.min(7, r.h * 0.3), 3, '#2f6f4a', 0.6);
}

/** Hot-swap caddy: perforated blank, ejector lever, coloured release. */
function dressDrive({ paint: skin, perf, metal }: Batches, r: R, X: (x: number) => number, Y: (y: number) => number, Z: (z: number) => number) {
  const cx = X(r.x + r.w / 2);
  const cy = Y(r.y + r.h / 2);
  const back = Z(1) < Z(0);
  const s = back ? -1 : 1;
  skin.box(cx, cy, Z(1), r.w - 0.8, r.h - 0.8, 3, '#1e2022', 0.7);
  const wide = r.w > r.h;
  const [gw, gh] = wide ? [r.w * 0.5, r.h * 0.62] : [r.w * 0.6, r.h * 0.5];
  const [gx, gy] = wide ? [cx - s * r.w * 0.16, cy] : [cx, cy + r.h * 0.14];
  perf.poly([[gx - gw / 2, gy - gh / 2, Z(2.62)], [gx + gw / 2, gy - gh / 2, Z(2.62)], [gx + gw / 2, gy + gh / 2, Z(2.62)], [gx - gw / 2, gy + gh / 2, Z(2.62)]], [0, 0, s], '#5b636d');
  // Lever along the long side, latch at its end.
  if (wide) {
    metal.box(cx + s * r.w * 0.27, cy + r.h * 0.06, Z(3), 2, r.h * 0.62, 1.8, '#8a929b', 0.5);
    skin.box(cx + s * r.w * 0.27, cy - r.h * 0.34, Z(3), 3, 2.2, 1.8, '#a34a1f', 0.4);
  } else {
    metal.box(cx, cy - r.h * 0.2, Z(3), r.w * 0.62, 1.8, 1.8, '#8a929b', 0.5);
    skin.box(cx - s * r.w * 0.22, cy - r.h * 0.34, Z(3), 2.4, 2.4, 1.8, '#a34a1f', 0.4);
  }
}

// ── Shared resources + the merged room ──────────────────────────────────────

/** Status screen: a header rule and a few bars, legible as "a display" and nothing more. */
const lcdTexture = () => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#04211f';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#5eead4';
  g.font = '600 20px ui-monospace, monospace';
  g.fillText('ONLINE', 12, 25);
  g.fillText('100%', 190, 25);
  for (let i = 0; i < 12; i++) {
    g.globalAlpha = i < 9 ? 0.95 : 0.25;
    g.fillRect(12 + i * 19.6, 38, 15, 14);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

export interface GearKit {
  group: THREE.Group;
  /** Same powder coat as the merged plates, for each device's own textured face. */
  faceMaterial: () => THREE.MeshStandardMaterial;
  materials: Record<SurfaceKind, THREE.MeshStandardMaterial>;
  rebuild: (parts: Iterable<GearParts>, extraFans: readonly THREE.Matrix4[], extraScrews: readonly THREE.Matrix4[]) => void;
  /** Which jacks have a cable in them: their link lights come on. */
  link: (cabled: ReadonlySet<string>) => void;
  /** Recolour for this instant. `null` = steady. Returns false when nothing can blink. */
  blink: (now: number | null) => boolean;
  dispose: () => void;
}

export function createGearKit(envMap: THREE.Texture): GearKit {
  const group = new THREE.Group();
  const powder = powderNormal();
  const perfMap = perforatedTexture();
  const ledMap = ledTexture();
  const lcdMap = lcdTexture();
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  // Reflections ignore occlusion, so an unshaded chassis top 1U below its neighbour would
  // mirror a bright room it cannot see. Owning the env map is what lets it be turned down.
  const deep = { envMap, envMapIntensity: 0.22 };
  const materials: GearKit['materials'] = {
    shell: std({ roughness: 0.62, metalness: 0.45, ...deep }),
    paint: std({ roughness: 0.5, metalness: 0.35, normalMap: powder, normalScale: new THREE.Vector2(0.035, 0.035) }),
    metal: std({ roughness: 0.36, metalness: 0.85, normalMap: powder, normalScale: new THREE.Vector2(0.03, 0.03) }),
    perf: std({ roughness: 0.5, metalness: 0.6, map: perfMap, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, ...deep }),
    lcd: std({ color: '#000000', roughness: 0.15, emissive: '#ffffff', emissiveMap: lcdMap, emissiveIntensity: 0.85 }),
  };
  const plastic = std({ roughness: 0.42, metalness: 0.1 });
  const shapes: Record<SpotKind, [THREE.BufferGeometry, THREE.Material]> = {
    jack: [jackShape(), plastic],
    outlet: [outletShape(), plastic],
    outlet19: [outletShape(true), plastic],
    slot: [slotShape(), std({ roughness: 0.3, metalness: 0.8 })],
    coupler: [couplerShape(), plastic],
    cage: [cageShape(), std({ roughness: 0.3, metalness: 0.8 })],
    fan: [fanShape(), plastic],
    screw: [screwShape(), std({ roughness: 0.28, metalness: 0.9 })],
  };
  const lens = new THREE.PlaneGeometry(1, 1);
  const glow = new THREE.MeshBasicMaterial({ map: ledMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  let ledMesh: THREE.InstancedMesh | null = null;
  let lamps: { led: Led; lit: boolean; seed: number }[] = [];

  const put = (m: THREE.Mesh) => {
    noPick(m);
    m.matrixAutoUpdate = false;
    group.add(m);
    return m;
  };

  const blink: GearKit['blink'] = (now) => {
    if (!ledMesh) return false;
    let live = false;
    lamps.forEach(({ led, lit, seed }, i) => {
      let k = 0;
      if (lit) {
        k = 1;
        const busy = led.role === 'busy' || (led.role === 'link' && led.amber);
        if (busy) {
          live = true;
          // Bursts, not a metronome: each lamp has quiet spells and its own rate.
          if (now === null) k = 0.8;
          else {
            const t = now / 1000 + seed * 40;
            const awake = Math.sin(t * (0.35 + seed * 0.5)) > -0.35;
            k = awake && jitter(Math.floor(t * 7), seed) > 0.45 ? 1 : 0.12;
          }
        }
      }
      const c = paint(led.amber ? '#ff9d1e' : '#3dfc86');
      ledMesh!.setColorAt(i, scratch.copy(c).multiplyScalar(k * 1.15));
    });
    ledMesh.instanceColor!.needsUpdate = true;
    return live;
  };
  const scratch = new THREE.Color();

  return {
    group,
    materials,
    faceMaterial: () => new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.35 }),
    rebuild(partsIn, extraFans, extraScrews) {
      const parts = [...partsIn];
      for (const o of [...group.children]) {
        group.remove(o);
        if (o instanceof THREE.InstancedMesh) o.dispose();
        else (o as THREE.Mesh).geometry.dispose();
      }
      for (const k of Object.keys(materials) as SurfaceKind[]) {
        const chunks = parts.flatMap((p) => p.surfaces[k] ?? []);
        if (!chunks.length) continue;
        const m = put(new THREE.Mesh(mergeChunks(chunks), materials[k]));
        m.castShadow = k === 'shell' || k === 'paint' || k === 'metal';
        m.receiveShadow = k !== 'lcd';
      }
      for (const k of Object.keys(shapes) as SpotKind[]) {
        const at = parts.flatMap((p) => p.spots[k]).concat(k === 'fan' ? extraFans : k === 'screw' ? extraScrews : []);
        if (!at.length) continue;
        const m = new THREE.InstancedMesh(shapes[k][0], shapes[k][1], at.length);
        at.forEach((q, i) => m.setMatrixAt(i, q));
        m.receiveShadow = true;
        put(m);
      }
      lamps = parts.flatMap((p) => p.leds).map((led, i) => ({ led, lit: led.role !== 'link', seed: jitter(i, 9) }));
      ledMesh = null;
      if (lamps.length) {
        ledMesh = new THREE.InstancedMesh(lens, glow, lamps.length);
        const m = new THREE.Matrix4();
        lamps.forEach(({ led }, i) => {
          const size = (led.r > 2 ? 1.6 : led.r) * 6;
          m.makeRotationY(led.back ? Math.PI : 0).scale(new THREE.Vector3(size, size, 1)).setPosition(led.pos);
          ledMesh!.setMatrixAt(i, m);
        });
        put(ledMesh);
        ledMesh.renderOrder = 2;
      }
    },
    link(cabled) {
      for (const l of lamps) l.lit = l.led.role !== 'link' || cabled.has(l.led.port);
      blink(null);
    },
    blink,
    dispose() {
      for (const o of group.children) if (o instanceof THREE.InstancedMesh) o.dispose(); else (o as THREE.Mesh).geometry.dispose();
      group.clear();
      for (const [g, m] of Object.values(shapes)) { g.dispose(); m.dispose(); }
      for (const m of Object.values(materials)) m.dispose();
      lens.dispose();
      glow.dispose();
      for (const t of [powder, perfMap, ledMap, lcdMap]) t.dispose();
    },
  };
}
