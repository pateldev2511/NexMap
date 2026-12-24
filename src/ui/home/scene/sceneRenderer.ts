/**
 * Draws one frame of the site scene onto a 2D canvas: the floor grid, the cables and
 * the packets on them, the hardware as shaded boxes with faceplate textures, and the
 * labels that turn the room into a diagram.
 *
 * The component (SiteScene.tsx) owns time, input and the failure state and hands them
 * over as a `FrameState`; this file only turns that into pixels. It keeps its scratch
 * buffers between frames, so a frame allocates nothing.
 */
import {
  DEG,
  clamp,
  faceAffine,
  lerp,
  fitView,
  smoothstep,
  storyCamera,
  viewMatrix,
  type Affine,
  type Camera,
  type Fit,
  type StoryView,
  type ViewMatrix,
} from './projection';
import {
  FIT_POINTS,
  FLOOR,
  LINKS,
  LINK_PATHS,
  NODES,
  RACK,
  unitHeight,
  type NodeKind,
  type RackUnit,
} from './siteModel';

export type PlateKind = RackUnit;

/** A faceplate image, pre-rasterised at a few sizes (smallest first). */
export type Texture = { mips: HTMLCanvasElement[]; w: number; h: number };

export type ScenePalette = {
  bg: string;
  grid: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  border: string;
  accent: string;
  accent2: string;
  warn: string;
  error: string;
  /** A CSS font-family list. */
  font: string;
};

/** The light theme's values, used until the real ones are read from the page. */
export const FALLBACK_PALETTE: ScenePalette = {
  bg: '#eef1f6',
  grid: '#dce2ec',
  fg: '#131822',
  fgMuted: '#586475',
  fgSubtle: '#8a95a6',
  border: '#d2d9e3',
  accent: '#2f6bff',
  accent2: '#0bb4d4',
  warn: '#d97706',
  error: '#dc2626',
  font: 'ui-monospace, Menlo, Consolas, monospace',
};

export type FrameState = {
  /** Eased scroll position, 0..3. */
  stage: number;
  /** Pointer parallax, radians. */
  yawOffset: number;
  pitchOffset: number;
  /** Seconds; drives packets and blinking. */
  time: number;
  packets: boolean;
  blink: boolean;
  /** Index into LINKS of the failed link, or -1. */
  failedLink: number;
  /** 0..1: how far the failure has faded in. */
  failAmount: number;
  /** 1 for each node (NODES order) that is cut off. */
  cutNodes: Uint8Array;
  /** 1 for each link (LINKS order) that carries nothing. */
  deadLinks: Uint8Array;
  /** Index into LINKS of the cable under the pointer, or -1. */
  hoverLink: number;
};

export function blankFrameState(): FrameState {
  return {
    stage: 0,
    yawOffset: 0,
    pitchOffset: 0,
    time: 0,
    packets: false,
    blink: false,
    failedLink: -1,
    failAmount: 0,
    cutNodes: new Uint8Array(NODES.length),
    deadLinks: new Uint8Array(LINKS.length),
    hoverLink: -1,
  };
}

/** Whether a `#rrggbb` colour is a light one (unknown formats count as dark). */
export function isLight(hex: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h ?? '0', 16));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) > 140;
}

type Tones = { top: string; front: string; side: string; edge: string };

// The hardware is graphite in both themes, like the real thing.
const GEAR: Tones = {
  top: '#3b4350',
  front: '#232933',
  side: '#181d25',
  edge: '#5d6879',
};
const RACK_TONES: Tones = {
  top: '#2b323d',
  front: '#11151b',
  side: '#1a1f28',
  edge: '#5d6879',
};
const LAPTOP: Tones = {
  top: '#8590a0',
  front: '#626d7c',
  side: '#4d5765',
  edge: '#a3adbb',
};
const LID: Tones = { top: '#8590a0', front: '#0f141b', side: '#4d5765', edge: '#a3adbb' };
const AP_TOP = '#e9edf3';
const AP_SIDE = '#b3bdca';
const AP_EDGE = '#77828f';
const PLATE_FALLBACK = '#1b212b';
const GLYPH = '#c9d2de';
const LED_OK = '#3ddc84';

type ShapeKind = 'gear' | 'rack' | 'base' | 'lid' | 'ap';

type Shape = {
  kind: ShapeKind;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  tones: Tones;
  /** Index into NODES, or -1 for furniture. */
  node: number;
  plate: PlateKind | null;
  glyph: NodeKind | 'rack' | null;
  depth: number;
};

const AP_RADIUS = 0.42;
const AP_DISC_Z = 0.86;
const AP_RANGE = 0.9;
/** Space kept clear inside the page's sheet in the "document" chapter, px. */
const DOC_PAD = 8;
/** Below these scales (px per metre) there is no room for the smaller labels. */
const LINK_LABEL_SCALE = 24;
const SMALL_TEXT_SCALE = 30;
/** The smallest scale at which the device names still clear each other. */
const MIN_NAMED_SCALE = 21;
const DETAIL_SCALE = 34;
const PLATE_W = 480;
const PLATE_H = 88;

function plateFor(kind: NodeKind): PlateKind | null {
  switch (kind) {
    case 'firewall':
      return 'firewall';
    case 'router':
      return 'router';
    case 'switch':
      return 'switch';
    case 'server':
      return 'server';
    default:
      return null;
  }
}

