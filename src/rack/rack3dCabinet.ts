/**
 * The cabinet: rolled posts, square-hole rails with U numbers, finger ducts for cables,
 * glass sides, a roof with cable entry and fans, and a plinth on levelling feet.
 *
 * Everything static is one batch per material across ALL racks, so a row of cabinets costs
 * the same handful of draw calls as one.
 */
import * as THREE from 'three';
import type { Rack } from '@/model/types';
import type { Spot } from './rack3dRoom';
import { isOpenRack } from './wall';
import { BAY_W, U_PX } from './rackLayout';
import { EAR_HOLE, EAR_W } from './rack3dGear';
import { Batch, canvasTexture, contactTexture, mergeChunks, noPick } from './rack3dKit';

export const DEPTH = 640;
/** Outer frame post, across the front. */
export const POST = 24;
/** Side channel between mounting rail and post: vertical cable management, 0U power. */
const CHANNEL = 26;
export const CAB_W = BAY_W + (EAR_W + 2 + CHANNEL + POST) * 2;
export const GAP = 46;
/** Height of U1's lower edge above the floor. */
export const BASE = 52;
/** Mounting plane: the faceplates of everything in the rack. */
export const FACE_Z = DEPTH / 2 - 26;
/** Centre line of the side channel, from the rack's own centre. */
export const CHANNEL_X = CAB_W / 2 - POST - CHANNEL / 2;
export const CAP = 34;

const RAIL_IN = BAY_W / 2 - 9;
const RAIL_W = 28;
const BLACK = '#1c1e20';
const DARK = '#141516';


export interface CabinetKit {
  group: THREE.Group;
  build: (racks: Rack[], spots: readonly Spot[]) => { fans: THREE.Matrix4[]; screws: THREE.Matrix4[] };
  dispose: () => void;
}

