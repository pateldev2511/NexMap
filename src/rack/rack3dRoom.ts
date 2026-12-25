/**
 * Where each rack is in the 3D room, and the rooms themselves: every area is a room of its own,
 * side by side, with a wall behind the racks. Wall racks hang on it. The walls have no backs, so
 * looking from behind shows the rear of the racks as before.
 */
import * as THREE from 'three';
import type { Rack } from '@/model/types';
import type { AreaIndex, RackArea } from './areas';
import { bracketReach, bracketTall, PX_PER_MM, U_PX } from './rackLayout';
import { BASE, CAB_W, CAP, DEPTH, GAP } from './rack3dCabinet';
import { Batch, canvasTexture, clearGroup, mergeChunks, noPick } from './rack3dKit';
import { facing, isBracket, isOnWall, type Facing } from './wall';

/** A rack's own frame: everything on it is measured from here. */
export interface Spot {
  /** Middle of the rack, across and from front to back. */
  x: number;
  z: number;
  /** Height of U1's lower edge above the floor. */
  base: number;
  /** Outer depth, and how far the mounting planes are from the middle. */
  depth: number;
  faceZ: number;
  wall: boolean;
  /** A vertical bracket, and the way its faces point; null for every other rack. */
  bracket: Facing | null;
  /** The top of the gear in a bracket, above the floor. */
  top: number;
  /**
   * From the rack's own space to the room. In its own space every rack stands upright: 0 is the
   * middle across and from front to back, and the lower edge of the bay. A bracket lies on its back.
   */
  frame: THREE.Matrix4;
  /** Its room, by place in the row; -1 when there are no areas. */
  room: number;
}
export interface Room {
  area: RackArea;
  x0: number;
  x1: number;
  /** The height at which cables leave for other rooms. */
  tray: number;
}
export interface RoomPlan {
  spots: Spot[];
  rooms: Room[];
  /** Half of the whole width, and the top of what is drawn. */
  half: number;
  tall: number;
}

/** The wall behind the racks: room to walk behind those on the floor. */
export const WALL_Z = -DEPTH / 2 - 300;
const WALL_H = 1780;
/** The top of a rack on a wall: about two metres up. */
const REACH = 2000 * PX_PER_MM;
/** The faces of gear in a vertical bracket: low enough to look down on. */
const BRACKET_TOP = 1500 * PX_PER_MM;
/** The bottom panel of a cabinet on a wall. */
const SILL = 22;
const PAD = 130;
const ROOM_GAP = 150;
const ROOM_MIN = CAB_W + PAD * 2;
const FRONT = DEPTH / 2 + 260;

export const planTall = (r: Rack): number => (isBracket(r) ? bracketTall(r) : r.ruHeight * U_PX + CAP);