function buildShapes(): Shape[] {
  const shapes: Shape[] = [];
  NODES.forEach((n, i) => {
    const [x, y] = n.pos;
    const [w, d, h] = n.size;
    const box = {
      x0: x - w / 2,
      x1: x + w / 2,
      y0: y - d / 2,
      y1: y + d / 2,
      node: i,
      depth: 0,
    };
    if (n.kind === 'internet') return;
    if (n.kind === 'ap') {
      shapes.push({
        ...box,
        kind: 'ap',
        z0: 0,
        z1: h,
        tones: GEAR,
        plate: null,
        glyph: null,
      });
    } else if (n.kind === 'client') {
      // A laptop: a thin base with the lid standing at the back, screen towards the room.
      shapes.push({
        ...box,
        kind: 'base',
        z0: 0,
        z1: 0.08,
        tones: LAPTOP,
        plate: null,
        glyph: null,
      });
      shapes.push({
        ...box,
        kind: 'lid',
        y1: box.y0 + 0.07,
        z0: 0.08,
        z1: h,
        tones: LID,
        plate: null,
        glyph: null,
      });
    } else {
      shapes.push({
        ...box,
        kind: 'gear',
        z0: 0,
        z1: h,
        tones: GEAR,
        plate: plateFor(n.kind),
        glyph: n.kind,
      });
    }
  });
  const [rx, ry] = RACK.pos;
  const [rw, rd, rh] = RACK.size;
  shapes.push({
    kind: 'rack',
    x0: rx - rw / 2,
    x1: rx + rw / 2,
    y0: ry - rd / 2,
    y1: ry + rd / 2,
    z0: 0,
    z1: rh,
    tones: RACK_TONES,
    node: -1,
    plate: null,
    glyph: 'rack',
    depth: 0,
  });
  return shapes;
}