export function createCabinetKit(shared: { shell: THREE.Material; paint: THREE.Material; metal: THREE.Material; perf: THREE.Material }): CabinetKit {
  const group = new THREE.Group();
  // Low roughness at low opacity: the sheet stays invisible until it catches a light.
  const glass = new THREE.MeshStandardMaterial({
    color: '#1d2328', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.13, depthWrite: false,
  });
  const contactMap = contactTexture();
  const contact = new THREE.MeshBasicMaterial({ map: contactMap, transparent: true, depthWrite: false, opacity: 0.6 });
  const railMats = new Map<number, THREE.MeshStandardMaterial>();
  const labels: THREE.Texture[] = [];
  const plates: THREE.Material[] = [];

  /** For so many units; below 0, those of a bracket, which count the other way. */
  const railMat = (u: number) => {
    let m = railMats.get(u);
    if (!m) {
      const map = railTexture(Math.abs(u), u < 0);
      railMats.set(u, (m = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1, roughness: 0.42, metalness: 0.6 })));
    }
    return m;
  };
  const add = (m: THREE.Mesh, cast = false) => {
    noPick(m);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  function clear() {
    for (const o of [...group.children]) {
      group.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    }
    for (const t of labels.splice(0)) t.dispose();
    for (const m of plates.splice(0)) m.dispose();
  }

  return {
    group,
    build(racks, spots) {
      clear();
      const skin = new Batch();
      const shell = new Batch();
      const metal = new Batch();
      const perf = new Batch();
      const pane = new Batch();
      const pool = new Batch();
      const rails = new Map<number, Batch>();
      const fans: THREE.Matrix4[] = [];
      const screws: THREE.Matrix4[] = [];

      racks.forEach((r, i) => {
        const spot = spots[i]!;
        if (spot.bracket) {
          const strip = rails.get(-r.ruHeight) ?? new Batch();
          rails.set(-r.ruHeight, strip);
          for (const b of [skin, metal, strip]) b.at.copy(spot.frame);
          bracket(skin, metal, strip, r.ruHeight * U_PX, spot.faceZ);
          add(plateMesh(r, labels, plates)).position.set(spot.x, spot.base + spot.faceZ * 2 - 34, spot.z + (r.ruHeight * U_PX) / 2 + 9);
          return;
        }
        const { x: cx, z: cz, depth: D, faceZ: F, wall } = spot;
        const H = r.ruHeight * U_PX;
        const open = isOpenRack(r);
        for (const b of [skin, shell, metal, perf, pane, pool]) b.at.makeTranslation(cx, 0, cz);
        const strip = rails.get(r.ruHeight) ?? new Batch();
        rails.set(r.ruHeight, strip);
        strip.at.makeTranslation(cx, 0, cz);
        const y0 = spot.base, y1 = spot.base + H;

        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          post(skin, sx, sz, wall ? y0 - 20 : 30, y1 + 6, D);
          mountingRail(strip, metal, sx, sz, y0, y1, F);
          if (!wall) foot(metal, skin, sx * (CAB_W / 2 - 20), sz * (D / 2 - 26), sx);
          // Rail brackets back to the post, top, middle and bottom.
          for (const y of [y0 + 10, (y0 + y1) / 2, y1 - 10])
            skin.box(sx * (CHANNEL_X + 2), y, sz * (F - 34), CHANNEL + 10, 16, 3, DARK, 0.6);
        }
        // Finger ducts, one slot per U, front only: the rear channel belongs to power.
        for (const sx of [-1, 1]) {
          skin.box(sx * CHANNEL_X, (y0 + y1) / 2, F - 26, CHANNEL - 3, H - 8, 2, DARK, 0.5);
          for (let u = 0; u <= r.ruHeight; u++) {
            const y = Math.min(y1 - 5, Math.max(y0 + 5, y0 + u * U_PX));
            for (const k of [-1, 1]) {
              skin.box(sx * CHANNEL_X + k * (CHANNEL / 2 - 2.5), y, F - 10, 2.2, 5, 32, '#242629', 0.5, '-z');
              skin.box(sx * CHANNEL_X + k * (CHANNEL / 2 - 5), y, F + 6, 6, 5, 2, '#242629', 0.5);
            }
          }
        }

        if (wall) {
          // A bottom panel instead of a plinth, and a back plate against the wall.
          for (const sz of [-1, 1]) skin.box(0, y0 - 11, sz * (D / 2 - 8), CAB_W - POST * 2 + 4, 20, 14, BLACK, 1.4);
          for (const sx of [-1, 1]) skin.box(sx * (CAB_W / 2 - 8), y0 - 11, 0, 14, 20, D - 50, BLACK, 1.4);
          if (!open) {
            shell.box(0, y0 - 16, 0, CAB_W - 30, 3, D - 30, DARK);
            shell.box(0, (y0 + y1) / 2, -D / 2 + 3, CAB_W - 10, H + 30, 4, DARK);
          }
        }
        // Plinth: channel frame, vented kick plates.
        if (!wall) for (const sz of [-1, 1]) {
          skin.box(0, 38, sz * (DEPTH / 2 - 8), CAB_W - POST * 2 + 4, 24, 14, BLACK, 1.4);
          perf.poly([[-250, 30, sz * (DEPTH / 2 - 0.85)], [250, 30, sz * (DEPTH / 2 - 0.85)], [250, 46, sz * (DEPTH / 2 - 0.85)], [-250, 46, sz * (DEPTH / 2 - 0.85)]], [0, 0, sz], '#2c2e31');
        }
        if (!wall) {
          for (const sx of [-1, 1]) skin.box(sx * (CAB_W / 2 - 8), 38, 0, 14, 24, DEPTH - 50, BLACK, 1.4);
          shell.box(0, 46, 0, CAB_W - 30, 3, DEPTH - 30, DARK);
        }

        // Head frame + roof.
        const ry = y1 + CAP / 2;
        for (const sz of [-1, 1]) skin.box(0, ry, sz * (D / 2 - 9), CAB_W - 2, CAP - 4, 18, BLACK, 1.8);
        for (const sx of [-1, 1]) skin.box(sx * (CAB_W / 2 - 9), ry, 0, 18, CAP - 4, D - 36, BLACK, 1.8);
        if (!open) {
          if (wall) skin.box(0, y1 + CAP - 3, 0, CAB_W - 8, 6, D - 8, BLACK, 1.6);
          else roof(skin, perf, y1 + CAP - 6);
          shell.box(0, y1 + CAP - 8, 0, CAB_W - 36, 3, D - 36, DARK);
          for (const x of wall ? [] : [-150, -50, 50, 150]) {
            const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(40, 40, 1)).setPosition(cx + x, y1 + CAP + 0.3, -70);
            fans.push(m);
          }
          for (const sx of [-1, 1]) {
            // Side: glazed panel in a slim frame, with a lock rail across the middle.
            const x = sx * (CAB_W / 2 - 4);
            const span = D - POST * 2 - 12;
            for (const y of [y0 + 3, y1 - 3]) skin.box(x, y, 0, 5, 12, span, BLACK, 1);
            for (const z of [-span / 2 + 5, span / 2 - 5]) skin.box(x, (y0 + y1) / 2, z, 5, H - 6, 11, BLACK, 1);
            pane.poly([[x, y0, -span / 2], [x, y0, span / 2], [x, y1, span / 2], [x, y1, -span / 2]], [sx, 0, 0], '#ffffff');
          }
        }

        // Screws holding the empty rail corners, as they always arrive.
        for (const sz of [-1, 1]) for (const sx of [-1, 1]) for (const y of wall ? [y1 + 12] : [y1 + 12, 38]) {
          const m = new THREE.Matrix4();
          if (sz < 0) m.makeRotationY(Math.PI);
          screws.push(m.setPosition(cx + sx * (CAB_W / 2 - 42), y, cz + sz * (D / 2 + 0.1 - (y === 38 ? 1 : 0))));
        }

        // The texture's dark square is 152/256 of its width.
        if (!wall) {
        const [px, pz] = [(CAB_W / 2) * (256 / 152), (DEPTH / 2) * (256 / 152)];
        pool.poly([[-px, 0.6, -pz], [px, 0.6, -pz], [px, 0.6, pz], [-px, 0.6, pz]], [0, 1, 0], '#ffffff', [[0, 0], [1, 0], [1, 1], [0, 1]]);
        }

        const plate = plateMesh(r, labels, plates).material;
        for (const s of wall ? [1] : [1, -1]) {
          const m = add(new THREE.Mesh(new THREE.PlaneGeometry(250, 22), plate));
          m.position.set(cx, ry, cz + s * (D / 2 + 0.5));
          if (s === -1) m.rotation.y = Math.PI;
        }
      });

      add(new THREE.Mesh(mergeChunks([skin.done()]), shared.paint), true);
      add(new THREE.Mesh(mergeChunks([shell.done()]), shared.shell), true);
      add(new THREE.Mesh(mergeChunks([metal.done()]), shared.metal), true);
      add(new THREE.Mesh(mergeChunks([perf.done()]), shared.perf));
      for (const [u, b] of rails) add(new THREE.Mesh(mergeChunks([b.done()]), railMat(u)));
      const panes = pane.done();
      if (panes.idx.length) {
        const m = add(new THREE.Mesh(mergeChunks([panes]), glass));
        m.receiveShadow = false;
        m.renderOrder = 3;
      }
      const pools = pool.done();
      if (pools.idx.length) add(new THREE.Mesh(mergeChunks([pools]), contact)).receiveShadow = false;
      return { fans, screws };
    },
    dispose() {
      clear();
      for (const m of railMats.values()) {
        m.map!.dispose();
        m.dispose();
      }
      glass.dispose();
      contact.dispose();
      contactMap.dispose();
    },
  };
}