export function planRooms(racks: readonly Rack[], areas: readonly RackArea[]): RoomPlan {
  const spots: Spot[] = [];
  const rooms: Room[] = [];
  const put = (r: Rack, x: number, room: number) => {
    const wall = isOnWall(r);
    if (isBracket(r)) {
      const reach = bracketReach(r);
      const [depth, H] = [reach + 52, r.ruHeight * U_PX];
      const way = facing(r);
      const tall = bracketTall(r);
      const top = Math.max(way === 'up' ? BRACKET_TOP : REACH, tall + 200);
      const faceZ = reach / 2;
      // What was up is the wall, and what was the front looks where the ports point.
      const front = { up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0] }[way] as [number, number, number];
      const [up, out] = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(...front)];
      spots.push({
        x, room, wall, bracket: way, depth, faceZ, top,
        z: WALL_Z + 12 + H / 2,
        base: top - tall,
        frame: new THREE.Matrix4().makeBasis(up.clone().cross(out), up, out).setPosition(x, top - tall / 2, WALL_Z + 12 + H),
      });
      return;
    }
    const depth = wall ? Math.min(DEPTH, Math.max(230, (r.depthMm ?? 400) * PX_PER_MM + 70)) : DEPTH;
    const z = wall ? WALL_Z + depth / 2 + 6 : 0;
    const base = wall ? Math.max(300 * PX_PER_MM, REACH - planTall(r) - SILL) + SILL : BASE;
    spots.push({
      x, room, wall, bracket: null, depth,
      top: base + r.ruHeight * U_PX,
      faceZ: depth / 2 - 26,
      z, base,
      frame: new THREE.Matrix4().makeTranslation(x, base, z),
    });
  };
  let x = 0;
  if (areas.length === 0) {
    racks.forEach((r) => {
      put(r, x + CAB_W / 2, -1);
      x += CAB_W + GAP;
    });
    x = Math.max(CAB_W, x - GAP);
  } else {
    areas.forEach((area, room) => {
      const wide = area.racks.length * (CAB_W + GAP) - GAP;
      const w = Math.max(ROOM_MIN, wide + PAD * 2);
      const from = spots.length;
      area.racks.forEach((r, i) => put(r, x + (w - wide) / 2 + CAB_W / 2 + i * (CAB_W + GAP), room));
      const top = Math.max(1200, ...area.racks.map((r, i) => spots[from + i]!.base + planTall(r)));
      rooms.push({ area, x0: x, x1: x + w, tray: top + 84 });
      x += w + ROOM_GAP;
    });
    x -= ROOM_GAP;
  }
  for (const s of spots) {
    s.x -= x / 2;
    s.frame.elements[12]! -= x / 2;
  }
  for (const r of rooms) {
    r.x0 -= x / 2;
    r.x1 -= x / 2;
  }
  const highest = Math.max(0, ...racks.map((r, i) => (spots[i] ? spots[i].base + planTall(r) : 0)));
  return { spots, rooms, half: x / 2, tall: rooms.length > 0 ? WALL_H : highest };
}

const PLASTER = { light: '#e6e5e1', dark: '#3d4551' };
const SLAB = { light: '#d3d3cf', dark: '#2c333d' };
const EDGE = { light: '#aeada8', dark: '#59636f' };
type Theme = keyof typeof PLASTER;
const themeNow = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

export interface RoomKit {
  group: THREE.Group;
  /** Draw the rooms; `runs` are the signs where cables leave each for another. */
  build: (plan: RoomPlan, racks: readonly Rack[]) => void;
  signs: (list: readonly { room: Room; side: 'left' | 'right'; row: number; text: string }[], half: number) => void;
  /** Take the colours of the theme; true when they changed. */
  repaint: () => boolean;
  dispose: () => void;
}

