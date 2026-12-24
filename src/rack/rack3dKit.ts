/**
 * Building blocks for the 3D room: a triangle batcher, procedural textures, small helpers.
 *
 * A full cabinet is thousands of little parts. As separate meshes that is thousands of draw
 * calls, so parts are written as triangles into one batch per MATERIAL and as instances of a
 * handful of repeated shapes; colour travels per vertex.
 */
import * as THREE from 'three';

type V3 = readonly [number, number, number];

/** Triangles frozen into typed arrays, so re-merging the room is a memcpy, not a rebuild. */
export interface Chunk {
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array;
  col: Float32Array;
  idx: Uint32Array;
}

const colors = new Map<string, THREE.Color>();
/** Parsed once per hex; the same few dozen paints are asked for thousands of times. */
export function paint(hex: string): THREE.Color {
  let c = colors.get(hex);
  if (!c) colors.set(hex, (c = new THREE.Color(hex)));
  return c;
}

/** Stable 0..1 noise from an integer: variety that never changes between rebuilds. */
export function jitter(i: number, salt = 0): number {
  const s = Math.sin(i * 127.1 + salt * 311.7 + 17.3) * 43758.5453;
  return s - Math.floor(s);
}

export class Batch {
  /** Applied to everything added; must stay rigid (rotation + translation). */
  readonly at = new THREE.Matrix4();
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  private vert(p: V3, n: V3, c: THREE.Color, u: number, v: number) {
    const e = this.at.elements;
    this.pos.push(
      e[0]! * p[0] + e[4]! * p[1] + e[8]! * p[2] + e[12]!,
      e[1]! * p[0] + e[5]! * p[1] + e[9]! * p[2] + e[13]!,
      e[2]! * p[0] + e[6]! * p[1] + e[10]! * p[2] + e[14]!,
    );
    this.nor.push(
      e[0]! * n[0] + e[4]! * n[1] + e[8]! * n[2],
      e[1]! * n[0] + e[5]! * n[1] + e[9]! * n[2],
      e[2]! * n[0] + e[6]! * n[1] + e[10]! * n[2],
    );
    this.col.push(c.r, c.g, c.b);
    this.uv.push(u, v);
  }

  /** Flat polygon (3–4 corners in ring order). The winding is fixed up to face `n`. */
  poly(ps: V3[], n: V3, color: string, uvs?: readonly (readonly [number, number])[]) {
    const [a, b, c] = ps as [V3, V3, V3];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing =
      (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const base = this.pos.length / 3;
    const tint = paint(color);
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    ps.forEach((p, i) => {
      // Default UVs are in px along the face, so tiling textures keep one real-world scale.
      const t = uvs?.[i] ??
        (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]]);
      this.vert(p, n, tint, t[0]!, t[1]!);
    });
    for (let i = 1; i < ps.length - 1; i++) {
      if (facing >= 0) this.idx.push(base, base + i, base + i + 1);
      else this.idx.push(base, base + i + 1, base + i);
    }
  }

  /**
   * A box with chamfered edges. The chamfer is what sells sheet metal: a real edge always
   * catches a line of light, and a mathematically sharp one never does.
   */
  box(
    cx: number, cy: number, cz: number, w: number, h: number, d: number,
    color: string, chamfer = 0, skip = '',
  ) {
    const mid = [cx, cy, cz] as const;
    const half = [w / 2, h / 2, d / 2] as const;
    const c = Math.min(chamfer, half[0] * 0.9, half[1] * 0.9, half[2] * 0.9);
    const at = (o: number[]): V3 => [mid[0] + o[0]!, mid[1] + o[1]!, mid[2] + o[2]!];
    for (let a = 0; a < 3; a++) {
      const u = (a + 1) % 3, v = (a + 2) % 3;
      for (const s of [1, -1]) {
        if (skip.includes(`${s > 0 ? '+' : '-'}${'xyz'[a]}`)) continue;
        const n = [0, 0, 0]; n[a] = s;
        const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
          const o = [0, 0, 0];
          o[a] = s * half[a]!; o[u] = i! * (half[u]! - c); o[v] = j! * (half[v]! - c);
          return at(o);
        });
        this.poly(ring, n as unknown as V3, color);
      }
      if (c <= 0) continue;
      for (const su of [1, -1]) for (const sv of [1, -1]) {
        const n = [0, 0, 0]; n[u] = su * Math.SQRT1_2; n[v] = sv * Math.SQRT1_2;
        const ring = [[0, -1], [1, -1], [1, 1], [0, 1]].map(([k, e]) => {
          const o = [0, 0, 0];
          o[a] = e! * (half[a]! - c);
          o[u] = su * (half[u]! - (k ? c : 0));
          o[v] = sv * (half[v]! - (k ? 0 : c));
          return at(o);
        });
        this.poly(ring, n as unknown as V3, color);
      }
    }
    if (c > 0)
      for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) {
        const k = 1 / Math.sqrt(3);
        this.poly(
          [
            at([x * half[0], y * (half[1] - c), z * (half[2] - c)]),
            at([x * (half[0] - c), y * half[1], z * (half[2] - c)]),
            at([x * (half[0] - c), y * (half[1] - c), z * half[2]]),
          ],
          [x * k, y * k, z * k], color,
        );
      }
  }

  /** A vertical extrusion of a closed XZ outline (rolled cabinet profiles). */
  prism(outline: readonly (readonly [number, number])[], y0: number, y1: number, color: string) {
    let area = 0;
    outline.forEach(([x, z], i) => {
      const [x2, z2] = outline[(i + 1) % outline.length]!;
      area += x * z2 - x2 * z;
    });
    const out = area > 0 ? 1 : -1;
    outline.forEach(([x, z], i) => {
      const [x2, z2] = outline[(i + 1) % outline.length]!;
      const l = Math.hypot(x2 - x, z2 - z) || 1;
      this.poly([[x, y0, z], [x2, y0, z2], [x2, y1, z2], [x, y1, z]],
        [(out * (z2 - z)) / l, 0, (-out * (x2 - x)) / l], color);
    });
  }

  /** Any three.js geometry, baked in. The geometry is consumed (disposed). */
  geom(g: THREE.BufferGeometry, m: THREE.Matrix4, color: string) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = this.pos.length / 3;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3();
    const w = new THREE.Vector3();
    const tint = paint(color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      w.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.vert([v.x, v.y, v.z], [w.x, w.y, w.z], tint, 0, 0);
    }
    const ix = g.index;
    for (let i = 0; i < (ix ? ix.count : p.count); i++) this.idx.push(base + (ix ? ix.getX(i) : i));
    g.dispose();
  }

  tube(points: V3[], radius: number, color: string, segments = 16, radial = 7) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    this.geom(new THREE.TubeGeometry(curve, segments, radius, radial), new THREE.Matrix4(), color);
  }

  done(): Chunk {
    return {
      pos: new Float32Array(this.pos),
      nor: new Float32Array(this.nor),
      uv: new Float32Array(this.uv),
      col: new Float32Array(this.col),
      idx: new Uint32Array(this.idx),
    };
  }
}