/** The rack's name on a strip; its picture and material are put with those to let go of later. */
function plateMesh(r: Rack, labels: THREE.Texture[], plates: THREE.Material[]) {
  const label = nameplate(r.name, r.ruHeight);
  labels.push(label);
  const plate = new THREE.MeshStandardMaterial({ map: label, roughness: 0.6, metalness: 0 });
  plates.push(plate);
  return new THREE.Mesh(new THREE.PlaneGeometry(250, 22), plate);
}

/**
 * A vertical wall bracket, in the rack's own space: two steel sides with rails at the front, a
 * plate at the wall (up, here) and a bar that ties the sides together at the far end.
 */
function bracket(skin: Batch, metal: Batch, strip: Batch, H: number, F: number) {
  const steel = '#7b8692';
  const x = RAIL_IN + RAIL_W + 4;
  for (const sx of [-1, 1]) {
    mountingRail(strip, metal, sx, 1, 0, H, F);
    // The side gets narrower towards the end, where there is less to hold.
    skin.prism([[sx * x, F - 2], [sx * (x + 5), F - 2], [sx * (x + 5), F - 150], [sx * x, F - 150]], 0, H + 6, steel);
    skin.box(sx * (x + 2.5), H - 16, -75, 5, 44, F * 2 - 150, steel, 1);
    // The foot on the wall, with its bolts.
    skin.box(sx * (x + 20), H + 4, 0, 40, 5, F * 2, steel, 1);
    for (const z of [F - 40, 0, -F + 40]) metal.box(sx * (x + 24), H, z, 13, 6, 13, '#c2c8ce', 2);
  }
  skin.box(0, H - 2, -F + 14, x * 2, 14, 26, steel, 1);
}

