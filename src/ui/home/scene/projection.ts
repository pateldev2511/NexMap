/**
 * A small orthographic camera for the home-screen site scene, plus the helpers the
 * canvas renderer needs: face visibility for axis-aligned boxes, the affine transform
 * that lays an image onto a box face, fitting the model into a viewport, and easing.
 *
 * World axes: x runs right and y runs "south" across the floor; z is up. In plan view
 * (yaw 0, pitch 90 degrees) the floor maps straight onto the screen: +x right, +y down,
 * and height disappears. Lower the pitch and the camera tips back towards the horizon,
 * looking at the model from the +y side; yaw then spins the model about the z axis.
 *
 * Everything here is pure. The functions with an `out` argument write into it, so the
 * renderer can call them every frame without allocating.
 */

export type Vec3 = { x: number; y: number; z: number };
export type Point = { x: number; y: number };
export type Projected = { x: number; y: number; depth: number };

/** Angles in radians; `scale` is pixels per world unit; (cx, cy) is where the origin lands. */
export type Camera = {
  yaw: number;
  pitch: number;
  scale: number;
  cx: number;
  cy: number;
};

/** The camera flattened to the coefficients of its (affine) projection. */
export type ViewMatrix = {
  /** screen x = cx + x*xx + y*xy */
  xx: number;
  xy: number;
  /** screen y = cy + x*yx + y*yy + z*yz */
  yx: number;
  yy: number;
  yz: number;
  /** depth = x*dx + y*dy + z*dz; larger is nearer the viewer */
  dx: number;
  dy: number;
  dz: number;
  cx: number;
  cy: number;
};