// The Internet is drawn as a cloud outline lying on the floor. Points are relative to
// the node's centre: three arcs over a flat base.
const CLOUD: readonly number[] = (() => {
  const pts: number[] = [];
  const arc = (cx: number, cy: number, r: number, fromDeg: number, toDeg: number) => {
    const steps = Math.max(4, Math.round(Math.abs(toDeg - fromDeg) / 15));
    for (let k = 0; k <= steps; k++) {
      const a = (fromDeg + ((toDeg - fromDeg) * k) / steps) * DEG;
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };
  arc(-0.45, 0.08, 0.28, 90, 290);
  arc(0, -0.12, 0.38, 205, 335);
  arc(0.45, 0.06, 0.3, 250, 450);
  return pts;
})();

export type DocFrame = { x: number; y: number; w: number; h: number };

export type Renderer = {
  setSize(width: number, height: number, dpr: number): void;
  setPalette(palette: ScenePalette): void;
  setTexture(kind: PlateKind, texture: Texture): void;
  /**
   * The rectangle (canvas pixels) the plan must sit inside in the "document" chapter,
   * or null to shrink it in place instead.
   */
  setDocFrame(frame: DocFrame | null): void;
  draw(state: FrameState): void;
  /**
   * The link whose cable passes within `tolerance` px of the point, as last drawn; else
   * -1. Only what can be seen can be hit: a point on a device (or the cloud) hits nothing,
   * and neither does a stretch of cable that runs underneath one.
   */
  hitTest(x: number, y: number, tolerance: number): number;
  /** Whether something solid (a device, the rack, the cloud) was last drawn over the point. */
  covered(x: number, y: number): boolean;
  /** Where a point in the room was last drawn, in canvas pixels. */
  project(x: number, y: number, z: number): { x: number; y: number };
};

export function createRenderer(ctx: CanvasRenderingContext2D): Renderer {
  let W = 1;
  let H = 1;
  let dpr = 1;
  let pal = FALLBACK_PALETTE;
  let fontName = '';
  let fontSmall = '';
  let fontSize = 12;
  let smallSize = 10;
  const textures: Partial<Record<PlateKind, Texture>> = {};

  const shapes = buildShapes();
  const cam: Camera = { yaw: 0, pitch: 0, scale: 1, cx: 0, cy: 0 };
  const m: ViewMatrix = viewMatrix(cam);
  const view: StoryView = storyCamera(0);
  const fit: Fit = { scale: 1, midX: 0, midY: 0 };
  const docFit: Fit = { scale: 1, midX: 0, midY: 0 };
  let docFrame: DocFrame | null = null;
  let frameAlpha = 1;
  const aff: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const o = { x: 0, y: 0 };
  const u = { x: 0, y: 0 };
  const v = { x: 0, y: 0 };
  const at = { x: 0, y: 0 };
  /** The eight corners of the box being drawn, on screen: index = xi + 2*yi + 4*zi. */
  const C = new Float32Array(16);
  const screens = LINK_PATHS.map((p) => new Float32Array(p.pts.length));
  let hasDrawn = false;

  let visFront = 0;
  let visSide = 0;
  let plateAlpha = 1;
  let glyphAlpha = 0;
  let line = 2;

  const sx = (x: number, y: number) => m.cx + x * m.xx + y * m.xy;
  const sy = (x: number, y: number, z: number) => m.cy + x * m.yx + y * m.yy + z * m.yz;

  let smallText = false;

  /** Labels are 12 px where the drawing is roomy and 10 px (the floor) where it is not. */
  function refreshFonts() {
    const small = smallText;
    fontSize = small ? 10 : 12;
    smallSize = small ? 10 : 11;
    fontName = `600 ${fontSize}px ${pal.font}`;
    fontSmall = `500 ${smallSize}px ${pal.font}`;
  }
  refreshFonts();

  // ---- paths -------------------------------------------------------------------------

  function tracePath(scr: Float32Array) {
    ctx.beginPath();
    ctx.moveTo(scr[0]!, scr[1]!);
    for (let k = 2; k < scr.length; k += 2) ctx.lineTo(scr[k]!, scr[k + 1]!);
  }

  /** Trace the part of a cable between two distances along it (world units). */
  function traceRange(scr: Float32Array, cum: Float32Array, d0: number, d1: number) {
    ctx.beginPath();
    let started = false;
    for (let k = 0; k + 1 < cum.length; k++) {
      const a = cum[k]!;
      const b = cum[k + 1]!;
      if (b <= d0) continue;
      if (a >= d1) break;
      const t0 = a < d0 ? (d0 - a) / (b - a) : 0;
      const t1 = b > d1 ? (d1 - a) / (b - a) : 1;
      const x0 = scr[k * 2]!;
      const y0 = scr[k * 2 + 1]!;
      const x1 = scr[k * 2 + 2]!;
      const y1 = scr[k * 2 + 3]!;
      if (!started) {
        ctx.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
        started = true;
      }
      ctx.lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
    }
  }

  /** The screen position a distance along a cable; written to `at`. */
  function pointAt(scr: Float32Array, cum: Float32Array, d: number) {
    const last = cum.length - 1;
    let k = 0;
    while (k < last - 1 && cum[k + 1]! < d) k++;
    const a = cum[k]!;
    const b = cum[k + 1]!;
    const t = b > a ? clamp((d - a) / (b - a), 0, 1) : 0;
    at.x = scr[k * 2]! + (scr[k * 2 + 2]! - scr[k * 2]!) * t;
    at.y = scr[k * 2 + 1]! + (scr[k * 2 + 3]! - scr[k * 2 + 1]!) * t;
  }

  // ---- floor -------------------------------------------------------------------------

  function drawFloor() {
    const { x0, y0, x1, y1 } = FLOOR;
    // The grid and its frame step aside when the page draws its own sheet around the plan.
    if (frameAlpha <= 0.02) return;
    ctx.globalAlpha = frameAlpha;
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.grid;
    ctx.beginPath();
    for (let x = Math.ceil(x0) + 1; x < x1; x++) {
      ctx.moveTo(sx(x, y0), sy(x, y0, 0));
      ctx.lineTo(sx(x, y1), sy(x, y1, 0));
    }
    for (let y = Math.ceil(y0) + 1; y < y1; y++) {
      ctx.moveTo(sx(x0, y), sy(x0, y, 0));
      ctx.lineTo(sx(x1, y), sy(x1, y, 0));
    }
    ctx.stroke();
    ctx.strokeStyle = pal.border;
    ctx.beginPath();
    ctx.moveTo(sx(x0, y0), sy(x0, y0, 0));
    ctx.lineTo(sx(x1, y0), sy(x1, y0, 0));
    ctx.lineTo(sx(x1, y1), sy(x1, y1, 0));
    ctx.lineTo(sx(x0, y1), sy(x0, y1, 0));
    ctx.closePath();
    ctx.stroke();
    // Corner ticks, as on a drawing sheet.
    const t = 0.35;
    ctx.strokeStyle = pal.fgSubtle;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const cx = i === 0 || i === 3 ? x0 : x1;
      const cy = i < 2 ? y0 : y1;
      const dx = cx === x0 ? t : -t;
      const dy = cy === y0 ? t : -t;
      ctx.moveTo(sx(cx + dx, cy), sy(cx + dx, cy, 0));
      ctx.lineTo(sx(cx, cy), sy(cx, cy, 0));
      ctx.lineTo(sx(cx, cy + dy), sy(cx, cy + dy, 0));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // ---- cables ------------------------------------------------------------------------

  function drawCables(st: FrameState) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const amt = st.failAmount;
    for (let i = 0; i < LINK_PATHS.length; i++) {
      const path = LINK_PATHS[i]!;
      const scr = screens[i]!;
      for (let k = 0; k < path.pts.length; k += 2) {
        scr[k] = sx(path.pts[k]!, path.pts[k + 1]!);
        scr[k + 1] = sy(path.pts[k]!, path.pts[k + 1]!, 0);
      }
      const hover = st.hoverLink === i;
      const failed = st.failedLink === i ? amt : 0;
      const dead = st.deadLinks[i] === 1 && st.failedLink !== i ? amt : 0;

      // A paper-coloured casing keeps crossing cables apart.
      tracePath(scr);
      ctx.strokeStyle = pal.bg;
      ctx.lineWidth = line + 3;
      ctx.stroke();

      if (hover) {
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = failed > 0.5 ? pal.error : pal.accent;
        ctx.lineWidth = line + 7;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const width = hover ? line + 1.25 : line;
      if (failed < 1 && dead < 1) {
        ctx.globalAlpha = 1 - Math.max(failed, dead);
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      if (dead > 0) {
        ctx.globalAlpha = dead * 0.75;
        ctx.strokeStyle = pal.fgSubtle;
        ctx.lineWidth = Math.max(1.25, width - 0.5);
        ctx.stroke();
      }
      if (failed > 0) {
        const gap = Math.min(0.34, path.length * 0.14);
        const mid = path.length / 2;
        ctx.globalAlpha = failed;
        ctx.strokeStyle = pal.error;
        ctx.lineWidth = width;
        ctx.setLineDash([line * 2.5, line * 2.2]);
        traceRange(scr, path.cum, 0, mid - gap);
        ctx.stroke();
        traceRange(scr, path.cum, mid + gap, path.length);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawPackets(st: FrameState) {
    const r = clamp(line * 1.5, 2.4, 4);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.bg;
    ctx.fillStyle = pal.accent2;
    for (let i = 0; i < LINK_PATHS.length; i++) {
      const alive = st.deadLinks[i] === 1 ? 1 - st.failAmount : 1;
      if (alive <= 0.02) continue;
      const path = LINK_PATHS[i]!;
      const count = path.length > 5.5 ? 2 : 1;
      ctx.globalAlpha = alive;
      for (let k = 0; k < count; k++) {
        // Traffic leaves the Internet on even links and heads back on odd ones.
        let d = (st.time * 1.7 + i * 1.37 + (k * path.length) / count) % path.length;
        if (i % 2 === 1) d = path.length - d;
        pointAt(screens[i]!, path.cum, d);
        ctx.beginPath();
        ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- floor symbols -----------------------------------------------------------------

  function drawCloud() {
    const n = NODES[0]!;
    if (n.kind !== 'internet') return;
    const [cx, cy] = n.pos;
    ctx.beginPath();
    for (let k = 0; k < CLOUD.length; k += 2) {
      const x = cx + CLOUD[k]!;
      const y = cy + CLOUD[k + 1]!;
      if (k === 0) ctx.moveTo(sx(x, y), sy(x, y, 0));
      else ctx.lineTo(sx(x, y), sy(x, y, 0));
    }
    ctx.closePath();
    ctx.fillStyle = pal.bg;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, line * 0.85);
    ctx.strokeStyle = pal.fg;
    ctx.stroke();
  }

  function drawWifiRanges(st: FrameState) {
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i]!;
      if (s.kind !== 'ap') continue;
      const cut = st.cutNodes[s.node] === 1 ? st.failAmount : 0;
      const cx = (s.x0 + s.x1) / 2;
      const cy = (s.y0 + s.y1) / 2;
      const rx = AP_RANGE * cam.scale;
      ctx.globalAlpha = 0.55 * (1 - cut);
      ctx.strokeStyle = pal.accent;
      ctx.beginPath();
      ctx.ellipse(
        sx(cx, cy),
        sy(cx, cy, 0),
        rx,
        Math.max(rx * m.dz, 0.01),
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // ---- boxes -------------------------------------------------------------------------

  function quad(i0: number, i1: number, i2: number, i3: number) {
    ctx.beginPath();
    ctx.moveTo(C[i0 * 2]!, C[i0 * 2 + 1]!);
    ctx.lineTo(C[i1 * 2]!, C[i1 * 2 + 1]!);
    ctx.lineTo(C[i2 * 2]!, C[i2 * 2 + 1]!);
    ctx.lineTo(C[i3 * 2]!, C[i3 * 2 + 1]!);
    ctx.closePath();
  }

  function paintFace(fill: string, edge: string, dim: number) {
    ctx.fillStyle = fill;
    ctx.fill();
    if (dim > 0) {
      ctx.globalAlpha = dim * 0.6;
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = edge;
    ctx.stroke();
    if (dim > 0) {
      ctx.globalAlpha = dim;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = pal.warn;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  /** A point on the visible front (+y) face: (0,0) is its top-left, (1,1) its bottom-right. */
  function onFront(fu: number, fv: number, out: { x: number; y: number }) {
    const tlx = C[12]!;
    const tly = C[13]!;
    out.x = tlx + (C[14]! - tlx) * fu + (C[4]! - tlx) * fv;
    out.y = tly + (C[15]! - tly) * fu + (C[5]! - tly) * fv;
  }

  /** Lay a faceplate over part of the front face. `units` is its height in U. */
  function drawPlate(
    kind: PlateKind,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    alpha: number,
  ) {
    onFront(u0, v0, o);
    onFront(u1, v0, u);
    onFront(u0, v1, v);
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(u.x, u.y);
    ctx.lineTo(u.x + v.x - o.x, u.y + v.y - o.y);
    ctx.lineTo(v.x, v.y);
    ctx.closePath();
    ctx.fillStyle = PLATE_FALLBACK;
    ctx.fill();
    const tex = textures[kind];
    if (tex && alpha > 0.01) {
      const wide = Math.hypot(u.x - o.x, u.y - o.y) * dpr;
      let mip = tex.mips[tex.mips.length - 1]!;
      for (let k = 0; k < tex.mips.length; k++) {
        if (tex.mips[k]!.width >= wide) {
          mip = tex.mips[k]!;
          break;
        }
      }
      faceAffine(o, u, v, tex.w, tex.h, aff);
      ctx.setTransform(
        dpr * aff.a,
        dpr * aff.b,
        dpr * aff.c,
        dpr * aff.d,
        dpr * aff.e,
        dpr * aff.f,
      );
      ctx.globalAlpha = alpha;
      ctx.drawImage(mip, 0, 0, tex.w, tex.h);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function drawLed(fu: number, fv: number, colour: string, alpha: number) {
    if (alpha <= 0.02) return;
    onFront(fu, fv, o);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    // A square a pixel or two across: cheaper than a circle and reads the same.
    const r = clamp(cam.scale * 0.032, 0.9, 2);
    ctx.fillRect(o.x - r, o.y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  /** Blink pattern for an activity light: mostly on, flickering off, different per light. */
  function activity(st: FrameState, seed: number): number {
    if (!st.blink) return 1;
    const t = st.time * 6 + seed * 12.9898;
    return Math.sin(t) * Math.sin(t * 0.37 + seed) > 0.25 ? 0.25 : 1;
  }

  function drawGlyph(s: Shape, dim: number) {
    if (glyphAlpha <= 0.02 || s.glyph === null) return;
    const z = s.z1;
    const cx = (s.x0 + s.x1) / 2;
    const cy = (s.y0 + s.y1) / 2;
    const hw = (s.x1 - s.x0) / 2;
    const hd = (s.y1 - s.y0) / 2;
    const mv = (x: number, y: number) =>
      ctx.moveTo(sx(cx + x, cy + y), sy(cx + x, cy + y, z));
    const ln = (x: number, y: number) =>
      ctx.lineTo(sx(cx + x, cy + y), sy(cx + x, cy + y, z));
    ctx.beginPath();
    switch (s.glyph) {
      case 'switch': {
        const a = Math.min(hd * 0.28, hw * 0.16);
        mv(-hw * 0.5, -hd * 0.3);
        ln(hw * 0.5, -hd * 0.3);
        mv(hw * 0.5 - a, -hd * 0.3 - a);
        ln(hw * 0.5, -hd * 0.3);
        ln(hw * 0.5 - a, -hd * 0.3 + a);
        mv(hw * 0.5, hd * 0.3);
        ln(-hw * 0.5, hd * 0.3);
        mv(-hw * 0.5 + a, hd * 0.3 - a);
        ln(-hw * 0.5, hd * 0.3);
        ln(-hw * 0.5 + a, hd * 0.3 + a);
        break;
      }
      case 'router': {
        const r = Math.min(hw, hd) * 0.62;
        for (let k = 0; k <= 20; k++) {
          const a = (k / 20) * Math.PI * 2;
          if (k === 0) mv(Math.cos(a) * r, Math.sin(a) * r);
          else ln(Math.cos(a) * r, Math.sin(a) * r);
        }
        mv(-r * 0.55, 0);
        ln(r * 0.55, 0);
        mv(0, -r * 0.55);
        ln(0, r * 0.55);
        break;
      }
      case 'firewall': {
        const bw = hw * 0.62;
        const bd = hd * 0.52;
        mv(-bw, -bd);
        ln(bw, -bd);
        ln(bw, bd);
        ln(-bw, bd);
        ln(-bw, -bd);
        mv(-bw, 0);
        ln(bw, 0);
        mv(-bw * 0.33, -bd);
        ln(-bw * 0.33, 0);
        mv(bw * 0.33, -bd);
        ln(bw * 0.33, 0);
        mv(0, 0);
        ln(0, bd);
        break;
      }
      case 'server': {
        for (let k = -1; k <= 1; k++) {
          mv(-hw * 0.55, hd * 0.42 * k);
          ln(hw * 0.55, hd * 0.42 * k);
        }
        break;
      }
      case 'rack': {
        const bw = hw * 0.78;
        const bd = hd * 0.72;
        mv(-bw, -bd);
        ln(bw, -bd);
        ln(bw, bd);
        ln(-bw, bd);
        ln(-bw, -bd);
        ln(bw, bd);
        mv(bw, -bd);
        ln(-bw, bd);
        break;
      }
      default:
        break;
    }
    ctx.globalAlpha = glyphAlpha * (1 - dim * 0.55) * 0.9;
    ctx.strokeStyle = GLYPH;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawRackFront(st: FrameState) {
    // Units fill the face between a narrow frame: seven U, top to bottom.
    const u0 = 0.07;
    const u1 = 0.93;
    const top = 0.035;
    const perU = (1 - top * 2) / 7;
    let row = 0;
    for (let k = 0; k < RACK.units.length; k++) {
      const unit = RACK.units[k]!;
      const tall = unitHeight(unit);
      const v0 = top + row * perU + 0.004;
      const v1 = top + (row + tall) * perU - 0.004;
      drawPlate(unit, u0, v0, u1, v1, plateAlpha);
      if (unit !== 'patch') {
        drawLed(
          u0 + 0.035,
          v0 + (v1 - v0) * (tall === 2 ? 0.25 : 0.5),
          pal.accent2,
          plateAlpha * activity(st, k + 20),
        );
      }
      row += tall;
    }
  }

  function drawBox(s: Shape, st: FrameState) {
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? s.x1 : s.x0;
      const y = i & 2 ? s.y1 : s.y0;
      const z = i & 4 ? s.z1 : s.z0;
      C[i * 2] = sx(x, y);
      C[i * 2 + 1] = sy(x, y, z);
    }
    const dim = s.node >= 0 && st.cutNodes[s.node] === 1 ? st.failAmount : 0;
    const t = s.tones;
    if (visSide === 1) {
      quad(7, 5, 1, 3);
      paintFace(t.side, t.edge, dim);
    } else if (visSide === -1) {
      quad(4, 6, 2, 0);
      paintFace(t.side, t.edge, dim);
    }
    if (visFront === -1) {
      quad(5, 4, 0, 1);
      paintFace(t.front, t.edge, dim);
    } else if (visFront === 1) {
      quad(6, 7, 3, 2);
      paintFace(t.front, t.edge, dim);
      if (s.kind === 'rack') {
        drawRackFront(st);
      } else if (s.kind === 'lid') {
        // The lit screen: an inset panel in the accent colour, dark when cut off.
        onFront(0.07, 0.1, o);
        onFront(0.93, 0.1, u);
        onFront(0.07, 0.9, v);
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(u.x, u.y);
        ctx.lineTo(u.x + v.x - o.x, u.y + v.y - o.y);
        ctx.lineTo(v.x, v.y);
        ctx.closePath();
        ctx.globalAlpha = 0.5 * (1 - dim);
        ctx.fillStyle = pal.accent;
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (s.plate) {
        drawPlate(s.plate, 0, 0, 1, 1, plateAlpha * (1 - dim * 0.6));
        const tall = s.plate === 'server';
        const lit = plateAlpha;
        drawLed(0.03, tall ? 0.2 : 0.32, dim > 0.5 ? pal.warn : LED_OK, lit);
        drawLed(
          0.03,
          tall ? 0.36 : 0.68,
          dim > 0.5 ? pal.warn : pal.accent2,
          lit * (dim > 0.5 ? 1 : activity(st, s.node)),
        );
      }
    }
    quad(4, 5, 7, 6);
    paintFace(t.top, t.edge, dim);
    drawGlyph(s, dim);
  }

  function drawAp(s: Shape, st: FrameState) {
    const dim = st.cutNodes[s.node] === 1 ? st.failAmount : 0;
    const cx = (s.x0 + s.x1) / 2;
    const cy = (s.y0 + s.y1) / 2;
    const x = sx(cx, cy);
    const foot = sy(cx, cy, 0);
    const under = sy(cx, cy, AP_DISC_Z);
    const over = sy(cx, cy, s.z1);
    const rx = AP_RADIUS * cam.scale;
    const ry = Math.max(rx * m.dz, 0.01);
    // Post.
    ctx.strokeStyle = pal.fgMuted;
    ctx.lineWidth = Math.max(1.5, line);
    ctx.beginPath();
    ctx.moveTo(x, foot);
    ctx.lineTo(x, under);
    ctx.stroke();
    // Disc: rim, then the top.
    ctx.fillStyle = AP_SIDE;
    ctx.strokeStyle = AP_EDGE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, under, rx, ry, 0, 0, Math.PI);
    ctx.lineTo(x - rx, over);
    ctx.lineTo(x + rx, over);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, over, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = AP_TOP;
    ctx.fill();
    if (dim > 0) {
      ctx.globalAlpha = dim * 0.6;
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
    if (dim > 0) {
      ctx.globalAlpha = dim;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = pal.warn;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Status light in the middle of the disc.
    ctx.fillStyle = dim > 0.5 ? pal.warn : pal.accent2;
    ctx.globalAlpha = dim > 0.5 ? 1 : activity(st, s.node);
    ctx.beginPath();
    ctx.ellipse(x, over, rx * 0.2, ry * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function sortShapes() {
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i]!;
      const cx = (s.x0 + s.x1) / 2;
      const cy = (s.y0 + s.y1) / 2;
      s.depth = cx * m.dx + cy * m.dy + s.z0 * m.dz;
    }
    // Insertion sort, far to near: the order barely changes between frames.
    for (let i = 1; i < shapes.length; i++) {
      const s = shapes[i]!;
      let j = i - 1;
      while (j >= 0 && shapes[j]!.depth > s.depth) {
        shapes[j + 1] = shapes[j]!;
        j--;
      }
      shapes[j + 1] = s;
    }
  }

  // ---- text --------------------------------------------------------------------------

  /** Small lettering needs more contrast than a line does: on light paper, a darker ink. */
  function inkFor(colour: string, onLight: string): string {
    return isLight(pal.bg) ? onLight : colour;
  }

  function text(str: string, x: number, y: number, colour: string, alpha: number) {
    if (alpha <= 0.02) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = pal.bg;
    ctx.lineWidth = 4;
    ctx.strokeText(str, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(str, x, y);
  }

  function drawLabels(st: FrameState) {
    const names = view.labels;
    const details = cam.scale >= DETAIL_SCALE ? view.details : 0;
    // Link labels go before they would crowd the device names.
    const linkNames =
      names * smoothstep(LINK_LABEL_SCALE, LINK_LABEL_SCALE + 2, cam.scale);
    if (names <= 0.02) return;
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'middle';
    const gap = fontSize * 0.5 + 5;
    const beside = smallText ? 5 : 8;

    for (let i = 0; i < NODES.length; i++) {
      const n = NODES[i]!;
      const [x, y] = n.pos;
      const [w, d, h] = n.size;
      let px = 0;
      let py = 0;
      let step = fontSize + 2;
      switch (n.labelSide) {
        case 'n':
          px = sx(x, y - d / 2);
          py = sy(x, y - d / 2, h) - gap;
          step = -step;
          ctx.textAlign = 'center';
          break;
        case 's':
          px = sx(x, y + d / 2);
          py = sy(x, y + d / 2, 0) + gap;
          ctx.textAlign = 'center';
          break;
        case 'e':
          px = sx(x + w / 2, y) + beside;
          py = sy(x + w / 2, y, h / 2);
          ctx.textAlign = 'left';
          break;
        default:
          px = sx(x - w / 2, y) - beside;
          py = sy(x - w / 2, y, h / 2);
          ctx.textAlign = 'right';
          break;
      }
      const cut = st.cutNodes[i] === 1 && st.failAmount > 0.5;
      ctx.font = fontName;
      text(n.name, px, py, cut ? inkFor(pal.warn, '#9a4b00') : pal.fg, names);
      if (n.ip && details > 0.02) {
        ctx.font = fontSmall;
        text(n.ip, px, py + step, pal.fgMuted, names * details);
      }
    }

    // The rack is furniture: a quieter label.
    ctx.font = fontSmall;
    ctx.textAlign = 'center';
    text(
      RACK.name,
      sx(RACK.pos[0], RACK.pos[1] + RACK.size[1] / 2),
      sy(RACK.pos[0], RACK.pos[1] + RACK.size[1] / 2, 0) + gap,
      pal.fgMuted,
      names,
    );

    for (let i = 0; i < LINKS.length; i++) {
      const label = LINKS[i]!.label;
      if (!label || linkNames <= 0.02) continue;
      let px = sx(label.at[0], label.at[1]);
      let py = sy(label.at[0], label.at[1], 0);
      if (label.side === 'above') {
        py -= gap + 1;
        ctx.textAlign = 'center';
      } else if (label.side === 'below') {
        py += gap + 2;
        ctx.textAlign = 'center';
      } else {
        px += 8;
        ctx.textAlign = 'left';
      }
      // The failed cable's label makes way for the break marker.
      const shown = linkNames * (st.failedLink === i ? 1 - st.failAmount : 1);
      text(label.text, px, py, pal.fgMuted, shown * (1 - details));
      text(label.detail, px, py, pal.fgMuted, shown * details);
    }
    ctx.globalAlpha = 1;
  }

  /** The break in the failed cable: a cross in the gap and, underneath, what it is. */
  function drawBreak(st: FrameState) {
    if (st.failedLink < 0 || st.failAmount <= 0.02) return;
    const path = LINK_PATHS[st.failedLink];
    const scr = screens[st.failedLink];
    if (!path || !scr) return;
    pointAt(scr, path.cum, path.length / 2);
    const r = clamp(line * 2.2, 4, 6);
    ctx.globalAlpha = st.failAmount;
    ctx.lineCap = 'round';
    ctx.strokeStyle = pal.bg;
    ctx.lineWidth = line + 4;
    ctx.beginPath();
    ctx.moveTo(at.x - r, at.y - r);
    ctx.lineTo(at.x + r, at.y + r);
    ctx.moveTo(at.x + r, at.y - r);
    ctx.lineTo(at.x - r, at.y + r);
    ctx.stroke();
    ctx.strokeStyle = pal.error;
    ctx.lineWidth = Math.max(2, line);
    ctx.stroke();
    ctx.font = fontName;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    text('LINK DOWN', at.x, at.y + r + fontSize * 0.5 + 6, inkFor(pal.error, '#b91c1c'), st.failAmount);
    ctx.globalAlpha = 1;
  }

  // ---- frame -------------------------------------------------------------------------

  function draw(st: FrameState) {
    storyCamera(st.stage, view);
    const pad = Math.max(14, Math.min(W, H) * 0.05);
    // Fit from the story angle alone, so pointer parallax doesn't make the scene breathe.
    fitView(FIT_POINTS, view.yaw, view.pitch, W, H, pad, fit);
    cam.yaw = view.yaw + st.yawOffset;
    cam.pitch = clamp(view.pitch + st.pitchOffset, 8 * DEG, 90 * DEG);
    if (docFrame) {
      // Move from filling the canvas to sitting inside the page's sheet, labels and all
      // (every label lies within the floor, and the floor is what gets fitted).
      fitView(FIT_POINTS, view.yaw, view.pitch, docFrame.w, docFrame.h, DOC_PAD, docFit);
      const t = view.lift;
      cam.scale = lerp(fit.scale, docFit.scale, t);
      cam.cx = lerp(W / 2, docFrame.x + docFrame.w / 2, t) - fit.midX * cam.scale;
      cam.cy = lerp(H / 2, docFrame.y + docFrame.h / 2, t) - fit.midY * cam.scale;
      frameAlpha = 1 - smoothstep(2.2, 2.8, st.stage);
    } else {
      // Shrink for the title block, but not so far that the device names run together.
      cam.scale = Math.min(fit.scale, Math.max(fit.scale * view.zoom, MIN_NAMED_SCALE));
      cam.cx = W / 2 - fit.midX * cam.scale;
      cam.cy = H / 2 - fit.midY * cam.scale - view.lift * H * 0.05;
      frameAlpha = 1;
    }
    viewMatrix(cam, m);
    const cp = Math.cos(cam.pitch);
    const fy = Math.cos(cam.yaw) * cp;
    const fx = Math.sin(cam.yaw) * cp;
    visFront = fy > 1e-4 ? 1 : fy < -1e-4 ? -1 : 0;
    visSide = fx > 1e-4 ? 1 : fx < -1e-4 ? -1 : 0;
    plateAlpha = 1 - smoothstep(52 * DEG, 82 * DEG, cam.pitch);
    glyphAlpha = smoothstep(46 * DEG, 68 * DEG, cam.pitch);
    line = clamp(cam.scale * 0.05, 1.5, 2.6);
    if (cam.scale < SMALL_TEXT_SCALE !== smallText) {
      smallText = !smallText;
      refreshFonts();
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    drawFloor();
    drawWifiRanges(st);
    drawCables(st);
    if (st.packets) drawPackets(st);
    drawCloud();
    sortShapes();
    ctx.lineJoin = 'round';
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i]!;
      if (s.kind === 'ap') drawAp(s, st);
      else drawBox(s, st);
    }
    drawBreak(st);
    drawLabels(st);
    hasDrawn = true;
  }

  // ---- hit testing --------------------------------------------------------------------
  // Everything solid is painted after the cables, so it hides whatever cable runs under
  // it. These tests use the camera of the last frame drawn.

  /** Whether the point is inside the quad with these corners of `C` (any winding). */
  function inQuad(x: number, y: number, i0: number, i1: number, i2: number, i3: number) {
    let sign = 0;
    for (let k = 0; k < 4; k++) {
      const a = k === 0 ? i0 : k === 1 ? i1 : k === 2 ? i2 : i3;
      const b = k === 0 ? i1 : k === 1 ? i2 : k === 2 ? i3 : i0;
      const ax = C[a * 2]!;
      const ay = C[a * 2 + 1]!;
      const cross = (C[b * 2]! - ax) * (y - ay) - (C[b * 2 + 1]! - ay) * (x - ax);
      if (cross === 0) continue;
      const side = cross > 0 ? 1 : -1;
      if (sign === 0) sign = side;
      else if (side !== sign) return false;
    }
    return sign !== 0;
  }

  function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }

  /** The faces drawBox paints for this shape, as one area. */
  function boxCovers(s: Shape, x: number, y: number): boolean {
    for (let i = 0; i < 8; i++) {
      C[i * 2] = sx(i & 1 ? s.x1 : s.x0, i & 2 ? s.y1 : s.y0);
      C[i * 2 + 1] = sy(i & 1 ? s.x1 : s.x0, i & 2 ? s.y1 : s.y0, i & 4 ? s.z1 : s.z0);
    }
    if (inQuad(x, y, 4, 5, 7, 6)) return true;
    if (visSide === 1 && inQuad(x, y, 7, 5, 1, 3)) return true;
    if (visSide === -1 && inQuad(x, y, 4, 6, 2, 0)) return true;
    if (visFront === 1 && inQuad(x, y, 6, 7, 3, 2)) return true;
    if (visFront === -1 && inQuad(x, y, 5, 4, 0, 1)) return true;
    return false;
  }

  /** The access point's disc (its thin post hides nothing worth counting). */
  function apCovers(s: Shape, x: number, y: number): boolean {
    const cx = (s.x0 + s.x1) / 2;
    const cy = (s.y0 + s.y1) / 2;
    const px = sx(cx, cy);
    const under = sy(cx, cy, AP_DISC_Z);
    const over = sy(cx, cy, s.z1);
    const rx = AP_RADIUS * cam.scale;
    const ry = Math.max(rx * m.dz, 0.01);
    if (inEllipse(x, y, px, over, rx, ry) || inEllipse(x, y, px, under, rx, ry)) return true;
    return (
      Math.abs(x - px) <= rx && y >= Math.min(over, under) && y <= Math.max(over, under)
    );
  }

  function cloudCovers(x: number, y: number): boolean {
    const n = NODES[0]!;
    if (n.kind !== 'internet') return false;
    const [cx, cy] = n.pos;
    let inside = false;
    const count = CLOUD.length / 2;
    for (let k = 0, j = count - 1; k < count; j = k++) {
      const ax = sx(cx + CLOUD[k * 2]!, cy + CLOUD[k * 2 + 1]!);
      const ay = sy(cx + CLOUD[k * 2]!, cy + CLOUD[k * 2 + 1]!, 0);
      const bx = sx(cx + CLOUD[j * 2]!, cy + CLOUD[j * 2 + 1]!);
      const by = sy(cx + CLOUD[j * 2]!, cy + CLOUD[j * 2 + 1]!, 0);
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function covered(x: number, y: number): boolean {
    if (!hasDrawn) return false;
    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i]!;
      if (s.kind === 'ap' ? apCovers(s, x, y) : boxCovers(s, x, y)) return true;
    }
    return cloudCovers(x, y);
  }

  function hitTest(x: number, y: number, tolerance: number): number {
    if (!hasDrawn) return -1;
    // A click on a device is a click on the device, not on the cable behind it.
    if (covered(x, y)) return -1;
    let best = -1;
    let bestD = tolerance * tolerance;
    for (let i = 0; i < screens.length; i++) {
      const scr = screens[i]!;
      for (let k = 0; k + 3 < scr.length; k += 2) {
        const ax = scr[k]!;
        const ay = scr[k + 1]!;
        const bx = scr[k + 2]! - ax;
        const by = scr[k + 3]! - ay;
        const len2 = bx * bx + by * by;
        const t = len2 > 0 ? clamp(((x - ax) * bx + (y - ay) * by) / len2, 0, 1) : 0;
        const nx = ax + bx * t;
        const ny = ay + by * t;
        const dx = x - nx;
        const dy = y - ny;
        const d = dx * dx + dy * dy;
        // The nearest stretch of this cable must itself be in view: one that is under a
        // device is not what the pointer is beside.
        if (d < bestD && !covered(nx, ny)) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  return {
    setSize(width, height, ratio) {
      W = Math.max(1, width);
      H = Math.max(1, height);
      dpr = ratio;
      refreshFonts();
    },
    setPalette(palette) {
      pal = palette;
      refreshFonts();
    },
    setTexture(kind, texture) {
      textures[kind] = texture;
    },
    setDocFrame(frame) {
      docFrame = frame;
    },
    draw,
    hitTest,
    covered,
    project(x, y, z) {
      return { x: sx(x, y), y: sy(x, y, z) };
    },
  };
}

/** Faceplate art is drawn 480 wide; a 1U plate is 88 tall and a 2U server 176. */
export function plateSize(kind: PlateKind): { w: number; h: number } {
  return { w: PLATE_W, h: PLATE_H * unitHeight(kind) };
}