/** Roll-formed corner post: chamfered shoulders and the channel folded into two faces. */
function post(b: Batch, sx: number, sz: number, y0: number, y1: number, depth: number) {
  const w = POST, d = 28, c = 3.2, g = 2.6;
  const x = (v: number) => sx * (CAB_W / 2 - w + v);
  const z = (v: number) => sz * (depth / 2 - d + v);
  const p: [number, number][] = [
    [0, 0], [w - c, 0], [w, c], [w, d * 0.36], [w - g, d * 0.42], [w - g, d * 0.6], [w, d * 0.66], [w, d - c], [w - c, d],
    [w * 0.68, d], [w * 0.62, d - g], [w * 0.4, d - g], [w * 0.34, d], [c, d], [0, d - c],
  ];
  b.prism(p.map(([u, v]) => [x(u), z(v)] as const), y0, y1, BLACK);
}

/** 19" rail: an angle whose face carries square holes and U numbers. */
function mountingRail(face: Batch, metal: Batch, sx: number, sz: number, y0: number, y1: number, faceZ: number) {
  const z = sz * (faceZ - 3.2);
  const [a, b] = [sx * RAIL_IN, sx * (RAIL_IN + RAIL_W)];
  // Texture halves: left one has the holes on its right (toward the gear), and vice versa.
  // Seen from the back the room mirrors, so the side follows the viewer, not the sign of x.
  const right = sx * sz > 0;
  const [ua, ub] = right ? [0.5, 1] : [0.5, 0];
  face.poly([[a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z]], [0, 0, sz], '#ffffff', [[ua, 0], [ub, 0], [ub, 1], [ua, 1]]);
  metal.box(sx * (RAIL_IN + RAIL_W - 1), (y0 + y1) / 2, sz * (faceZ - 22), 2.4, y1 - y0, 37, '#6d757e', 0.6);
  metal.box(sx * (RAIL_IN + RAIL_W / 2), (y0 + y1) / 2, sz * (faceZ - 4.6), RAIL_W, y1 - y0, 2.4, '#6d757e', 0.6);
}