export const DEG = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 0 below `a`, 1 above `b`, a smooth S-curve between. */
export function smoothstep(a: number, b: number, v: number): number {
  if (a === b) return v < a ? 0 : 1;
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Ease in and out over 0..1. */
export function easeInOut(t: number): number {
  return smoothstep(0, 1, t);
}

/**
 * Move `current` towards `target` at `rate` per second, independent of frame rate.
 * `dt` is the frame time in seconds.
 */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

export function viewMatrix(cam: Camera, out?: ViewMatrix): ViewMatrix {
  const m = out ?? {
    xx: 0,
    xy: 0,
    yx: 0,
    yy: 0,
    yz: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    cx: 0,
    cy: 0,
  };
  const c = Math.cos(cam.yaw);
  const s = Math.sin(cam.yaw);
  const sp = Math.sin(cam.pitch);
  const cp = Math.cos(cam.pitch);
  m.xx = c * cam.scale;
  m.xy = -s * cam.scale;
  m.yx = s * sp * cam.scale;
  m.yy = c * sp * cam.scale;
  m.yz = -cp * cam.scale;
  m.dx = s * cp;
  m.dy = c * cp;
  m.dz = sp;
  m.cx = cam.cx;
  m.cy = cam.cy;
  return m;
}

export function project(p: Vec3, cam: Camera): Projected {
  const m = viewMatrix(cam);
  return {
    x: m.cx + p.x * m.xx + p.y * m.xy,
    y: m.cy + p.x * m.yx + p.y * m.yy + p.z * m.yz,
    depth: p.x * m.dx + p.y * m.dy + p.z * m.dz,
  };
}

export type FaceVisibility = {
  /** The top (+z) face. */
  top: boolean;
  /** Which y face shows: 1 = the +y (front) face, -1 = the -y face, 0 = neither (edge on). */
  front: -1 | 0 | 1;
  /** Which x face shows: 1 = +x, -1 = -x, 0 = neither. */
  side: -1 | 0 | 1;
};

const EDGE_ON = 1e-6;

/** Which faces of any axis-aligned box the camera can see. */
export function faceVisibility(cam: Pick<Camera, 'yaw' | 'pitch'>): FaceVisibility {
  const cp = Math.cos(cam.pitch);
  const fy = Math.cos(cam.yaw) * cp;
  const fx = Math.sin(cam.yaw) * cp;
  return {
    top: Math.sin(cam.pitch) > EDGE_ON,
    front: fy > EDGE_ON ? 1 : fy < -EDGE_ON ? -1 : 0,
    side: fx > EDGE_ON ? 1 : fx < -EDGE_ON ? -1 : 0,
  };
}

/** Canvas 2D transform coefficients: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Affine = { a: number; b: number; c: number; d: number; e: number; f: number };

/**
 * The transform that maps an image rectangle (0,0)-(w,h) onto a parallelogram on screen,
 * for `ctx.setTransform` followed by `drawImage(img, 0, 0, w, h)`.
 *
 * `origin` is where the image's top-left corner lands, `uEnd` its top-right corner and
 * `vEnd` its bottom-left corner. The fourth corner follows.
 */
export function faceAffine(
  origin: Point,
  uEnd: Point,
  vEnd: Point,
  w: number,
  h: number,
  out?: Affine,
): Affine {
  const t = out ?? { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 };
  t.a = (uEnd.x - origin.x) / w;
  t.b = (uEnd.y - origin.y) / w;
  t.c = (vEnd.x - origin.x) / h;
  t.d = (vEnd.y - origin.y) / h;
  t.e = origin.x;
  t.f = origin.y;
  return t;
}

export function applyAffine(t: Affine, x: number, y: number): Point {
  return { x: t.a * x + t.c * y + t.e, y: t.b * x + t.d * y + t.f };
}

export type Fit = {
  /** Pixels per world unit that makes the points fill the padded viewport. */
  scale: number;
  /** Centre of the points' projected bounding box, at scale 1 with the origin at (0,0). */
  midX: number;
  midY: number;
};

/**
 * Find the scale at which a set of world points (a flat x,y,z,x,y,z... list) fits a
 * `width` x `height` viewport with `pad` pixels spare on every side, seen from the given
 * angles. Centre the result with `cx = width/2 - midX*scale`, `cy = height/2 - midY*scale`.
 */
export function fitView(
  points: ArrayLike<number>,
  yaw: number,
  pitch: number,
  width: number,
  height: number,
  pad: number,
  out?: Fit,
): Fit {
  const fit = out ?? { scale: 1, midX: 0, midY: 0 };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    const z = points[i + 2] ?? 0;
    const sx = x * c - y * s;
    const sy = (x * s + y * c) * sp - z * cp;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  if (minX > maxX) {
    fit.scale = 1;
    fit.midX = 0;
    fit.midY = 0;
    return fit;
  }
  const spanX = Math.max(maxX - minX, 1e-6);
  const spanY = Math.max(maxY - minY, 1e-6);
  const availW = Math.max(width - pad * 2, 1);
  const availH = Math.max(height - pad * 2, 1);
  fit.scale = Math.min(availW / spanX, availH / spanY);
  fit.midX = (minX + maxX) / 2;
  fit.midY = (minY + maxY) / 2;
  return fit;
}

/** Where the camera sits, and what is written on the drawing, at a point in the scroll story. */
export type StoryView = {
  yaw: number;
  pitch: number;
  /** Multiplies the fitted scale (the last chapter shrinks the drawing for a title block). */
  zoom: number;
  /** 0..1: how far the drawing has moved up to clear the title block. */
  lift: number;
  /** 0..1 opacity of device names and the short link labels. */
  labels: number;
  /** 0..1 opacity of port and address labels. */
  details: number;
};

export const ISO_YAW = -35 * DEG;
export const ISO_PITCH = 32 * DEG;
export const PLAN_PITCH = 90 * DEG;
/** The "test" chapter leans the plan back a little so the hardware regains some height. */
export const TEST_PITCH = 72 * DEG;
export const DOCUMENT_ZOOM = 0.82;
export const LAST_STAGE = 3;

/**
 * The scroll story as camera positions: 0 isometric hero, 1 straight-down plan,
 * 2 plan leaning back for the failure test, 3 plan again, smaller, for the title block.
 * Fractions in between blend smoothly.
 */
export function storyCamera(stage: number, out?: StoryView): StoryView {
  const v = out ?? { yaw: 0, pitch: 0, zoom: 1, lift: 0, labels: 0, details: 0 };
  const s = clamp(Number.isFinite(stage) ? stage : 0, 0, LAST_STAGE);
  if (s <= 1) {
    const t = easeInOut(s);
    v.yaw = lerp(ISO_YAW, 0, t);
    v.pitch = lerp(ISO_PITCH, PLAN_PITCH, t);
    v.zoom = 1;
    v.lift = 0;
  } else if (s <= 2) {
    v.yaw = 0;
    v.pitch = lerp(PLAN_PITCH, TEST_PITCH, easeInOut(s - 1));
    v.zoom = 1;
    v.lift = 0;
  } else {
    const t = easeInOut(s - 2);
    v.yaw = 0;
    v.pitch = lerp(TEST_PITCH, PLAN_PITCH, t);
    v.zoom = lerp(1, DOCUMENT_ZOOM, t);
    v.lift = t;
  }
  v.labels = smoothstep(0.5, 1, s);
  v.details = smoothstep(2.4, 3, s);
  return v;
}
