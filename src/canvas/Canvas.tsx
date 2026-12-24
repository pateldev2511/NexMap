import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ruleOffenderIds } from '@/model/invariants';
import { supportCounts } from '@/model/ruleStakes';
import type { Device, DeviceType, Link, TextObject } from '@/model/types';
import { bodyText, setBody } from '@/model/callout';
import { DEFAULT_LEADER } from '@/model/leader';
import { NexIcon } from '@/ui/icons/NexIcon';
import { pickHub } from '@/sim/hub';
import { useProjectStore, type AlignEdge, type Projection, type ProjectStore } from '@/store/projectStore';
import { BLUEPRINT } from './blueprintArt';
import { CanvasSearch } from './CanvasSearch';
import { MiniMap } from './MiniMap';
import { getConnectMode, getWheelAction } from '@/lib/prefs';
import { getSetting, getZoomOptions, useSetting } from '@/lib/settings';
import { playFx } from '@/fx/fx';
import { LiveCable, PlugFlash } from '@/fx/LiveCable';
import { LINK_REACH_PX, distanceToDevice, nearestDevice } from './linkSnap';
import { SelectionToolbar, ToolbarSep } from '@/ui/SelectionToolbar';
import { QuickCreateMenu } from './QuickCreateMenu';
import { placeToolbar } from '@/ui/toolbarPlace';
import { normalizeWheel, resolveWheel, MomentumGuard } from '@/input/wheel';
import { useGestureLayer } from '@/input/useGestureLayer';
import { keyboardRouter } from '@/input/router';
import { markGestureComplete } from '@/input/quiet';
import {
  reduce,
  IDLE,
  ownsPointer,
  type MachineState,
  type MachineEvent,
  type Effect as MachineEffect,
  type PointerKind,
} from '@/input/machine';
import { DeviceNode } from './DeviceNode';
import { IsoDeviceNode } from './IsoDeviceNode';
import { DEFAULT_LABEL_HEIGHT } from './nodeCard';
import { nodeLod, type NodeLod } from './deviceVisuals';
import { IsoTextNode } from './IsoTextNode';
import { ObjectNode } from './ObjectNode';
import { placeDevice } from './sprites';
import { CalloutLeaderLayer } from './CalloutLeaderLayer';
import { CalloutFormatControls } from './CalloutFormatControls';
import { NO_TAG, type GroupTag } from '@/model/colourBy';
import { ColourLegend, ColourMenu } from './colour/ColourLegend';
import { clearIsolated, useCanvasColour } from './colour/colourStore';
import { stripes } from './colour/tagArt';
import colourStyles from './colour/Colour.module.css';
import { PathLine, PathPickHint, PathStops } from './path/PathOverlay';
import { isPickingPath, pickPathEnd, usePathStore } from './path/pathStore';
import { CanvasToolbar } from './CanvasToolbar';
import { FlowSceneOverlay, FlowHud } from './FlowOverlay';
import {
  connectorIconPoints,
  parallelIconPoints,
  orthogonalIconPoints,
  center,
  iconEdgePoint,
  pairKey,
  alongFrom,
  pathD,
  segmentMidpoints,
  labelAnchor,
  connectorLabelLines,
  deriveLinkStroke,
  linkRenderPoints,
  signalColor,
  type StrokeHealth,
} from './connector';
import { ContextMenu, type MenuItem } from './ContextMenu';
import {
  canvasToScreen,
  fitToBox,
  GRID_SIZE,
  initialViewport,
  pan,
  screenToCanvas,
  snap as snapToGrid,
  visibleBox,
  zoomAt,
  type Viewport,
} from './viewport';
import { isoProjectPx, isoUnprojectPx, type IsoTile } from './iso';
import type { Box } from '@/lib/spatial-index';
import { noteCanvasCopy } from '@/io/import/canvasClipboard';
import { exportInventoryCsv } from '@/io/export/csvExport';
import { registerPasteCanvas } from '@/io/import/usePasteToCanvas';
import styles from './Canvas.module.css';

/**
 * Capture the pointer on the SVG (which owns the move/up handlers) so a gesture
 * keeps tracking even if the cursor leaves the element. Capturing the parent div
 * instead would drop the svg from the event path and silently break drag-panning,
 * marquee, resize, and link rubber-banding. Wrapped because setPointerCapture
 * throws on an already-released pointer.
 */
/**
 * After a canvas copy/cut: put the copied devices on the system clipboard as an
 * inventory CSV (useful pasted into a spreadsheet; it also marks the clipboard as
 * this canvas's own, see io/import/canvasClipboard). Shapes-only copies get the
 * plain marker.
 */
function markCanvasCopy(devices: Device[]): void {
  noteCanvasCopy(devices.length > 0 ? exportInventoryCsv(devices) : undefined);
}

function capturePointer(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    /* pointer already gone — fine */
  }
}

// Stable empties: the Flow lens's full-graph inputs while the lens is off (#79).
const NO_DEVICES: Device[] = [];
const NO_LINKS: Link[] = [];

interface CanvasProps {
  /** Presentation/read-only: pan+zoom only, no editing chrome. */
  readOnly?: boolean;
  /** Overlay printable page boundaries. */
  showPages?: boolean;
}

const PAGE = { w: 1123, h: 794 }; // A4 landscape @96dpi, in canvas units

// Isometric tile (Phase 9): one 16px flat cell → a 32×16 diamond (true 2:1).
const ISO_TILE: IsoTile = { w: 32, h: 16 };
// SVG affine matrix that maps flat pixel coords into iso screen space. Because
// the iso projection is linear, the whole flat scene projects via one matrix.
/** Grid snap, unless Alt is held or Settings turned it off. */
const snap = (v: number, suspend: boolean) =>
  snapToGrid(v, suspend || !getSetting('snapToGrid'));

const ISO_A = ISO_TILE.w / (2 * GRID_SIZE);
const ISO_B = ISO_TILE.h / (2 * GRID_SIZE);
const ISO_MATRIX = `matrix(${ISO_A} ${ISO_B} ${-ISO_A} ${ISO_B} 0 0)`;
// Inverse of the iso linear matrix. Wrapping a text element at flat anchor (ax,ay)
// in `translate(ax ay) ISO_COUNTER translate(-ax -ay)` cancels the group shear, so
// the glyphs render UPRIGHT while staying pinned to their projected position.
const ISO_COUNTER = `matrix(${1 / (2 * ISO_A)} ${-1 / (2 * ISO_A)} ${1 / (2 * ISO_B)} ${1 / (2 * ISO_B)} 0 0)`;
function isoUprightTransform(ax: number, ay: number): string {
  return `translate(${ax} ${ay}) ${ISO_COUNTER} translate(${-ax} ${-ay})`;
}