function foot(metal: Batch, skin: Batch, x: number, z: number, sx: number) {
  const cyl = (r0: number, r1: number, h: number, y: number, color: string, b: Batch, n = 18) =>
    b.geom(new THREE.CylinderGeometry(r0, r1, h, n), new THREE.Matrix4().makeTranslation(x, y, z), color);
  cyl(11, 13, 4, 2.2, '#24282d', skin);
  cyl(7, 7, 4, 8, '#b2b8bf', metal, 6);
  cyl(3.4, 3.4, 24, 16, '#c2c8ce', metal, 10);
  // Castor set inboard of the foot.
  const [wx, wz] = [x - sx * 46, z - Math.sign(z) * 6];
  const lay = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  for (const o of [-4, 4]) skin.geom(new THREE.CylinderGeometry(11, 11, 5.4, 20), lay.clone().setPosition(wx + o, 11.2, wz), '#17191c');
  metal.box(wx, 20, wz, 18, 10, 16, '#7a828a', 1);
}

/** Roof sheet with two brush-strip cable entries at the back and a perforated field. */
function roof(skin: Batch, perf: Batch, y: number) {
  skin.box(0, y + 3, 0, CAB_W - 8, 6, DEPTH - 8, BLACK, 1.6);
  const t = y + 6.1;
  const slab = (x: number, z: number, w: number, d: number) =>
    perf.poly([[x - w / 2, t, z - d / 2], [x + w / 2, t, z - d / 2], [x + w / 2, t, z + d / 2], [x - w / 2, t, z + d / 2]], [0, 1, 0], '#2d2f32');
  slab(0, 120, CAB_W - 150, 150);
  for (const x of [-170, 170]) {
    skin.box(x, y + 6.4, -225, 210, 2.4, 62, '#26282b', 0.9);
    // Bristles: two combs meeting on a centre line.
    for (let i = 0; i < 40; i++) {
      const bx = x - 97 + i * 4.97;
      for (const k of [-1, 1]) skin.box(bx, y + 7.8, -225 + k * 11, 3.6, 0.8, 20.5, i % 3 ? '#0a0b0d' : '#15181b');
    }
  }
}

/** Both rails of one rack height, side by side: square holes at EIA spacing + U numbers. */
function railTexture(u: number, down: boolean): THREE.CanvasTexture {
  const K = Math.min(4, 4096 / (u * U_PX));
  const t = canvasTexture(Math.round(RAIL_W * 2 * K), Math.round(u * U_PX * K), (g) => {
    g.scale(K, K);
    g.fillStyle = '#8b939c';
    g.fillRect(0, 0, RAIL_W * 2, u * U_PX);
    const hole = BAY_W / 2 - 10 + EAR_HOLE - RAIL_IN;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 7.5px ui-sans-serif, system-ui, sans-serif';
    for (let i = 0; i < u; i++) {
      const y = i * U_PX;
      for (const side of [-1, 1]) {
        const x = RAIL_W + side * hole;
        for (const dy of [4.3, 15, 25.7]) {
          g.fillStyle = '#c3c9cf';
          g.fillRect(x - 3.1, y + dy - 2.7, 6.2, 6.2);
          g.fillStyle = '#060708';
          g.fillRect(x - 2.8, y + dy - 2.8, 5.6, 5.6);
        }
        g.fillStyle = '#15191e';
        g.fillText(String(down ? i + 1 : u - i), RAIL_W + side * (RAIL_W - 5.6), y + 15.4);
      }
      g.fillRect(0, y - 0.3, 4, 0.6);
      g.fillRect(RAIL_W * 2 - 4, y - 0.3, 4, 0.6);
    }
  });
  return t;
}

function nameplate(name: string, u: number): THREE.CanvasTexture {
  return canvasTexture(1000, 88, (g) => {
    g.fillStyle = '#e9edf1';
    g.fillRect(0, 0, 1000, 88);
    g.strokeStyle = '#aab2bb';
    g.lineWidth = 3;
    g.strokeRect(5, 5, 990, 78);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#14181d';
    g.font = '650 50px system-ui, sans-serif';
    g.fillText(`${name}  ·  ${u}U`, 500, 47, 960);
  });
}