export function createRoomKit(): RoomKit {
  const group = new THREE.Group();
  const shell = new THREE.Group();
  const notes = new THREE.Group();
  group.add(shell, notes);
  let theme = themeNow();
  const wall = new THREE.MeshStandardMaterial({ color: PLASTER[theme], roughness: 0.95, metalness: 0 });
  const slab = new THREE.MeshStandardMaterial({ color: SLAB[theme], roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 });
  const trim = new THREE.MeshStandardMaterial({ color: EDGE[theme], roughness: 0.7, metalness: 0.05 });
  const band = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false });
  let last: { plan: RoomPlan; racks: readonly Rack[] } | null = null;

  const add = (b: Batch, m: THREE.Material, cast = false) => {
    const chunk = b.done();
    if (!chunk.idx.length) return;
    const mesh = noPick(new THREE.Mesh(mergeChunks([chunk]), m));
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    shell.add(mesh);
  };

  function build(plan: RoomPlan, racks: readonly Rack[]) {
    last = { plan, racks };
    clearGroup(shell);
    const [walls, floors, edges, bands] = [new Batch(), new Batch(), new Batch(), new Batch()];
    const span = (x0: number, x1: number, h: number) => {
      walls.poly([[x0, 0, WALL_Z], [x1, 0, WALL_Z], [x1, h, WALL_Z], [x0, h, WALL_Z]], [0, 0, 1], '#ffffff');
      edges.box((x0 + x1) / 2, 17, WALL_Z + 4, x1 - x0, 34, 8, '#ffffff', 1);
      edges.box((x0 + x1) / 2, h + 5, WALL_Z - 6, x1 - x0 + 24, 10, 24, '#ffffff', 1);
    };
    for (const r of plan.rooms) {
      span(r.x0, r.x1, WALL_H);
      // The side walls, cut away just in front of the back one.
      for (const [x, inward] of [[r.x0, 1], [r.x1, -1]] as const) {
        walls.box(x - inward * 6, WALL_H / 2, WALL_Z + 90, 12, WALL_H, 180, '#ffffff', 1);
        edges.box(x - inward * 6, 5, (WALL_Z + FRONT) / 2, 6, 10, FRONT - WALL_Z, '#ffffff');
      }
      edges.box((r.x0 + r.x1) / 2, 5, FRONT, r.x1 - r.x0 + 12, 10, 6, '#ffffff');
      floors.poly([[r.x0, 1.2, FRONT], [r.x1, 1.2, FRONT], [r.x1, 1.2, WALL_Z], [r.x0, 1.2, WALL_Z]], [0, 1, 0], '#ffffff');
      if (r.area.color) bands.box((r.x0 + r.x1) / 2, WALL_H - 16, WALL_Z + 7, r.x1 - r.x0 - 4, 22, 6, r.area.color);
      const name = plate(r.area.name, theme);
      const h = 128;
      const w = (h * name.w) / name.h;
      const max = r.x1 - r.x0 - 60;
      const sign = noPick(new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(w, max), h * Math.min(1, max / w)),
        new THREE.MeshBasicMaterial({ map: name.map, transparent: true, toneMapped: false }),
      ));
      sign.userData = { ownMaterial: true, ownMap: name.map };
      sign.position.set(r.x0 + 34 + Math.min(w, max) / 2, WALL_H - 110, WALL_Z + 6);
      shell.add(sign);
    }
    if (plan.rooms.length === 0 && plan.spots.some((s) => s.wall)) {
      // No areas: one stretch of wall behind the racks that need it.
      const hung = plan.spots.filter((s) => s.wall);
      const [a, b] = [Math.min(...hung.map((s) => s.x)), Math.max(...hung.map((s) => s.x))];
      const top = Math.max(...plan.spots.map((s, i) => (s.wall && racks[i] ? s.base + planTall(racks[i]) : 0)));
      span(a - CAB_W / 2 - 150, b + CAB_W / 2 + 150, top + 130);
    }
    plan.spots.forEach((s, i) => {
      if (!s.wall || s.bracket || !racks[i]) return;
      // The plates it hangs from.
      const h = racks[i].ruHeight * U_PX;
      for (const sx of [-1, 1]) for (const y of [s.base + h - 24, s.base + 24])
        edges.box(s.x + sx * (CAB_W / 2 + 9), y, WALL_Z + 6, 34, 26, 12, '#ffffff', 2);
    });
    add(walls, wall);
    add(floors, slab);
    add(edges, trim, true);
    add(bands, band);
  }

  return {
    group,
    build,
    signs(list, half) {
      clearGroup(notes);
      for (const s of list) {
        const t = plate(s.text, 'chip');
        const h = Math.min(84, Math.max(52, half / 27)); // the more rooms, the further away they are seen from
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.map, transparent: true, toneMapped: false, depthWrite: false }));
        sprite.raycast = () => {};
        sprite.userData = { ownMaterial: true, ownMap: t.map, sharedGeometry: true };
        sprite.scale.set((h * t.w) / t.h, h, 1);
        sprite.center.set(s.side === 'left' ? 0 : 1, 0);
        sprite.position.set(s.side === 'left' ? s.room.x0 + 8 : s.room.x1 - 8, s.room.tray + 34 + s.row * (h + 8), DEPTH / 2 + 30);
        sprite.renderOrder = 6;
        notes.add(sprite);
      }
    },
    repaint() {
      if (theme === themeNow()) return false;
      theme = themeNow();
      wall.color.set(PLASTER[theme]);
      slab.color.set(SLAB[theme]);
      trim.color.set(EDGE[theme]);
      if (last) build(last.plan, last.racks);
      return true;
    },
    dispose() {
      clearGroup(shell);
      clearGroup(notes);
      for (const m of [wall, slab, trim, band]) m.dispose();
    },
  };
}