/** Flat bounding box covering a screen-space rectangle's four corners. */
function flatBoxFromScreenRect(
  m: { x: number; y: number; w: number; h: number },
  toFlat: (sx: number, sy: number) => { x: number; y: number },
): Box {
  const pts = [
    toFlat(m.x, m.y),
    toFlat(m.x + m.w, m.y),
    toFlat(m.x, m.y + m.h),
    toFlat(m.x + m.w, m.y + m.h),
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

/** Bounding box (in iso screen space) of a flat box's four projected corners. */
function projectFlatBox(b: Box): Box {
  const corners = [
    isoProjectPx(b.x, b.y, GRID_SIZE, ISO_TILE),
    isoProjectPx(b.x + b.width, b.y, GRID_SIZE, ISO_TILE),
    isoProjectPx(b.x, b.y + b.height, GRID_SIZE, ISO_TILE),
    isoProjectPx(b.x + b.width, b.y + b.height, GRID_SIZE, ISO_TILE),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

export function Canvas({ readOnly = false, showPages = false }: CanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [viewport, setViewport] = useState<Viewport>(initialViewport);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [marquee, setMarquee] = useState<null | {
    x: number;
    y: number;
    w: number;
    h: number;
  }>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(
    null,
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [readout, setReadout] = useState<{ sx: number; sy: number; text: string } | null>(
    null,
  );
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Lasso stroke (#79): the points live in a ref and are appended in place, with the
  // SVG points string built incrementally beside them, so a long stroke costs O(1)
  // per pointer move instead of copying the whole array. `lassoLen` (0 = no lasso)
  // is the only state, bumped to redraw.
  const lassoRef = useRef<{ pts: { x: number; y: number }[]; str: string } | null>(null);
  const [lassoLen, setLassoLen] = useState(0);
  const addLassoPoint = useCallback((x: number, y: number) => {
    const cur = lassoRef.current;
    if (cur) {
      cur.pts.push({ x, y });
      cur.str += ` ${x},${y}`;
    } else {
      lassoRef.current = { pts: [{ x, y }], str: `${x},${y}` };
    }
    setLassoLen(lassoRef.current!.pts.length);
  }, []);
  const clearLasso = useCallback(() => {
    lassoRef.current = null;
    setLassoLen(0);
  }, []);
  const [linkCursor, setLinkCursor] = useState<{ x: number; y: number } | null>(null);
  const [linkTarget, setLinkTarget] = useState<string | null>(null);
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const pendingSourceRef = useRef<string | null>(null);
  /** The link that was just made — played once, then cleared. */
  const [linkFlash, setLinkFlash] = useState<{ id: string; tick: number } | null>(null);
  useEffect(() => {
    if (!linkFlash) return;
    const t = setTimeout(() => setLinkFlash(null), 900);
    return () => clearTimeout(t);
  }, [linkFlash]);
  // Swallows inertial trackpad wheel events after an Escape-cancel.
  const momentum = useRef(new MomentumGuard());
  // ── Input-machine adapter ────────────────────────────────────────────────
  // ALL gesture kinds run on the pure machine in src/input/machine.ts; the
  // legacy gesture ref is gone (end of the M1 strangler migration).
  const machine = useRef<MachineState>(IDLE);
  // Previous pan position (incremental viewport deltas between updates).
  const panPrev = useRef({ x: 0, y: 0 });
  // Quick-create picker (M4b/M4c): opened at a screen point by dbl-clicking
  // empty canvas, or by dropping a link on empty space (then sourceId is set
  // and the pick also CONNECTS).
  const [quickCreate, setQuickCreate] = useState<{
    sx: number; // screen: anchors the menu
    sy: number;
    fx: number; // FLAT world point captured at open — the viewport can pan
    fy: number; // under the open menu (wheel over the backdrop), so mapping
    sourceId?: string; // at pick time would land the device somewhere else.
  } | null>(null);
  // Assigned each render (below, after its dependencies exist) so handlers
  // and the router shim always dispatch with fresh closures.
  const dispatchRef = useRef<
    (e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => void
  >(() => {});
  /** Fit everything between the toolbar and the minimap; assigned below, each render. */
  const frameContentRef = useRef<() => void>(() => undefined);
  const viewportRef = useRef<Viewport>(initialViewport);
  // The scene groups move on the graphics card while the view is in motion.
  const sceneRef = useRef<SVGGElement>(null);
  const isoSceneRef = useRef<SVGGElement>(null);
  const sceneMoving = useGestureLayer(sceneRef);
  const isoSceneMoving = useGestureLayer(isoSceneRef);
  const firstView = useRef(true);
  useLayoutEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    sceneMoving();
    isoSceneMoving();
  }, [viewport, sceneMoving, isoSceneMoving]);
  const projectionRef = useRef<Projection>('flat');
  const altHeld = useRef(false);
  // Set after a right-button drag-pan so the trailing contextmenu is suppressed.
  const suppressMenu = useRef(false);
  // Content-stable visible-links array: `visibleLinks` re-filters (fresh array)
  // every pan frame, which would defeat the memoized LinkLayer. This caches the
  // array and only mints a new identity when the visible id-set or model rev
  // actually changes — so viewport-only frames keep the same reference and the
  // layer's memo holds (W1c).
  const devicesStableRef = useRef<{ sig: string; arr: Device[] }>({ sig: '', arr: [] });
  const linksStableRef = useRef<{ sig: string; arr: Link[] }>({ sig: '', arr: [] });

  const setPending = useCallback((id: string | null) => {
    pendingSourceRef.current = id;
    setPendingSource(id);
    if (id) playFx('pick');
    setLinkCursor(null);
    setLinkTarget(null);
  }, []);

  // Leader-attach: the callout awaiting a target while the user picks one
  // (toolbar "Attach" → next device click) or drags its anchor handle.
  const [anchorPickId, setAnchorPickId] = useState<string | null>(null);
  const anchorPickRef = useRef<string | null>(null);
  const setAnchorPick = useCallback((id: string | null) => {
    anchorPickRef.current = id;
    setAnchorPickId(id);
  }, []);
  const [anchorDrag, setAnchorDrag] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const anchorDragRef = useRef<string | null>(null);
  // The ONE way an anchor drag ends without attaching (#71): pointer cancel, lost
  // capture, window blur, Escape, entering Flow. Clears the ref and the leader.
  const endAnchorDrag = useCallback(() => {
    anchorDragRef.current = null;
    setAnchorDrag(null);
  }, []);

  const rev = useProjectStore((s) => s.rev);
  const selection = useProjectStore((s) => s.selection);
  const mode = useProjectStore((s) => s.mode);
  const projection = useProjectStore((s) => s.projection);
  const flowMode = useProjectStore((s) => s.flowMode);
  const flowFailed = useProjectStore((s) => s.flowFailed);
  const issues = useProjectStore((s) => s.issues);
  const invariantViolations = useProjectStore((s) => s.invariantViolations);
  const focusTick = useProjectStore((s) => s.focusTick);
  const canUndo = useProjectStore((s) => s.canUndo);
  const canRedo = useProjectStore((s) => s.canRedo);
  const cameraTick = useProjectStore((s) => s.cameraTick);
  const fullHealth = useProjectStore((s) => s.health);
  const showHealth = useProjectStore((s) => s.showHealth);
  // Conflicts are mistakes and always show red; single points of failure are advice.
  const health = useMemo(
    () => (showHealth ? fullHealth : { criticalLinkPairs: [], conflictLinkIds: fullHealth.conflictLinkIds }),
    [fullHealth, showHealth],
  );
  const colour = useCanvasColour();
  const pickingPath = usePathStore((s) => s.picking !== null);
  const store = useProjectStore.getState;
  // Flow lens reads the FULL graph (never the viewport-culled arrays) so a blast
  // that crosses off-screen is not clipped. `rev` bumps on every model change, which
  // is exactly when devicesAll()/linksAll() must re-run (eslint can't see through the
  // getState() call that they depend on it).
  // Only while the lens is on: with Flow off these copies ran on every drag frame
  // for nothing (#79), so they stay a stable empty array.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const flowDevices = useMemo(() => (flowMode ? store().devicesAll() : NO_DEVICES), [rev, flowMode]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const flowLinks = useMemo(() => (flowMode ? store().linksAll() : NO_LINKS), [rev, flowMode]);
  // Flow (stress-test) is an interaction MODE (#87): while it is on the canvas is
  // as locked as a presentation — no editing chrome renders, no pointer or key
  // edits the document. Pan, zoom, search, undo/redo and the Flow controls stay.
  const editLocked = readOnly || flowMode;
  // The simulation itself only runs on an editable canvas (the HUD lives there).
  const flowActive = flowMode && !readOnly;
  const flowFailedSet = useMemo(
    () => (flowActive ? new Set(flowFailed) : null),
    [flowActive, flowFailed],
  );

  // Point a callout's leader at `targetId` (or clear it when null). One undo entry.
  const attachCalloutTo = useCallback(
    (calloutId: string, targetId: string | null) => {
      const o = store().getObject(calloutId);
      if (!o || o.kind !== 'text' || calloutId === targetId) return;
      const before: Partial<TextObject> = { anchor: o.anchor, leader: o.leader };
      const after: Partial<TextObject> = {
        anchor: targetId ? { type: 'device', id: targetId } : null,
        leader: targetId ? (o.leader ?? DEFAULT_LEADER) : o.leader,
      };
      store().updateObject(calloutId, before, after);
      store().endEdit();
    },
    [store],
  );

  // Report the camera so views can capture it; restore it when a view is applied.
  useEffect(() => {
    store().reportCamera(viewport);
  }, [viewport, store]);
  // Report the flat canvas point under the viewport center so Conductor can summon
  // devices / insert templates where the user is actually looking. In iso mode the
  // screen center maps through the inverse projection back to a flat coordinate.
  useEffect(() => {
    if (size.w === 0) {
      store().reportViewCenter(null);
      return;
    }
    const c = screenToCanvas(viewport, size.w / 2, size.h / 2);
    const flat = projection === 'iso' ? isoUnprojectPx(c.x, c.y, GRID_SIZE, ISO_TILE) : c;
    store().reportViewCenter(flat);
  }, [viewport, size, projection, store]);
  useEffect(() => {
    if (cameraTick === 0) return;
    const c = store().cameraRequest();
    if (c) setViewport(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraTick]);

  // Center on a device when jump-to-object fires (validation/inventory click).
  useEffect(() => {
    if (focusTick === 0) return;
    const id = store().focusTarget;
    if (id === null && size.w > 0) {
      // Several at once (revealObjects): fit them, never closer than 100%.
      const b = selectionBounds(store());
      const box = b && projection === 'iso' ? projectFlatBox(b) : b;
      if (box) {
        const scale = Math.min(1, fitToBox(box, size.w, size.h).scale);
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        setViewport({ scale, tx: size.w / 2 - cx * scale, ty: size.h / 2 - cy * scale });
      }
      return;
    }
    const d = id ? store().getDevice(id) : undefined;
    const o = id ? store().getObject(id) : undefined;
    const target = d ?? o;
    if (!target || size.w === 0) return;
    setViewport((v) => {
      const scale = Math.max(v.scale, 0.75);
      const cx = target.x + target.width / 2;
      const cy = target.y + target.height / 2;
      const p =
        projection === 'iso'
          ? isoProjectPx(cx, cy, GRID_SIZE, ISO_TILE)
          : { x: cx, y: cy };
      return { scale, tx: size.w / 2 - p.x * scale, ty: size.h / 2 - p.y * scale };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);

  // Devices that break a declared rule → rule badge (subnet offenders aren't drawn).
  const ruleIds = useMemo(() => ruleOffenderIds(invariantViolations), [invariantViolations]);
  // Devices a met rule can't lose → load-bearing mark.
  const ruleSupports = useProjectStore((s) => s.ruleSupports);
  const holdCounts = useMemo(() => supportCounts(ruleSupports), [ruleSupports]);
  // …and those whose deletion an enforced rule would block.
  const rulesEnforced = useProjectStore((s) => s.rulesEnforced);
  const holdsEnforced = useMemo(() => {
    const ids = new Set<string>();
    for (const [ruleId, list] of ruleSupports) {
      if (rulesEnforced.has(ruleId)) for (const x of list) ids.add(x.deviceId);
    }
    return ids;
  }, [ruleSupports, rulesEnforced]);

  // Object IDs carrying an error/critical issue → canvas badge.
  const errorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const i of issues) {
      if (i.severity === 'error' || i.severity === 'critical') {
        for (const id of i.objectIds) ids.add(id);
      }
    }
    return ids;
  }, [issues]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Keyboard: canvas-shortcut stage of the shared router ─────────────────
  // The old window listener, strangler-migrated onto keyboardRouter. Text
  // targets never reach this (the router steps aside for them), and Escape /
  // Cmd+Z during an in-flight gesture is consumed by the router's gesture-
  // cancel stage (cancelActiveGesture below) BEFORE this runs.
  const handleCanvasKey = useCallback(
    (e: KeyboardEvent): boolean => {
      const mod = e.metaKey || e.ctrlKey;
      // Presentation is read-only (#35): only viewing keys act — zoom, fit, zoom
      // to selection, copy, Space-pan. The canvas's editing combos are swallowed rather than passed on
      // (⌘D would otherwise bookmark the page); everything else does nothing here.
      // Flow (#87) is locked the same way — Delete, nudge, group, z-order, auto-layout
      // and the tool keys do nothing — but keeps find (⌘F), and Escape leaves it.
      // Escape arrives here only after the router's overlay stack (dialogs, menus)
      // and gesture-cancel stage passed on it: one layer per press.
      if (!mod && e.key === 'Escape' && isPickingPath()) {
        usePathStore.getState().stopPick();
        return true;
      }
      const flow = !readOnly && store().flowMode;
      if (flow && !mod && e.key === 'Escape') {
        momentum.current.block(performance.now());
        store().setFlowMode(false);
        return true;
      }
      if (readOnly || flow) {
        const k = e.key.toLowerCase();
        const viewing = mod
          ? k === '0' || k === '=' || k === '+' || k === '-' || k === 'c' || (flow && k === 'f')
          : e.code === 'Space' || e.key === 'Alt' || e.key === '2';
        if (!viewing) {
          if (mod && ['a', 'd', 'x', 'g', ']', '['].includes(k)) {
            e.preventDefault();
            return true;
          }
          if (mod && e.shiftKey && k === 'l') {
            e.preventDefault();
            return true;
          }
          return false;
        }
      }

      // Viewport + selection shortcuts (viewport lives here in the canvas).
      if (mod && e.key === '0') {
        e.preventDefault();
        frameContentRef.current();
        return true;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setViewport((v) => zoomAt(v, 1.2, size.w / 2, size.h / 2));
        return true;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        setViewport((v) => zoomAt(v, 1 / 1.2, size.w / 2, size.h / 2));
        return true;
      }
      if (mod && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        store().selectAll();
        return true;
      }
      if (mod && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        store().duplicateSelection();
        store().runValidation();
        return true;
      }
      // Copy / cut fill the canvas clipboard and leave the default alone, so the
      // native copy/cut event that follows can mark the system clipboard as ours
      // (see io/import/canvasClipboard). ⌘V is NOT handled here at all: the paste
      // event decides internal vs. external CSV/image (usePasteToCanvas, #52).
      if (mod && (e.key === 'c' || e.key === 'C')) {
        store().copySelection();
        if (store().hasClipboard()) markCanvasCopy(store().clipboardDevices());
        return true;
      }
      if (mod && (e.key === 'x' || e.key === 'X')) {
        store().cutSelection();
        store().runValidation();
        if (store().hasClipboard()) markCanvasCopy(store().clipboardDevices());
        return true;
      }
      if (mod && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        if (e.shiftKey) store().ungroupSelection();
        else store().groupSelection();
        return true;
      }
      if (mod && e.key === ']') {
        e.preventDefault();
        store().bringForward();
        return true;
      }
      if (mod && e.key === '[') {
        e.preventDefault();
        store().sendBackward();
        return true;
      }
      if (mod && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setSearchOpen(true);
        return true;
      }
      if (mod && e.shiftKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        store().autoLayout();
        return true;
      }
      if (mod) return false; // other mod combos → the app-level stage

      // Zoom to fit the current selection.
      if (e.key === '2' && store().selection.size > 0) {
        e.preventDefault();
        const b = selectionBounds(store());
        if (b)
          setViewport(
            fitToBox(projection === 'iso' ? projectFlatBox(b) : b, size.w, size.h),
          );
        return true;
      }

      // Arrow-key nudge: 1px, or one grid step with Shift (DA-DES — keyboard move).
      if (e.key.startsWith('Arrow') && store().selection.size > 0) {
        e.preventDefault();
        const step = e.shiftKey ? 16 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store().nudgeSelection(dx, dy);
        return true;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setSpaceHeld(true);
        return true;
      }
      if (e.key === 'Alt') {
        altHeld.current = true;
        return false; // modifier tracking only — never consume Alt
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        store().deleteSelection();
        store().runValidation();
        return true;
      }
      if (e.key === 'v' || e.key === 'V') return store().setMode('select'), true;
      if (e.key === 'q' || e.key === 'Q') return store().setMode('lasso'), true;
      if ((e.key === 'h' || e.key === 'H') && !e.altKey) return store().setMode('pan'), true;
      if (e.key === 't' || e.key === 'T') return store().setMode('text'), true;
      if (e.key === 'r' || e.key === 'R') return store().setMode('shape'), true;
      if (e.key === 'c' || e.key === 'C' || e.key === 'l' || e.key === 'L')
        return store().setMode('connect'), true;
      if (e.key === 'Escape') {
        // Innermost-only (behavior change 3): any in-flight gesture was
        // already cancelled by the router before this stage. One layer per
        // press: armed visuals / pending click-connect → tool mode →
        // selection. Never all at once.
        momentum.current.block(performance.now()); // eat the trackpad tail
        if (anchorDragRef.current) {
          endAnchorDrag(); // not machine-owned, so the router can't cancel it (#71)
          return true;
        }
        if (anchorPickRef.current) {
          setAnchorPick(null);
          return true;
        }
        if (marquee || lassoLen > 0 || pendingSourceRef.current) {
          setMarquee(null);
          clearLasso();
          setPending(null);
          return true;
        }
        if (store().mode !== 'select') {
          store().setMode('select');
          return true;
        }
        if (store().selection.size > 0) {
          store().clearSelection();
          return true;
        }
        return clearIsolated();
      }
      return false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, size, readOnly, projection, marquee, lassoLen],
  );

  // Cancel whatever gesture is in flight WITHOUT touching history: dispatches
  // 'escape' into the machine, whose cancel effects restore the store
  // (cancelDrag/cancelResize) and release capture. This is what the router
  // calls to consume Escape / Cmd+Z safely mid-gesture.
  const cancelActiveGesture = useCallback(() => {
    momentum.current.block(performance.now());
    // Gestures are machine-owned: cancel through the reducer — its effects
    // restore the store and release capture. The one hold-out is the callout
    // anchor drag (#71), which ends here too.
    if (machine.current.phase !== 'idle') dispatchRef.current({ type: 'escape' });
    if (anchorDragRef.current) endAnchorDrag();
  }, [endAnchorDrag]);

  // Register with the router. The ref indirection keeps registration stable
  // across renders (and StrictMode-idempotent) while handlers stay fresh.
  const routerApiRef = useRef({ key: handleCanvasKey, cancel: cancelActiveGesture });
  routerApiRef.current = { key: handleCanvasKey, cancel: cancelActiveGesture };
  // This canvas is where paste lands — or, read-only, where it's refused (#35).
  // Flow refuses it the same way (#87): a paste would add to the diagram mid-test.
  useEffect(() => registerPasteCanvas({ readOnly: editLocked }), [editLocked]);

  // Entering Flow puts away every piece of in-progress editing: an in-flight
  // gesture, a half-made link, open menus and inline editors. (The store clears
  // the selection and tool in setFlowMode.)
  useEffect(() => {
    if (!flowMode) return;
    routerApiRef.current.cancel();
    setPending(null);
    setAnchorPick(null);
    setMarquee(null);
    clearLasso();
    setQuickCreate(null);
    setMenu(null);
    setEditingTextId(null);
    setEditingDeviceId(null);
  }, [flowMode, setPending, setAnchorPick, clearLasso]);

  useEffect(
    () =>
      keyboardRouter.registerCanvas('flat', {
        cancelActiveGesture: () => routerApiRef.current.cancel(),
        hasActiveGesture: () => machine.current.phase !== 'idle',
        handleKey: (e) => routerApiRef.current.key(e),
        handleKeyUp: (e) => {
          if (e.code === 'Space') setSpaceHeld(false);
          if (e.key === 'Alt') altHeld.current = false;
        },
      }),
    [],
  );

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Floating chrome (toolbar, zoom bar, minimap, search) owns its own
      // scroll — never pan the canvas underneath it, never preventDefault.
      if (e.target instanceof Element && e.target.closest('[data-canvas-chrome]')) return;
      e.preventDefault();
      const n = normalizeWheel(e);
      // Inertial trackpad tail after an Escape-cancel is not user intent.
      if (momentum.current.shouldSwallow(n.dy, e.timeStamp)) return;
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const intent = resolveWheel(n, getWheelAction(), getZoomOptions());
      if (intent.kind === 'zoom') setViewport((v) => zoomAt(v, intent.factor, sx, sy));
      else setViewport((v) => pan(v, intent.dx, intent.dy));
    };
    el.addEventListener('wheel', onWheel, { passive: false });

    // Safari emits proprietary gesture events for trackpad pinch (no
    // ctrlKey-wheel synthesis); map the scale ratio onto cursor-anchored zoom.
    type GestureEvt = Event & { scale?: number; clientX?: number; clientY?: number };
    let lastScale = 1;
    const gestureStart = (e: GestureEvt) => {
      e.preventDefault();
      lastScale = e.scale ?? 1;
    };
    const gestureChange = (e: GestureEvt) => {
      e.preventDefault();
      const scale = e.scale ?? 1;
      const rect = el.getBoundingClientRect();
      const sx = (e.clientX ?? rect.left + rect.width / 2) - rect.left;
      const sy = (e.clientY ?? rect.top + rect.height / 2) - rect.top;
      const factor = scale / (lastScale || 1);
      lastScale = scale;
      setViewport((v) => zoomAt(v, factor, sx, sy));
    };
    const gestureEnd = (e: GestureEvt) => {
      e.preventDefault();
      lastScale = 1;
    };
    el.addEventListener('gesturestart', gestureStart as EventListener);
    el.addEventListener('gesturechange', gestureChange as EventListener);
    el.addEventListener('gestureend', gestureEnd as EventListener);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', gestureStart as EventListener);
      el.removeEventListener('gesturechange', gestureChange as EventListener);
      el.removeEventListener('gestureend', gestureEnd as EventListener);
    };
  }, []);

  // Window blur mid-gesture = cancel (Cmd+Tab, Mission Control): pointer
  // events stop arriving, so without this the gesture dangles with capture
  // held. The machine's 'blur' path was unit-pinned but never wired.
  useEffect(() => {
    const onBlur = () => {
      if (machine.current.phase !== 'idle') dispatchRef.current({ type: 'blur' });
      if (anchorDragRef.current) endAnchorDrag();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [endAnchorDrag]);

  const localPoint = useCallback((e: { clientX: number; clientY: number }) => {
    const rect = rootRef.current!.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  }, []);

  // Screen pixel → FLAT model coordinate (projection-aware). In iso mode the
  // pointer lands in iso screen space, so we invert the projection too.
  // IDENTITY-STABLE on purpose: both viewport and projection are read through
  // refs (assigned every render, above/below), so this callback — and the
  // whole chain hanging off it (startLinkFrom → onDevicePointerDown → every
  // DeviceNode's onPointerDown prop) — never changes identity. A viewport-dep
  // version re-minted the chain on EVERY pan frame and defeated the node
  // memo: all N devices re-rendered per frame (flatScene.perf.test pins this).
  // History note: an earlier bug came from closing over viewport with a
  // [projection]-only dep list — refs for BOTH inputs are what make dep-free
  // safe here.
  const toFlat = useCallback((sx: number, sy: number): { x: number; y: number } => {
    const c = screenToCanvas(viewportRef.current, sx, sy);
    return projectionRef.current === 'iso' ? isoUnprojectPx(c.x, c.y, GRID_SIZE, ISO_TILE) : c;
  }, []);

  // Screen-space delta (already divided by scale) → FLAT delta. The projection is
  // linear, so the same inverse applies to vectors (no translation).
  const toFlatVec = useCallback(
    (dx: number, dy: number): { x: number; y: number } =>
      projectionRef.current === 'iso'
        ? isoUnprojectPx(dx, dy, GRID_SIZE, ISO_TILE)
        : { x: dx, y: dy },
    [],
  );

  // ── Machine dispatch + per-gesture effect table (strangler) ─────────────
  // The reducer owns lifecycle (capture, threshold, cancellation, second-
  // pointer policy); these handlers own the store semantics per gesture.
  viewportRef.current = viewport;
  projectionRef.current = projection;
  const runMachineEffect = (ef: MachineEffect): void => {
    switch (ef.kind) {
      case 'capture':
        capturePointer(svgRef.current, ef.pointerId);
        break;
      case 'release':
        try {
          svgRef.current?.releasePointerCapture?.(ef.pointerId);
        } catch {
          /* not captured here — fine */
        }
        break;
      case 'begin':
        if (ef.gesture === 'drag') {
          store().beginDrag();
        } else if (ef.gesture === 'resize') {
          store().beginResize((ef.data as { id: string }).id);
        } else if (ef.gesture === 'pan') {
          panPrev.current = { x: ef.x, y: ef.y };
        }
        break;
      case 'update':
        if (ef.gesture === 'drag') {
          const scale = viewportRef.current.scale;
          const d = toFlatVec(ef.dx / scale, ef.dy / scale);
          store().dragTo(d.x, d.y, ef.alt, scale);
          const firstId = [...store().selection][0];
          const m = firstId
            ? (store().getDevice(firstId) ?? store().getObject(firstId))
            : undefined;
          if (m)
            setReadout({ sx: ef.x, sy: ef.y, text: `${Math.round(m.x)}, ${Math.round(m.y)}` });
        } else if (ef.gesture === 'marquee' || ef.gesture === 'shape') {
          setMarquee({
            x: Math.min(ef.startX, ef.x),
            y: Math.min(ef.startY, ef.y),
            w: Math.abs(ef.x - ef.startX),
            h: Math.abs(ef.y - ef.startY),
          });
        } else if (ef.gesture === 'lasso') {
          addLassoPoint(ef.x, ef.y);
        } else if (ef.gesture === 'link' || ef.gesture === 'relink') {
          trackLink(
            toFlat(ef.x, ef.y),
            ef.gesture === 'link'
              ? (ef.data as { sourceId: string }).sourceId
              : (ef.data as { otherId: string }).otherId,
          );
        } else if (ef.gesture === 'pan') {
          const prev = panPrev.current;
          panPrev.current = { x: ef.x, y: ef.y };
          setViewport((v) => pan(v, -(ef.x - prev.x), -(ef.y - prev.y)));
        } else if (ef.gesture === 'resize') {
          const d = ef.data as {
            id: string;
            handle: Handle;
            orig: { x: number; y: number; width: number; height: number };
          };
          const c = toFlat(ef.x, ef.y);
          const box = resizeBox(d.orig, d.handle, c.x, c.y, (v) => snap(v, ef.alt));
          store().resizeTo(box);
          setReadout({
            sx: ef.x,
            sy: ef.y,
            text: `${Math.round(box.width)} × ${Math.round(box.height)}`,
          });
        } else if (ef.gesture === 'waypoint') {
          const d = ef.data as {
            linkId: string;
            index: number;
            origBefore: { x: number; y: number }[];
          };
          const c = toFlat(ef.x, ef.y);
          const wps = [...(store().getLink(d.linkId)?.waypoints ?? [])];
          wps[d.index] = { x: c.x, y: c.y };
          store().updateLink(d.linkId, { waypoints: d.origBefore }, { waypoints: wps });
        }
        break;
      case 'commit':
        markGestureComplete(); // earned quiet (M3c)
        if (ef.gesture === 'drag') {
          store().endDrag();
          store().runValidation();
          setReadout(null);
        } else if (ef.gesture === 'marquee') {
          const d = ef.data as { additive: boolean; startX: number; startY: number };
          const rect = {
            x: Math.min(d.startX, ef.x),
            y: Math.min(d.startY, ef.y),
            w: Math.abs(ef.x - d.startX),
            h: Math.abs(ef.y - d.startY),
          };
          if (rect.w > 2 || rect.h > 2) {
            // Project all four screen corners so iso marquees cover correctly.
            store().boxSelect(flatBoxFromScreenRect(rect, toFlat), d.additive);
          } else if (!d.additive) {
            store().clearSelection();
          }
          setMarquee(null);
        } else if (ef.gesture === 'lasso') {
          const d = ef.data as { additive: boolean };
          const pts = lassoRef.current?.pts;
          if (pts && pts.length >= 3) {
            store().lassoSelect(
              pts.map((p) => toFlat(p.x, p.y)),
              d.additive,
            );
          }
          clearLasso();
        } else if (ef.gesture === 'shape') {
          const d = ef.data as { startX: number; startY: number };
          const rect = {
            x: Math.min(d.startX, ef.x),
            y: Math.min(d.startY, ef.y),
            w: Math.abs(ef.x - d.startX),
            h: Math.abs(ef.y - d.startY),
          };
          const fb = flatBoxFromScreenRect(rect, toFlat);
          const id =
            fb.width > 8 && fb.height > 8
              ? store().addShape(
                  snap(fb.x, false),
                  snap(fb.y, false),
                  Math.round(fb.width),
                  Math.round(fb.height),
                )
              : store().addShape(snap(fb.x, false), snap(fb.y, false), 160, 100);
          store().select([id]);
          store().setMode('select');
          setMarquee(null);
        } else if (ef.gesture === 'link') {
          // Release: connect on a valid target (drag mode), else arm
          // click-to-connect per the connect-mode preference — or, when a
          // real drag lands on EMPTY canvas, open quick-create so the pick
          // creates AND connects in one motion (M4b, the FigJam pattern).
          const d = ef.data as { sourceId: string; startX: number; startY: number };
          setLinkCursor(null);
          setLinkTarget(null);
          const cm = getConnectMode();
          const movedFar = Math.hypot(ef.x - d.startX, ef.y - d.startY) > 8;
          const releasePt = toFlat(ef.x, ef.y);
          // Resolve the drop target FRESH at the release point — the linkTarget
          // hover state can lag one pointermove when move and up land in the
          // same frame (fast flick, touch).
          const target = linkTargetAt(releasePt, d.sourceId);
          const overEmpty = !store()
            .hitTest(releasePt.x, releasePt.y)
            .some((id) => store().getDevice(id));
          if (cm !== 'click' && target && movedFar) {
            plugLink(d.sourceId, target);
            setPending(null);
          } else if (movedFar && overEmpty) {
            setQuickCreate({ sx: ef.x, sy: ef.y, fx: releasePt.x, fy: releasePt.y, sourceId: d.sourceId });
            setPending(null);
          } else if (cm !== 'drag') {
            setPending(d.sourceId);
          } else {
            setPending(null);
          }
        } else if (ef.gesture === 'relink') {
          const d = ef.data as {
            linkId: string;
            endpoint: 'source' | 'target';
            otherId: string;
          };
          const target = linkTargetAt(toFlat(ef.x, ef.y), d.otherId);
          setLinkCursor(null);
          setLinkTarget(null);
          // Drop on a valid device → re-wire; drop in air or on the other
          // endpoint (relinkEndpoint rejects self-loop) → snap back.
          if (target && store().relinkEndpoint(d.linkId, d.endpoint, target)) {
            setLinkFlash({ id: d.linkId, tick: performance.now() });
            playFx('plug');
          }
        } else if (ef.gesture === 'pan') {
          // data is null for a machine-seeded survivor pan (pinch → one
          // finger) — that's a touch pan, never a right-drag.
          const d = ef.data as { button: number; startX: number; startY: number } | null;
          // A right-drag that actually panned must not pop the context menu.
          if (d && d.button === 2 && Math.hypot(ef.x - d.startX, ef.y - d.startY) > 2) {
            suppressMenu.current = true;
          }
        } else if (ef.gesture === 'resize') {
          store().endResize();
          setReadout(null);
        } else if (ef.gesture === 'waypoint') {
          store().endEdit();
        }
        break;
      case 'cancel':
        if (ef.gesture === 'drag') {
          store().cancelDrag();
          setReadout(null);
        } else if (ef.gesture === 'marquee' || ef.gesture === 'shape') {
          setMarquee(null);
        } else if (ef.gesture === 'lasso') {
          clearLasso();
        } else if (ef.gesture === 'link' || ef.gesture === 'relink') {
          setLinkCursor(null);
          setLinkTarget(null);
        } else if (ef.gesture === 'resize') {
          store().cancelResize();
          setReadout(null);
        } else if (ef.gesture === 'waypoint') {
          const d = ef.data as {
            linkId: string;
            origBefore: { x: number; y: number }[];
          };
          // Restore the pre-drag bends; the live drag coalesced into one
          // history entry, so this collapses it to an identity update.
          const cur = store().getLink(d.linkId)?.waypoints ?? [];
          store().updateLink(
            d.linkId,
            { waypoints: cur },
            { waypoints: d.origBefore },
          );
        }
        break;
      case 'click':
        if (ef.gesture === 'drag') {
          // A press that never crossed the threshold: selection resolves on
          // release (isolate / shift-toggle), unchanged semantics.
          const s = store();
          const pc = ef.data as { members: string[]; shift: boolean; addedOnDown: boolean };
          if (pc.shift) {
            if (!pc.addedOnDown) {
              const next = new Set(s.selection);
              for (const m of pc.members) next.delete(m);
              s.select([...next], false);
            }
          } else {
            s.select(pc.members, false);
          }
          setReadout(null);
        } else if (ef.gesture === 'marquee') {
          // Unmoved press on empty canvas = plain click → deselect on release.
          const d = ef.data as { additive: boolean };
          if (!d.additive) store().clearSelection();
          setMarquee(null);
        } else if (ef.gesture === 'pan') {
          // Flow (#87): a press on a device that never moved pulls / restores it.
          // (Had it moved, the same press became an ordinary pan.)
          const d = ef.data as { flowToggle?: string } | null;
          if (d?.flowToggle && store().flowMode) store().toggleFlowFailed(d.flowToggle);
        } else if (ef.gesture === 'shape') {
          // Tiny press → a default-sized zone at the press point.
          const c = toFlat(ef.x, ef.y);
          const id = store().addShape(snap(c.x, false), snap(c.y, false), 160, 100);
          store().select([id]);
          store().setMode('select');
          setMarquee(null);
        }
        break;
      case 'pinchStart':
        break; // stateless — every update carries prev + next finger points
      case 'pinchUpdate': {
        // Two-finger touch: centroid delta pans, distance ratio zooms at the
        // centroid — one composed viewport write per event (M4a).
        const cx = (ef.a.x + ef.b.x) / 2;
        const cy = (ef.a.y + ef.b.y) / 2;
        const pcx = (ef.prevA.x + ef.prevB.x) / 2;
        const pcy = (ef.prevA.y + ef.prevB.y) / 2;
        const dist = Math.hypot(ef.a.x - ef.b.x, ef.a.y - ef.b.y);
        const prevDist = Math.hypot(ef.prevA.x - ef.prevB.x, ef.prevA.y - ef.prevB.y);
        // Touch points update in ALTERNATING events, so a straight two-finger
        // pan oscillates the distance slightly — a 1% deadband keeps pans
        // from creeping the zoom while real pinches (>1%/event) pass through.
        const ratio = prevDist > 0 ? dist / prevDist : 1;
        const zooming = Math.abs(ratio - 1) > 0.01;
        setViewport((v) => {
          const panned = pan(v, -(cx - pcx), -(cy - pcy));
          return zooming ? zoomAt(panned, ratio, cx, cy) : panned;
        });
        break;
      }
      case 'pinchEnd':
        markGestureComplete();
        break;
      default:
        break; // swallowClick (flat svg has no click listener to swallow)
    }
  };
  dispatchRef.current = (e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => {
    const r = reduce(machine.current, e, mods);
    machine.current = r.state;
    for (const ef of r.effects) runMachineEffect(ef);
  };

  // Fit a flat box into view, projecting it first when isometric.
  const fitFlatBox = useCallback(
    (flatBox: Box) => {
      const box = projection === 'iso' ? projectFlatBox(flatBox) : flatBox;
      setViewport(fitToBox(box, size.w, size.h));
    },
    [projection, size],
  );

  /** Connect two devices and make it felt. The one path every link gesture ends in. */
  const plugLink = useCallback(
    (sourceId: string, targetId: string) => {
      const id = store().connect(sourceId, targetId);
      if (id) {
        store().select([id]);
        store().runValidation();
        setLinkFlash({ id, tick: performance.now() });
      }
      playFx(id ? 'plug' : 'reject');
    },
    [store],
  );
  /** What a link end at this canvas point attaches to: under the pointer, else within reach. */
  const linkTargetAt = useCallback(
    (p: { x: number; y: number }, exclude: string): string | null => {
      const under = store()
        .hitTest(p.x, p.y)
        .find((id) => id !== exclude && store().getDevice(id));
      if (under) return under;
      // Still over the source: they haven't gone anywhere yet, don't leap to a neighbour.
      const src = store().getDevice(exclude);
      if (src && distanceToDevice(src, p) === 0) return null;
      const reach = LINK_REACH_PX / viewportRef.current.scale;
      return nearestDevice(store().devicesAll(), p, reach, exclude)?.id ?? null;
    },
    [store],
  );
  const trackLink = (p: { x: number; y: number }, exclude: string) => {
    const target = linkTargetAt(p, exclude);
    if (target && target !== linkTarget) playFx('snap');
    setLinkCursor(p);
    setLinkTarget(target);
  };

  // Frame content that arrives wholesale (template, opened file, import) and re-frame when
  // switching between 2D and 3D, whose projections put the same diagram somewhere else.
  const frameContent = () => {
    let b = store().contentBounds();
    if (size.w === 0 || b.width <= 0 || b.height <= 0) return;
    if (projection === 'iso') {
      // Projecting the bounding BOX leaves big empty corners; frame what's really there.
      const pts = [...store().devicesAll(), ...store().objectsAll()].flatMap((o) =>
        [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) =>
          isoProjectPx(o.x + i! * o.width, o.y + j! * o.height, GRID_SIZE, ISO_TILE),
        ),
      );
      const x = Math.min(...pts.map((p) => p.x));
      const y = Math.min(...pts.map((p) => p.y)) - 60; // name cards float above the tiles
      b = { x, y, width: Math.max(...pts.map((p) => p.x)) - x, height: Math.max(...pts.map((p) => p.y)) - y };
    }
    // Keep clear of the floating chrome: toolbar on top, zoom bar and minimap below.
    const TOP = 64;
    const h = Math.max(200, size.h - TOP - 90);
    const v = fitToBox(b, size.w, h, 56);
    const scale = Math.min(v.scale, 1.5); // three devices shouldn't fill the screen
    const mid = screenToCanvas(v, size.w / 2, h / 2);
    setViewport({ scale, tx: size.w / 2 - mid.x * scale, ty: TOP + h / 2 - mid.y * scale });
  };
  frameContentRef.current = frameContent;
  const deviceCount = store().devicesAll().length;
  const framedRef = useRef({ count: deviceCount, projection, sized: false });
  useLayoutEffect(() => {
    if (size.w === 0) return;
    const prev = framedRef.current;
    const arrived = deviceCount >= 3 && (prev.count === 0 || !prev.sized);
    const turned = prev.projection !== projection;
    framedRef.current = { count: deviceCount, projection, sized: true };
    if (arrived || turned) frameContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceCount, projection, size.w > 0]);

  const zoomToSelection = useCallback(() => {
    const b = selectionBounds(useProjectStore.getState());
    if (b) fitFlatBox(b);
  }, [fitFlatBox]);

  const startLinkFrom = useCallback(
    (e: React.PointerEvent, id: string) => {
      e.stopPropagation();
      // MIGRATED: link rubber-band runs on the input machine, immediate arm
      // (the band starts at press — no threshold).
      const { sx, sy } = localPoint(e);
      setLinkCursor(toFlat(sx, sy));
      setLinkTarget(null);
      dispatchRef.current({
        type: 'arm',
        gesture: 'link',
        data: { sourceId: id, startX: sx, startY: sy },
        immediate: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    // toFlat reads viewport+projection through refs, so this stays
    // identity-stable (feeds every DeviceNode's onPointerDown via
    // onDevicePointerDown — churn here defeats the node memo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toFlat],
  );

  function screenToCanvasFromEvent(e: { clientX: number; clientY: number }) {
    const { sx, sy } = localPoint(e);
    return toFlat(sx, sy);
  }

  /** Begin dragging one END of an existing link to re-wire it (drag-to-relink). */
  const startRelink = useCallback(
    (e: React.PointerEvent, linkId: string, endpoint: 'source' | 'target') => {
      e.stopPropagation();
      const link = store().getLink(linkId);
      if (!link) return;
      const otherId = endpoint === 'source' ? link.targetId : link.sourceId;
      const { sx, sy } = localPoint(e);
      setLinkCursor(toFlat(sx, sy));
      setLinkTarget(null);
      dispatchRef.current({
        type: 'arm',
        gesture: 'relink',
        data: { linkId, endpoint, otherId },
        immediate: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    // toFlat, not viewport: see startLinkFrom (stale-projection fix).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toFlat, store],
  );

  const armWaypoint = useCallback(
    (
      e: React.PointerEvent,
      linkId: string,
      index: number,
      origBefore: { x: number; y: number }[],
    ) => {
      const { sx, sy } = localPoint(e);
      dispatchRef.current({
        type: 'arm',
        gesture: 'waypoint',
        data: { linkId, index, origBefore },
        immediate: true, // bends track the pointer from the press
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    [localPoint],
  );

  const onWaypointDown = useCallback(
    (e: React.PointerEvent, linkId: string, index: number) => {
      e.stopPropagation();
      const link = store().getLink(linkId);
      armWaypoint(e, linkId, index, [...(link?.waypoints ?? [])]);
    },
    [store, armWaypoint],
  );

  const onAddWaypoint = useCallback(
    (
      e: React.PointerEvent,
      linkId: string,
      segIndex: number,
      point: { x: number; y: number },
    ) => {
      e.stopPropagation();
      const before = [...(store().getLink(linkId)?.waypoints ?? [])];
      const after = [...before];
      after.splice(segIndex, 0, { x: point.x, y: point.y });
      store().updateLink(linkId, { waypoints: before }, { waypoints: after });
      armWaypoint(e, linkId, segIndex, before);
    },
    [store, armWaypoint],
  );

  const onRemoveWaypoint = useCallback(
    (linkId: string, index: number) => {
      const before = [...(store().getLink(linkId)?.waypoints ?? [])];
      store().updateLink(
        linkId,
        { waypoints: before },
        { waypoints: before.filter((_, i) => i !== index) },
      );
      store().endEdit();
    },
    [store],
  );

  // Stable inputs for the memoized LinkLayer (identity must not churn per frame).
  const getDeviceStable = useCallback((id: string) => store().getDevice(id), [store]);
  const onLinkDown = useCallback(
    (e: React.PointerEvent, id: string) => {
      if (e.button !== 0) return; // let right/middle pan
      // A second finger (pinch/pan) or a cable in hand: the root owns this press, and a
      // link that happens to be underneath must not swallow it.
      if (machine.current.phase !== 'idle' || pendingSourceRef.current) return;
      if (isPickingPath()) return; // choosing a path end: only devices count
      if (store().flowMode) return; // Flow: links aren't selectable — the press pans
      if (store().mode === 'connect') return;
      e.stopPropagation();
      store().select([id], e.shiftKey);
    },
    [store],
  );

  const onResizeHandleDown = useCallback(
    (e: React.PointerEvent, id: string, handle: Handle) => {
      e.stopPropagation();
      const o = store().getObject(id);
      if (!o) return;
      const { sx, sy } = localPoint(e);
      dispatchRef.current({
        type: 'arm',
        gesture: 'resize',
        data: { id, handle, orig: { x: o.x, y: o.y, width: o.width, height: o.height } },
        immediate: true, // handles track from the press
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    [store, localPoint],
  );

  const onDevicePointerDown = useCallback(
    (e: React.PointerEvent, id: string) => {
      // A second pointer while the machine owns a gesture → its policy
      // (touch cancels into pinch; mouse/pen buttons are ignored).
      if (machine.current.phase !== 'idle') {
        e.stopPropagation();
        const { sx, sy } = localPoint(e);
        dispatchRef.current({
          type: 'down',
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      // Only the left button selects/drags a cell. Middle/right bubble to the
      // root so they pan (draw.io: right-drag pans anywhere) or open the menu.
      if (e.button !== 0) return;
      // Path check: this click chooses an end instead of selecting.
      if (!spaceHeld && isPickingPath()) {
        if (!store().getDevice(id)) return;
        e.stopPropagation();
        pickPathEnd(id);
        return;
      }
      if (readOnly || spaceHeld) return; // let the root handler pan
      // Flow (#87): a device press never selects or drags. It arms a pan with the
      // click threshold: released without moving it toggles the device's failed
      // state (the machine's click effect); moved, it pans — so a touch or mouse
      // drag that happens to start on a device doesn't fail it. A press on
      // anything else that sits over a device (a note, a label) resolves to the
      // device underneath; otherwise it bubbles to the root and pans.
      if (store().flowMode) {
        const { sx, sy } = localPoint(e);
        let target: string | undefined = store().getDevice(id) ? id : undefined;
        if (!target) {
          const c = toFlat(sx, sy);
          target = store().hitTest(c.x, c.y).find((h) => store().getDevice(h));
        }
        if (!target) return;
        e.stopPropagation();
        dispatchRef.current({
          type: 'arm',
          gesture: 'pan',
          data: { button: 0, startX: sx, startY: sy, flowToggle: target },
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      if (store().mode === 'pan') return; // let the root handler pan
      // Leader-attach pick: the next device/object press becomes the target.
      if (anchorPickRef.current) {
        const cid = anchorPickRef.current;
        if (id !== cid && (store().getDevice(id) || store().getObject(id))) {
          e.stopPropagation();
          attachCalloutTo(cid, id);
          setAnchorPick(null);
          store().select([cid]);
          return;
        }
      }
      // Click-to-connect: with a source waiting, a press on any other device lands the
      // link — whichever tool is active, because the cable is visibly in hand.
      const pending = pendingSourceRef.current;
      if (pending && store().getDevice(id)) {
        e.stopPropagation();
        if (pending !== id) plugLink(pending, id);
        setPending(null);
        return;
      }
      // In connect mode, pressing a DEVICE starts a link drag (not objects).
      if (store().mode === 'connect') {
        if (!store().getDevice(id)) return;
        startLinkFrom(e, id);
        return;
      }
      e.stopPropagation();
      const s = store();
      // Clicking a grouped device selects the whole group (Phase 1 grouping).
      const members = s.groupMembers(id);
      const already = s.selection.has(id);
      // Selection commits on RELEASE for clicks (so a click can isolate one of a
      // multi-selection, and shift-click can toggle off). On press we only make
      // the minimal change needed so a subsequent drag moves the right things.
      let addedOnDown = false;
      if (e.shiftKey) {
        if (!already) {
          s.select(members, true); // add to selection (lets you drag it immediately)
          addedOnDown = true;
        }
      } else if (!already) {
        s.select(members, false); // select just this (group)
      }
      // MIGRATED: drag runs on the input machine — capture, the 4px
      // threshold, buttons validation, and cancellation are all owned there.
      const { sx, sy } = localPoint(e);
      dispatchRef.current({
        type: 'arm',
        gesture: 'drag',
        data: { members, shift: e.shiftKey, addedOnDown },
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    [spaceHeld, store, localPoint, toFlat, startLinkFrom, plugLink, setPending, readOnly, attachCalloutTo, setAnchorPick],
  );

  const onLabelDoubleClick = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.stopPropagation();
      if (!editLocked) setEditingDeviceId(id);
    },
    [editLocked],
  );

  const onRootPointerDown = useCallback(
    (e: React.PointerEvent) => {
      const { sx, sy } = localPoint(e);
      // Machine-owned gesture in flight → second-pointer policy, never a
      // parallel legacy gesture.
      if (machine.current.phase !== 'idle') {
        dispatchRef.current({
          type: 'down',
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      // Pan with: Space-held, middle button, right button (draw.io), or Hand
      // tool. MIGRATED: pan runs on the machine (immediate arm — it starts at
      // press; the machine's capture effect targets the svg, which is what
      // keeps move/up firing off-element).
      // Flow (#87): the background only pans — no marquee, lasso, text or shape.
      if (
        readOnly ||
        store().flowMode ||
        isPickingPath() ||
        spaceHeld ||
        e.button === 1 ||
        e.button === 2 ||
        store().mode === 'pan'
      ) {
        dispatchRef.current({
          type: 'arm',
          gesture: 'pan',
          data: { button: e.button, startX: sx, startY: sy },
          immediate: true,
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      if (e.button !== 0) return; // any other non-left press: ignore
      const waiting = pendingSourceRef.current;
      if (waiting) {
        // Cable in hand: land it on whatever the magnet has hold of, else put it down.
        const target = linkTargetAt(toFlat(sx, sy), waiting);
        if (target) plugLink(waiting, target);
        setPending(null);
        return;
      }
      if (store().mode === 'connect') return; // empty press in connect mode = noop
      if (store().mode === 'text') {
        const c = toFlat(sx, sy);
        const id = store().addText(snap(c.x, false), snap(c.y, false));
        store().select([id]);
        store().setMode('select');
        setEditingTextId(id);
        return;
      }
      // MIGRATED: shape / lasso / marquee run on the input machine.
      if (store().mode === 'shape') {
        setMarquee({ x: sx, y: sy, w: 0, h: 0 });
        dispatchRef.current({
          type: 'arm',
          gesture: 'shape',
          data: { startX: sx, startY: sy },
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      if (store().mode === 'lasso') {
        lassoRef.current = null; // a fresh stroke, never appended to a stale one
        addLassoPoint(sx, sy);
        dispatchRef.current({
          type: 'arm',
          gesture: 'lasso',
          data: { additive: e.shiftKey },
          immediate: true, // a lasso accumulates from the very first point
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: sx,
          y: sy,
        });
        return;
      }
      // Deselection resolves on RELEASE (like device clicks): a committed
      // marquee replaces the selection via boxSelect, an unmoved click
      // clears it via the machine's click effect, and an Escape-cancelled
      // marquee leaves the existing selection untouched (behavior change 3).
      setMarquee({ x: sx, y: sy, w: 0, h: 0 });
      dispatchRef.current({
        type: 'arm',
        gesture: 'marquee',
        data: { additive: e.shiftKey, startX: sx, startY: sy },
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: sx,
        y: sy,
      });
    },
    [spaceHeld, store, localPoint, readOnly, toFlat, linkTargetAt, plugLink, setPending, addLassoPoint],
  );

  const trackLinkRef = useRef(trackLink);
  trackLinkRef.current = trackLink;

  // Keyboard selection: Tab focuses a device node, Enter/Space selects it. In Flow
  // the same keys pull / restore the device instead (#87) — never a selection.
  const onActivateNode = useCallback(
    (id: string) => {
      if (isPickingPath()) return pickPathEnd(id);
      if (readOnly) return; // presentation: nothing to select or fail
      if (store().flowMode) store().toggleFlowFailed(id);
      else store().select([id]);
    },
    [store, readOnly],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (machine.current.phase !== 'idle') {
        const { sx, sy } = localPoint(e);
        dispatchRef.current(
          { type: 'move', pointerId: e.pointerId, buttons: e.buttons, x: sx, y: sy },
          { alt: altHeld.current, shift: e.shiftKey },
        );
        return;
      }
      // All gesture kinds are machine-owned (dispatch guard above).
      // Idle: track hovered device so the connect handle can appear.
      const { sx, sy } = localPoint(e);
      const canvasPt = toFlat(sx, sy);
      const hit = store().hitTest(canvasPt.x, canvasPt.y);
      let top = hit.find((id) => store().getDevice(id)) ?? null;
      const waiting = pendingSourceRef.current;
      if (waiting) trackLinkRef.current(canvasPt, waiting);
      // The connect handles straddle the device's edge: keep them while the pointer is on
      // its way to one, instead of snatching them away at the boundary.
      const last = !top && hoveredId ? store().getDevice(hoveredId) : undefined;
      if (last && distanceToDevice(last, canvasPt) <= 30 / viewportRef.current.scale) top = last.id;
      if (top !== hoveredId) setHoveredId(top);
    },
    [store, localPoint, hoveredId, toFlat],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (machine.current.phase !== 'idle') {
        dispatchRef.current({ type: 'up', pointerId: e.pointerId }, { shift: e.shiftKey });
        return;
      }
      // All gesture kinds commit through the machine's effect table. A
      // machine-idle release is just a stray up: release capture defensively.
      try {
        (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
      } catch {
        /* not captured here — fine */
      }
      setReadout(null);
    },
    [], // body touches only refs (machine/dispatchRef) + stable setters
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      if (readOnly || store().flowMode) return;
      const type = e.dataTransfer.getData('application/nexmap-device') as DeviceType;
      if (!type) return;
      const c = screenToCanvasFromEvent(e);
      const x = snap(c.x - 28, altHeld.current);
      const y = snap(c.y - 20, altHeld.current);
      const s = store();
      const id = s.addDeviceAt(type, x, y);
      s.select([id]);
      s.runValidation();
      playFx('place');
    },
    // toFlat, not viewport: see startLinkFrom (stale-projection fix).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, toFlat, readOnly],
  );

  const onCanvasDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (readOnly || store().flowMode) return;
      const { sx, sy } = localPoint(e);
      const c = toFlat(sx, sy);
      const hit = store().hitTest(c.x, c.y);
      const id = hit.find((id) => store().getObject(id)?.kind === 'text');
      if (id) {
        store().select([id]);
        setEditingTextId(id);
        return;
      }
      // Empty canvas double-click → quick-create at the point (M4c).
      if (!hit.some((h) => store().getDevice(h) || store().getObject(h))) {
        setQuickCreate({ sx, sy, fx: c.x, fy: c.y });
      }
    },
    [store, localPoint, toFlat, readOnly],
  );

  const commitDeviceName = useCallback(
    (id: string, name: string) => {
      const d = store().getDevice(id);
      const trimmed = name.trim();
      if (d && trimmed && trimmed !== d.name) {
        store().updateDevice(id, { name: d.name }, { name: trimmed });
        store().endEdit();
        store().runValidation();
      }
      setEditingDeviceId(null);
    },
    [store],
  );

  const commitText = useCallback(
    (id: string, text: string) => {
      const o = store().getObject(id);
      if (o && o.kind === 'text' && text !== bodyText(o.blocks)) {
        store().updateObject(id, { blocks: o.blocks }, { blocks: setBody(o.blocks, text) });
        store().endEdit();
      }
      setEditingTextId(null);
    },
    [store],
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      if (readOnly) return;
      // Suppress the menu if this contextmenu is the tail of a right-drag pan.
      if (suppressMenu.current) {
        suppressMenu.current = false;
        return;
      }
      if (store().flowMode) return; // Flow: no editing menu (and no select-on-right-click)
      const { sx, sy } = localPoint(e);
      const c = toFlat(sx, sy);
      const hitId = store()
        .hitTest(c.x, c.y)
        .find((id) => store().getDevice(id) || store().getObject(id));
      const s = store();
      if (hitId && !s.selection.has(hitId)) s.select([hitId]);
      const onEntity = !!hitId;
      const locked = hitId ? !!(s.getDevice(hitId) ?? s.getObject(hitId))?.locked : false;

      const items: MenuItem[] = onEntity
        ? [
            {
              label: 'Copy',
              shortcut: '⌘C',
              onClick: () => {
                s.copySelection();
                if (s.hasClipboard()) markCanvasCopy(s.clipboardDevices());
              },
            },
            {
              label: 'Cut',
              shortcut: '⌘X',
              onClick: () => {
                s.cutSelection();
                s.runValidation();
                if (s.hasClipboard()) markCanvasCopy(s.clipboardDevices());
              },
            },
            {
              label: 'Duplicate',
              shortcut: '⌘D',
              onClick: () => {
                s.duplicateSelection();
                s.runValidation();
              },
            },
            {
              label: 'Paste',
              shortcut: '⌘V',
              onClick: () => {
                s.paste();
                s.runValidation();
              },
              disabled: !s.hasClipboard(),
            },
            {
              label: 'Bring to front',
              onClick: () => s.bringToFront(),
              separatorBefore: true,
            },
            { label: 'Send to back', onClick: () => s.sendToBack() },
            {
              label: 'Group',
              shortcut: '⌘G',
              onClick: () => s.groupSelection(),
              separatorBefore: true,
              disabled: s.selection.size < 2,
            },
            { label: 'Ungroup', shortcut: '⌘⇧G', onClick: () => s.ungroupSelection() },
            {
              label: locked ? 'Unlock' : 'Lock',
              onClick: () => s.toggleLockSelection(),
              separatorBefore: true,
            },
            {
              label: 'Delete',
              shortcut: '⌫',
              onClick: () => {
                s.deleteSelection();
                s.runValidation();
              },
            },
          ]
        : [
            {
              label: 'Paste',
              shortcut: '⌘V',
              onClick: () => {
                s.paste();
                s.runValidation();
              },
              disabled: !s.hasClipboard(),
            },
            {
              label: 'Select all',
              shortcut: '⌘A',
              onClick: () => s.selectAll(),
              separatorBefore: true,
            },
          ];
      setMenu({ x: e.clientX, y: e.clientY, items });
    },
    [store, localPoint, toFlat, readOnly],
  );

  void rev;
  // Cull box in FLAT space. In iso the visible flat region is the inverse-
  // projected screen rect, not the axis-aligned visibleBox; a margin keeps
  // edge-straddling tiles drawn.
  const box = (() => {
    const b =
      projection === 'iso' && size.w > 0
        ? flatBoxFromScreenRect({ x: 0, y: 0, w: size.w, h: size.h }, toFlat)
        : visibleBox(viewport, size.w, size.h);
    // Margin keeps just-off-screen content mounted so panning doesn't pop nodes
    // in at the edges. Iso needs more headroom (the projection skews bounds).
    const m = projection === 'iso' ? 200 : 96;
    // Move the box in half-screen steps, not with every pixel: each device entering or
    // leaving repaints the whole scene, so do it rarely and well off-screen. The step is
    // rounded to a power of two so a zoom doesn't shift it every frame either.
    const step = 2 ** Math.ceil(Math.log2(Math.max(64, Math.min(b.width, b.height) / 2)));
    const x0 = Math.floor((b.x - m) / step) * step;
    const y0 = Math.floor((b.y - m) / step) * step;
    const x1 = Math.ceil((b.x + b.width + m) / step) * step;
    const y1 = Math.ceil((b.y + b.height + m) / step) * step;
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  })();
  // Primitive memo keys for the cull box (a fresh object every render).
  const { x: boxX, y: boxY, width: boxW, height: boxH } = box;
  const hasSize = size.w > 0;
  // The culled scene lists (#79). They read model positions, layer visibility and
  // the spatial index, all of which change only with `rev` (every model mutation,
  // drag frames and view/layer changes included, bumps it), plus the cull box. So
  // they rebuild on a drag frame — a moved node can enter or leave the box — but not
  // on the many renders that touch neither: hover, lasso strokes, readouts, menus.
  // Their cost is the visible count (spatial-index query), not the total.
  const { devices, images, shapes, texts } = useMemo(() => {
    const vis = (layerId: string) => store().isLayerVisible(layerId);
    const cullBox = { x: boxX, y: boxY, width: boxW, height: boxH };
    const devices = (hasSize ? store().visibleDevices(cullBox) : []).filter((d) =>
      vis(d.layerId),
    );
    // Stacking order: lower z renders first (underneath).
    devices.sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
    // Cull objects (shapes/zones/text/underlays) to the viewport too — large
    // diagrams with many annotations no longer render the off-screen ones.
    const allObjects = (hasSize ? store().visibleObjects(cullBox) : []).filter((o) =>
      vis(o.layerId),
    );
    const byZ = (a: { z?: number }, b: { z?: number }) => (a.z ?? 0) - (b.z ?? 0);
    const images = allObjects.filter((o) => o.kind === 'image').sort(byZ); // back-most underlays
    const shapes = allObjects.filter((o) => o.kind === 'shape').sort(byZ); // render under links
    // Rack-scoped callouts belong to a rack elevation, not the free diagram canvas.
    const texts = allObjects
      .filter((o): o is TextObject => o.kind === 'text' && !o.rackScope)
      .sort(byZ);
    return { devices, images, shapes, texts };
    // `rev` is the model-change signal getState() hides from eslint (see flowDevices).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, store, hasSize, boxX, boxY, boxW, boxH]);
  // Resolve a callout anchor id → its scene bbox (device or canvas object). Lazy:
  // a dangling id returns null and the leader is simply not drawn.
  const leaderLookup = (id: string): { x: number; y: number; width: number; height: number } | null => {
    const d = store().getDevice(id);
    if (d) return { x: d.x, y: d.y, width: d.width, height: d.height };
    const o = store().getObject(id);
    return o ? { x: o.x, y: o.y, width: o.width, height: o.height } : null;
  };
  // Links cull by their drawn route against the same flat box (straight run,
  // orthogonal elbow or waypoint legs), so a cable crossing the view with both
  // ends off-screen still draws (#34). In iso the box is the flat bounds of the
  // un-projected screen rect; iso is linear, so testing in flat space is safe.
  // Same keys as the scene lists above (#79).
  const links = useMemo(
    () =>
      (hasSize
        ? store().visibleLinks({ x: boxX, y: boxY, width: boxW, height: boxH })
        : []
      ).filter((l) => store().isLayerVisible(l.layerId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rev, store, hasSize, boxX, boxY, boxW, boxH],
  );
  // Group parallel links (same device pair) so they fan out instead of overlapping.
  // Depends only on the visible links' endpoint ids.
  const linkGroups = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const l of links) {
      const k = pairKey(l);
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(l.id);
    }
    return groups;
  }, [links]);
  // Give LinkLayer an identity-stable array across viewport-only frames: reuse
  // the cached array unless the visible id-set OR the model rev changed. (W1c)
  const linksSig = useMemo(() => rev + '|' + links.map((l) => l.id).join(','), [rev, links]);
  if (linksStableRef.current.sig !== linksSig) {
    linksStableRef.current = { sig: linksSig, arr: links };
  }
  const stableLinks = linksStableRef.current.arr;
  // Same for devices: a pan that brings nothing new into view must not walk N nodes.
  const devicesSig = rev + '|' + devices.map((d) => d.id).join(',');
  if (devicesStableRef.current.sig !== devicesSig) {
    devicesStableRef.current = { sig: devicesSig, arr: devices };
  }
  const stableDevices = devicesStableRef.current.arr;
  const lod = nodeLod(viewport.scale);
  // The drag's live snap guides: a stored array, O(1) to read, and it legitimately
  // changes every drag frame — left as is.
  const guides = store().alignGuides();
  // Selection-derived counts (#79), one pass over the selection. They depend on the
  // selection and on which selected ids are devices/objects/links and their types,
  // which can change with any model edit, so `rev` stays a key (a drag frame still
  // recomputes them — O(selection), never the whole scene); hover, lasso and readout
  // renders reuse them.
  const { movableSelCount, deviceSelCount, hubEligible, anyLinkSelected } = useMemo(() => {
    const st = store();
    let movable = 0;
    let linkSelected = false;
    const selDevices: { id: string; type: Device['type'] }[] = [];
    for (const id of selection) {
      const d = st.getDevice(id);
      if (d) selDevices.push({ id: d.id, type: d.type });
      if (d || st.getObject(id)) movable++;
      if (!linkSelected && st.getLink(id)) linkSelected = true;
    }
    return {
      movableSelCount: movable,
      deviceSelCount: selDevices.length,
      // Hub-and-spoke is only offered when the selection has exactly one infrastructure
      // node to be the hub — otherwise the intent is ambiguous (mirrors pickHub).
      hubEligible: selDevices.length >= 2 && pickHub(selDevices) !== null,
      // While a link is selected its relink endpoint handles own the device edges, so
      // the hover connect-ports yield to avoid overlapping click targets.
      anyLinkSelected: linkSelected,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, rev, store]);
  const handleDevice = hoveredId ? store().getDevice(hoveredId) : undefined;
  // Link/relink live on the machine now; every band update sets linkCursor
  // state, so this render always sees the machine's current gesture.
  const linkSource =
    machine.current.gesture === 'link'
      ? store().getDevice((machine.current.data as { sourceId: string }).sourceId)
      : machine.current.gesture === 'relink'
        ? // anchor the rubber at the FIXED endpoint
          store().getDevice((machine.current.data as { otherId: string }).otherId)
        : pendingSource
          ? store().getDevice(pendingSource)
          : undefined;

  // (anyLinkSelected is computed with the selection counts above — eng-review lock.)


  // One-shot tilt flourish when the projection (flat ↔ iso) flips. Blueprint is
  // flat geometry in different ink, so flat ↔ blueprint is a restyle, not a tilt.
  const [flipping, setFlipping] = useState(false);
  const prevProjection = useRef(projection);
  useEffect(() => {
    if (prevProjection.current === projection) return;
    const tilted = prevProjection.current === 'iso' || projection === 'iso';
    prevProjection.current = projection;
    if (!tilted) return;
    setFlipping(true);
    const t = setTimeout(() => setFlipping(false), 300);
    return () => clearTimeout(t);
  }, [projection]);

  const gridStyle = useSetting('grid');
  const showMiniMap = useSetting('minimap');
  const svgClass = `${styles.svg} ${
    // 'active', not merely armed: a Flow press on a device arms a pan that is
    // usually just a click, and must not flash the grabbing cursor.
    machine.current.gesture === 'pan' && machine.current.phase === 'active'
      ? styles.panning
      : spaceHeld || mode === 'pan'
        ? styles.panMode
        : mode === 'connect' || mode === 'lasso' || pickingPath
          ? styles.connectMode
          : ''
  }${flipping ? ' ' + styles.flip : ''}${flowActive ? ' ' + styles.flowDimmed : ''}${stableDevices.length > 120 ? ' ' + styles.crowded : ''}`;
  const gridStep = 16 * viewport.scale;
  // Zoomed out, a line per cell would merge into a grey wash: rule every fifth instead.
  const gridCell = gridStyle === 'lines' && gridStep < 8 ? gridStep * 5 : gridStep;
  const blueprint = projection === 'blueprint';

  return (
    <div
      ref={rootRef}
      className={`${styles.root}${blueprint ? ' ' + styles.blueprint : ''}`}
      data-skin={blueprint ? 'blueprint' : undefined}
      data-canvas-surface
      tabIndex={-1} /* programmatic focus target: Escape/menu-close land here */
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        className={svgClass}
        onPointerDown={onRootPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancelActiveGesture}
        onClickCapture={(e) => {
          // Make the machine's trailing-click swallow REAL (it was designed and
          // tested but never wired): after a commit that requested it, the next
          // native click is consumed here. Capture retargeting usually eats the
          // click first — this covers gestures that start AND end on the same
          // element with its own onClick.
          if (machine.current.swallowNextClick) {
            e.preventDefault();
            e.stopPropagation();
          }
          dispatchRef.current({ type: 'nativeclick' });
        }}
        onLostPointerCapture={(e) => {
          // A capture we lose without a pointerup is a cancelled gesture
          // (OS interrupt, element churn). On the normal path the up dispatch
          // already reduced the machine to idle, so this is a no-op. Filter
          // by ownership: the browser fires this for fingers the machine
          // itself released (pinch → survivor pan must keep panning).
          if (machine.current.phase !== 'idle' && ownsPointer(machine.current, e.pointerId)) {
            cancelActiveGesture();
          }
        }}
        onPointerLeave={() => setHoveredId(null)}
        onDoubleClick={onCanvasDoubleClick}
        onContextMenu={onContextMenu}
      >
        <defs>
          <pattern
            id="nexmap-grid"
            width={gridCell}
            height={gridCell}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.tx} ${viewport.ty})`}
          >
            {gridStyle === 'lines' ? (
              <path
                d={`M${gridCell} 0H0V${gridCell}`}
                fill="none"
                stroke="var(--grid-ink)"
                strokeWidth={1}
              />
            ) : (
              <circle cx={0} cy={0} r={Math.max(0.5, viewport.scale)} fill="var(--grid-ink)" />
            )}
          </pattern>
          <marker
            id="nexmap-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 z" fill={blueprint ? BLUEPRINT.ink : 'var(--chrome-fg-muted)'} />
          </marker>
          {/* Blueprint sheet: a fine drafting grid (one line per cell) under a
              heavier rule every five cells, both panning with the scene. */}
          {blueprint && (
            <>
              <pattern
                id="nexmap-bp-minor"
                width={gridStep}
                height={gridStep}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${viewport.tx} ${viewport.ty})`}
              >
                <path
                  d={`M${gridStep} 0H0V${gridStep}`}
                  fill="none"
                  stroke={BLUEPRINT.gridMinor}
                  strokeWidth={1}
                />
              </pattern>
              <pattern
                id="nexmap-bp-major"
                width={gridStep * 5}
                height={gridStep * 5}
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${viewport.tx} ${viewport.ty})`}
              >
                <path
                  d={`M${gridStep * 5} 0H0V${gridStep * 5}`}
                  fill="none"
                  stroke={BLUEPRINT.gridMajor}
                  strokeWidth={1}
                />
              </pattern>
            </>
          )}
          {/* ISO stage: a soft floor vignette so the iso view reads as a lit scene. */}
          <radialGradient id="nexmap-iso-stage" cx="50%" cy="40%" r="80%">
            <stop offset="0%" stopColor="#8aa0c8" stopOpacity={0} />
            <stop offset="100%" stopColor="#1e293b" stopOpacity={0.17} />
          </radialGradient>
        </defs>
        {blueprint ? (
          gridStyle !== 'none' && <>
            <rect x={0} y={0} width="100%" height="100%" fill="url(#nexmap-bp-minor)" />
            <rect x={0} y={0} width="100%" height="100%" fill="url(#nexmap-bp-major)" />
          </>
        ) : projection !== 'iso' ? (
          gridStyle !== 'none' && <rect x={0} y={0} width="100%" height="100%" fill="url(#nexmap-grid)" />
        ) : (
          <rect x={0} y={0} width="100%" height="100%" fill="url(#nexmap-iso-stage)" />
        )}

        <g
          ref={sceneRef}
          transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})${
            projection === 'iso' ? ' ' + ISO_MATRIX : ''
          }`}
        >
          {projection === 'iso' && size.w > 0 && (
            <IsoGrid
              {...isoGridBounds(
                flatBoxFromScreenRect({ x: 0, y: 0, w: size.w, h: size.h }, toFlat),
              )}
            />
          )}
          {showPages && <PageBoundaries content={store().contentBounds()} />}
          {images.map((o) => (
            <ObjectNode
              key={o.id}
              object={o}
              selected={selection.has(o.id)}
              dimmed={selection.size > 0 && !selection.has(o.id)}
              onPointerDown={onDevicePointerDown}
            />
          ))}
          {shapes.map((o) => (
            <ObjectNode
              key={o.id}
              object={o}
              selected={selection.has(o.id)}
              dimmed={selection.size > 0 && !selection.has(o.id)}
              onPointerDown={onDevicePointerDown}
              labelUpright={projection === 'iso' ? isoUprightTransform : undefined}
            />
          ))}
          <LinkLayer
            links={stableLinks}
            getDevice={getDeviceStable}
            selection={selection}
            health={health}
            projection={projection}
            tags={colour?.view.links}
            lit={colour?.lit?.links}
            totalLinks={store().linkCount()}
            onLinkDown={onLinkDown}
          />
          <PathLine />

          {/* Relink handles for the selected connector(s) — scale-dependent, so
              they live here (a live overlay) rather than inside the memoized
              LinkLayer, which must stay viewport-invariant. */}
          {!editLocked &&
            links
              .filter((l) => selection.has(l.id))
              .map((l) => {
                const a = store().getDevice(l.sourceId);
                const b = store().getDevice(l.targetId);
                if (!a || !b) return null;
                const group = linkGroups.get(pairKey(l)) ?? [l.id];
                const pts =
                  l.routing === 'orthogonal' && (l.waypoints?.length ?? 0) === 0
                    ? orthogonalIconPoints(a, b)
                    : parallelIconPoints(l, a, b, group.indexOf(l.id), group.length);
                const first = pts[0]!;
                const last = pts[pts.length - 1]!;
                return (
                  <g key={`relink-${l.id}`}>
                    {(
                      [
                        ['source', first, pts[1] ?? last] as const,
                        ['target', last, pts[pts.length - 2] ?? first] as const,
                      ]
                    ).map(([end, anchor, toward]) => {
                      const pp = alongFrom(anchor, toward, 14 / viewport.scale);
                      const s = 5 / viewport.scale;
                      return (
                        <rect
                          key={end}
                          className={styles.relinkHandle}
                          x={pp.x - s}
                          y={pp.y - s}
                          width={s * 2}
                          height={s * 2}
                          transform={`rotate(45 ${pp.x} ${pp.y})`}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            startRelink(e, l.id, end);
                          }}
                        />
                      );
                    })}
                  </g>
                );
              })}

          {/* Reroute handles for the single selected connector. */}
          {(() => {
            if (editLocked || selection.size !== 1) return null;
            const id = [...selection][0]!;
            const link = store().getLink(id);
            if (!link) return null;
            const a = store().getDevice(link.sourceId);
            const b = store().getDevice(link.targetId);
            if (!a || !b) return null;
            const pts = connectorIconPoints(link, a, b);
            const wps = link.waypoints ?? [];
            const r = 5 / viewport.scale;
            return (
              <g>
                {segmentMidpoints(pts).map((m, i) => (
                  <circle
                    key={`add-${i}`}
                    className={styles.addWaypoint}
                    cx={m.x}
                    cy={m.y}
                    r={r}
                    onPointerDown={(e) => onAddWaypoint(e, id, i, m)}
                  />
                ))}
                {wps.map((w, i) => (
                  <circle
                    key={`wp-${i}`}
                    className={styles.waypoint}
                    cx={w.x}
                    cy={w.y}
                    r={r * 1.3}
                    onPointerDown={(e) => onWaypointDown(e, id, i)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onRemoveWaypoint(id, i);
                    }}
                  />
                ))}
              </g>
            );
          })()}

          {/* Resize handles for the single selected canvas object. */}
          {(() => {
            if (editLocked || selection.size !== 1) return null;
            const id = [...selection][0]!;
            const o = store().getObject(id);
            if (!o || o.locked) return null;
            // Text renders upright in iso; its sheared handles would mismatch.
            if (projection === 'iso' && o.kind === 'text') return null;
            const hs = 4 / viewport.scale;
            return (
              <g>
                {HANDLES.map((h) => {
                  const p = handlePoint(o, h);
                  return (
                    <rect
                      key={h}
                      className={styles.resizeHandle}
                      x={p.x - hs}
                      y={p.y - hs}
                      width={hs * 2}
                      height={hs * 2}
                      style={{ cursor: HANDLE_CURSOR[h] }}
                      onPointerDown={(e) => onResizeHandleDown(e, id, h)}
                    />
                  );
                })}
              </g>
            );
          })()}

          {/* Leader anchor handle for a single selected callout (flat only): drag
              onto a device to attach a leader. The toolbar Attach/Detach buttons
              are the discoverable equivalent. */}
          {!editLocked &&
            projection !== 'iso' &&
            (() => {
              if (selection.size !== 1) return null;
              const id = [...selection][0]!;
              const o = store().getObject(id);
              if (!o || o.kind !== 'text' || o.locked) return null;
              const hx = o.x + o.width + 10 / viewport.scale;
              const hy = o.y + o.height / 2;
              const r = 5 / viewport.scale;
              const dragging = anchorDrag?.id === id;
              return (
                <g>
                  {dragging && (
                    <line
                      className={styles.calloutLeader}
                      x1={o.x + o.width}
                      y1={hy}
                      x2={anchorDrag!.x}
                      y2={anchorDrag!.y}
                      stroke="var(--accent)"
                      strokeWidth={1.5 / viewport.scale}
                      strokeDasharray={`${3 / viewport.scale} ${3 / viewport.scale}`}
                    />
                  )}
                  <circle
                    className={styles.anchorHandle}
                    cx={hx}
                    cy={hy}
                    r={r}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      capturePointer(e.currentTarget, e.pointerId);
                      anchorDragRef.current = id;
                      setAnchorDrag({ id, x: hx, y: hy });
                    }}
                    onPointerMove={(e) => {
                      if (anchorDragRef.current !== id) return;
                      const { sx, sy } = localPoint(e);
                      const f = toFlat(sx, sy);
                      setAnchorDrag({ id, x: f.x, y: f.y });
                    }}
                    onPointerUp={(e) => {
                      if (anchorDragRef.current !== id) return;
                      // End the drag FIRST: releasing fires lostpointercapture,
                      // which must find nothing left to cancel.
                      endAnchorDrag();
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        /* not captured here — fine */
                      }
                      const { sx, sy } = localPoint(e);
                      const f = toFlat(sx, sy);
                      const hit = store()
                        .hitTest(f.x, f.y)
                        .find((h) => h !== id && (store().getDevice(h) || store().getObject(h)));
                      if (hit) attachCalloutTo(id, hit);
                    }}
                    // Interrupted (OS gesture, Cmd+Tab, element churn): drop the
                    // leader without attaching. After a normal up these are no-ops.
                    onPointerCancel={endAnchorDrag}
                    onLostPointerCapture={endAnchorDrag}
                  />
                </g>
              );
            })()}

          {/* Rubber-band while connecting: a glowing, gently-bowed cable with
              marching packets and a pulsing reticle at the cursor. Snaps onto a
              valid target (linkTarget) so release feels magnetic. */}
          {linkSource &&
            linkCursor &&
            (() => {
              const target = linkTarget ? store().getDevice(linkTarget) : undefined;
              const head = target ? iconEdgePoint(target, center(linkSource)) : linkCursor;
              const d = machine.current.data as { startX?: number } | null;
              const canCreate = machine.current.gesture === 'link' && d?.startX != null;
              const away = distanceToDevice(linkSource, linkCursor) * viewport.scale > 30;
              return (
                <LiveCable
                  testId="link-drag"
                  from={iconEdgePoint(linkSource, head)}
                  to={head}
                  state={target ? 'ready' : 'loose'}
                  color="#2563eb"
                  unit={1 / viewport.scale}
                  label={
                    projection === 'iso'
                      ? null // the floor plane would shear the text
                      : target
                        ? target.name
                        : canCreate && away
                          ? 'Release to add a device'
                          : null
                  }
                />
              );
            })()}

          {projection !== 'iso' && (
            <DeviceLayer
              devices={stableDevices}
              iso={false}
              lod={lod}
              selection={selection}
              targetId={linkTarget}
              sourceId={pendingSource}
              errorIds={errorIds}
              ruleIds={ruleIds}
              holdCounts={holdCounts}
              holdsEnforced={holdsEnforced}
              flowFailed={flowFailedSet ?? undefined}
              tags={colour?.view.devices}
              lit={colour?.lit?.devices}
              blueprint={blueprint}
              onPointerDown={onDevicePointerDown}
              onActivate={onActivateNode}
              onLabelDoubleClick={onLabelDoubleClick}
            />
          )}

          {linkFlash &&
            (() => {
              const l = store().getLink(linkFlash.id);
              const a = l && store().getDevice(l.sourceId);
              const b = l && store().getDevice(l.targetId);
              if (!l || !a || !b) return null;
              const noWp = (l.waypoints?.length ?? 0) === 0;
              const pts =
                l.routing === 'orthogonal' && noWp
                  ? orthogonalIconPoints(a, b)
                  : connectorIconPoints(l, a, b);
              return (
                <PlugFlash
                  key={linkFlash.tick}
                  d={pathD(pts)}
                  a={pts[0]!}
                  b={pts[pts.length - 1]!}
                  color="#22c55e"
                  unit={1 / viewport.scale}
                />
              );
            })()}

          {/* Flow lens: click-to-fail blast radius. Reads the full graph, renders on
              top of the (dimmed) scene, and projects for free inside this group. */}
          {flowActive && (
            <FlowSceneOverlay
              devices={flowDevices}
              links={flowLinks}
              failed={flowFailed}
              scale={viewport.scale}
              onDevicePointerDown={onDevicePointerDown}
            />
          )}

          {projection !== 'iso' && <PathStops iso={null} />}

          {/* Callout leaders render in BOTH projections: they're scene-space lines,
              so the enclosing ISO_MATRIX group projects them for free in iso (W5). */}
          <CalloutLeaderLayer texts={texts} lookup={leaderLookup} scale={viewport.scale} />
          {projection !== 'iso' &&
            texts.map((o) => (
              <ObjectNode
                key={o.id}
                object={o}
                selected={selection.has(o.id)}
                dimmed={selection.size > 0 && !selection.has(o.id)}
                onPointerDown={onDevicePointerDown}
              />
            ))}

          {/* Smart alignment guides during a drag. */}
          {guides.map((gd, i) =>
            gd.axis === 'x' ? (
              <line
                key={`guide-${i}`}
                className={styles.alignGuide}
                x1={gd.pos}
                y1={gd.start}
                x2={gd.pos}
                y2={gd.end}
                strokeWidth={1 / viewport.scale}
              />
            ) : (
              <line
                key={`guide-${i}`}
                className={styles.alignGuide}
                x1={gd.start}
                y1={gd.pos}
                x2={gd.end}
                y2={gd.pos}
                strokeWidth={1 / viewport.scale}
              />
            ),
          )}

          {/* Directional connect ports on the hovered device (flat mode; iso has its own). */}
          {!editLocked &&
            projection !== 'iso' &&
            mode === 'select' &&
            handleDevice &&
            !anyLinkSelected &&
            !pendingSource &&
            !pickingPath &&
            machine.current.phase === 'idle' &&
            connectHandles(handleDevice).map((h, i) => (
              <ConnectHandle
                key={i}
                at={h}
                unit={1 / viewport.scale}
                onPointerDown={(e) => startLinkFrom(e, handleDevice.id)}
              />
            ))}
        </g>

        {/* Upright iso layer (Phase 9.3): device tiles + connect handle, NOT
            sheared by the iso matrix so glyphs/labels stay crisp. */}
        {projection === 'iso' && (
          <g
            ref={isoSceneRef}
            transform={`translate(${viewport.tx} ${viewport.ty}) scale(${viewport.scale})`}
          >
            <DeviceLayer
              devices={stableDevices}
              iso
              lod={lod}
              selection={selection}
              targetId={linkTarget}
              sourceId={pendingSource}
              errorIds={errorIds}
              ruleIds={ruleIds}
              holdCounts={holdCounts}
              holdsEnforced={holdsEnforced}
              flowFailed={flowFailedSet ?? undefined}
              tags={colour?.view.devices}
              lit={colour?.lit?.devices}
              onPointerDown={onDevicePointerDown}
              onActivate={onActivateNode}
              onLabelDoubleClick={onLabelDoubleClick}
            />
            <PathStops iso={ISO_TILE} />
            {texts.map((o) =>
              o.kind === 'text' ? (
                <IsoTextNode
                  key={o.id}
                  object={o}
                  selected={selection.has(o.id)}
                  dimmed={selection.size > 0 && !selection.has(o.id)}
                  gridSize={GRID_SIZE}
                  tile={ISO_TILE}
                  onPointerDown={onDevicePointerDown}
                />
              ) : null,
            )}
            {!editLocked &&
              mode === 'select' &&
              handleDevice &&
              !anyLinkSelected &&
              !pendingSource &&
              !pickingPath &&
              machine.current.phase === 'idle' &&
              connectHandles(handleDevice).map((h, i) => (
                <ConnectHandle
                  key={i}
                  at={isoProjectPx(h.x, h.y, GRID_SIZE, ISO_TILE)}
                  unit={1 / viewport.scale}
                  onPointerDown={(e) => startLinkFrom(e, handleDevice.id)}
                />
              ))}
          </g>
        )}

        {marquee && (
          <rect
            className={styles.marquee}
            x={marquee.x}
            y={marquee.y}
            width={marquee.w}
            height={marquee.h}
          />
        )}
        {lassoLen > 1 && lassoRef.current && (
          <polygon className={styles.marquee} points={lassoRef.current.str} />
        )}
      </svg>

      {/* Floating selection toolbar (M3): the PRIMARY quick-action path.
          Hidden while a gesture is active — contextual chrome that follows a
          drag is noise at the exact moment the user needs the canvas. */}
      {!editLocked &&
        selection.size > 0 &&
        machine.current.phase !== 'active' &&
        machine.current.phase !== 'pinch' &&
        (() => {
          const b = selectionBounds(store());
          if (!b) return null;
          const fb = projection === 'iso' ? projectFlatBox(b) : b;
          const tl = canvasToScreen(viewport, fb.x, fb.y);
          const br = canvasToScreen(viewport, fb.x + fb.width, fb.y + fb.height);
          const first = [...selection][0]!;
          const onlyObj = selection.size === 1 ? store().getObject(first) : undefined;
          const calloutId = onlyObj && onlyObj.kind === 'text' ? first : null;
          return (
            <FlatSelectionToolbar
              bbox={{ x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y }}
              vw={size.w}
              vh={size.h}
              hubEligible={hubEligible}
              cardAbove={selection.size === 1 && !!store().getDevice(first)}
              selCount={selection.size}
              movableCount={movableSelCount}
              deviceCount={deviceSelCount}
              canUngroup={[...selection].some((id) => store().groupMembers(id).length > 1)}
              calloutId={calloutId}
              anchoring={!!calloutId && anchorPickId === calloutId}
              onBeginAttach={() => calloutId && setAnchorPick(calloutId)}
              onDetach={() => calloutId && attachCalloutTo(calloutId, null)}
            />
          );
        })()}

      {!readOnly && searchOpen && <CanvasSearch onClose={() => setSearchOpen(false)} />}

      {!readOnly && (
        <CanvasToolbar
          mode={mode}
          onMode={(m) => {
            // Picking a tool is asking to edit: that leaves the stress-test first.
            if (store().flowMode) store().setFlowMode(false);
            store().setMode(m);
          }}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={() => {
            store().undo();
            store().runValidation();
          }}
          onRedo={() => {
            store().redo();
            store().runValidation();
          }}
          onHelp={() => window.dispatchEvent(new CustomEvent('nexmap:help'))}
          projection={projection}
          onToggleProjection={() =>
            store().setProjection(projection === 'iso' ? 'flat' : 'iso')
          }
          onToggleBlueprint={() =>
            store().setProjection(projection === 'blueprint' ? 'flat' : 'blueprint')
          }
          onAutoLayout={() => {
            if (!store().flowMode) store().autoLayout(); // Flow never rearranges the diagram
          }}
          flowMode={flowMode}
          onToggleFlow={() => store().setFlowMode(!flowMode)}
        />
      )}

      {colour && <ColourLegend view={colour.view} />}
      <ColourMenu />
      <PathPickHint />

      {flowActive && (
        <FlowHud
          devices={flowDevices}
          links={flowLinks}
          failed={flowFailed}
          onExit={() => store().setFlowMode(false)}
          onReset={() => store().clearFlowFailed()}
        />
      )}

      <div className={styles.zoomBar} data-canvas-chrome data-demote="chrome">
        <button
          onClick={() => setViewport((v) => zoomAt(v, 1 / 1.2, size.w / 2, size.h / 2))}
          aria-label="Zoom out"
        >
          <NexIcon name="zoom-out" />
        </button>
        <span className={styles.zoomPct}>{Math.round(viewport.scale * 100)}%</span>
        <button
          onClick={() => setViewport((v) => zoomAt(v, 1.2, size.w / 2, size.h / 2))}
          aria-label="Zoom in"
        >
          <NexIcon name="zoom-in" />
        </button>
        <button
          onClick={frameContent}
          aria-label="Fit to screen"
          title="Fit to screen"
        >
          <NexIcon name="fit-screen" />
        </button>
        <button
          onClick={zoomToSelection}
          disabled={selection.size === 0}
          aria-label="Zoom to selection"
          title="Zoom to selection (2)"
        >
          <NexIcon name="zoom-selection" />
        </button>
      </div>

      {/* Quick-create picker (M4b/M4c): create — and connect, when opened by
          a link drop — in one motion. */}
      {!editLocked && quickCreate && (
        <QuickCreateMenu
          left={quickCreate.sx}
          top={quickCreate.sy}
          vw={size.w}
          vh={size.h}
          title={quickCreate.sourceId ? 'Connect to new…' : 'Add device'}
          onClose={() => setQuickCreate(null)}
          onPick={(type) => {
            const s = store();
            const x = snap(quickCreate.fx - 28, false);
            const y = snap(quickCreate.fy - 20, false);
            // One gesture = ONE undo entry: device + link land as a single
            // transaction (a lone Cmd+Z must not strand an orphan device).
            const id = quickCreate.sourceId
              ? s.addDeviceAndConnect(type, x, y, quickCreate.sourceId)
              : s.addDeviceAt(type, x, y);
            s.select([id]);
            s.runValidation();
            playFx(quickCreate.sourceId ? 'plug' : 'place');
            setQuickCreate(null);
          }}
        />
      )}

      {showMiniMap && (
        <MiniMap
          viewRect={
            projection !== 'iso' && size.w > 0
              ? {
                  x: -viewport.tx / viewport.scale,
                  y: -viewport.ty / viewport.scale,
                  width: size.w / viewport.scale,
                  height: size.h / viewport.scale,
                }
              : null
          }
          onJump={(fx, fy) => {
            const p =
              projection === 'iso'
                ? isoProjectPx(fx, fy, GRID_SIZE, ISO_TILE)
                : { x: fx, y: fy };
            setViewport((v) => ({
              ...v,
              tx: size.w / 2 - p.x * v.scale,
              ty: size.h / 2 - p.y * v.scale,
            }));
          }}
        />
      )}

      {readout && (
        <div className={styles.dragReadout} style={{ left: readout.sx, top: readout.sy }}>
          {readout.text}
        </div>
      )}

      {!editLocked &&
        editingTextId &&
        (() => {
          const o = store().getObject(editingTextId);
          if (!o || o.kind !== 'text') return null;
          const fp =
            projection === 'iso'
              ? isoProjectPx(o.x, o.y, GRID_SIZE, ISO_TILE)
              : { x: o.x, y: o.y };
          const p = canvasToScreen(viewport, fp.x, fp.y);
          const fs = (o.fontSize ?? 14) * viewport.scale;
          return (
            <textarea
              autoFocus
              className={styles.textEditor}
              defaultValue={bodyText(o.blocks)}
              style={{
                left: p.x,
                top: p.y,
                width: o.width * viewport.scale,
                height: o.height * viewport.scale,
                fontSize: fs,
                color: o.color ?? 'var(--chrome-fg)',
              }}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => commitText(editingTextId, e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setEditingTextId(null);
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitText(editingTextId, e.currentTarget.value);
                }
              }}
            />
          );
        })()}

      {!editLocked &&
        editingDeviceId &&
        (() => {
          const d = store().getDevice(editingDeviceId);
          if (!d) return null;
          const fp =
            projection === 'iso'
              ? isoProjectPx(d.x + d.width / 2, d.y, GRID_SIZE, ISO_TILE)
              : { x: d.x + d.width / 2, y: d.y };
          const p = canvasToScreen(viewport, fp.x, fp.y);
          // Lift the inline rename box up to where the floating info card sits, so
          // double-clicking the card name pops the editor right at the card.
          const lh = d.labelHeight ?? DEFAULT_LABEL_HEIGHT;
          const top = p.y - lh * viewport.scale - 24;
          return (
            <input
              autoFocus
              className={styles.textEditor}
              defaultValue={d.name}
              style={{ left: p.x - 70, top, width: 140, textAlign: 'center' }}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => commitDeviceName(editingDeviceId, e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setEditingDeviceId(null);
                else if (e.key === 'Enter') {
                  e.preventDefault();
                  commitDeviceName(editingDeviceId, e.currentTarget.value);
                }
              }}
            />
          );
        })()}

      {!editLocked && menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** Printable A4-landscape page grid overlay covering the content (Phase 5). */
function PageBoundaries({
  content,
}: {
  content: { x: number; y: number; width: number; height: number };
}) {
  const ox = content.width > 0 ? content.x - 40 : 0;
  const oy = content.height > 0 ? content.y - 40 : 0;
  const cols = Math.max(1, Math.ceil((content.width + 80) / PAGE.w));
  const rows = Math.max(1, Math.ceil((content.height + 80) / PAGE.h));
  const cells: React.ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ox + c * PAGE.w;
      const y = oy + r * PAGE.h;
      cells.push(
        <g key={`${r}-${c}`}>
          <rect x={x} y={y} width={PAGE.w} height={PAGE.h} className={styles.pageRect} />
          <text x={x + 8} y={y + 20} className={styles.pageLabel}>
            Page {r * cols + c + 1}
          </text>
        </g>,
      );
    }
  }
  return <g pointerEvents="none">{cells}</g>;
}

/**
 * Flat-canvas selection toolbar content (M3). Button-matrix rule: buttons
 * never appear/disappear per selection — inapplicable actions DISABLE, so
 * the toolbar width is stable for the flat selection type.
 * (AlignBar is absorbed here; its fixed top-center slot is deleted.)
 */
function FlatSelectionToolbar({
  bbox,
  vw,
  vh,
  cardAbove,
  selCount,
  movableCount,
  deviceCount,
  hubEligible,
  canUngroup,
  calloutId,
  anchoring,
  onBeginAttach,
  onDetach,
}: {
  bbox: { x: number; y: number; width: number; height: number };
  vw: number;
  vh: number;
  cardAbove: boolean;
  selCount: number;
  movableCount: number;
  deviceCount: number;
  hubEligible: boolean;
  canUngroup: boolean;
  calloutId: string | null;
  anchoring: boolean;
  onBeginAttach: () => void;
  onDetach: () => void;
}) {
  const store = useProjectStore.getState;
  const [size, setSize] = useState({ width: 340, height: 36 });
  const pos = placeToolbar(bbox, size, { width: vw, height: vh }, cardAbove);
  const align = (edge: AlignEdge) => store().alignSelection(edge);
  const dist = (axis: 'h' | 'v') => store().distributeSelection(axis);
  const canAlign = movableCount >= 2;
  const canDist = movableCount >= 3;
  const icon = (
    title: string,
    name: Parameters<typeof NexIcon>[0]['name'],
    onClick: () => void,
    disabled = false,
  ) => (
    <button title={title} aria-label={title} disabled={disabled} onClick={onClick}>
      <NexIcon name={name} />
    </button>
  );
  return (
    <SelectionToolbar
      left={pos.left}
      top={pos.top}
      label="Selection actions"
      barRef={(el) => {
        if (
          el &&
          (Math.abs(el.offsetWidth - size.width) > 1 ||
            Math.abs(el.offsetHeight - size.height) > 1)
        ) {
          setSize({ width: el.offsetWidth, height: el.offsetHeight });
        }
      }}
    >
      {calloutId ? (
        <CalloutFormatControls
          id={calloutId}
          anchoring={anchoring}
          onBeginAttach={onBeginAttach}
          onDetach={onDetach}
        />
      ) : (
        <>
          {icon('Align left', 'align-left', () => align('left'), !canAlign)}
          {icon('Align horizontal centers', 'align-hcenter', () => align('hcenter'), !canAlign)}
          {icon('Align right', 'align-right', () => align('right'), !canAlign)}
          {icon('Align top', 'align-top', () => align('top'), !canAlign)}
          {icon('Align vertical centers', 'align-vcenter', () => align('vcenter'), !canAlign)}
          {icon('Align bottom', 'align-bottom', () => align('bottom'), !canAlign)}
          {icon('Distribute horizontally', 'distribute-h', () => dist('h'), !canDist)}
          {icon('Distribute vertically', 'distribute-v', () => dist('v'), !canDist)}
          <ToolbarSep />
          {icon('Group', 'group', () => store().groupSelection(), selCount < 2)}
          {icon('Ungroup', 'ungroup', () => store().ungroupSelection(), !canUngroup)}
          {icon(
            'Weave into a fabric (auto-connect)',
            'fabric',
            () => store().weaveFabric(),
            deviceCount < 2,
          )}
          {icon(
            'Wire to hub (star) — select spokes + one switch/router',
            'hub',
            () => store().wireToHub(),
            !hubEligible,
          )}
        </>
      )}
      <ToolbarSep />
      {icon('Bring forward', 'bring-forward', () => store().bringForward())}
      {icon('Send backward', 'send-backward', () => store().sendBackward())}
      <ToolbarSep />
      {icon('Delete selection', 'trash', () => {
        store().deleteSelection();
        store().runValidation();
      })}
    </SelectionToolbar>
  );
}

/** Deterministic per-link phase offset (ms) for the signal-flow animation, so a
 *  field of links shimmers out of lockstep instead of pulsing as one block. */
function flowPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0x3ff;
  return -(h % 1150); // negative delay → already mid-cycle on first paint
}

/**
 * Every visible device. Memoized as a whole on top of the per-node memo: with hundreds of
 * devices, merely creating and comparing N elements per frame is what made panning heavy.
 */
const DeviceLayer = memo(function DeviceLayer({
  devices,
  iso,
  lod,
  selection,
  targetId,
  sourceId,
  errorIds,
  ruleIds,
  holdCounts,
  holdsEnforced,
  flowFailed,
  tags,
  lit,
  blueprint = false,
  ...handlers
}: {
  devices: Device[];
  iso: boolean;
  lod: NodeLod;
  selection: ReadonlySet<string>;
  targetId: string | null;
  sourceId: string | null;
  errorIds: ReadonlySet<string>;
  ruleIds: ReadonlySet<string>;
  holdCounts: ReadonlyMap<string, number>;
  holdsEnforced: ReadonlySet<string>;
  /** Set only in Flow: the pulled devices. */
  flowFailed?: ReadonlySet<string>;
  /** "Color by" only: each device's groups, and which devices are picked out. */
  tags?: ReadonlyMap<string, GroupTag>;
  lit?: ReadonlySet<string>;
  blueprint?: boolean;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onActivate: (id: string) => void;
  onLabelDoubleClick: (e: React.MouseEvent, id: string) => void;
}) {
  // Painter's order in iso: far tiles first.
  const ordered = iso ? [...devices].sort((a, b) => a.x + a.y - (b.x + b.y)) : devices;
  return (
    <>
      {ordered.map((dev) => {
        const node = {
          device: dev,
          lod,
          selected: selection.has(dev.id),
          dimmed: !selection.has(dev.id) && (selection.size > 0 || (!!lit && !lit.has(dev.id))),
          tag: tags && (tags.get(dev.id) ?? NO_TAG),
          validTarget: targetId === dev.id || sourceId === dev.id,
          hasIssue: errorIds.has(dev.id),
          breaksRule: ruleIds.has(dev.id),
          holdsUp: holdCounts.get(dev.id),
          holdsEnforced: holdsEnforced.has(dev.id),
          flowFailed: flowFailed?.has(dev.id),
          ...handlers,
        };
        return iso ? (
          <IsoDeviceNode key={dev.id} {...node} gridSize={GRID_SIZE} tile={ISO_TILE} />
        ) : (
          <DeviceNode key={dev.id} {...node} blueprint={blueprint} />
        );
      })}
    </>
  );
});

/** Where a device offers its connect handles: the middle of each side. */
function connectHandles(d: Device): { x: number; y: number }[] {
  const c = center(d);
  const { box } = placeDevice(d, 'hero', c.x, c.y);
  return [
    { x: box.x + box.w + 7, y: c.y },
    { x: box.x - 7, y: c.y },
    { x: c.x, y: box.y - 7 },
    { x: c.x, y: box.y + box.h + 7 },
  ];
}

/** A handle you can actually hit: a modest dot inside a generous invisible target. */
function ConnectHandle({
  at,
  unit,
  onPointerDown,
}: {
  at: { x: number; y: number };
  unit: number;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  return (
    <g
      className={styles.handleHit}
      transform={`translate(${at.x} ${at.y}) scale(${unit})`}
      onPointerDown={onPointerDown}
    >
      <circle r={12} fill="transparent" />
      <circle className={styles.connectHandle} r={6} />
      <path d="M-2.6 0h5.2M0 -2.6v5.2" stroke="#fff" strokeWidth={1.5} strokeLinecap="round" pointerEvents="none" />
    </g>
  );
}

/**
 * The connector layer: shadow (iso), hit path, styled link path, and the three
 * label kinds, for every visible link. Memoized (W1c) — all props hold identity
 * across viewport frames (links via linksStableRef, getDevice/onLinkDown are
 * stable callbacks, selection/health are store selector refs), so pan/zoom no
 * longer re-reconciles N link subtrees. It renders ONLY the viewport-invariant
 * geometry; the SELECTED links' relink handles are scale-dependent
 * (14/scale, 5/scale) and render in a live overlay in Canvas, not here.
 * flatScene.perf.test.tsx pins the skip.
 */
const MAX_FLOWING_LINKS = 40;

/** One link. Memoized on its own ends, so dragging a device redraws only the links it holds. */
const LinkView = memo(function LinkView({
  link: l,
  a,
  b,
  index,
  count,
  sel,
  dimmed,
  flows,
  health,
  projection,
  tag,
  onLinkDown,
}: {
  link: Link;
  a: Device;
  b: Device;
  /** Position among the parallel links between the same two devices. */
  index: number;
  count: number;
  sel: boolean;
  dimmed: boolean;
  flows: boolean;
  health: StrokeHealth | null;
  projection: Projection;
  /** "Color by" only: the groups it is in. It replaces the link's own colour, not a health one. */
  tag?: GroupTag;
  onLinkDown: (e: React.PointerEvent, id: string) => void;
}) {
  const pts = linkRenderPoints(l, a, b, index, count);
  const d = pathD(pts);
  const stroke = deriveLinkStroke(tag ? { ...l, color: undefined } : l, health, count === 1);
  if (tag?.marks.length === 1) stroke.color ??= `var(--cb-${tag.marks[0]!.hue})`;
  const labelLines = connectorLabelLines(l);
  const lblAt = labelLines.length ? labelAnchor(pts) : null;
  const arrow = l.arrow ?? 'end';
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const srcLbl = l.sourceInterface ? alongFrom(first, pts[1]!, 24) : null;
  const tgtLbl = l.targetInterface ? alongFrom(last, pts[pts.length - 2]!, 24) : null;
  return (
    <g className={dimmed ? styles.dimmed : undefined}>
      {projection === 'iso' && (
        <path className={styles.linkShadow} d={d} style={{ strokeWidth: stroke.width + 3 }} />
      )}
      {tag &&
        stripes(tag.marks).map((s, i) => (
          <path
            key={i}
            className={colourStyles.band}
            d={d}
            style={{ stroke: `var(--cb-${s.hue})` }}
            strokeDasharray={s.dash}
            strokeDashoffset={s.offset}
          />
        ))}
      <path className={styles.linkHit} d={d} onPointerDown={(e) => onLinkDown(e, l.id)} />
      <path
        className={`${styles.link} ${sel ? styles.selected : ''}`}
        d={d}
        style={{
          stroke: sel ? 'var(--accent)' : (stroke.color ?? undefined),
          strokeWidth: sel ? Math.max(stroke.width, 2.5) : stroke.width,
        }}
        strokeDasharray={stroke.dashed ? '6 4' : undefined}
        markerEnd={arrow === 'end' || arrow === 'both' ? 'url(#nexmap-arrow)' : undefined}
        markerStart={arrow === 'both' ? 'url(#nexmap-arrow)' : undefined}
      />
      {/* Signal flow: bright packets marching source→target over the cable.
          A second channel that makes a static topology read as live traffic
          (frozen to a dotted accent under reduced-motion by the global kill
          switch). Per-link phase offset keeps the field from pulsing in
          lockstep. */}
      {flows && (
      <path
        className={`${styles.linkFlow} ${sel ? styles.selected : ''}`}
        d={d}
        style={{
          stroke: signalColor(stroke, sel),
          strokeWidth: Math.min(Math.max((sel ? stroke.width + 1 : stroke.width) + 0.5, 2), 3.4),
          animationDelay: `${flowPhase(l.id)}ms`,
        }}
      />
      )}
      {lblAt && (
        <text
          className={styles.linkLabel}
          x={lblAt.x}
          y={lblAt.y - 4 - (labelLines.length - 1) * 11}
          transform={projection === 'iso' ? isoUprightTransform(lblAt.x, lblAt.y) : undefined}
        >
          {labelLines.map((line, i) => (
            <tspan key={i} x={lblAt.x} dy={i === 0 ? 0 : 11}>
              {line}
            </tspan>
          ))}
        </text>
      )}
      {srcLbl && (
        <text
          className={styles.ifaceLabel}
          x={srcLbl.x}
          y={srcLbl.y}
          transform={projection === 'iso' ? isoUprightTransform(srcLbl.x, srcLbl.y) : undefined}
        >
          {l.sourceInterface}
        </text>
      )}
      {tgtLbl && (
        <text
          className={styles.ifaceLabel}
          x={tgtLbl.x}
          y={tgtLbl.y}
          transform={projection === 'iso' ? isoUprightTransform(tgtLbl.x, tgtLbl.y) : undefined}
        >
          {l.targetInterface}
        </text>
      )}
    </g>
  );
});

const LinkLayer = memo(function LinkLayer({
  links,
  getDevice,
  selection,
  health,
  projection,
  tags,
  lit: litLinks,
  totalLinks,
  onLinkDown,
}: {
  links: Link[];
  getDevice: (id: string) => Device | undefined;
  selection: ReadonlySet<string>;
  health: StrokeHealth | null;
  projection: Projection;
  tags?: ReadonlyMap<string, GroupTag>;
  lit?: ReadonlySet<string>;
  /** In the whole design, not just in view: zooming in must not switch the flow on. */
  totalLinks: number;
  onLinkDown: (e: React.PointerEvent, id: string) => void;
}) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __linkLayerRenders?: number }).__linkLayerRenders =
      ((globalThis as { __linkLayerRenders?: number }).__linkLayerRenders ?? 0) + 1;
  }
  // Group parallel links (same device pair) so they fan out instead of overlap.
  const linkGroups = new Map<string, string[]>();
  for (const l of links) {
    const k = pairKey(l);
    (linkGroups.get(k) ?? linkGroups.set(k, []).get(k)!).push(l.id);
  }
  // Every flowing link repaints every frame, moving or not. A small diagram can afford all
  // of them; a big one shows traffic only along what is selected, if that is few enough.
  const touchesSelection = (l: Link) =>
    selection.has(l.id) || selection.has(l.sourceId) || selection.has(l.targetId);
  const flowsAll = totalLinks <= MAX_FLOWING_LINKS;
  const flowsSelected =
    !flowsAll && selection.size > 0 && links.filter(touchesSelection).length <= MAX_FLOWING_LINKS;
  return (
    <>
      {links.map((l) => {
        const a = getDevice(l.sourceId);
        const b = getDevice(l.targetId);
        if (!a || !b) return null;
        const group = linkGroups.get(pairKey(l)) ?? [l.id];
        const sel = selection.has(l.id);
        // Focus dimming: a link stays lit when it is selected OR either endpoint is,
        // because the links touching a selected device are exactly the context that
        // makes the selection meaningful ("what connects to this").
        const lit = touchesSelection(l);
        return (
          <LinkView
            key={l.id}
            link={l}
            a={a}
            b={b}
            index={group.indexOf(l.id)}
            count={group.length}
            sel={sel}
            dimmed={!sel && ((selection.size > 0 && !lit) || (!!litLinks && !litLinks.has(l.id)))}
            // Moving packets have a colour of their own, which a color view can't share.
            flows={!tags && (flowsAll || (flowsSelected && lit))}
            tag={tags && (tags.get(l.id) ?? NO_TAG)}
            health={health}
            projection={projection}
            onLinkDown={onLinkDown}
          />
        );
      })}
    </>
  );
});

/** Isometric lattice: flat grid lines drawn inside the projected group so the
 *  iso matrix shears them into the classic diamond floor. (Phase 9.2) */
/**
 * Quantize the viewport's flat box to grid-cell edges (with a one-cell overdraw
 * margin so a partial pan never reveals an ungridded edge). Returns primitive
 * bounds so IsoGrid — which is memoized — only re-renders when the pointer
 * crosses a CELL boundary, not on every pan frame. Cheap scalar math; the
 * expensive line generation lives behind the memo. Caps total lines so an
 * extreme zoom-out can't mint tens of thousands of <line>s.
 */
const ISO_GRID_MAX_LINES = 320;
function isoGridBounds(flat: Box): {
  x0: number; x1: number; y0: number; y1: number; step: number;
} {
  let step = GRID_SIZE * 2; // 32px flat cells
  while (flat.width / step > 140 || flat.height / step > 140) step *= 2;
  // Overdraw one cell on every side so panning within a cell shows no gap.
  let x0 = Math.floor(flat.x / step) * step - step;
  let x1 = Math.ceil((flat.x + flat.width) / step) * step + step;
  let y0 = Math.floor(flat.y / step) * step - step;
  let y1 = Math.ceil((flat.y + flat.height) / step) * step + step;
  // Hard cap (degenerate/extreme-zoom guard): grow step until the line count fits.
  while ((x1 - x0) / step + (y1 - y0) / step > ISO_GRID_MAX_LINES) {
    step *= 2;
    x0 = Math.floor(x0 / step) * step;
    x1 = Math.ceil(x1 / step) * step;
    y0 = Math.floor(y0 / step) * step;
    y1 = Math.ceil(y1 / step) * step;
  }
  return { x0, x1, y0, y1, step };
}

const IsoGrid = memo(function IsoGrid({
  x0, x1, y0, y1, step,
}: {
  x0: number; x1: number; y0: number; y1: number; step: number;
}) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __isoGridRenders?: number }).__isoGridRenders =
      ((globalThis as { __isoGridRenders?: number }).__isoGridRenders ?? 0) + 1;
  }
  const lines: React.ReactNode[] = [];
  for (let x = x0; x <= x1; x += step) {
    lines.push(
      <line key={`v${x}`} className={styles.isoGridLine} x1={x} y1={y0} x2={x} y2={y1} vectorEffect="non-scaling-stroke" />,
    );
  }
  for (let y = y0; y <= y1; y += step) {
    lines.push(
      <line key={`h${y}`} className={styles.isoGridLine} x1={x0} y1={y} x2={x1} y2={y} vectorEffect="non-scaling-stroke" />,
    );
  }
  return <g pointerEvents="none">{lines}</g>;
});

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN_OBJ_SIZE = 16;

interface RBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Screen-pixel cursor for each handle. */
const HANDLE_CURSOR: Record<Handle, string> = {
  nw: 'nwse-resize',
  n: 'ns-resize',
  ne: 'nesw-resize',
  e: 'ew-resize',
  se: 'nwse-resize',
  s: 'ns-resize',
  sw: 'nesw-resize',
  w: 'ew-resize',
};

/** Canvas position of a resize handle on a box. */
function handlePoint(b: RBox, h: Handle): { x: number; y: number } {
  const midX = b.x + b.width / 2;
  const midY = b.y + b.height / 2;
  const right = b.x + b.width;
  const bottom = b.y + b.height;
  switch (h) {
    case 'nw':
      return { x: b.x, y: b.y };
    case 'n':
      return { x: midX, y: b.y };
    case 'ne':
      return { x: right, y: b.y };
    case 'e':
      return { x: right, y: midY };
    case 'se':
      return { x: right, y: bottom };
    case 's':
      return { x: midX, y: bottom };
    case 'sw':
      return { x: b.x, y: bottom };
    case 'w':
      return { x: b.x, y: midY };
  }
}

/** New box from dragging a handle to canvas (cx,cy), clamped to a minimum size. */
function resizeBox(
  orig: RBox,
  h: Handle,
  cx: number,
  cy: number,
  snapFn: (v: number) => number,
): RBox {
  let { x, y, width, height } = orig;
  const right = orig.x + orig.width;
  const bottom = orig.y + orig.height;
  if (h === 'w' || h === 'nw' || h === 'sw') {
    const nx = Math.min(snapFn(cx), right - MIN_OBJ_SIZE);
    x = nx;
    width = right - nx;
  }
  if (h === 'e' || h === 'ne' || h === 'se') {
    width = Math.max(MIN_OBJ_SIZE, snapFn(cx) - orig.x);
  }
  if (h === 'n' || h === 'nw' || h === 'ne') {
    const ny = Math.min(snapFn(cy), bottom - MIN_OBJ_SIZE);
    y = ny;
    height = bottom - ny;
  }
  if (h === 's' || h === 'sw' || h === 'se') {
    height = Math.max(MIN_OBJ_SIZE, snapFn(cy) - orig.y);
  }
  return { x, y, width, height };
}

/** Bounding box of the current selection (devices, objects, link endpoints). */
function selectionBounds(s: ProjectStore): RBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const inc = (x: number, y: number, w = 0, h = 0) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  for (const id of s.selection) {
    const d = s.getDevice(id);
    if (d) {
      inc(d.x, d.y, d.width, d.height);
      continue;
    }
    const o = s.getObject(id);
    if (o) {
      inc(o.x, o.y, o.width, o.height);
      continue;
    }
    const l = s.getLink(id);
    if (l) {
      const a = s.getDevice(l.sourceId);
      const b = s.getDevice(l.targetId);
      if (a) inc(a.x, a.y, a.width, a.height);
      if (b) inc(b.x, b.y, b.width, b.height);
      for (const p of l.waypoints ?? []) inc(p.x, p.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

