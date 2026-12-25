/** Cables and connectors: where a run goes, how it is drawn, and how it is clicked. */
import * as THREE from 'three';
import { U_PX } from './rackLayout';
import { CHANNEL_X } from './rack3dCabinet';
import type { Spot } from './rack3dRoom';
import type { CableFamily } from '@/model/cableKind';
import { Batch, jitter, mergeChunks, noPick, paint } from './rack3dKit';

export interface CableEnd {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  /** How the plug is turned: out of its port, latch down. */
  turn: THREE.Quaternion;
  spot: Spot;
  top: number;
  power: boolean;
  /** Jack size, so the plug fits the hole it is in. */
  w: number;
  h: number;
}

/** Plug + boot, along the port's normal. The tube starts inside the boot. */
const PLUG_LEN = 27;

/**
 * A believable run. Short hops droop; anything longer is dressed into the side channel the
 * way an installer would, which also keeps the faceplates in between readable.
 */
export function route(a: CableEnd, q: THREE.Vector3, b: CableEnd | null, lane: number, seed: number): THREE.Curve<THREE.Vector3> {
  const p = a.pos;
  const nb = b?.normal ?? a.normal;
  const p1 = p.clone().addScaledVector(a.normal, PLUG_LEN + 5);
  const q1 = q.clone().addScaledVector(nb, PLUG_LEN + 5);
  const dist = p.distanceTo(q);
  const [r1, r2, r3] = [jitter(seed, 1), jitter(seed, 2), jitter(seed, 3)];
  // Three points in line through the boot, or the spline would start to turn inside it.
  const at = a.spot;
  const pts = [p.clone().addScaledVector(a.normal, 10), p.clone().addScaledVector(a.normal, 22), p1];
  const same = a.normal.dot(nb) > 0;
  if (b && same && a.spot === b.spot && Math.abs(p.y - q.y) > U_PX * 4) {
    const z = a.normal.z;
    const mid = (p.x + q.x) / 2 - at.x;
    const s = (Math.abs(mid) > 1 ? mid : p.x - at.x) >= 0 ? 1 : -1;
    const down = Math.sign(q.y - p.y);
    const lx = at.x + s * (CHANNEL_X - 5 + r1 * 10);
    const lz = at.z + z * (at.faceZ - 4 + r2 * 26);
    const leave = (from: THREE.Vector3, dir: number, k: number) => {
      const y = from.y - 9 - k * 9;
      const out = at.z + z * (at.faceZ + 38 + r3 * 16);
      const reach = Math.abs(at.x + s * (CHANNEL_X - 26) - from.x);
      return [
        new THREE.Vector3(from.x + s * Math.min(26, reach * 0.4), y, out),
        new THREE.Vector3(at.x + s * (CHANNEL_X - 30), y - 2 + r1 * 4, out - z * 4),
        new THREE.Vector3(lx, y + dir * 24, lz),
      ];
    };
    pts.push(...leave(p, down, r1), ...leave(q, -down, r2).reverse());
  } else if (same && a.normal.y > 0.5) {
    // Out of faces that point up a cable stands before it bends.
    pts.push(p1.clone().add(q1).multiplyScalar(0.5).addScaledVector(a.normal, 14 + lane * 5 + r1 * 8 + Math.min(90, dist * 0.14)));
  } else if (same) {
    const mid = p1.clone().add(q1).multiplyScalar(0.5);
    mid.addScaledVector(a.normal, 12 + lane * 5 + r1 * 8 + Math.min(80, dist * 0.1));
    mid.y -= 8 + r2 * 7 + Math.min(70, dist * 0.12);
    mid.x += (r3 - 0.5) * 9;
    pts.push(mid);
  } else if (b && a.spot === b.spot) {
    // Front ↔ rear: down the side channel, through the cabinet.
    const x = at.x + ((p.x + q.x) / 2 >= at.x ? 1 : -1) * (CHANNEL_X - 4 + r1 * 8);
    pts.push(
      new THREE.Vector3(x, p.y - 8, at.z + a.normal.z * (at.faceZ + 26)),
      new THREE.Vector3(x, (p.y + q.y) / 2, at.z),
      new THREE.Vector3(x, q.y - 8, at.z + nb.z * (at.faceZ + 26)),
    );
  } else {
    const top = Math.max(a.top, b?.top ?? 0) + 74 + lane * 8;
    pts.push(
      new THREE.Vector3(p.x, top, at.z + a.normal.z * (at.depth / 2 + 24)),
      new THREE.Vector3(q.x, top, (b?.spot ?? at).z + nb.z * ((b?.spot ?? at).depth / 2 + 24)),
    );
  }
  pts.push(q1, q.clone().addScaledVector(nb, 22), q.clone().addScaledVector(nb, 10));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
}