/** Words on a wall, or on the tag of a bundle of cables. */
function plate(text: string, look: Theme | 'chip'): { map: THREE.CanvasTexture; w: number; h: number } {
  const chip = look === 'chip';
  const font = `${chip ? 600 : 680} ${chip ? 52 : 92}px system-ui, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d');
  if (probe) probe.font = font;
  const w = Math.min(2000, Math.ceil((probe?.measureText(text).width ?? text.length * 40) + (chip ? 64 : 12)));
  const h = chip ? 88 : 120;
  const map = canvasTexture(w, h, (g) => {
    if (chip) {
      g.fillStyle = '#0f172a';
      g.beginPath();
      g.roundRect(3, 3, w - 6, h - 6, 40);
      g.fill();
      g.strokeStyle = '#64748b';
      g.lineWidth = 3;
      g.stroke();
    }
    g.font = font;
    g.textBaseline = 'middle';
    g.textAlign = chip ? 'center' : 'left';
    g.fillStyle = chip ? '#f8fafc' : look === 'dark' ? '#dde4ed' : '#3b4048';
    g.fillText(text, chip ? w / 2 : 4, h / 2 + 3, chip ? w - 40 : w - 8);
  });
  return { map, w, h };
}

/** A cable's way out of its room: up past the rack's top, then along to the side wall. */
export function exitCurve(
  end: { pos: THREE.Vector3; normal: THREE.Vector3; spot: Spot },
  room: Room,
  side: 'left' | 'right',
  lane: number,
): THREE.Curve<THREE.Vector3> {
  const { pos: p, normal: n, spot } = end;
  const out = side === 'left' ? -1 : 1;
  const front = spot.z + n.z * (spot.depth / 2 + 26 + lane * 5);
  const beside = spot.x + out * (CAB_W / 2 + 9 + lane * 5);
  const y = room.tray + lane * 7;
  // Out of a bracket it comes from above the faces, not from in front of them.
  const dip = n.y > 0.5 ? 40 : -14;
  const wall = side === 'left' ? room.x0 : room.x1;
  return new THREE.CatmullRomCurve3(
    [
      p.clone().addScaledVector(n, 10),
      p.clone().addScaledVector(n, 22),
      p.clone().addScaledVector(n, 32),
      new THREE.Vector3((p.x + beside) / 2, p.y + dip, front),
      new THREE.Vector3(beside, p.y + dip + 12, front - n.z * 6),
      new THREE.Vector3(beside, p.y + 60, front - n.z * 14),
      new THREE.Vector3(beside, Math.max(p.y + 70, y - 60), front - n.z * 14),
      new THREE.Vector3(beside + out * 24, y, front - n.z * 14),
      new THREE.Vector3(Math.abs(wall - beside) > 60 ? (beside + wall) / 2 : beside + out * 34, y + 2, front - n.z * 14),
      new THREE.Vector3(wall + out * 12, y, front - n.z * 14),
    ],
    false,
    'centripetal',
  );
}

/** Which side of its room a cable to another area leaves by. */
export function exitSide(index: AreaIndex, home: RackArea, far: RackArea): 'left' | 'right' {
  const at = (a: RackArea) => index.areas.findIndex((x) => x.id === a.id);
  return at(far) < at(home) ? 'left' : 'right';
}