export function mergeChunks(chunks: readonly Chunk[]): THREE.BufferGeometry {
  let verts = 0;
  let count = 0;
  for (const c of chunks) {
    verts += c.pos.length / 3;
    count += c.idx.length;
  }
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const idx = new Uint32Array(count);
  let v = 0;
  let k = 0;
  for (const c of chunks) {
    pos.set(c.pos, v * 3);
    nor.set(c.nor, v * 3);
    col.set(c.col, v * 3);
    uv.set(c.uv, v * 2);
    for (let i = 0; i < c.idx.length; i++) idx[k + i] = c.idx[i]! + v;
    v += c.pos.length / 3;
    k += c.idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Decoration must never take a click meant for the port behind it. */
export const noPick = <T extends THREE.Object3D>(o: T): T => {
  o.raycast = () => {};
  return o;
};

/** Remove children and free what they own; shapes shared across rebuilds are flagged. */
export function clearGroup(g: THREE.Group): void {
  for (const o of [...g.children]) {
    g.remove(o);
    o.traverse((n) => {
      const m = n as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (m.geometry && !n.userData.sharedGeometry) m.geometry.dispose();
      if (n instanceof THREE.InstancedMesh) n.dispose();
      if (n.userData.ownMaterial) m.material.dispose();
      if (n.userData.ownMap) (n.userData.ownMap as THREE.Texture).dispose();
    });
  }
}

// ── Textures (drawn, never downloaded) ──────────────────────────────────────

export function canvasTexture(
  w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** One tile = PERF_PX of rack px. */
const PERF_PX = 12;
/** Punched sheet: staggered round holes, each with the lit lower lip of a real punch. */
export function perforatedTexture(): THREE.CanvasTexture {
  const t = canvasTexture(128, 128, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 128, 128);
    const hole = (x: number, y: number) => {
      g.fillStyle = '#d5dae0';
      g.beginPath();
      g.arc(x, y + 1.5, 13.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#07090c';
      g.beginPath();
      g.arc(x, y, 12.5, 0, Math.PI * 2);
      g.fill();
    };
    for (const [x, y] of [[16, 16], [48, 16], [80, 16], [112, 16], [16, 80], [48, 80], [80, 80], [112, 80]] as const) hole(x, y);
    for (const y of [48, 112]) for (const x of [0, 32, 64, 96, 128]) hole(x, y);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(1 / PERF_PX);
  return t;
}

/**
 * Orange-peel normals for powder-coated steel. Without it a large panel reflects the room
 * like polished plastic, which is most of what makes 3D gear look like a toy.
 */
export function powderNormal(): THREE.CanvasTexture {
  const S = 128;
  const height = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) height[i] = jitter(i, 3);
  // Two box blurs that wrap, so the tile has no seam.
  for (let pass = 0; pass < 2; pass++) {
    const src = height.slice();
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let sum = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) sum += src[((y + j + S) % S) * S + ((x + i + S) % S)]!;
        height[y * S + x] = sum / 9;
      }
  }
  const t = canvasTexture(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const h = (i: number, j: number) => height[((y + j + S) % S) * S + ((x + i + S) % S)]!;
        const o = (y * S + x) * 4;
        img.data[o] = 128 + (h(-1, 0) - h(1, 0)) * 220;
        img.data[o + 1] = 128 + (h(0, -1) - h(0, 1)) * 220;
        img.data[o + 2] = 255;
        img.data[o + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(1 / 34);
  return t;
}

/** LED: a hard bright core inside a soft bloom, drawn additively over a dark lens. */
export function ledTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#ffffff');
    r.addColorStop(0.26, '#ffffff');
    r.addColorStop(0.36, 'rgba(255,255,255,0.32)');
    r.addColorStop(0.62, 'rgba(255,255,255,0.08)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Contact shadow: the dark pool under a cabinet that a shadow map cannot resolve. */
export function contactTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g) => {
    g.shadowColor = '#000';
    g.shadowBlur = 44;
    g.shadowOffsetX = 256;
    g.fillStyle = '#000';
    for (let i = 0; i < 2; i++) g.fillRect(52 - 256, 52, 152, 152); // only its shadow lands
  });
}
