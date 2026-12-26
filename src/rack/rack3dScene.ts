/**
 * The 3D rack room (three.js), framework-free. Rack3D.tsx owns its lifetime.
 *
 * Nothing here has its own idea of what gear looks like or where a port is: faceplates are
 * the shared SVG art rasterised to textures, ports come from `devicePortLayout`, and
 * snapping is `snapPort` — so a jack you can hit in 2D is the same jack here.
 *
 * This file owns the room, the camera, picking and the cabling gestures. What things look
 * like lives next door: rack3dGear (equipment), rack3dCabinet, rack3dCables, rack3dKit.
 *
 * World units are rack-layout px × SCALE. Racks stand on y=0 with their front toward +z.
 * Frames are drawn on demand; an idle scene costs nothing. The one exception is activity
 * LEDs, which tick at ~7 fps while effects are on and the tab is visible.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Device, Rack, RackCable } from '@/model/types';
import { isSoftwareRenderer } from './softwareGl';
import { motionOn, playFx } from '@/fx/fx';
import { normalizeWheel, zoomInverted } from '@/input/wheel';
import { followSafariPinch } from '@/input/safariPinch';
import { getZoomOptions } from '@/lib/settings';
import { BAY_W, U_PX, deviceRect, uAtY } from './rackLayout';
import { deviceFaceParts, devicePortLayout } from './rackDeviceArt';
import { isFullDepth, slotOf } from './rackModel';
import { portAt, type PortTarget } from './portHit';
import {
  AIM_SCALE,
  SNAP_REACH_PX,
  portKey,
  betweenCheck,
  fitCheck,
  powerPortKeys,
  snapPort,
  usedPorts,
  type CableGrip,
  type PortSnap,
} from './portSnap';
import { landingRect, type AimAt, type Landing } from './placing';
import { releaseCable, type CablingHost } from './cablingHost';

import { CHANNEL_X, DEPTH, GAP, createCabinetKit } from './rack3dCabinet';
import { createRoomKit, exitCurve, exitSide, planRooms, WALL_Z, type RoomPlan } from './rack3dRoom';
import { groupRuns, rackAreas, runLabel, runsOut, type AreaIndex, type RackArea } from './areas';
import { buildOf, isBracket, isShutBehind } from './wall';
import { hangs } from './bracketArt';
import { cableRadius, cableViews, type CableView } from './cableLook';
import { openLegs } from './joining';
import { hasRearPorts } from './portLayouts';
import { cableMesh, createPlugKit, plugShape, route, type CableEnd, type PlugShape, type Run } from './rack3dCables';
import { EAR_W, FACE_DEFS, buildGear, chassisLength, createGearKit, faceGeometry, holesFor, neutralMetal, readFace, type GearParts } from './rack3dGear';
import { Batch, canvasTexture, clearGroup, mergeChunks, noPick } from './rack3dKit';

const SCALE = 0.01;
const DRAG_PX = 4;
/** Activity LEDs: slow enough to be cheap, fast enough to read as traffic. */
const BLINK_MS = 145;

export interface Scene3DProps {
  racks: Rack[];
  /** Every rack by area, and the areas to draw, each as a room. */
  index?: AreaIndex;
  areas?: readonly RackArea[];
  devices: Device[];
  cables: RackCable[];
  /** How each cable is drawn. Absent: by its kind, all of them shown. */
  cableViews?: ReadonlyMap<string, CableView>;
  selectedId: string | null;
  selectedCableId: string | null;
  host: CablingHost;
  /** Set while library gear is being placed: where would it land if aimed here? */
  aimAt: AimAt | null;
  onPlace: (l: Landing) => void;
  /** Same question for gear already mounted; the selected device can be dragged. */
  aimMove: (id: string, rackId: string, side: 'front' | 'rear', u: number) => Landing | null;
  onMove: (id: string, l: Landing) => void;
  onSelect: (id: string | null) => void;
  onSelectCable: (id: string | null) => void;
  /** Pointer tooltip; null hides it. Coordinates are container-relative px. */
  onHint: (hint: { text: string; x: number; y: number; tone: 'info' | 'ok' | 'bad' } | null) => void;
}

export type CameraPreset = 'angle' | 'front' | 'rear';

export interface RackScene {
  update: (p: Scene3DProps) => void;
  view: (preset: CameraPreset) => void;
  zoom: (factor: number) => void;
  /** Put down an armed/held cable. Returns true if there was one. */
  cancel: () => boolean;
  /** Client position of a port — for tests and tooling. */
  portClient: (key: string) => { x: number; y: number } | null;
  dispose: () => void;
}

interface DeviceEntry {
  sig: string;
  /** Invisible box that takes the clicks; its +z side IS the faceplate, exactly. */
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.Material[]>;
  outline: THREE.Mesh;
  faces: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  svgs: string[];
  parts: GearParts;
  w: number;
  h: number;
  len: number;
  ports: PortTarget[];
  /** The ports on its back, in the pixels of that face. */
  rearPorts: PortTarget[];
}

interface PortPlace extends CableEnd {
  port: PortTarget;
}

interface Hit {
  kind: 'device' | 'cable';
  id: string;
  /** Faceplate px, when a device's own face was hit. */
  x: number;
  y: number;
  /** Its back was hit, which has ports of its own. */
  back?: boolean;
  port: PortTarget | null;
}

/**
 * No usable graphics card: the browser draws WebGL on the CPU (blocked driver, remote
 * desktop, virtual machine). The room still works, but has to ask for far less.
 */
function drawsOnCpu(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false; // three.js reports the missing context itself
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return isSoftwareRenderer(name);
}