export interface Run {
  id: string;
  curve: THREE.Curve<THREE.Vector3>;
  color: string;
  radius: number;
}

/**
 * Many cables, one mesh. Clicks test the distance from the ray to each centre line instead
 * of a million triangles, and stop short of the boots: a press there belongs to the PORT, so
 * a plug can be grabbed and moved.
 */
export function cableMesh(runs: readonly Run[], material: THREE.Material, pickable: boolean): THREE.Mesh {
  const heavy = runs.length > 150;
  const SEG = heavy ? 44 : 72;
  const RAD = heavy ? 6 : 9;
  const stride = (SEG + 1) * (RAD + 1);
  const pos = new Float32Array(runs.length * stride * 3);
  const nor = new Float32Array(runs.length * stride * 3);
  const col = new Float32Array(runs.length * stride * 3);
  const idx = new Uint32Array(runs.length * SEG * RAD * 6);
  const lines: { pts: THREE.Vector3[]; ball: THREE.Sphere; r: number; id: string }[] = [];
  let k = 0;
  runs.forEach((run, n) => {
    const t = new THREE.TubeGeometry(run.curve, SEG, run.radius, RAD);
    const base = n * stride;
    pos.set(t.getAttribute('position').array as Float32Array, base * 3);
    nor.set(t.getAttribute('normal').array as Float32Array, base * 3);
    const c = paint(run.color);
    for (let i = 0; i < stride; i++) c.toArray(col, (base + i) * 3);
    const ix = t.index!;
    for (let i = 0; i < ix.count; i++) idx[k++] = ix.getX(i) + base;
    t.dispose();
    if (!pickable) return;
    const all = run.curve.getSpacedPoints(64);
    const skip = Math.min(20, Math.ceil((PLUG_LEN - 6) / (run.curve.getLength() / 64)));
    const pts = all.slice(skip, all.length - skip);
    lines.push({ pts, ball: new THREE.Sphere().setFromPoints(pts), r: run.radius, id: run.id });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  const local = new THREE.Ray();
  const inv = new THREE.Matrix4();
  const on = new THREE.Vector3();
  mesh.raycast = (rc, hits) => {
    if (!lines.length) return;
    local.copy(rc.ray).applyMatrix4(inv.copy(mesh.matrixWorld).invert());
    for (const l of lines) {
      if (local.distanceSqToPoint(l.ball.center) > (l.ball.radius + l.r) ** 2) continue;
      let best = Infinity;
      for (let i = 0; i < l.pts.length - 1; i++) {
        if (local.distanceSqToSegment(l.pts[i]!, l.pts[i + 1]!, on) > l.r * l.r) continue;
        best = Math.min(best, on.distanceToSquared(local.origin));
      }
      if (best === Infinity) continue;
      const point = local.at(Math.sqrt(best) - l.r, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      hits.push({ distance: point.distanceTo(rc.ray.origin), point, object: mesh, instanceId: lines.indexOf(l) });
    }
  };
  mesh.userData = { kind: 'cable', ids: lines.map((l) => l.id) };
  return mesh;
}

// ── Connectors ──────────────────────────────────────────────────────────────

/** Skin over stacked rounded-rectangle sections: [z, half-width, half-height, squareness]. */
function loft(b: Batch, sections: readonly (readonly [number, number, number, number])[], color: string, N = 12) {
  const at = ([z, w, h, sq]: readonly [number, number, number, number], i: number) => {
    const t = ((i + 0.5) / N) * Math.PI * 2;
    const f = (v: number) => Math.sign(v) * Math.abs(v) ** sq;
    return [f(Math.cos(t)) * w, f(Math.sin(t)) * h, z] as const;
  };
  for (let s = 0; s < sections.length - 1; s++)
    for (let i = 0; i < N; i++) {
      const [p, q, r, u] = [at(sections[s]!, i), at(sections[s]!, i + 1), at(sections[s + 1]!, i + 1), at(sections[s + 1]!, i)];
      const e1 = [q[0] - p[0], q[1] - p[1], 0] as const;
      const e2 = [u[0] - p[0], u[1] - p[1], u[2] - p[2]] as const;
      const n = [e1[1] * e2[2], -e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(...(n as [number, number, number])) || 1;
      b.poly([p, q, r, u], [n[0]! / l, n[1]! / l, n[2]! / l], color);
    }
}

/** The connector on an end: what it looks like in the room. */
export type PlugShape = 'rj45' | 'mains' | 'shell' | 'duplex';
export const plugShape = (f: CableFamily): PlugShape =>
  f === 'power' ? 'mains' : f === 'fibre' ? 'duplex' : ['dac', 'aoc', 'breakout', 'stacking', 'usb', 'coax'].includes(f) ? 'shell' : 'rj45';

export interface PlugKit {
  /** All connectors of a set of cables, as three draw calls. */
  make: (ends: readonly { at: Pick<CableEnd, 'pos' | 'turn' | 'power' | 'w' | 'h'>; color: string; shape?: PlugShape }[], opacity?: number) => THREE.Object3D[];
  dispose: () => void;
}

export function createPlugKit(): PlugKit {
  // RJ45, cut for a 12 px jack: clear body with its latch, then a ribbed moulded boot.
  const body = new Batch();
  body.box(0, -0.4, 0, 9.2, 6.4, 13, '#dfe8ee', 0.5);
  body.poly([[-1.5, -3.8, 6.5], [1.5, -3.8, 6.5], [1.5, -6, -1], [-1.5, -6, -1]], [0, -0.96, 0.28], '#eef4f8');
  body.poly([[-1.5, -4.4, 6.5], [1.5, -4.4, 6.5], [1.5, -6.6, -1], [-1.5, -6.6, -1]], [0, 0.96, -0.28], '#eef4f8');
  for (let i = 0; i < 8; i++) body.box(-3.1 + i * 0.886, 2.2, 1.6, 0.5, 1.3, 9.6, '#c99a35');
  const boot = new Batch();
  loft(boot, [
    [5.6, 0, 0, 0.5], [5.6, 5.1, 3.9, 0.4], [13, 5, 3.8, 0.45], [14, 4.2, 3.7, 0.6],
    [16, 4.4, 4, 0.7], [16.8, 3.7, 3.6, 0.8], [19, 4.1, 3.9, 0.85], [19.8, 3.4, 3.4, 0.9],
    [22, 3.8, 3.7, 1], [22.8, 3.2, 3.2, 1], [26.5, 3.3, 3.3, 1], [27, 2.8, 2.8, 1], [27.2, 0, 0, 1],
  ], '#ffffff');
  // Snagless hood arching over the latch.
  boot.box(0, -4.7, 7.2, 3.6, 2, 6.4, '#ffffff', 0.7);
  // C14: a square-shouldered moulding.
  const mains = new Batch();
  loft(mains, [
    [0.8, 0, 0, 0.4], [0.8, 6.2, 5.2, 0.35], [10, 6.2, 5.2, 0.35], [13, 5, 4.6, 0.5], [18, 4.2, 4.2, 0.8],
    [18.8, 3.8, 3.8, 1], [21, 4.1, 4.1, 1], [21.8, 3.6, 3.6, 1], [27, 3.7, 3.7, 1], [27.4, 3.2, 3.2, 1], [27.6, 0, 0, 1],
  ], '#ffffff');
  // DAC, AOC and the like: a steel shell with a coloured tab to pull.
  const shell = new Batch();
  shell.box(0, 0, 2, 12.4, 8, 20, '#b9c2cc', 0.5);
  shell.box(0, 0, 13, 10.4, 6.6, 4, '#8a95a2', 0.5);
  const tab = new Batch();
  tab.box(0, 3.4, 15, 7, 1.2, 12, '#ffffff', 0.4);
  loft(tab, [[14.5, 0, 0, 1], [14.5, 3.4, 2.8, 0.8], [22, 3, 2.6, 0.9], [27, 2.4, 2.4, 1], [27.2, 0, 0, 1]], '#ffffff');
  // Duplex LC: two small bodies side by side.
  const duplex = new Batch();
  for (const x of [-2.6, 2.6]) {
    duplex.box(x, 0, 4, 4.2, 5, 15, '#ffffff', 0.5);
    duplex.box(x, 3, 5, 1.6, 1, 9, '#e6edf3', 0.3);
  }
  loft(duplex, [[11, 0, 0, 1], [11, 4.4, 2.2, 0.6], [18, 3, 1.9, 0.8], [27, 1.8, 1.8, 1], [27.2, 0, 0, 1]], '#ffffff');
  const [bodyG, bootG, mainsG, shellG, tabG, duplexG] = [body, boot, mains, shell, tab, duplex].map((b) => mergeChunks([b.done()])) as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.7 });
  const clear = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, transparent: true, opacity: 0.72, envMapIntensity: 1.6 });
  const rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const faint = rubber.clone();
  faint.transparent = true;
  faint.opacity = 0.3;

  const m = new THREE.Matrix4();
  const make: PlugKit['make'] = (ends, opacity = 1) => {
    const out: THREE.Object3D[] = [];
    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, list: typeof ends, tint: boolean) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach(({ at, color }, i) => {
        // Slightly under the opening in both axes; never comically stretched.
        const s = THREE.MathUtils.clamp(Math.min(at.w / 12.4, at.h / 10.4), 0.62, 1.5);
        m.makeRotationFromQuaternion(at.turn).scale(new THREE.Vector3(s, s, 1)).setPosition(at.pos);
        mesh.setMatrixAt(i, m);
        if (tint) mesh.setColorAt(i, paint(color));
      });
      noPick(mesh);
      mesh.castShadow = opacity === 1;
      mesh.userData.sharedGeometry = true;
      out.push(mesh);
    };
    const shapeOf = (e: (typeof ends)[number]): PlugShape => e.shape ?? (e.at.power ? 'mains' : 'rj45');
    const data = ends.filter((e) => shapeOf(e) === 'rj45');
    if (opacity === 1) inst(bodyG, clear, data, false);
    inst(bootG, opacity === 1 ? rubber : faint, data, true);
    const solid = opacity === 1 ? rubber : faint;
    inst(mainsG, solid, ends.filter((e) => shapeOf(e) === 'mains'), true);
    const shells = ends.filter((e) => shapeOf(e) === 'shell');
    inst(shellG, opacity === 1 ? steel : faint, shells, false);
    inst(tabG, solid, shells, true);
    inst(duplexG, solid, ends.filter((e) => shapeOf(e) === 'duplex'), true);
    return out;
  };
  return {
    make,
    dispose() {
      for (const g of [bodyG, bootG, mainsG, shellG, tabG, duplexG]) g.dispose();
      for (const x of [clear, rubber, faint, steel]) x.dispose();
    },
  };
}