export function createRackScene(container: HTMLElement): RackScene {
  const lite = drawsOnCpu();
  const renderer = new THREE.WebGLRenderer({ antialias: !lite, alpha: true });
  const FULL_RATIO = lite ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const MIN_RATIO = lite ? 0.4 : 0.6;
  renderer.setPixelRatio(lite ? MIN_RATIO : FULL_RATIO);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Shadows only change when something moves; orbiting and blinking reuse the last map.
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps product colours true
  renderer.toneMappingExposure = 1.12;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.03).texture;
  room.dispose();
  scene.environment = envMap;
  scene.environmentIntensity = 0.62;
  scene.add(new THREE.HemisphereLight('#eef3f9', '#4b5259', 0.25));
  const sun = new THREE.DirectionalLight('#fffaf2', 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(lite ? 1024 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3.5;
  // Cool fill from the other side, so the shaded flank of a cabinet still has form.
  const fill = new THREE.DirectionalLight('#f1f4f8', 0.5);
  fill.position.set(-12, 7, 9);
  const back = new THREE.DirectionalLight('#eef2f7', 1.3);
  back.position.set(4, 10, -14);
  scene.add(sun, sun.target, fill, back);

  const world = new THREE.Group();
  world.scale.setScalar(SCALE);
  const gear = new THREE.Group();
  const cords = new THREE.Group();
  const live = new THREE.Group();
  /** Shades the ports the cable in hand doesn't fit. */
  const shades = new THREE.Group();
  const shadeMat = new THREE.MeshBasicMaterial({ color: '#0b1220', transparent: true, opacity: 0.66, depthWrite: false, toneMapped: false });
  const slotGhost = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }),
  );
  slotGhost.visible = false;
  slotGhost.renderOrder = 5;
  const outlines = new THREE.Group();
  const faces = new THREE.Group();
  const gearKit = createGearKit(envMap);
  const cabinetKit = createCabinetKit(gearKit.materials);
  const plugKit = createPlugKit();
  const roomKit = createRoomKit();
  let plan: RoomPlan = { spots: [], rooms: [], half: 0, tall: 0 };
  world.add(roomKit.group, cabinetKit.group, gearKit.group, faces, gear, outlines, cords, live, shades, slotGhost);
  scene.add(world);

  const floorTex = tileFloor();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(FLOOR, FLOOR),
    new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false }),
  );
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(FLOOR, FLOOR),
    new THREE.ShadowMaterial({ opacity: 0.24 }),
  );
  for (const m of [floor, shade]) m.rotation.x = -Math.PI / 2;
  shade.position.y = 0.002;
  shade.receiveShadow = true;
  scene.add(floor, shade);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.25, 300);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.zoomToCursor = true; // like every other canvas here
  controls.maxPolarAngle = Math.PI * 0.495;
  // Zooming stops just off the faceplates: past them there is only the inside of a cabinet.
  controls.minDistance = (DEPTH / 2) * SCALE + 1.6;
  controls.maxDistance = 90;

  // Shared materials
  const ghost = new THREE.MeshBasicMaterial({ visible: false });
  const accent = new THREE.MeshBasicMaterial({ color: '#3b82f6', toneMapped: false });
  const jacket = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });
  const jacketFaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, transparent: true, opacity: 0.26, depthWrite: false });

  let props: Scene3DProps | null = null;
  const entries = new Map<string, DeviceEntry>();
  const places = new Map<string, PortPlace>();
  let fixtures: ReturnType<typeof cabinetKit.build> = { fans: [], screws: [] };
  const curves = new Map<string, THREE.Curve<THREE.Vector3>>();
  let index: AreaIndex = rackAreas([], []);
  let rackSig = '';
  let cableSig = '';
  let flashTick = -1;
  let framed = false;
  let disposed = false;

  // ── Frame loop (on demand) ────────────────────────────────────────────────
  let raf = 0;
  const anims = new Set<(now: number) => boolean>(); // returns false when finished
  const invalidate = () => {
    if (!raf && !disposed) raf = requestAnimationFrame(frame);
  };
  /**
   * Resolution follows what the machine can do. While frames keep coming slower than ~42 fps,
   * drop it a notch; when the view comes to rest, draw one full-resolution frame. Motion hides
   * the softness, and a still picture is always sharp.
   */
  let ratio = lite ? MIN_RATIO : FULL_RATIO;
  let lastFrame = 0;
  let pace = 16;
  let sharpen = 0;
  function setRatio(next: number) {
    ratio = next;
    renderer.setPixelRatio(ratio); // re-allocates the buffer; the caller renders right after
  }
  function adapt(now: number) {
    const dt = now - lastFrame;
    lastFrame = now;
    // Only consecutive frames say anything about speed; gaps are just idleness.
    if (dt > 0 && dt < 400) {
      pace += (Math.min(dt, 120) - pace) * 0.25;
      if (pace > 24 && ratio > MIN_RATIO) {
        setRatio(Math.max(MIN_RATIO, ratio * 0.8));
        pace = 16;
      }
    } else {
      pace = 16;
    }
    window.clearTimeout(sharpen);
    if (ratio < FULL_RATIO) {
      sharpen = window.setTimeout(() => {
        if (disposed || press?.dragging) return;
        const learned = ratio;
        setRatio(FULL_RATIO);
        renderer.render(scene, camera);
        // Start the next movement at the speed we already know this machine manages.
        ratio = learned;
        settled = true;
      }, lite ? 500 : 180);
    }
  }
  let settled = false;
  /** The view itself moved. Blinking LEDs also draw frames, and must not touch resolution. */
  let inMotion = false;
  function frame(now: number) {
    raf = 0;
    if (inMotion || anims.size) {
      inMotion = false;
      if (settled) {
        settled = false;
        renderer.setPixelRatio(ratio);
      }
      adapt(now);
    }
    for (const a of [...anims]) if (!a(now)) anims.delete(a);
    controls.update(); // fires 'change' (→ invalidate) for as long as damping coasts
    renderer.render(scene, camera);
    if (anims.size) invalidate();
    scheduleBlink();
  }

  // ── Activity LEDs ─────────────────────────────────────────────────────────
  let blinkTimer = 0;
  let steady = false;
  let slow = lite ? 4 : 0; // on the CPU, decoration never gets a turn
  function scheduleBlink() {
    if (blinkTimer || disposed || slow > 3 || document.hidden) return;
    if (!motionOn()) {
      if (steady) return;
      steady = true; // effects off: settle on one last even frame, then rest
      gearKit.blink(null);
      return invalidate();
    }
    steady = false;
    blinkTimer = window.setTimeout(() => {
      blinkTimer = 0;
      if (disposed || document.hidden) return;
      if (motionOn()) gearKit.blink(performance.now());
      invalidate();
      // A software renderer would spend its whole life on this. If the frame after a blink
      // is late four times running, decoration loses.
      const asked = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        slow = performance.now() - asked > 90 ? slow + 1 : 0;
        if (slow > 3 && !disposed) {
          gearKit.blink(null);
          invalidate();
        }
      }));
    }, BLINK_MS);
  }
  const onVisible = () => {
    if (!document.hidden) invalidate();
  };
  document.addEventListener('visibilitychange', onVisible);
  controls.addEventListener('change', () => {
    inMotion = true;
    invalidate();
  });
  controls.addEventListener('start', () => anims.delete(flight!));

  // ── Textures ──────────────────────────────────────────────────────────────
  const textures = new Map<string, THREE.CanvasTexture>();
  const loader = (svg: string, w: number, h: number, mat: THREE.MeshStandardMaterial) => {
    const apply = (t: THREE.CanvasTexture) => {
      mat.map = t;
      // The art doubles as its own height map: dark cut-outs sink, printed marks rise.
      mat.bumpMap = t;
      mat.bumpScale = 1.2;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
      invalidate();
    };
    const hit = textures.get(svg);
    if (hit) return apply(hit);
    // Crisp enough to read a 5 px port number up close; a crowded room trades some for memory.
    const scale = Math.min((props?.devices.length ?? 0) > 60 ? 3 : 4, renderer.capabilities.maxTextureSize / Math.max(w, h));
    const img = new Image();
    img.onload = () => {
      if (disposed) return;
      const raced = textures.get(svg); // two devices with one face both start loading it
      if (raced) return apply(raced);
      const t = canvasTexture(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), (g) =>
        g.drawImage(img, 0, 0, g.canvas.width, g.canvas.height),
      );
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures.set(svg, t);
      apply(t);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };
  const artSvg = (d: Device, w: number, h: number, face: 'front' | 'rear') => {
    // A name printed on the back would sit behind the fans; hovering says it anyway.
    const art = deviceFaceParts(d, { x: 0, y: 0, w, h }, face, face === 'rear').join('');
    return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * 4}" height="${h * 4}" viewBox="0 0 ${w} ${h}">` +
    `${FACE_DEFS}${neutralMetal(art, face === 'rear' && d.type !== 'ups')}</svg>`
    );
  };

  // ── Build ─────────────────────────────────────────────────────────────────
  function buildCabinets(racks: Rack[]) {
    fixtures = cabinetKit.build(racks, plan.spots);
    roomKit.build(plan, racks);
  }

  function buildDevice(d: Device, rack: Rack, i: number) {
    const spot = plan.spots[i]!;
    const slot = slotOf(d);
    const r = deviceRect(rack, d);
    const rail = slot.mount === 'rail';
    const full = isFullDepth(d.type);
    // What hangs from a bracket is as long as it is deep.
    const len = spot.bracket && !rail ? Math.min(hangs(rack, d).px, spot.bracket === 'up' || spot.bracket === 'down' ? spot.top - 30 : BAY_W + spot.faceZ) : chassisLength(d, spot.faceZ * 2);
    const front = artSvg(d, r.w, r.h, 'front');
    const rear = (full || hasRearPorts(d)) && !rail ? artSvg(d, r.w, r.h, 'rear') : '';
    const sig = `${spot.x},${spot.base},${spot.z},${spot.faceZ},${spot.bracket}|${r.x},${r.y}|${rack.ruHeight}|${slot.side}|${len}|${d.type}|${d.name}|${front}|${rear}`;
    const old = entries.get(d.id);
    if (old?.sig === sig) return false;
    if (old) dropDevice(d.id, old);

    const flip = slot.side === 'rear' ? -1 : 1;
    // BoxGeometry groups: +x −x +y −y +z(face) −z(back). Never drawn: picking reads the
    // face UV off material index 4, so what is under the pointer cannot depend on trim.
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, r.h, len), Array<THREE.Material>(6).fill(ghost));
    mesh.position.set(
      // 0U gear hangs in the side channel, where a power strip really goes.
      flip * (rail ? CHANNEL_X : r.x + r.w / 2 - BAY_W / 2),
      rack.ruHeight * U_PX - (r.y + r.h / 2),
      flip * (spot.faceZ + (rail ? 20 : 0) - len / 2),
    );
    if (flip === -1) mesh.rotation.y = Math.PI;
    mesh.applyMatrix4(spot.frame);
    mesh.userData = { kind: 'device', id: d.id };
    gear.add(mesh);
    mesh.updateMatrix();
    const portsOn = (face: 'front' | 'rear') => devicePortLayout(d, { x: 0, y: 0, w: r.w, h: r.h }, face).map((p) => ({
      deviceId: d.id, ifaceId: p.ifaceId, x: p.x, y: p.y, w: p.w, h: p.h,
    }));
    const [ports, rearPorts] = [portsOn('front'), rear ? portsOn('rear') : []];

    const [art, rearArt] = [readFace(front), rear ? readFace(rear) : null];
    const plate = (svg: string, tint: string, holes: Parameters<typeof faceGeometry>[2], behind: boolean) => {
      const mat = gearKit.faceMaterial();
      mat.color.set(tint);
      loader(svg, r.w, r.h, mat);
      const m = noPick(new THREE.Mesh(faceGeometry(r.w, r.h, holes), mat));
      m.position.z = behind ? -len / 2 : len / 2;
      if (behind) m.rotation.y = Math.PI;
      m.updateMatrix();
      m.matrix.premultiply(mesh.matrix).decompose(m.position, m.quaternion, m.scale);
      m.receiveShadow = true;
      faces.add(m);
      return m;
    };
    const plates = [plate(front, art.plate, holesFor(art), false)];
    if (rearArt) plates.push(plate(rear, rearArt.plate, holesFor(rearArt), true));

    const outline = noPick(new THREE.Mesh(frameGeometry(r.w + (rail ? 6 : EAR_W * 2 + 4), r.h + 3, len + 8), accent));
    outline.visible = false;
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outlines.add(outline);

    entries.set(d.id, {
      sig, mesh, outline, faces: plates, svgs: rear ? [front, rear] : [front], w: r.w, h: r.h, len, ports, rearPorts,
      parts: buildGear({ device: d, w: r.w, h: r.h, len, ports, rearPorts, front: art, rear: rearArt, matrix: mesh.matrix }),
    });
    const power = powerPortKeys([d]);
    const about = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    for (const [p, out] of [...ports.map((p) => [p, 1] as const), ...rearPorts.map((p) => [p, -1] as const)]) {
      places.set(portKey(p), {
        port: p,
        pos: new THREE.Vector3(out * (p.x + p.w / 2 - r.w / 2), r.h / 2 - (p.y + p.h / 2), (out * len) / 2).applyMatrix4(mesh.matrix),
        normal: new THREE.Vector3(0, 0, flip * out).transformDirection(spot.frame),
        turn: out === 1 ? mesh.quaternion.clone() : mesh.quaternion.clone().multiply(about),
        spot,
        top: spot.top,
        power: power.has(portKey(p)),
        w: p.w,
        h: p.h,
      });
    }
    return true;
  }
  function dropDevice(id: string, e: DeviceEntry) {
    gear.remove(e.mesh);
    e.mesh.geometry.dispose();
    outlines.remove(e.outline);
    e.outline.geometry.dispose();
    for (const f of e.faces) {
      faces.remove(f);
      f.geometry.dispose();
      f.material.dispose();
    }
    for (const p of [...e.ports, ...e.rearPorts]) places.delete(portKey(p));
    entries.delete(id);
  }

  /** Tags on the bundles that leave each room: how many, and where to. */
  function buildSigns() {
    if (!props) return;
    const list = plan.rooms.flatMap((room) => {
      const runs = groupRuns(index, room.area, runsOut(index, new Set(room.area.racks.map((r) => r.id)), props!.devices, props!.cables));
      return (['left', 'right'] as const).flatMap((side) =>
        runs.filter((g) => g.side === side).map((g, row) => ({ room, side, row, text: side === 'left' ? `← ${runLabel(g)}` : `${runLabel(g)} →` })),
      );
    });
    roomKit.signs(list, plan.half);
  }

  function buildCables() {
    if (!props) return;
    clearGroup(cords);
    curves.clear();
    const held = grip?.replug?.cableId;
    const sel = props.selectedCableId;
    const picked: Run[] = [];
    const rest: Run[] = [];
    const ends: Record<'picked' | 'rest', { at: PortPlace; color: string; shape: PlugShape }[]> = { picked: [], rest: [] };
    const linked = new Set<string>();
    const homeOf = new Map(props.devices.map((d) => [d.id, d.rackId]));
    const views = props.cableViews ?? cableViews(props.cables, props.devices);
    const [dimmed, dimEnds]: [Run[], { at: PortPlace; color: string; shape: PlugShape }[]] = [[], []];
    props.cables.forEach((c, i) => {
      const v = views.get(c.id);
      if (!v || (v.hide && c.id !== sel)) return;
      const a = places.get(portKey(c.aEnd));
      const b = places.get(portKey(c.bEnd));
      if (c.id === held) return;
      const [ra, rb] = [homeOf.get(c.aEnd.deviceId), homeOf.get(c.bEnd.deviceId)];
      if (index.apart(ra, rb)) {
        // Another room: each end goes out of its own. What lies between is nobody's drawing.
        for (const [end, key, home, far] of [[a, portKey(c.aEnd), ra, rb], [b, portKey(c.bEnd), rb, ra]] as const) {
          const room = end && plan.rooms[end.spot.room];
          if (!end || !room) continue;
          const curve = exitCurve(end, room, exitSide(index, index.areaOf(home)!, index.areaOf(far)!), i % 5);
          if (!curves.has(c.id)) curves.set(c.id, curve);
          linked.add(key);
          const mine = c.id === sel;
          (mine ? picked : v.dim ? dimmed : rest).push({ id: c.id, curve, color: v.color, radius: cableRadius(v.family) + (mine ? 1 : 0) });
          (mine ? ends.picked : v.dim ? dimEnds : ends.rest).push({ at: end, color: v.color, shape: plugShape(v.family) });
        }
        return;
      }
      if (!a || !b) return;
      const mine = c.id === sel;
      const curve = route(a, b.pos, b, i % 5, i);
      curves.set(c.id, curve);
      linked.add(portKey(c.aEnd)).add(portKey(c.bEnd));
      const shape = plugShape(v.family);
      (mine ? picked : v.dim ? dimmed : rest).push({ id: c.id, curve, color: v.color, radius: cableRadius(v.family) + (mine ? 1 : 0) });
      (mine ? ends.picked : v.dim ? dimEnds : ends.rest).push({ at: a, color: v.color, shape }, { at: b, color: v.color, shape });
    });
    const dim = picked.length > 0;
    if (picked.length) cords.add(cableMesh(picked, jacket, true), ...plugKit.make(ends.picked));
    if (rest.length) cords.add(cableMesh(rest, dim ? jacketFaint : jacket, true), ...plugKit.make(ends.rest, dim ? 0.3 : 1));
    if (dimmed.length) cords.add(cableMesh(dimmed, jacketFaint, true), ...plugKit.make(dimEnds, 0.3));
    for (const o of cords.children) if (o.userData.kind === 'cable') o.castShadow = (o as THREE.Mesh).material === jacket;
    gearKit.link(linked);
    renderer.shadowMap.needsUpdate = true;
  }

  function flash(ids: readonly string[]) {
    if (!motionOn()) return;
    for (const id of ids) {
      const curve = curves.get(id);
      if (!curve) continue;
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(9, 16, 12),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, toneMapped: false }),
      );
      const start = performance.now();
      world.add(ball);
      anims.add((now) => {
        const t = Math.min(1, Math.max(0, (now - start) / 650));
        ball.position.copy(curve.getPoint(t));
        ball.material.opacity = 1 - t * t;
        ball.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.7);
        if (t < 1 && !disposed) return true;
        world.remove(ball);
        ball.geometry.dispose();
        ball.material.dispose();
        return false;
      });
    }
  }

  // ── Camera ────────────────────────────────────────────────────────────────
  let flight: ((now: number) => boolean) | null = null;
  function view(preset: CameraPreset, instant = false) {
    const racks = props?.racks ?? [];
    if (!racks.length) return;
    const wideHalf = plan.half;
    const { tall } = plan;
    // Faces that point up are looked at from above; and with nothing but brackets there is
    // only bare wall under them, which would take the room from what is to be seen.
    const up = plan.spots.some((x) => x.bracket === 'up');
    const onlyBrackets = plan.spots.every((x) => x.bracket);
    const onlyUp = plan.spots.every((x) => x.bracket === 'up');
    // Ports to the left are looked at from there.
    const hand = plan.spots.length > 0 && plan.spots.every((x) => x.bracket === 'left') ? -1 : 1;
    const aside = onlyBrackets && plan.spots.every((x) => x.bracket === 'left' || x.bracket === 'right');
    const lowest = onlyBrackets ? Math.min(...plan.spots.map((x) => x.base)) - 60 : 0;
    const box = new THREE.Box3(
      new THREE.Vector3(-wideHalf, lowest, onlyBrackets ? WALL_Z : -DEPTH / 2).multiplyScalar(SCALE),
      new THREE.Vector3(wideHalf, onlyBrackets ? Math.max(...plan.spots.map((x) => x.top)) : tall, onlyBrackets ? WALL_Z + 200 : DEPTH / 2).multiplyScalar(SCALE),
    );
    const s = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    c.y -= s.y * 0.05; // leave room for the controls along the bottom edge
    const dir = {
      angle: new THREE.Vector3(aside ? 1.3 * hand : 0.62, onlyUp ? 1.25 : up ? 0.75 : 0.3, 1),
      front: new THREE.Vector3(0, onlyUp ? 3 : 0.02, 1),
      rear: new THREE.Vector3(0, 0.02, -1),
    }[preset].normalize();
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const wide = preset === 'angle' ? s.x * 0.86 + s.z * 0.55 : s.x;
    const dist = Math.max(s.y / 2 / half, wide / 2 / (half * camera.aspect)) * (preset === 'angle' ? 1.3 : 1.2) + s.z / 2;
    const to = c.clone().addScaledVector(dir, dist);
    if (flight) anims.delete(flight);
    if (instant || !motionOn()) {
      camera.position.copy(to);
      controls.target.copy(c);
      invalidate();
      return;
    }
    const from = camera.position.clone();
    const fromT = controls.target.clone();
    // Swing around the racks rather than through them.
    const sph = new THREE.Spherical().setFromVector3(from.clone().sub(fromT));
    const end = new THREE.Spherical().setFromVector3(to.clone().sub(c));
    if (end.theta - sph.theta > Math.PI) end.theta -= Math.PI * 2;
    if (sph.theta - end.theta > Math.PI) end.theta += Math.PI * 2;
    const start = performance.now();
    flight = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / 750));
      const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const mix = (a: number, b: number) => a + (b - a) * k;
      controls.target.lerpVectors(fromT, c, k);
      camera.position
        .setFromSpherical(new THREE.Spherical(mix(sph.radius, end.radius), mix(sph.phi, end.phi), mix(sph.theta, end.theta)))
        .add(controls.target);
      return t < 1;
    };
    anims.add(flight);
    invalidate();
  }

  // ── Picking ───────────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function aim(e: { clientX: number; clientY: number }) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function pick(cablesToo = true): Hit | null {
    const body = ray.intersectObjects(gear.children, false)[0];
    const cord = cablesToo ? ray.intersectObjects(cords.children, false)[0] : undefined;
    let hit: Hit | null = null;
    if (body) {
      const id = body.object.userData.id as string;
      const e = entries.get(id)!;
      const back = body.face?.materialIndex === 5 && e.rearPorts.length > 0;
      const face = (body.face?.materialIndex === 4 || back) && body.uv;
      const x = face ? face.x * e.w : e.w / 2;
      const y = face ? (1 - face.y) * e.h : e.h / 2;
      hit = { kind: 'device', id, x, y, ...(back ? { back } : {}), port: face ? portAt(back ? e.rearPorts : e.ports, x, y) : null };
    }
    if (!cord || (body && body.distance < cord.distance)) return hit;
    const id = (cord.object.userData.ids as string[])[cord.instanceId!]!;
    // A cable hanging in front of its own jack must not stop you grabbing that plug.
    if (hit?.port && usedPorts(props!.cables).get(portKey(hit.port)) === id) return hit;
    return { kind: 'cable', id, x: 0, y: 0, port: null };
  }

  // ── Cabling + selection gestures ──────────────────────────────────────────
  let grip: CableGrip | null = null; // in hand: being dragged, or tapped and following
  let press: { x: number; y: number; hit: Hit | null; dragging: boolean; second: boolean } | null = null;
  let snapped = '';

  const nameOf = (p: PortTarget) => {
    const d = props?.devices.find((k) => k.id === p.deviceId);
    return `${d?.name ?? 'Device'} · ${d?.interfaces?.find((i) => i.id === p.ifaceId)?.name ?? 'port'}`;
  };
  /** Ports whose breakout cable has a leg left take one more. */
  function withoutOpenLegs(used: Map<string, string>) {
    for (const k of openLegs(props!.cables, (id) => props!.devices.find((d) => d.id === id))) used.delete(k);
    return used;
  }
  function snapHit(hit: Hit | null, source: PortTarget | null): PortSnap | null {
    if (!props || hit?.kind !== 'device') return null;
    const e = entries.get(hit.id)!;
    return snapPort(
      {
        ports: hit.back ? e.rearPorts : e.ports,
        boxes: [{ id: hit.id, box: { x: 0, y: 0, w: e.w, h: e.h } }],
        used: withoutOpenLegs(usedPorts(props.cables, grip?.replug?.cableId)),
        between: betweenCheck(props.devices),
        power: powerPortKeys(props.devices),
        misfit: fitCheck(props.devices),
      },
      source,
      hit.x,
      hit.y,
      SNAP_REACH_PX,
      aimable(),
    );
  }
  /** Same rule as 2D, with camera distance standing in for zoom. */
  function aimable() {
    if (!props?.host.tool) return true;
    const dist = camera.position.distanceTo(controls.target) - (DEPTH / 2) * SCALE;
    const pxPerUnit = canvas.clientHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist);
    return pxPerUnit * SCALE >= AIM_SCALE;
  }
  function gripFor(hit: Hit | null): CableGrip | null {
    if (!props || hit?.kind !== 'device') return null;
    if (hit.port && aimable()) {
      const cable = props.cables.find((c) => c.id === usedPorts(props!.cables).get(portKey(hit.port!)));
      if (!cable) return { source: hit.port };
      const end = portKey(cable.aEnd) === portKey(hit.port) ? 'a' : 'b';
      const far = places.get(portKey(end === 'a' ? cable.bEnd : cable.aEnd));
      return far
        ? { source: far.port, replug: { cableId: cable.id, end, origin: hit.port, color: cable.color } }
        : null;
    }
    const best = props.host.tool ? snapHit({ ...hit, port: null }, null) : null;
    return best?.free ? { source: best.port } : null;
  }

  function dropLive() {
    clearGroup(live);
    snapped = '';
    props?.onHint(null);
  }
  function setGrip(g: CableGrip | null) {
    const rebuild = !!(g?.replug || grip?.replug);
    grip = g;
    shadeMisfits();
    if (!g) dropLive();
    if (rebuild) buildCables();
    invalidate();
  }
  function shadeMisfits() {
    clearGroup(shades);
    if (!grip || !props) return;
    const from = grip.source;
    const why = fitCheck(props.devices);
    const out = [...places.values()].filter((p) => portKey(p.port) !== portKey(from) && why(from, p.port));
    if (!out.length) return;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), shadeMat, out.length);
    const at = new THREE.Object3D();
    out.forEach((p, i) => {
      at.position.copy(p.pos).addScaledVector(p.normal, 5);
      at.quaternion.copy(p.turn);
      at.scale.set(p.w, p.h, 1);
      at.updateMatrix();
      mesh.setMatrixAt(i, at.matrix);
    });
    shades.add(mesh);
  }
  const local = (e: { clientX: number; clientY: number }) => {
    const r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function trackCable(e: PointerEvent) {
    if (!grip || !props) return;
    const src = places.get(portKey(grip.source));
    if (!src) return;
    const hit = pick(false);
    const snap = snapHit(hit, grip.source);
    const target = snap ? places.get(portKey(snap.port))! : null;
    let end: THREE.Vector3;
    if (target) end = target.pos;
    else {
      // Free end: on whatever is under the pointer, else the plane of the source face.
      const plane = new THREE.Plane(src.normal.clone(), -(src.pos.dot(src.normal) + 40) * SCALE);
      const at = ray.ray.intersectPlane(plane, new THREE.Vector3());
      end = at ? world.worldToLocal(at) : src.pos.clone().addScaledVector(src.normal, 60);
    }
    clearGroup(live);
    const color = grip.replug?.color ?? props.host.nextColor;
    const tint = snap ? (snap.free ? '#22c55e' : '#ef4444') : null;
    const loose = target ?? { ...src, pos: end };
    live.add(
      cableMesh([{ id: '', curve: route(src, end, target, 0, 0), color, radius: src.power ? 4 : 3.2 }], jacket, false),
      ...plugKit.make([{ at: src, color }, { at: loose, color }]),
    );
    if (tint) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(15, 2.2, 10, 32),
        new THREE.MeshBasicMaterial({ color: tint, toneMapped: false }),
      );
      ring.userData.ownMaterial = true;
      ring.position.copy(end).addScaledVector(target!.normal, 6);
      live.add(ring);
    }
    const key = snap?.free ? portKey(snap.port) : '';
    if (key && key !== snapped) playFx('snap');
    snapped = key;
    const unplugging = !snap && grip.replug && !hit;
    props.onHint({
      ...local(e),
      text: snap
        ? `${snap.why ? 'Does not fit · ' : ''}${nameOf(snap.port)}${snap.free || snap.why ? '' : ' · taken'}`
        : unplugging
          ? 'Release to unplug'
          : 'Drop on any device',
      tone: snap ? (snap.free ? 'ok' : 'bad') : 'info',
    });
    invalidate();
  }

  function finish() {
    if (!grip || !props) return;
    const g = grip;
    const hit = pick(false);
    const snap = snapHit(hit, g.source);
    setGrip(null);
    releaseCable(props.host, g, snap, hit?.kind === 'device' ? hit.id : null, nameOf);
  }

  // ── Placing library gear ──────────────────────────────────────────────────
  /** The slot under the pointer, on whichever rack faces are turned toward the camera. */
  let moving: { id: string; grab: number } | null = null;
  const mover = (m: { id: string; grab: number }): AimAt => (r, side, u) => props!.aimMove(m.id, r, side, u - m.grab);
  function aimSlot(ask: AimAt | null | undefined = moving ? mover(moving) : props?.aimAt): Landing | null {
    if (!props || !ask) return null;
    let best: { t: number; l: Landing | null } | null = null;
    const from = world.worldToLocal(ray.ray.origin.clone());
    props.racks.forEach((r, i) => {
      const spot = plan.spots[i]!;
      const home = spot.frame.clone().invert();
      const o = from.clone().applyMatrix4(home);
      const dir = ray.ray.direction.clone().transformDirection(home); // world scale is uniform
      for (const side of ['front', 'rear'] as const) {
        const flip = side === 'front' ? 1 : -1;
        if (dir.z * flip >= 0) continue; // facing away
        if (side === 'rear' && isShutBehind(r)) continue; // the wall is there
        const t = (flip * spot.faceZ - o.z) / dir.z;
        const x = o.x + dir.x * t;
        const y = o.y + dir.y * t;
        if (t < 0 || Math.abs(x) > BAY_W / 2 || y < 0 || y > r.ruHeight * U_PX) continue;
        if (!best || t < best.t) best = { t, l: ask(r.id, side, uAtY(r, r.ruHeight * U_PX - y)) };
      }
    });
    return (best as { l: Landing | null } | null)?.l ?? null;
  }
  function showSlot(e: { clientX: number; clientY: number } | null) {
    let l: Landing | null = null;
    if (e) {
      aim(e);
      l = aimSlot();
    }
    slotGhost.visible = !!l;
    if (l && props) {
      const i = props.racks.findIndex((r) => r.id === l.rackId);
      const rack = props.racks[i]!;
      const spot = plan.spots[i]!;
      const r = landingRect(rack, l);
      const flip = l.slot.side === 'rear' ? -1 : 1;
      const len = l.slot.depth === 'full' ? spot.faceZ * 2 : 120;
      const rail = l.slot.mount === 'rail';
      slotGhost.scale.set(r.w + 2, r.h, rail ? 40 : len + 4);
      slotGhost.position.set(
        flip * (rail ? CHANNEL_X : r.x + r.w / 2 - BAY_W / 2),
        rack.ruHeight * U_PX - (r.y + r.h / 2),
        flip * (spot.faceZ - (rail ? 0 : len / 2)),
      ).applyMatrix4(spot.frame);
      slotGhost.quaternion.setFromRotationMatrix(spot.frame);
      slotGhost.material.color.set(l.ok ? '#22c55e' : '#ef4444');
    }
    props?.onHint(l && e ? { ...local(e), text: l.label, tone: l.ok ? 'ok' : 'bad' } : null);
    invalidate();
    return l;
  }
  const onDragOver = (e: DragEvent) => {
    if (!props?.aimAt) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    showSlot(e);
  };
  const onDragLeave = () => showSlot(null);
  const onDrop = (e: DragEvent) => {
    const l = showSlot(e);
    showSlot(null);
    if (!l) return;
    e.preventDefault();
    props?.onPlace(l);
  };

  const onDown = (e: PointerEvent) => {
    controls.zoomSpeed = 1; // a touch pinch follows the fingers, whatever the scroll settings
    if (e.button !== 0 || !e.isPrimary || !props) return;
    aim(e);
    const hit = pick();
    const second = grip != null;
    const g = second || props.aimAt ? null : gripFor(hit);
    press = { x: e.clientX, y: e.clientY, hit, dragging: false, second };
    if (!g && !second && !props.aimAt && hit?.kind === 'device' && hit.id === props.selectedId) {
      // The selected device is held, not the room: dragging it moves it.
      const d = props.devices.find((k) => k.id === hit.id)!;
      const span = d.ruSpan ?? 1;
      const down = hit.y / entries.get(hit.id)!.h;
      const home = props.racks.find((r) => r.id === d.rackId);
      const at = Math.floor((home && isBracket(home) ? down : 1 - down) * span);
      moving = { id: hit.id, grab: Math.max(0, Math.min(span - 1, at)) };
      controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
    }
    if (g) {
      grip = g; // claimed: this press is a cable, not an orbit
      shadeMisfits();
      controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!props) return;
    aim(e);
    const cabling = grip && !controls.enabled;
    if (press && !press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_PX) {
      press.dragging = true;
      if (cabling) {
        playFx(grip!.replug ? 'unplug' : 'pick');
        setGrip(grip);
      }
    }
    if (moving) {
      if (press?.dragging) canvas.style.cursor = showSlot(e) ? 'grabbing' : 'not-allowed';
      return;
    }
    if (grip && (cabling ? press?.dragging : !press)) return trackCable(e);
    if (press || e.pointerType === 'touch') return;
    if (props.aimAt) {
      canvas.style.cursor = showSlot(e) ? 'copy' : 'grab';
      return;
    }
    const hit = pick();
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    if (!hit) return props.onHint(null);
    const d = props.devices.find((k) => k.id === hit.id);
    props.onHint({
      ...local(e),
      text: hit.kind === 'cable' ? (props.cableViews?.get(hit.id)?.title.split('\n').slice(0, 2).join(' · ') ?? 'Cable') : hit.port ? nameOf(hit.port) : `${d?.name ?? ''}${hit.id === props.selectedId ? ' · drag to move' : ''}`,
      tone: 'info',
    });
  };
  const onUp = (e: PointerEvent) => {
    const p = press;
    press = null;
    const claimed = grip && !controls.enabled;
    controls.enabled = true;
    if (!p || !props) return;
    aim(e);
    if (moving) {
      const m = moving;
      const l = p.dragging ? aimSlot() : null;
      moving = null;
      showSlot(null);
      if (l) props.onMove(m.id, l);
      return; // a plain click on the selected device leaves it selected
    }
    if (claimed && p.dragging) return finish();
    if (p.dragging) return; // that was an orbit
    if (props.aimAt) {
      const l = aimSlot();
      showSlot(null);
      if (l) props.onPlace(l);
      return;
    }
    if (p.second) return finish(); // closing tap (open space puts it down)
    if (claimed) {
      if (grip!.replug) {
        const id = grip!.replug.cableId;
        grip = null;
        shadeMisfits();
        props.onSelectCable(id);
      } else {
        playFx('pick'); // tapped a jack: it now follows the pointer
        trackCable(e);
      }
      return;
    }
    if (p.hit?.kind === 'cable') props.onSelectCable(p.hit.id);
    else if (p.hit) props.onSelect(p.hit.id);
    else {
      props.onSelect(null);
      props.onSelectCable(null);
    }
  };
  const cancel = () => {
    press = null;
    controls.enabled = true;
    if (moving) {
      moving = null;
      showSlot(null);
      return true;
    }
    if (!grip) return false;
    setGrip(null);
    return true;
  };
  /** Two-finger sideways swipe turns the room; up/down and pinch keep zooming (OrbitControls). */
  const onWheel = (e: WheelEvent) => {
    // OrbitControls does the zooming; its speed carries the user's setting and direction.
    const zoom = getZoomOptions();
    controls.zoomSpeed = zoom.speed * (zoomInverted(normalizeWheel(e), zoom.invert) ? -1 : 1);
    if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (flight) anims.delete(flight);
    const arm = camera.position.clone().sub(controls.target);
    arm.applyAxisAngle(camera.up, THREE.MathUtils.clamp(e.deltaX, -80, 80) * 0.0035);
    camera.position.copy(controls.target).add(arm);
    invalidate();
  };
  function zoom(f: number) {
    const v = camera.position.clone().sub(controls.target);
    v.setLength(THREE.MathUtils.clamp(v.length() / f, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(v);
    invalidate();
  }
  const stopPinch = followSafariPinch(canvas, (f) => {
    if (flight) anims.delete(flight);
    zoom(f);
  });
  const onLeave = () => {
    if (slotGhost.visible) showSlot(null);
    if (!grip) props?.onHint(null);
  };
  // Capture phase: `controls.enabled` must be settled before OrbitControls sees the press.
  canvas.addEventListener('pointerdown', onDown, { capture: true });
  canvas.addEventListener('wheel', onWheel, { capture: true, passive: false });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('dragover', onDragOver);
  canvas.addEventListener('dragleave', onDragLeave);
  canvas.addEventListener('drop', onDrop);
  window.addEventListener('blur', cancel);

  const resize = () => {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    invalidate();
  };
  // The rooms have the colours of the theme.
  const themes = new MutationObserver(() => {
    if (roomKit.repaint()) invalidate();
  });
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  function update(next: Scene3DProps) {
    props = next;
    if (!next.aimAt && !moving && slotGhost.visible) showSlot(null);
    const { racks, devices, cables } = next;
    index = next.index ?? rackAreas(racks, []);
    const areas = next.areas ?? [];
    const rs =
      racks.map((r) => `${r.id}:${r.name}:${r.ruHeight}:${buildOf(r)}:${r.postType === 'wall' ? r.depthMm ?? 0 : ''}`).join('|') +
      areas.map((a) => `#${a.id}:${a.name}:${a.color ?? ''}:${a.racks.map((r) => r.id).join()}`).join('');
    let dirty = false;
    if (rs !== rackSig) {
      dirty = true;
      rackSig = rs;
      plan = planRooms(racks, areas);
      buildCabinets(racks);
      const tall = Math.max(plan.tall * SCALE, 1);
      const span = (plan.half * 2 + GAP) * SCALE;
      sun.position.set(span * 0.25 + 6, tall + 7, 15);
      sun.target.position.set(0, tall / 2, 0);
      const reach = Math.max(span, tall) * 0.8 + 4;
      Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: reach * 4 + 20 });
      sun.shadow.camera.updateProjectionMatrix();
      if (framed) view('angle');
    }
    const at = new Map(racks.map((r, i) => [r.id, i] as const));
    const seen = new Set<string>();
    for (const d of devices) {
      const i = d.rackId != null ? at.get(d.rackId) : undefined;
      if (i === undefined || d.ru == null) continue;
      seen.add(d.id);
      if (buildDevice(d, racks[i]!, i)) dirty = true;
    }
    for (const [id, e] of [...entries])
      if (!seen.has(id)) {
        dropDevice(id, e);
        dirty = true;
      }
    if (dirty) {
      gearKit.rebuild([...entries.values()].map((e) => e.parts), fixtures.fans, fixtures.screws);
      cableSig = '\0'; // fresh LEDs have to be told which jacks are cabled
      const used = new Set([...entries.values()].flatMap((e) => e.svgs));
      for (const [svg, t] of textures)
        if (!used.has(svg)) {
          t.dispose();
          textures.delete(svg);
        }
    }
    for (const [id, e] of entries) e.outline.visible = id === next.selectedId;
    const cs =
      `${next.selectedCableId}|` +
      cables.map((c) => {
        const spot = (k: string) => places.get(k)?.pos.toArray().map(Math.round).join();
        const v = next.cableViews?.get(c.id);
        return `${c.id}${v ? `${v.color}${v.family}${v.dim ?? ''}${v.hide ?? ''}` : `${c.color}${c.kind ?? ''}`}${spot(portKey(c.aEnd))}${spot(portKey(c.bEnd))}`;
      }).join('|');
    if (cs !== cableSig) {
      cableSig = cs;
      buildCables();
      buildSigns();
    }
    if (next.host.flash && next.host.flash.tick !== flashTick) {
      if (flashTick !== -1 || framed) flash(next.host.flash.ids);
      flashTick = next.host.flash.tick;
    }
    if (!framed) {
      framed = true;
      view('front', true);
      view('angle');
    }
    invalidate();
  }

  return {
    update,
    view,
    zoom,
    cancel,
    portClient: (key) => {
      const p = places.get(key);
      if (!p) return null;
      world.updateMatrixWorld();
      camera.updateMatrixWorld();
      const v = world.localToWorld(p.pos.clone()).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(sharpen);
      window.clearTimeout(blinkTimer);
      document.removeEventListener('visibilitychange', onVisible);
      ro.disconnect();
      window.removeEventListener('blur', cancel);
      stopPinch();
      controls.dispose();
      for (const [id, e] of [...entries]) dropDevice(id, e);
      for (const g of [cords, live]) clearGroup(g);
      for (const k of [roomKit, cabinetKit, gearKit, plugKit]) k.dispose();
      themes.disconnect();
      for (const t of textures.values()) t.dispose();
      for (const m of [floor, shade]) {
        m.geometry.dispose();
        m.material.dispose();
      }
      slotGhost.geometry.dispose();
      slotGhost.material.dispose();
      sun.shadow.map?.dispose();
      for (const m of [ghost, accent, jacket, jacketFaint, shadeMat]) m.dispose();
      floorTex.dispose();
      envMap.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Selection frame: the twelve edges as thin bars, since GL lines are one hairline pixel. */
function frameGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const b = new Batch();
  const t = 1.9;
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      b.box(0, (i * h) / 2, (j * d) / 2, w + t, t, t, '#ffffff');
      b.box((i * w) / 2, 0, (j * d) / 2, t, h, t, '#ffffff');
      b.box((i * w) / 2, (j * h) / 2, 0, t, t, d, '#ffffff');
    }
  return mergeChunks([b.done()]);
}

const FLOOR = 72;
/** Raised-floor tiles that fade to nothing, so the room has no visible edge. */
function tileFloor(): THREE.CanvasTexture {
  const S = 2048;
  const TILE = S / 18; // 4 world units ≈ a 600 mm tile
  return canvasTexture(S, S, (g) => {
    for (let y = 0; y < 18; y++)
      for (let x = 0; x < 18; x++) {
        // Barely different panels: a perfectly even grid reads as graph paper.
        g.fillStyle = (x * 7 + y * 13) % 5 < 2 ? 'rgba(148,163,184,0.20)' : 'rgba(148,163,184,0.15)';
        g.fillRect(x * TILE, y * TILE, TILE, TILE);
        g.strokeStyle = 'rgba(30,41,59,0.24)';
        g.lineWidth = 1.1;
        g.strokeRect(x * TILE, y * TILE, TILE, TILE);
        g.strokeStyle = 'rgba(255,255,255,0.16)';
        g.lineWidth = 1;
        g.strokeRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
      }
    const fade = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.47);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = fade;
    g.fillRect(0, 0, S, S);
  });
}
