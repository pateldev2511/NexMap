/**
 * The project store: the single source of truth and the SINGLE WRITER to the
 * model (eng review DA-A2). UI dispatches semantic actions; the store turns them
 * into commands and runs them through History. Nothing else mutates ModelState.
 *
 * It also owns the SpatialIndex (DA-P2) and exposes a `SceneSource`-style read API
 * (`visibleDevices`/`visibleLinks`/`hitTest`) so the canvas renderer can stay
 * decoupled — it reads through these, never `event.target`, never Zustand maps
 * directly. `rev` increments on every change for cheap subscription.
 */
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { MergeEdits } from '@/io/import/mergePlan';
import type {
  CalloutBlock,
  CanvasObject,
  CustomRuleSpec,
  Device,
  DeviceType,
  Interface,
  Link,
  Layer,
  Location,
  LocationKind,
  NexMapDocument,
  PortRef,
  Rack,
  RackCable,
  PortLayout,
  RackCableEnd,
  Subnet,
  TextObject,
  ValidationIssue,
  View,
  Vlan,
} from '@/model/types';
import { bayOrigin, BAY_W } from '@/rack/rackLayout';
import { DEFAULT_LEADER } from '@/model/leader';
import { calloutRowsOrPlaceholder } from '@/model/callout';
import { titleBlockBlocks, legendBlocks, legendEntries } from '@/model/docBlocks';
import { canFit, isFullDepth, isFullHeightRail, nearestFreeRail, slotOf, type FitResult, type Slot } from '@/rack/rackModel';
import { pruneCablesForInterfaces } from '@/rack/rackCables';
import { planJoin, question, type How, type JoinPlan, type JoinScene } from '@/rack/joining';
import { colourOfKind, newCableColour } from '@/rack/cableColors';
import type { Between } from '@/model/between';
import { cableFacts, kindName } from '@/model/cableKind';
import { applyLayout, feedOfSupplies, feedPatch, suppliesOf, layoutOf, lostPorts, type Build as PortBuild } from '@/model/parts';
import { presetByKey } from '@/rack/rackDevicePresets';
import { planCatalogDepths } from '@/rack/rackCatalog';
import { estimateCableLengthFt } from '@/rack/cableLength';
import { areaIdOf, count, lostEstimates, planMoveArea, planPlaceRacks, rackAreas, type RackPatch } from '@/rack/areas';
import { clipRacks, copyRacks, emptyRooms, nameSequence, roomContents, type RackClip } from '@/rack/rooms';
import { roomMarks, withMarks, type RoomMarks } from '@/rack/roomMarks';
import {
  isTransitive,
  planPassThroughPairs,
  traceFrom,
  type TraceResult,
} from '@/rack/cableTrace';
import { reconcile, type Reconciliation } from '@/rack/reconcile';
import { linkMisfit, type JoinCase } from '@/model/portFit';
import { isPdu, nextPduFeed, proposePowerBalance } from '@/rack/rackPower';
import { pickBulkPatch } from '@/rack/rackBulk';
import type { RackTemplate } from '@/rack/rackTemplates';
import {
  createDevice,
  createEmptyDocument,
  createInterface,
  DEFAULT_DEVICE_SIZE,
  defaultDeviceName,
  createLink,
  createImageObject,
  createLayer,
  createLocation,
  createRack,
  createShapeObject,
  createSubnet,
  createTextObject,
  createView,
  createVlan,
  clampRackUnits,
  isSafeImageHref,
} from '@/model/schema';
import { getSetting, newLinkStyle } from '@/lib/settings';
import { cloneBlocks } from '@/model/callout';
import { validate, resetIssueIds } from '@/model/validate';
import { SpatialIndex, type Box } from '@/lib/spatial-index';
import { computeAlignSnap, computeSpacingSnap, type AlignGuide } from '@/canvas/align';
import { followBends, tidyPositions } from '@/lib/tidy';
import { avoidRoute } from '@/lib/routing';
import { pointInPolygon, polylineIntersectsBox, segmentHitsRect, type Point } from '@/lib/geometry';
import { PARALLEL_LINK_SPACING, routePoints } from '@/canvas/connector';
import {
  parseNexText,
  planNexText,
  nexTextHandles,
  type Diagnostic as NexDiagnostic,
  type NexTextPlan,
} from '@/lib/nextext';
import { analyzeHealth, edgeDisjointPaths, type HealthReport } from '@/lib/health';
import {
  deleteBlockers,
  isBlocked,
  locationPath as locationPathOf,
  planSiteConversion,
  portPath,
  wouldCycle,
  type DeleteBlockers,
} from '@/model/location';
import { fabricEdges } from '@/sim/fabric';
import { pickHub, starEdges } from '@/sim/hub';
import {
  planAddresses,
  planGateways,
  planDeduplicateIps,
  unresolvedDuplicateIp,
  planCoveringSubnets,
  planInterfaceAddresses,
} from '@/sim/autoAddress';
import { planSegment } from '@/sim/segment';
import { planUplink } from '@/sim/uplink';
import { planTwin } from '@/sim/redundancy';
import { findSpofs, planHardening } from '@/sim/resilience';
import { uniqueName, planDeduplicateNames, planNameDevices } from '@/model/naming';
import { cloneSelection, linksWithin, nextNameLike } from '@/model/cloneSelection';
import { keys } from '@/lib/platform';
import { planDeduplicateVlans } from '@/model/vlans';
import {
  evaluateInvariants,
  evaluateCustomRules,
  createConnectivityRule,
  createIsolationRule,
  createPlacementRule,
  createCountRule,
  customRuleLabel,
  planPlacement,
  placementRef,
  clampRuleMin,
  nextStandardName,
  createNamingRule,
  namingCanGenerate,
  planNaming,
  findRestated,
  hasMinimum,
  planPortRetag,
  placementTargetName,
  placementTargetProblem,
  planCount,
  violationTodo,
  BUILT_IN_INVARIANTS,
  type Invariant,
  type InvariantContext,
  type InvariantViolation,
} from '@/model/invariants';
import { planPruneDanglingLinks, planClearDanglingIfaces } from '@/model/integrity';
import { MADE_WITH } from '@/model/origin';
import { mergeRules, readRulesFile, sanitizeStoredRule } from '@/io/rulesFile';
import { parsePartsList, planMount } from '@/rack/partsList';
import { planOntoDiagram } from '@/rack/ontoDiagram';
import { templateRacks } from '@/rack/rackProject';
import { PARKED, isParked } from '@/model/parked';
import { planShift, type ShiftPlan } from '@/rack/rackMove';
import { isBracket, planRebuild, type Build, type Rebuild } from '@/rack/wall';
import { BRACKET_MAX_U } from '@/rack/rackTypes';
import { catalogPorts } from '@/rack/catalogPorts';
import { PATCH_COLOR, planPatches } from '@/rack/patchPlan';
import { blockedMessage, brokeMessage, evaluateDeclared, ruleFixes, type RuleFix, ruleSupports as computeRuleSupports, type RuleSupport } from '@/model/ruleStakes';
import { buildTemplateObjects } from '@/model/templates';
import { objectsWith, sitesOf, type SiteLevel } from '@/model/sites';
import { belongs } from '@/model/topologyRole';
import { planSiteTidy, type SiteTidy, type SiteTidyOptions } from './siteTidy';
import { History } from './history';
import {
  AddDeviceCommand,
  AddLayerCommand,
  AddLinkCommand,
  AddLocationCommand,
  AddObjectCommand,
  AddRackCableCommand,
  AddRackCommand,
  AddSubnetCommand,
  AddVlanCommand,
  DeleteCommand,
  ReplaceDocumentCommand,
  SetLogoCommand,
  DeleteLayerCommand,
  DeleteLocationCommand,
  DeleteRackCableCommand,
  DeleteRackCommand,
  DeleteSubnetCommand,
  DeleteVlanCommand,
  MoveDeviceCommand,
  MoveObjectCommand,
  RenameProjectCommand,
  UpdateDeviceCommand,
  UpdateLayerCommand,
  UpdateLinkCommand,
  UpdateLocationCommand,
  SetRulesCommand,
  type RulesState,
  UpdateObjectCommand,
  UpdatePortMemoryCommand,
  UpdateRackCableCommand,
  UpdateRackCommand,
  UpdateSubnetCommand,
  UpdateVlanCommand,
  transaction,
  type Command,
} from './commands';

export type CanvasMode = 'select' | 'pan' | 'connect' | 'lasso' | 'text' | 'shape';
export type AlignEdge = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
/**
 * How the canvas is drawn. `blueprint` is the drafting-sheet skin: flat geometry
 * (every `=== 'iso'` check treats it as flat), drawn in one ink on blue paper.
 */
export type Projection = 'flat' | 'iso' | 'blueprint';
import { brandOf, changeLogo, wholeLogo, type Brand, type LogoChange } from '@/model/logo';
import { noRoomFor } from '@/pictures/stored';
import { emptyModel, fromDocument, toDocument, type ModelState } from './modelState';

// Module-private mutable internals. Kept outside React state so command mutation
// and index maintenance don't trigger structural-sharing overhead at scale.
/** `updatedAt` of the project the app starts with, before any save. */
const SEED_DATE = '1970-01-01T00:00:00.000Z';
let model: ModelState = emptyModel(SEED_DATE);
let baseDoc: NexMapDocument = createEmptyDocument(SEED_DATE);
const history = new History();
const index = new SpatialIndex();
/** The last answer of `brand()`, and what it was worked out from. */
let brandCache: { logo: unknown; assets: unknown; brand: Brand | null } | null = null;
/** Origin positions captured at drag start (transient, not in history). */
let dragOrigins: Map<string, { x: number; y: number }> | null = null;
/** dirty as of gesture start — a cancelled gesture must not mark the doc
    edited (or arm an autosave draft of a byte-identical project). */
let dirtyBeforeDrag = false;
let dirtyBeforeResize = false;
/**
 * Waypoint origins for links whose BOTH endpoints are in the moving selection.
 * Such links translate rigidly with the group (waypoints follow); links with only
 * one endpoint selected reshape as before. Transient — captured at beginDrag.
 */
let dragLinkWaypoints:
  | Map<string, { origins: { x: number; y: number }[]; sourceId: string }>
  | null = null;
/** Alignment guide lines for the in-flight drag/resize (transient). */
let alignGuides: AlignGuide[] = [];
/** Original box captured at resize start (transient, not in history). */
let resizeOrig: { id: string; box: Box } | null = null;
/** Puts back what waits behind the sample that is open (see openSample). */
let leaveSample: (() => void) | null = null;
/** Clipboard of copied model snapshots. Module-scoped, session-only. */
let clipboard: Array<Device | CanvasObject> = [];
/** The links between the copied devices. */
let clipboardLinks: Link[] = [];
let pasteOffset = 0;
/**
 * A pending MOVE (#51): exactly what the last cut removed, so paste can put those
 * very entities back — same ids, interfaces and the links' port references,
 * addresses, callout anchors, groups — with every link and rack cable the cut took
 * along. Cleared by a copy. Paste moves while the cut entities are absent from the
 * project, and copies once they're back (see pasteCut).
 */
let cutPayload: {
  projectId: string;
  movables: Array<Device | CanvasObject>;
  links: Link[];
  cables: RackCable[];
} | null = null;
/** Latest canvas camera, reported by the renderer (module-scoped to avoid re-render loops). */
let currentCamera = { tx: 0, ty: 0, scale: 1 };
/** Camera the canvas should jump to (set by applyView, read on cameraTick). */
let pendingCamera: { tx: number; ty: number; scale: number } | null = null;
/**
 * Flat canvas-space point at the center of the visible viewport, reported by the
 * renderer. null when no canvas is mounted (headless/first run) so summon/insert
 * can fall back to content-bounds placement. Module-scoped to avoid render loops.
 */
let currentViewCenter: { x: number; y: number } | null = null;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Whether a history step changed the rules (see commitRules) — by command, not label text. */
const isRulesStep = (command: Command | null) => command instanceof SetRulesCommand;
/** A saved view applies temporary visibility without mutating saved layer state. */
let activeViewHiddenLayers: Set<string> | null = null;
/**
 * Rule guard: the declared rules' last settled verdict — which were broken, under
 * which declared set, as of which history step. A later settled step that breaks a
 * rule that held says so (see runValidation). Transient, never saved.
 */
let ruleGuard: {
  key: string;
  epoch: number;
  seq: number;
  broken: Set<string>;
  /** Where to revert to if the next settled step breaks an enforced rule. */
  cp: { pushes: number; travels: number };
} | null = null;
/** What the open site leaves out (see openSite), as of the moment it was opened. */
let outsideSite: ReadonlySet<string> | null = null;
/** Where the camera was in each site last time, and before the first was opened (key null). */
let siteCameras = new Map<string | null, { tx: number; ty: number; scale: number }>();
/** Everything the view leaves out, for the current model (see `outOfView`). */
let unseen: { rev: number; by: string; ids: ReadonlySet<string> } | null = null;
const NOTHING: ReadonlySet<string> = new Set();
/** Last "held up by" result and the design facts it was computed from (see supportsFor). */
let supportsCache: { key: string; value: Map<string, RuleSupport[]> } | null = null;
/** The guard's own banner, so it can retract itself once its rules hold again. */
let guardFlash: { text: string; ids: string[] } | null = null;

function deviceBox(d: Device): Box {
  return { x: d.x, y: d.y, width: d.width, height: d.height };
}
function objBox(o: CanvasObject): Box {
  return { x: o.x, y: o.y, width: o.width, height: o.height };
}
/** Any movable entity (device or object). */
function movable(id: string): (Device | CanvasObject) | undefined {
  return model.devices.get(id) ?? model.objects.get(id);
}

function cloneMovable(
  item: Device | CanvasObject,
  x: number,
  y: number,
  layerId: string,
): Device | CanvasObject {
  if (item.kind === 'device') {
    return createDevice(item.type, x, y, layerId, {
      name: item.name,
      vendor: item.vendor,
      model: item.model,
      role: item.role,
      location: item.location,
      managementIp: undefined,
      notes: item.notes,
      fill: item.fill,
      rackId: item.rackId,
      ru: item.ru,
      ruSpan: item.ruSpan,
      z: item.z,
      groupId: item.groupId,
      extra: item.extra ? { ...item.extra } : undefined,
    });
  }
  if (item.kind === 'text') {
    return createTextObject(x, y, layerId, {
      width: item.width,
      height: item.height,
      blocks: cloneBlocks(item.blocks),
      fontSize: item.fontSize,
      color: item.color,
      z: item.z,
      groupId: item.groupId,
      extra: item.extra ? { ...item.extra } : undefined,
    });
  }
  if (item.kind === 'shape') {
    return createShapeObject(x, y, item.width, item.height, layerId, {
      shape: item.shape,
      label: item.label,
      fill: item.fill,
      stroke: item.stroke,
      z: item.z,
      groupId: item.groupId,
      extra: item.extra ? { ...item.extra } : undefined,
    });
  }
  // A pasted image may only carry an embedded (data:) source — the same rule the
  // load path enforces — so a clone can never put a remote href into an export.
  const href = isSafeImageHref(item.href) ? item.href : '';
  const opacity =
    typeof item.opacity === 'number' && Number.isFinite(item.opacity)
      ? Math.min(1, Math.max(0, item.opacity))
      : undefined;
  return createImageObject(x, y, item.width, item.height, layerId, href, {
    opacity,
    z: item.z,
    groupId: item.groupId,
    extra: item.extra ? { ...item.extra } : undefined,
  });
}

function remapCloneGroups<T extends Device | CanvasObject>(clones: T[]): T[] {
  const counts = new Map<string, number>();
  for (const c of clones) {
    if (c.groupId) counts.set(c.groupId, (counts.get(c.groupId) ?? 0) + 1);
  }
  const replacements = new Map<string, string>();
  return clones.map((c) => {
    if (!c.groupId) return c;
    if ((counts.get(c.groupId) ?? 0) < 2) return { ...c, groupId: undefined };
    if (!replacements.has(c.groupId)) replacements.set(c.groupId, nanoid());
    return { ...c, groupId: replacements.get(c.groupId) };
  });
}

/**
 * Per-link route bounds for viewport culling (#34), rebuilt only when the model
 * changes (keyed on `rev`). A pan or zoom frame — same model, new viewport — is
 * then one numeric pass over the links, not two map lookups apiece.
 *
 * Bounds cover both endpoint device boxes plus every waypoint, so they contain the
 * whole drawn route (the orthogonal elbow stays inside its endpoints' bounds).
 * `pads[i]` ≥ 0 marks a straight run, grown by how far a parallel-group member can
 * bow off its chord: up to half the group's fan, and the group can't outnumber
 * either end's links — exact for a lone link, no grouping pass. -1 marks a route
 * tested leg by leg (waypoints or orthogonal).
 */
let linkCull: {
  model: ModelState;
  rev: number;
  links: Link[];
  bounds: Float64Array;
  pads: Float64Array;
} | null = null;

function linkCullBounds(rev: number): NonNullable<typeof linkCull> {
  if (linkCull && linkCull.model === model && linkCull.rev === rev) return linkCull;
  const links: Link[] = [];
  const bounds = new Float64Array(model.links.size * 4);
  const pads = new Float64Array(model.links.size);
  for (const l of model.links.values()) {
    const a = model.devices.get(l.sourceId);
    const b = model.devices.get(l.targetId);
    if (!a || !b) continue; // dangling: draws nothing, so never culls in
    let minX = Math.min(a.x, b.x);
    let minY = Math.min(a.y, b.y);
    let maxX = Math.max(a.x + a.width, b.x + b.width);
    let maxY = Math.max(a.y + a.height, b.y + b.height);
    const wps = l.waypoints;
    if (wps) {
      for (const p of wps) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
    let pad = -1;
    if ((wps?.length ?? 0) === 0 && l.routing !== 'orthogonal') {
      const n = Math.min(model.adjacency.get(a.id)?.size ?? 1, model.adjacency.get(b.id)?.size ?? 1);
      pad = ((n - 1) / 2) * PARALLEL_LINK_SPACING;
    }
    const grow = Math.max(pad, 0);
    const i = links.push(l) - 1;
    pads[i] = pad;
    bounds[i * 4] = minX - grow;
    bounds[i * 4 + 1] = minY - grow;
    bounds[i * 4 + 2] = maxX + grow;
    bounds[i * 4 + 3] = maxY + grow;
  }
  linkCull = { model, rev, links, bounds, pads };
  return linkCull;
}

function rebuildIndex(): void {
  index.clear();
  for (const d of model.devices.values()) index.insert(d.id, deviceBox(d));
  for (const o of model.objects.values()) index.insert(o.id, objBox(o));
}

/** Shared z-order transaction: compute new z per selected movable entity, commit as one entry. */
function applyZ(
  get: () => ProjectStore,
  set: (partial: Partial<ProjectStore>) => void,
  hist: History,
  mdl: ModelState,
  compute: (
    sel: Array<Device | CanvasObject>,
    allZ: number[],
  ) => { id: string; z: number }[],
): void {
  const sel = [...get().selection]
    .map((id) => mdl.devices.get(id) ?? mdl.objects.get(id))
    .filter((m): m is Device | CanvasObject => m !== undefined);
  if (sel.length === 0) return;
  const allZ = [...mdl.devices.values(), ...mdl.objects.values()].map((m) => m.z ?? 0);
  const cmds = compute(sel, allZ).map((u) =>
    mdl.devices.has(u.id)
      ? new UpdateDeviceCommand(u.id, { z: mdl.devices.get(u.id)!.z }, { z: u.z })
      : new UpdateObjectCommand(u.id, { z: mdl.objects.get(u.id)!.z }, { z: u.z }),
  );
  hist.dispatch(transaction('Reorder', cmds), mdl);
  hist.commitCoalesceBoundary();
  set({ rev: get().rev + 1, canUndo: hist.canUndo, canRedo: hist.canRedo, dirty: true });
}

/** A room there is (null: none), or the name of a new one. */
export type RoomChoice = { id: string | null } | { name: string };

export interface ProjectStore {
  /** Bumps on every model change — subscribe to trigger renders. */
  rev: number;
  selection: Set<string>;
  /**
   * The port scope (schema v5). Independent of `selection`, which holds canvas
   * objects: a port is not a canvas object, it lives INSIDE a device. Set by
   * clicking a port row or a trace hop; cleared by any canvas selection change so
   * the inspector can never show a port belonging to gear you just navigated away
   * from.
   */
  selectedPort: PortRef | null;
  issues: ValidationIssue[];
  /** Topology-health report, recomputed on the same debounce as validation. */
  health: HealthReport;
  /** Color links by topology risk. On only while the Health panel is open. */
  showHealth: boolean;
  setShowHealth(on: boolean): void;
  /** Invariant ids the current design has declared (opted into). */
  invariantsEnabled: Set<string>;
  /** Authored role-based rules (schema v7). */
  customRules: CustomRuleSpec[];
  /** Declared rule ids whose breaking edits Conductor takes back (see toggleEnforced). */
  rulesEnforced: Set<string>;
  /**
   * Bumped by every validation pass. Rule readers in the UI (Inspector stakes, the
   * Rules tab's why-list and suggestions) key on this, not `rev`, so dragging or
   * typing doesn't re-evaluate every rule per frame — they refresh when validation
   * does (debounced 300 ms after an edit, immediately after a rule change).
   */
  ruleCheckRev: number;
  /** Declared invariants not currently met (built-in + custom), with validation. */
  invariantViolations: InvariantViolation[];
  /**
   * For each met declared rule, the devices it can't lose (deleting any one breaks
   * it) — the Rules tab's "held up by" and the canvas's load-bearing mark.
   */
  ruleSupports: Map<string, RuleSupport[]>;
  canUndo: boolean;
  canRedo: boolean;
  /** Unsaved to a file since the document was loaded or last saved. */
  dirty: boolean;
  /**
   * Which document is open: bumped by every loadDoc (open, new, template,
   * recovery). Anything bound to one document — its file handle, a pending save
   * — compares this before acting, so it can't land on a different project.
   */
  docIdentity: number;
  /** Advances on every document change (see the wrapped `set`). */
  docRevision: number;
  /**
   * Another tab holds the writer role (#24): the document is view-only here.
   * Editing surfaces read this; persistence sets it from the Web Locks state.
   */
  readOnly: boolean;
  mode: CanvasMode;
  /** Active render projection (flat or isometric). View-level, not undoable. */
  projection: Projection;
  /** Flow lens: read-only "stress-test your design" mode. View-level, not undoable. */
  flowMode: boolean;
  /** Device ids currently "pulled" (failed) in Flow mode. Cleared on exit. */
  flowFailed: string[];
  /** The destination Flow measures reachability to; null = any exit. Cleared on exit. */
  flowTarget: string | null;
  projectName: string;
  activeLayerId: string;
  activeViewId: string | null;
  /** Bumped to ask the canvas to restore the pending camera. */
  cameraTick: number;
  /** Bumped to ask the canvas to show everything there is to see at once. */
  frameTick: number;
  /** Gear that belongs only in a rack is not shown on the diagram. View-level, not undoable. */
  hideRackOnly: boolean;
  /** The one site the canvas shows; null = the whole design. View-level, not undoable. */
  openedSite: { level: SiteLevel; key: string; name: string } | null;
  /** The overview of all sites is over the canvas; what counts as a site in it. */
  siteLevel: SiteLevel | null;
  /** Bumped to ask the canvas to center on `focusTarget` (jump-to-object). */
  focusTarget: string | null;
  focusTick: number;
  /** Bumped to ask the canvas to show all of these, moving only when some are out of sight. */
  revealIds: readonly string[];
  revealTick: number;
  /** Transient one-line result banner for Conductor moves (null = hidden). */
  flash: string | null;

  // --- actions (the only writers) ---
  setHideRackOnly(on: boolean): void;
  /** Show the overview, with what counts as a site; null closes it. */
  showSites(level: SiteLevel | null): void;
  /**
   * Show only this site on the canvas, where the camera was in it last time. Nothing in the
   * design changes, and what is added while it is open is seen. False when there is no such site.
   */
  openSite(level: SiteLevel, key: string): boolean;
  /** Back to the whole design, where the camera was before. */
  closeSite(): void;
  /** Whether the view shows a device, link or object: layers aside, which are the canvas's own. */
  isShown(id: string): boolean;
  /**
   * Keep the devices of each site together, sites apart, and the links between them round them.
   * Locked things stay. One undoable step; null when there is nothing to arrange.
   */
  tidyBySite(opts: SiteTidyOptions, covers: (d: Device) => { x: number; y: number; width: number; height: number }): Omit<SiteTidy, 'commands'> | null;
  /** Put this gear from the racks on the diagram: the same devices, not copies. Returns how many. */
  addToDiagram(ids: readonly string[]): number;
  /** Take gear off the diagram again. It stays in its rack. Gear with links stays; see the message. */
  takeOffDiagram(ids: readonly string[]): number;
  /** Set or clear the transient Conductor result banner. */
  setFlash(message: string | null): void;
  addDeviceAt(type: DeviceType, x: number, y: number): string;
  addText(x: number, y: number): string;
  addShape(x: number, y: number, width: number, height: number): string;
  addImage(href: string, width: number, height: number): string;
  updateObject(
    id: string,
    before: Partial<CanvasObject>,
    after: Partial<CanvasObject>,
  ): void;
  getObject(id: string): CanvasObject | undefined;
  objectsAll(): CanvasObject[];
  /**
   * Generate a name/vendor callout for every mounted device on `rackId` that
   * doesn't already have one (idempotent), laid out in a column at the rack's
   * right edge and anchored to each device. One undo entry. Returns how many were
   * created.
   */
  annotateRack(rackId: string, side?: 'front' | 'rear'): number;
  /** Add a generated title-block callout (rack-scoped when rackId given). Returns its id. */
  addTitleBlock(rackId?: string): string;
  /** Add a generated legend callout from the rack's (or all) cable colors. Returns its id. */
  addLegend(rackId?: string): string;
  /** Rebuild a title-block/legend callout's content from current data (one undo). */
  regenerateDocBlock(id: string): void;
  /** Begin dragging the current selection — snapshots origin positions. */
  beginDrag(): void;
  /** Move dragged devices by a canvas-space delta (transient, no history). */
  dragTo(dx: number, dy: number, suspendSnap: boolean, scale?: number): void;
  /** Commit the drag as a single undoable entry (no-op if nothing moved). */
  endDrag(): void;
  /** Abort an in-flight drag: restore origins, record NOTHING in history. */
  cancelDrag(): void;
  /** Alignment guide lines for the in-flight drag (read during render). */
  alignGuides(): AlignGuide[];
  /** Begin resizing a single object — snapshots its box (transient). */
  beginResize(id: string): void;
  /** Apply a transient resize box (no history). */
  resizeTo(box: { x: number; y: number; width: number; height: number }): void;
  /** Commit the resize as a single undoable entry (no-op if unchanged). */
  endResize(): void;
  /** Abort an in-flight resize: restore the original box, record nothing. */
  cancelResize(): void;
  connect(sourceId: string, targetId: string): string | null;
  /** Quick-create "Connect to new…" (M4b): create the device AND its link as
      ONE undoable transaction — one gesture, one Cmd+Z. Returns the device id. */
  addDeviceAndConnect(type: DeviceType, x: number, y: number, sourceId: string): string;
  /**
   * Conductor: summon a device where the user is looking. Places it at the visible
   * viewport center (grid-snapped, nudged clear of overlaps), connects it to
   * the selected device when exactly one is selected (unless `connect` is false), selects
   * it — all as ONE undoable entry.
   * Falls back to below-the-content placement when no canvas camera is known.
   */
  summonDevice(type: DeviceType, opts?: { connect?: boolean }): string;
  /**
   * Conductor: scaffold a whole validation-clean topology (see sim/templates.ts)
   * centered on the viewport, as ONE undoable transaction. Selects the new group.
   * Returns the new device ids, or [] for an unknown template key.
   */
  insertTemplate(key: string): string[];
  /**
   * Lasso-to-fabric: weave the given devices (default: the current selection) into
   * one connected fabric — a euclidean MST — adding only the links that don't
   * already exist, as ONE undoable transaction. Returns the number of links added.
   */
  weaveFabric(ids?: string[]): number;
  /**
   * Wire-to-hub: connect the given devices (default: the current selection) into a
   * hub-and-spoke star around their single infrastructure node (switch/router/
   * firewall/LB/WLC), adding only the links that don't already exist, as ONE
   * undoable transaction. Returns the number of links added, or 0 when the
   * selection has zero or more than one hub (ambiguous — we don't guess).
   */
  wireToHub(ids?: string[]): number;
  /**
   * Conductor: give the topology real IP addresses. Assigns the next free host from
   * the project's subnets to every addressable device that has none (never
   * overwriting an existing IP); when no subnet exists it creates a default /24
   * first — all as ONE undoable transaction. `ids` scopes the pass to a selection.
   * Returns how many devices were addressed.
   */
  autoAddressDevices(ids?: string[]): number;
  /**
   * Conductor: segment a selection into its own subnet. Picks the next free
   * private /24, creates a named subnet, and addresses the selection's
   * addressable, unaddressed members into it — all as ONE undoable transaction.
   * `ids` scopes the pass to a selection. Returns how many devices were addressed,
   * or 0 when nothing in the selection needs an address (no empty subnet is made).
   */
  segmentSelection(ids?: string[]): number;
  /**
   * Conductor: connect the design to the internet. Finds the edge device (a single
   * firewall, else a single router; `ids` scopes the pick to a selection), reuses an
   * existing internet node or creates one above the edge, and wires them — all as ONE
   * undoable transaction. Returns 1 when an uplink was made, or 0 when there's no
   * unambiguous edge or the edge already reaches an ISP (idempotent).
   */
  connectToInternet(ids?: string[]): number;
  /**
   * Conductor: make a device redundant. Clones the one target device (the given id,
   * else the single selected device) beside itself and wires the twin to the same
   * neighbors, so the original is no longer a single point of failure — the fix for
   * what the Flow lens reveals. The twin lands WITHOUT the original's IP (a duplicate
   * address would be an error), ready for auto-address. ONE undoable transaction.
   * Returns 1 when a twin was added, or 0 when the target is ambiguous (zero or
   * several selected) or has no neighbors (a twin there adds no redundancy).
   */
  addRedundantTwin(id?: string): number;
  /**
   * Conductor: scan the whole topology for single points of failure — devices whose
   * loss isolates something else from the network — and select them (worst first) so
   * each can be hardened with addRedundantTwin. Uses the same blastRadius engine the
   * Flow lens uses on click. Sets a result banner; returns how many SPOFs were found.
   */
  scanWeakPoints(): number;
  /**
   * Conductor: harden the whole design in one move. Adds a redundant twin for every
   * INTERNAL single point of failure (external nodes like an ISP/cloud are left alone
   * — a second provider is a deliberate choice), wiring each twin to the original's
   * neighbors, all as ONE undoable transaction. Twins land unaddressed, ready for
   * auto-address. Sets a result banner; returns how many twins were added.
   */
  hardenDesign(): number;
  /**
   * Conductor: assign gateways to gateway-less subnets. For each subnet with no
   * gateway, if exactly one addressed router/firewall sits inside its CIDR, that
   * device's IP becomes the gateway — all as ONE undoable transaction. Completes the
   * gateway story on hand-drawn/imported subnets and clears the "subnet has no
   * gateway" warning. Sets a result banner; returns how many gateways were assigned.
   */
  assignGateways(): number;
  /**
   * Conductor: resolve duplicate management IPs. For each address shared by several
   * devices, one keeps it and the rest are re-addressed to free hosts in the subnet
   * that contains the clash — all as ONE undoable transaction — clearing the
   * duplicate-IP error. Leaves clashes with no containing subnet alone. Sets a result
   * banner; returns how many devices were re-addressed.
   */
  deduplicateIps(): number;
  /**
   * Conductor: draw subnets to cover device IPs that sit outside every defined
   * range (the `ip-outside-subnet` warning), one gateway-less /24 per distinct
   * orphan /24, as ONE undoable transaction. Refuses a /24 that would overlap an
   * existing subnet. Sets a result banner; returns how many subnets were drawn.
   */
  coverOrphanIps(): number;
  /**
   * Conductor: bulk auto-address interfaces (schema v5). Each port inherits the
   * subnet of its device's management IP and takes the next free host, as ONE
   * undoable transaction. Skips devices with no management IP or whose management
   * IP is in no subnet; never overwrites a port IP. Returns ports addressed.
   */
  autoAddressInterfaces(): number;
  /**
   * Conductor: resolve devices that share a name. The lowest-id device in each
   * clashing group keeps its name; the rest are numbered ("Core" → "Core 2", …)
   * as ONE undoable transaction, clearing the duplicate-name warning. Sets a
   * result banner; returns how many devices were renamed.
   */
  deduplicateNames(): number;
  /**
   * Conductor: resolve VLANs that share an 802.1Q ID. The lowest-id VLAN in each
   * clashing group keeps its number; the rest move to the next free valid ID
   * (1–4094) as ONE undoable transaction, clearing the duplicate-vlan error. Sets
   * a result banner; returns how many VLANs were renumbered.
   */
  deduplicateVlans(): number;
  /**
   * Conductor: how many changes each safe fixer would make on the current model
   * right now, keyed by its palette command id ('dedupe-ips', 'cover-orphans',
   * …). Pure read — dry-runs the planners, mutates nothing. The palette uses it
   * to surface the fixes that would actually do something, with live counts.
   */
  conductorFixCounts(): Record<string, number>;
  /**
   * Conductor: label every blank-named device with its type default ("Switch",
   * "Server", …), numbered to stay distinct and clear of existing names, as ONE
   * undoable transaction — clearing the device-no-name warning. Sets a result
   * banner; returns how many devices were labelled.
   */
  nameUnnamedDevices(): number;
  /**
   * Conductor: prune links that point at a device that no longer exists (the
   * `missing-endpoint` error — reachable only via import, since device deletion
   * cascades its links). Removes them as ONE undoable transaction. Sets a result
   * banner; returns how many links were pruned.
   */
  pruneDanglingLinks(): number;
  /**
   * Conductor: clear link interface references that point at an interface that no
   * longer exists on its (present) endpoint device (the `dangling-interface`
   * warning — reachable only via import, since deleting an interface cascades its
   * refs clear). Keeps the links; drops the stale pointer (id + cached name), as
   * ONE undoable transaction. Sets a result banner; returns how many refs cleared.
   */
  clearDanglingIfaces(): number;
  /**
   * Conductor: run every safe, deterministic remedy in dependency order (prune →
   * clear refs → name → de-dupe names → de-dupe IPs → cover orphans → assign
   * gateways), each its own undoable step, and report a combined banner. Only the
   * moves that won't guess; judgment-call issues are left for the user. Returns
   * the total number of fixes applied across all categories.
   */
  fixAllSafeIssues(): number;
  /** Apply imported devices+links as ONE atomic, undoable transaction (DA-T2). */
  /** Returns what to tell about links whose ports don't fit: they are brought in all the same. */
  importObjects(devices: Device[], links: Link[]): string[];
  /** Apply a reviewed import (adds and edits) as one undo step. */
  applyMerge(edits: MergeEdits): string[];
  /** Apply imported VLANs/subnets as one atomic, undoable transaction. */
  importSemantics(subnets: Subnet[], vlans: Vlan[]): void;
  /**
   * Parse NexText and REPLACE the diagram (devices/links/objects/subnets/vlans) with
   * the result, laid out, as one undoable transaction. Aborts without mutating if the
   * source has parse errors. Returns the (possibly warning-only) diagnostics.
   */
  /**
   * Sync the diagram to NexText: a lossless reconcile, not a rebuild (#85). Devices
   * match by handle and keep their id, position, rack slot and interfaces; only what
   * the text can express is patched. One undoable step. `changed` is false — and
   * history untouched — when the text already matches. `dryRun` returns the plan
   * (what would be updated/added/removed, and what a removal takes with it) without
   * applying it. Canvas objects, racks and layers are never touched.
   */
  applyNexText(
    src: string,
    opts?: { dryRun?: boolean },
  ): { ok: boolean; changed: boolean; diagnostics: NexDiagnostic[]; plan?: NexTextPlan };
  /** Layer id new imported/created objects attach to (the active layer). */
  defaultLayerId(): string;
  // Layer management (Phase 5). Layer config is document state and undoable.
  layersAll(): Layer[];
  setActiveLayer(id: string): void;
  addLayer(): string;
  renameLayer(id: string, name: string): void;
  deleteLayer(id: string): void;
  setLayerVisible(id: string, visible: boolean): void;
  setLayerLocked(id: string, locked: boolean): void;
  moveLayer(id: string, dir: -1 | 1): void;
  isLayerVisible(id: string): boolean;
  isLayerLocked(id: string): boolean;
  // Multi-view (Phase 5).
  viewsAll(): View[];
  /** Renderer reports its camera so views can capture it. */
  reportCamera(c: { tx: number; ty: number; scale: number }): void;
  /** Renderer reports the flat canvas point at the viewport center (null = no canvas). */
  reportViewCenter(p: { x: number; y: number } | null): void;
  /** Camera the canvas should restore (consumed on cameraTick). */
  cameraRequest(): { tx: number; ty: number; scale: number } | null;
  /** Save the current layer-visibility + camera as a named view. */
  addView(name: string): string;
  renameView(id: string, name: string): void;
  deleteView(id: string): void;
  /** Apply a view: temporary layer visibility + request its camera. */
  applyView(id: string): void;
  updateDevice(id: string, before: Partial<Device>, after: Partial<Device>): void;
  updateLink(id: string, before: Partial<Link>, after: Partial<Link>): void;
  /** Re-route selected links around other devices (A* obstacle avoidance → waypoints). */
  rerouteSelectedLinks(): void;
  /** Apply one change per device or link, together, as one undo step (see model/bulkEdit). */
  editEach(kind: 'device' | 'link', changes: readonly { id: string; before: object; after: object }[]): void;
  /** Give every link this one's line style, arrows, routing and width, as one undo step. */
  applyLinkLook(linkId: string): void;
  /**
   * Re-wire one endpoint of a link to a different device (drag-to-relink). Clears that
   * endpoint's interface ref. Rejects a self-loop (new device == the other endpoint).
   * One undoable transaction; re-validates. Returns true if the link was changed.
   */
  relinkEndpoint(linkId: string, endpoint: 'source' | 'target', newDeviceId: string): boolean;
  /** First-class interfaces (schema v2). */
  addInterface(deviceId: string, name?: string): string | null;
  updateInterface(deviceId: string, ifaceId: string, partial: Partial<Interface>): void;
  /** Remove an interface and clear any link endpoint that referenced it (one transaction). */
  deleteInterface(deviceId: string, ifaceId: string): void;
  /**
   * Wire a patch panel's front ports through to its rear ports (schema v5) in ONE
   * undoable edit — a lazy user must never hand-pair 24 ports. Mirrors front-only
   * panels into new rear ports, or couples existing faces positionally.
   *
   * Returns null when the device is missing or is not a pass-through type, and
   * `{created: 0, coupled: 0}` when everything is already paired (idempotent).
   */
  pairPassThrough(deviceId: string): { created: number; coupled: number } | null;
  renameProject(before: string, after: string): void;
  /** The project's logo and organisation, or null. The same object until it changes. */
  brand(): Brand | null;
  /** Change the logo, one undo step. False when nothing changed or the project is view-only. */
  setLogo(change: LogoChange, label: string): boolean;
  /** Give a project nobody has touched yet the logo for new projects: not an edit, nothing to undo. */
  seedLogo(brand: Brand): void;
  setMode(mode: CanvasMode): void;
  /** Switch the active render projection (flat ↔ isometric). */
  setProjection(p: Projection): void;
  /** Enter/leave the Flow (stress-test) lens; leaving clears the failed set. */
  setFlowMode(on: boolean): void;
  /** Pull or restore a device in Flow mode. */
  toggleFlowFailed(id: string): void;
  /** Restore every pulled device (stay in Flow). */
  clearFlowFailed(): void;
  /** Pick the device Flow measures reachability to (null = any exit). */
  setFlowTarget(id: string | null): void;
  endEdit(): void;
  /**
   * Mark the model as saved to a file (clears the unsaved-changes dot). Given the
   * identity + revision a save serialized, it only clears when the document is
   * still exactly that — a later edit or a different project stays unsaved.
   * Returns whether it cleared.
   */
  markSaved(saved?: { identity: number; revision: number }): boolean;
  /** Something outside the document (its password) changed what the next save writes. */
  markUnsaved(): void;
  setReadOnly(on: boolean): void;
  deleteSelection(): void;
  select(ids: string[], additive?: boolean): void;
  boxSelect(box: Box, additive?: boolean): void;
  /** Select devices whose center falls inside a freehand polygon (lasso). */
  lassoSelect(points: Point[], additive?: boolean): void;
  selectAll(): void;
  clearSelection(): void;
  /** Focus a port. Returns false when the device or interface does not resolve. */
  selectPort(deviceId: string, ifaceId: string): boolean;
  clearSelectedPort(): void;
  /** Walk the physical path out of a port. Pure read — no history entry. */
  tracePort(deviceId: string, ifaceId: string): TraceResult;
  /** Fully-qualified address of a port, e.g. "HQ/28/RK001/SW01/Gi0/1". */
  portLabel(deviceId: string, ifaceId: string): string;
  /**
   * Compare the DESIGNED topology against the PATCHED cabling (schema v5). Pure
   * read, derived on demand — nothing about the delta is persisted.
   */
  reconcileCabling(): Reconciliation;
  /** Duplicate selected devices (offset, new IDs) as one undoable entry. */
  duplicateSelection(): void;
  copySelection(): void;
  cutSelection(): void;
  paste(): void;
  hasClipboard(): boolean;
  /** Devices on the canvas clipboard (copy or cut), for the system-clipboard text. */
  clipboardDevices(): Device[];
  /** Toggle locked on selected devices (one undoable entry). */
  toggleLockSelection(): void;
  /** Move unlocked selected devices by a delta as one undoable entry. */
  nudgeSelection(dx: number, dy: number): void;
  /** Align selected entities to a shared edge/center (one undoable entry). */
  alignSelection(edge: AlignEdge): void;
  /** Evenly distribute 3+ selected entities along an axis (one undoable entry). */
  distributeSelection(axis: 'h' | 'v'): void;
  /**
   * Straighten the arrangement the user made, without rearranging it (see lib/tidy): the
   * selected devices when there are two or more, else every visible one. `covers` is what a
   * device takes up when drawn, name included. One undoable entry; returns how many moved.
   */
  tidyUp(covers?: (d: Device) => Box): number;
  /** Group selected devices so they select/move together. */
  groupSelection(): void;
  /** Clear the group of selected devices. */
  ungroupSelection(): void;
  /** All device IDs in the same group as `id` (or just `id` if ungrouped). */
  groupMembers(id: string): string[];
  /** Z-order operations on the current selection. */
  bringToFront(): void;
  sendToBack(): void;
  bringForward(): void;
  sendBackward(): void;
  /** Select an object and ask the canvas to center on it (jump-to-object). */
  focusObject(id: string): void;
  /** Select several objects and ask the canvas to bring them all into view. */
  revealObjects(ids: string[]): void;
  undo(): void;
  redo(): void;
  runValidation(): void;
  /** Every built-in invariant, for the Rules UI to list and toggle. */
  invariantsAll(): readonly Invariant[];
  /**
   * Declare or retract an invariant for this design. Toggling re-evaluates
   * immediately so the Rules surface reflects the new rule at once.
   */
  toggleInvariant(id: string): void;
  /**
   * Conductor: restore a violated invariant by running its matching safe fixer
   * (no-SPOF → harden, addressed → auto-address, named → name-unnamed, gateway →
   * assign-gateways). Returns how many changes the fixer made; the rule then
   * re-evaluates and shows whatever it couldn't safely close (e.g. an external
   * SPOF, or a subnet with no in-range router). Undoable in one step via the
   * underlying action. An authored placement rule's id re-addresses its offenders
   * into the rule's subnet. No-op (0) for an unknown or non-restorable id.
   */
  restoreInvariant(id: string): number;
  /**
   * Conductor: restore every declared-and-violated rule that has a remedy, in one
   * move. Runs the fixers in dependency order (harden first so its twins exist,
   * then name and address them, then adopt gateways), re-checking between steps so
   * a rule a twin just broke still gets mended. Returns the total changes and sets
   * one combined banner; each underlying fixer stays individually undoable.
   */
  restoreAllInvariants(): number;
  /**
   * Author a role-based rule and declare it for this design: a `connectivity`
   * rule ("every <fromRole> connects to ≥<min> <toRole>") or an `isolation` rule
   * ("no <fromRole> may reach any <toRole>"; `min` ignored). Marks dirty (travels
   * with the file) and re-evaluates.
   */
  addCustomRule(kind: CustomRuleSpec['kind'], fromRole: string, toRole: string, min: number): void;
  /** Remove an authored rule by id. */
  removeCustomRule(id: string): void;
  /**
   * Enforce a declared rule (or stop): while enforced, a settled edit that would
   * break it is taken back with a banner saying why. Undo/redo only warn. One undo
   * step; saved with the design.
   */
  toggleEnforced(id: string): void;
  /**
   * Apply one quick fix (see ruleStakes.ruleFixes): draw the suggested link, or cut
   * the suggested one through the same delete as the Delete key (locks, enforced
   * rules and the edit guard all apply). One undo step; says what it did, or nothing
   * if a lock or an enforced rule kept it from happening (that path says why).
   */
  applyRuleFix(fix: RuleFix): void;
  /**
   * Apply every quick fix there is, re-planning after each (so later fixes see
   * earlier ones), as ONE undo step. Skips links a lock protects. Returns how many
   * fixes it made; says what it did.
   */
  applyAllRuleFixes(): number;
  /**
   * Which of `ids` a delete would actually remove: locked devices/objects, and
   * anything on a locked layer, are protected. deleteSelection and the Inspector's
   * delete preview both use this, so they agree.
   */
  deletable(ids: readonly string[]): { deviceIds: string[]; linkIds: string[]; objectIds: string[] };
  /**
   * What the declared rules are checked against: devices, links, subnets and rack
   * patch cables (port evidence for VLAN rules). Every rule reader uses this so the
   * Rules tab, Inspector, ⌘K and exports can't disagree.
   */
  ruleContext(): InvariantContext;
  /**
   * Merge rules read from a rules file or a `.nexmap` design (see io/rulesFile) into
   * this design's, as one undoable step; says what was added, changed and already
   * declared, or why nothing could be read. `fileName` is only for the message.
   */
  importRules(text: string, fileName: string): void;
  /**
   * Raise or lower a count/connectivity rule's minimum in place (≥1). Saying a rule
   * again with a new number ("at least 3 firewalls") lands here via addCustomRule.
   */
  setCustomRuleMin(id: string, min: number): void;
  /** On-demand redundancy: count edge-disjoint paths between two devices (opt-in, not debounced). */
  checkRedundancy(sourceId: string, targetId: string): number;
  loadDoc(doc: NexMapDocument): void;
  /**
   * Put another version of THIS project in place of the open design, as one undo
   * step. Unlike loadDoc it's an edit: undo history and the file binding stay, and
   * the design is marked unsaved.
   */
  restoreVersion(doc: NexMapDocument): void;
  getDocument(): NexMapDocument;
  newProject(now: string): void;
  /** A sample to try things on is open (see openSample). It is never saved. */
  sample: boolean;
  /**
   * Show a design to try things on, for a tour. What was open waits behind it as it is, with its
   * undo history and what it is saved as. False when it can't: in a view-only tab.
   */
  openSample(doc: NexMapDocument): boolean;
  /** Throw the sample away and go on with what was open. */
  closeSample(): void;

  // --- SceneSource read API (renderer reads through these) ---
  visibleDevices(viewport: Box): Device[];
  visibleLinks(viewport: Box): Link[];
  visibleObjects(viewport: Box): CanvasObject[];
  getDevice(id: string): Device | undefined;
  getLink(id: string): Link | undefined;
  devicesAll(): Device[];
  linksAll(): Link[];
  /** How many links the design has, without copying them. */
  linkCount(): number;
  // VLAN / subnet semantics (Phase 4).
  addVlan(vlanId: number, name: string): string;
  updateVlan(id: string, before: Partial<Vlan>, after: Partial<Vlan>): void;
  deleteVlan(id: string): void;
  vlansAll(): Vlan[];
  addSubnet(cidr: string): string;
  updateSubnet(id: string, before: Partial<Subnet>, after: Partial<Subnet>): void;
  deleteSubnet(id: string): void;
  subnetsAll(): Subnet[];
  addRack(name: string): string;
  /** Append a pre-made template's racks+devices to the row in one undoable edit. Returns new rack ids. */
  applyRackTemplate(template: RackTemplate, roomId?: string | null): string[];
  /**
   * Mount a pasted parts list into a rack (see rack/partsList): every recognised
   * line, by quantity, stacked bottom-up heaviest first, as ONE undo step. Names
   * follow a declared naming standard, else number up ("Switch 3"). Says what was
   * mounted and what didn't fit or wasn't recognised.
   */
  mountPartsList(rackId: string, text: string): { placed: number; noRoom: number; unknown: number };
  /**
   * Add a PDU on `feed` to a rack's rear rail (else its front), in whichever channel has
   * room, as one undo step. Returns the new device id, or null when no channel has room.
   */
  addPdu(rackId: string, feed: 'A' | 'B'): string | null;
  updateRack(id: string, before: Partial<Rack>, after: Partial<Rack>): void;
  /** Delete a rack as ONE undo. Its callouts go with it; its gear becomes unplaced. */
  /**
   * Another build for a rack: floor or wall, cabinet, open or bracket. One step to undo. Gear
   * moves to another U where it has to; when some has no room (`left`), nothing changes.
   */
  rebuildRack(id: string, to: { wall: boolean; build: Build }): Rebuild;
  deleteRack(id: string): void;
  /** Deep-copy a rack with its mounted gear and intra-rack cables. Returns the new id. */
  cloneRack(rackId: string): string | null;
  racksAll(): Rack[];
  // Locations (schema v5) — the spatial hierarchy.
  addLocation(name: string, kind: LocationKind, parentId?: string): string;
  updateLocation(id: string, before: Partial<Location>, after: Partial<Location>): void;
  /**
   * Move a node under a new parent (pass `undefined` to promote to a root).
   * REFUSES and returns false if it would create a cycle — the model never holds
   * a cycle we would then have to report.
   */
  reparentLocation(id: string, parentId: string | undefined): boolean;
  /**
   * Delete an EMPTY location. Returns the blockers when it still holds child
   * locations, racks or devices (E14/SD-13): blocked, never cascaded, so a subtree
   * cannot be lost to one click. `null` = deleted.
   */
  deleteLocation(id: string): DeleteBlockers | null;
  /** Point a rack at a location (`undefined` unplaces it). One undoable edit. */
  setRackLocation(rackId: string, locationId: string | undefined): void;
  // Rooms: racks grouped by where they are (rack/areas.ts, rack/rooms.ts). Each is one undoable
  // edit, and drops estimated lengths of cables that come to run between two rooms.
  /** Add a rack at the end of a room (`null`: in none), or of a new room of this name. */
  addRackIn(name: string, fields: Partial<Rack>, room: RoomChoice): string;
  /** Add several racks, named one after the other, or a ready-made rack as often. */
  addRacks(what: { name: string; count: number; fields: Partial<Rack>; template?: RackTemplate }, room: RoomChoice): string[];
  /** Make a room for racks, with these racks in it. Returns its id. */
  addArea(name: string, opts?: { parentId?: string; parentName?: string; rackIds?: readonly string[] }): string;
  /**
   * Put racks in a room or a row of one (`null`: in none), before another rack or at its end.
   * A rack in that room already keeps its row, unless `exact`.
   */
  placeRacks(rackIds: readonly string[], placeId: string | null, beforeRackId?: string, exact?: boolean): void;
  /** The rooms that show without racks, as rackAreas takes them. */
  emptyRooms(): string[];
  /** Move a whole room to this place in the row, counted from 0. */
  moveArea(areaId: string, to: number): void;
  /** A room's colour, as #rrggbb; undefined for none. */
  setRoomColor(roomId: string, color: string | undefined): void;
  /**
   * Delete a room. Its racks stay without one, go to another room together with everything else
   * in it, or are deleted with their gear. Whatever else is in the room moves out, to the place
   * the room is in; nothing of it is deleted.
   */
  deleteRoom(roomId: string, racks: 'keep' | 'delete' | { to: string }): void;
  /** Put everything of one room into another, with its note, and delete the first. */
  mergeRooms(fromId: string, intoId: string): void;
  /** Copy a room with its rows, racks, gear and the cables between them. Returns its id. */
  cloneRoom(roomId: string): string | null;
  /** Copies of racks, at the end of a room (`null`: in none). Returns their ids. */
  pasteRacks(clip: RackClip, roomId: string | null): string[];
  /** Racks as they are now, to paste later. */
  clipRacks(rackIds: readonly string[]): RackClip;
  /** Delete racks as one undo step. Their gear becomes unplaced. */
  deleteRacks(rackIds: readonly string[]): void;
  /** Run several edits as one undo step. */
  asOneStep<T>(label: string, edits: () => T): T;
  /** Every rack, room by room from left to right. */
  racksInOrder(): Rack[];
  /** Point a device at a location (`undefined` unplaces it). One undoable edit. */
  setDeviceLocation(deviceId: string, locationId: string | undefined): void;
  /**
   * Convert legacy free-text `Rack.site` values into real site locations
   * (SD-10/OQ-1) as ONE undoable transaction. Never clobbers a rack that already
   * has a `locationId`, and never clears `site`. Returns how many of each it made.
   */
  convertSitesToLocations(): { created: number; assigned: number };
  locationsAll(): Location[];
  // Rack designer (schema v3) — placement + physical cabling.
  /** Validate + write a device's rack slot atomically. Returns the fit result. */
  placeInRack(deviceId: string, rackId: string, slot: Slot): FitResult;
  /**
   * Take gear out of its rack, as ONE undo. It stays in the project (the rack library's
   * "Unplaced gear"), keeping its U height, its 0U mount and its cables.
   */
  unmountFromRack(deviceIds: string | readonly string[]): void;
  /** Shift mounted gear by `delta` U, each unit in its own rack, as ONE undo. All move, or none. */
  shiftInRacks(deviceIds: readonly string[], delta: number): ShiftPlan;
  /** Create a device already mounted in a rack, as ONE undo. Null if the slot can't take it. */
  mountNewDevice(
    type: DeviceType,
    fields: Partial<Device>,
    rackId: string,
    slot: Slot,
  ): string | null;
  /**
   * Add a physical cable; returns its id, or null if the connection is invalid or needs
   * something in between and `how` doesn't say what. A colour of null goes by the cable's kind.
   */
  connectRackCable(
    aEnd: RackCableEnd,
    bEnd: RackCableEnd,
    color: string | null,
    label?: string,
    lengthFt?: number,
    how?: How,
    /** What the cable is, when somebody says so. */
    kind?: string,
  ): string | null;
  /**
   * Run several cables as ONE undo entry, skipping any that are invalid. Returns count made.
   * `how` is the answer for those that need something in between, by case.
   */
  connectRackCables(
    runs: { aEnd: RackCableEnd; bEnd: RackCableEnd; color: string | null; lengthFt?: number }[],
    how?: (found: Between) => How | undefined,
  ): number;
  /** Move one plug of a cable to another free port (one undo). False if the port can't take it. */
  moveRackCableEnd(id: string, end: 'a' | 'b', to: RackCableEnd, lengthFt?: number, how?: How): boolean;
  /** Put a cable right that is there: with its module, converter or cord, or marked as meant. One undo. Why not, or null. */
  settleRackCable(id: string, how: How): string | null;
  /** Many cables that lack something, as one undo. `how` answers by case. Returns how many are right now. */
  settleRackCables(ids: readonly string[], how: (found: Between) => How | undefined): number;
  /** The same for a connection on the diagram. */
  settleLink(id: string, how: How): string | null;
  /** Remember an answer about what goes in between for this design, or forget it. */
  rememberJoin(joinCase: JoinCase, key: string | null): void;
  joinChoices(): Record<string, string>;
  /** Why the last cable that was asked for couldn't be made. */
  joinRefusal(): string;
  /**
   * New ports and parts of a device, as one undo. Cables and connections of ports that are no
   * longer there go with them: `lostPorts` says which, so ask first.
   */
  buildDevice(deviceId: string, build: PortBuild, label: string, more?: Partial<Device>): void;
  /** Give a layout to devices, as one undo. Returns how many got it. */
  applyPortLayout(ids: readonly string[], layout: Pick<PortLayout, 'parts' | 'interfaces' | 'redundancy'>, name: string): number;
  savePortLayout(deviceId: string, name: string): void;
  deletePortLayout(id: string): void;
  portLayouts(): PortLayout[];
  updateRackCable(id: string, before: Partial<RackCable>, after: Partial<RackCable>): void;
  /** Estimate + fill length (ft) from rack geometry for every cable missing one. Returns count updated. */
  autoLengthRackCables(): number;
  /**
   * Patch schedule from the topology: cable every logical link between rack-mounted gear
   * (free ports, P-### labels, estimated lengths). One undo. Returns cables added.
   */
  patchFromTopology(how?: (found: Between) => How | undefined): number;
  /**
   * Put rack gear that isn't on the network diagram yet on it, beside what is there, with the
   * connections its cabling already has. One undoable step; returns how many were added.
   */
  addRackGearToDiagram(ids?: readonly string[]): number;
  /** Rebalance A/B power by flipping single-corded gear to even the load. One undo. Returns devices moved. */
  balancePower(): number;
  /**
   * Datasheet depths for devices that name a catalog model but record none (see
   * planCatalogDepths), so depth-fit can judge them. One undo. Returns devices filled.
   */
  fillDepthsFromCatalog(): number;
  /** Stamp allowlisted fields (status/owner/assetTag/warranty/feed) onto many devices in one undo. Returns count changed. */
  bulkUpdateDevices(ids: string[], patch: Partial<Device>): number;
  /** Assign sequential asset tags to many devices in one undo. Returns count changed. */
  bulkPrefixAssetTags(ids: string[], prefix: string): number;
  /** Set or clear a device's uploaded photo (extra.rackPhotoDataUri). One undo. */
  setDevicePhoto(deviceId: string, dataUri: string | null): void;
  disconnectRackCable(id: string): void;
  rackCablesAll(): RackCable[];
  getRackCable(id: string): RackCable | undefined;
  /** After a device's interfaces change (E5 re-population), prune now-orphaned cables. */
  pruneInterfaceCables(deviceId: string, validIfaceIds: string[]): void;
  hitTest(x: number, y: number): string[];
  queryBox(box: Box): string[];
  contentBounds(): Box;
}

/** A link the user makes, in the style Settings gives new links. */
const newLink = (sourceId: string, targetId: string, layerId: string): Link =>
  createLink(sourceId, targetId, layerId, newLinkStyle());

const GRID = 16;
function snapValue(v: number, suspend: boolean): number {
  return suspend ? v : Math.round(v / GRID) * GRID;
}

/**
 * Callbacks run just before loadDoc swaps the model out, while getDocument() still
 * returns the OUTGOING document — persistence flushes that document's pending
 * autosave here, so a quick switch can't serialize the new project in its place.
 */
const beforeSwapListeners = new Set<() => void>();
export function onBeforeDocumentSwap(listener: () => void): () => void {
  beforeSwapListeners.add(listener);
  return () => beforeSwapListeners.delete(listener);
}

/**
 * Callbacks run just before a large edit lands, while getDocument() still returns the
 * design without it — version history keeps a copy here.
 */
export type BigEdit = 'before-import' | 'before-nextext' | 'before-template' | 'before-fixes';
const beforeBigEditListeners = new Set<(edit: BigEdit) => void>();
export function onBeforeBigEdit(listener: (edit: BigEdit) => void): () => void {
  beforeBigEditListeners.add(listener);
  return () => beforeBigEditListeners.delete(listener);
}
function beforeBigEdit(edit: BigEdit): void {
  for (const fn of [...beforeBigEditListeners]) {
    try {
      fn(edit);
    } catch {
      /* a listener's failure must not block the edit */
    }
  }
}

export const useProjectStore = create<ProjectStore>((rawSet, get) => {
  /**
   * Every write that changes the model (`rev`) or marks the document edited
   * (`dirty: true`) advances `docRevision`. A file save records the revision it
   * serialized and only that exact revision can be marked saved (#18), so an
   * edit made while the write was pending stays visibly unsaved.
   */
  const set = (patch: Partial<ProjectStore>): void => {
    if (patch.docRevision === undefined && ('rev' in patch || patch.dirty === true)) {
      rawSet({ ...patch, docRevision: (get()?.docRevision ?? 0) + 1 });
    } else {
      rawSet(patch);
    }
  };
  // New objects/devices/links attach to the active layer (falling back to the first).
  function firstLayerId(): string {
    const active = get()?.activeLayerId; // get() is undefined during store init
    if (active && model.layers.has(active)) return active;
    return model.layers.keys().next().value ?? 'default';
  }

  /** Is this a real port on a real device? */
  const deviceOf = (id: string) => model.devices.get(id);

  /** For an import's report: which of these links name ports whose plugs don't fit. */
  function misfitsAmong(links: Link[]): string[] {
    return links.flatMap((l) => {
      const why = linkMisfit(deviceOf, l);
      const ends = [l.sourceId, l.targetId].map((id) => deviceOf(id)?.name).join(' to ');
      return why ? [`The link ${ends} joins ports that don't fit. It is imported all the same. ${why}`] : [];
    });
  }

  /** Why the last cable was refused, for whoever made it. */
  let lastRefusal = '';

  const joinScene = (): JoinScene => ({
    deviceOf,
    devices: () => [...model.devices.values()],
    racks: () => [...model.racks.values()],
    cables: [...model.rackCables.values()],
  });

  /** The design with plans on top that aren't in it yet, for many cables in one go. */
  function stagedScene() {
    const changed = new Map<string, Device>();
    const cables = [...model.rackCables.values()];
    return {
      deviceOf: (id: string) => changed.get(id) ?? model.devices.get(id),
      devices: () => [...new Map([...model.devices, ...changed]).values()],
      racks: () => [...model.racks.values()],
      cables,
      stage(plan: JoinPlan) {
        for (const { end, module } of plan.modules) {
          const d = changed.get(end.deviceId) ?? model.devices.get(end.deviceId)!;
          changed.set(d.id, { ...d, interfaces: d.interfaces!.map((i) => (i.id === end.ifaceId ? { ...i, module } : i)) });
        }
        if (plan.add) changed.set(plan.add.id, plan.add);
        cables.push(...plan.cables);
      },
    };
  }

  const colouring = (color: string | null) => (kind: string | undefined) =>
    color ?? newCableColour(kind, [...model.rackCables.values()].pop()?.color);

  /** The answer this design keeps for what these two need, if there is one. */
  function remembered(a: RackCableEnd, b: RackCableEnd): How | undefined {
    const found = question(joinScene(), a, b);
    const key = found ? model.portMemory.joins[found.case] : undefined;
    if (!found || !key) return undefined;
    if (key === 'as-is') return { asIs: true };
    const way = found.ways.find((w) => w.key === key);
    return way && { way };
  }

  /** `scene`: modules of one batch pile up in the same list of ports, so each step starts from the last. */
  function joinCommands(plan: JoinPlan, scene?: ReturnType<typeof stagedScene>): Command[] {
    const byDevice = new Map<string, Map<string, string>>();
    for (const { end, module } of plan.modules) byDevice.set(end.deviceId, (byDevice.get(end.deviceId) ?? new Map()).set(end.ifaceId, module));
    return [
      ...[...byDevice].map(([id, modules]) => {
        const after = (scene?.deviceOf(id) ?? model.devices.get(id)!).interfaces ?? [];
        const before = model.devices.get(id)!.interfaces ?? [];
        return new UpdateDeviceCommand(id, { interfaces: before }, { interfaces: after.map((i) => (modules.has(i.id) ? { ...i, module: modules.get(i.id)! } : i)) });
      }),
      ...(plan.add ? [new AddDeviceCommand(plan.add)] : []),
      ...plan.cables.map((c) => new AddRackCableCommand(c)),
    ];
  }

  /** A cable that is there becomes what the plan says, and keeps its id, label and colour. */
  function recable(cable: RackCable, plan: JoinPlan, scene?: ReturnType<typeof stagedScene>): Command[] {
    const [first, ...others] = plan.cables;
    const keys = ['aEnd', 'bEnd', 'lengthFt', 'kind', 'asIs'] as const;
    // What the person said it is stays, unless the plan says otherwise.
    const kind = first!.kind ?? (cable.kind && !plan.add && !['dac', 'aoc', 'breakout'].includes(cable.kind) ? cable.kind : undefined);
    const after = { ...first!, kind };
    const pick = (c: Partial<RackCable>) => Object.fromEntries(keys.map((k) => [k, c[k]])) as Partial<RackCable>;
    return [...joinCommands({ ...plan, cables: others }, scene), new UpdateRackCableCommand(cable.id, pick(cable), pick(after))];
  }

  /** Ports with a cable or a connection. */
  function usedPortIds(): Set<string> {
    return new Set([
      ...[...model.rackCables.values()].flatMap((c) => [c.aEnd.ifaceId, c.bEnd.ifaceId]),
      ...[...model.links.values()].flatMap((l) => [l.sourceIfaceId, l.targetIfaceId]).filter((x): x is string => !!x),
    ]);
  }

  /** New ports and parts for a device, with everything that hangs on ports that are gone. */
  function buildCommands(d: Device, build: PortBuild, more: Partial<Device> = {}): Command[] {
    const parts = build.parts?.length ? build.parts : undefined;
    // `powerFeed` says the same as the supplies do, for whatever reads only that.
    const feed = parts ? feedOfSupplies({ parts, powerFeed: d.powerFeed }) : d.powerFeed;
    const after: Partial<Device> = { interfaces: build.interfaces ?? [], ...more, ...(feed !== d.powerFeed ? { powerFeed: feed } : {}), ...(parts || d.parts ? { parts } : {}) };
    const before = Object.fromEntries(Object.keys(after).map((k) => [k, d[k as keyof Device]])) as Partial<Device>;
    const gone = new Set(lostPorts(d, build).map((i) => i.id));
    const cmds: Command[] = [new UpdateDeviceCommand(d.id, before, after)];
    for (const c of model.rackCables.values())
      if ([c.aEnd, c.bEnd].some((e) => e.deviceId === d.id && gone.has(e.ifaceId))) cmds.push(new DeleteRackCableCommand(c.id));
    const names = new Map((build.interfaces ?? []).map((i) => [i.id, i.name]));
    for (const l of model.links.values()) {
      const [was, now]: [Partial<Link>, Partial<Link>] = [{}, {}];
      for (const [dev, port, label] of [['sourceId', 'sourceIfaceId', 'sourceInterface'], ['targetId', 'targetIfaceId', 'targetInterface']] as const) {
        const id = l[port];
        if (l[dev] !== d.id || !id) continue;
        const name = gone.has(id) ? undefined : names.get(id);
        if (!gone.has(id) && name === l[label]) continue;
        was[port] = id;
        was[label] = l[label];
        now[port] = gone.has(id) ? undefined : id;
        now[label] = name;
      }
      if (Object.keys(now).length > 0) cmds.push(new UpdateLinkCommand(l.id, was, now));
    }
    return cmds;
  }

  function portExists(end: RackCableEnd): boolean {
    return (model.devices.get(end.deviceId)?.interfaces ?? []).some((i) => i.id === end.ifaceId);
  }

  /**
   * Where a summoned device / template should land: the visible viewport center
   * when the canvas has reported one, else just below everything already drawn
   * (so headless and first-run placement still reads sensibly). Canvas coords.
   */
  function placementCenter(): { x: number; y: number } {
    if (currentViewCenter) return { ...currentViewCenter };
    const b = get().contentBounds();
    if (b.width > 0) return { x: b.x + b.width / 2, y: b.y + b.height + 96 };
    return { x: 0, y: 0 };
  }

  /**
   * A grid spot near `center` whose device-sized box clears existing devices.
   * Spirals outward on the grid so summoning next to something never stacks two
   * nodes on the same pixel. Returns the chosen CENTER point.
   */
  function freeSpotNear(center: { x: number; y: number }): { x: number; y: number } {
    const { width: W, height: H } = DEFAULT_DEVICE_SIZE;
    const PAD = 16;
    const occupied = (cx: number, cy: number) => {
      const hits = index.query({
        x: cx - W / 2 - PAD,
        y: cy - H / 2 - PAD,
        width: W + PAD * 2,
        height: H + PAD * 2,
      });
      return hits.some((id) => model.devices.has(id));
    };
    const sx = snapValue(center.x, false);
    const sy = snapValue(center.y, false);
    if (!occupied(sx, sy)) return { x: sx, y: sy };
    const step = 80;
    // Eight compass offsets per ring, expanding outward until a slot is clear.
    const dirs = [
      [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
    ] as const;
    for (let ring = 1; ring <= 16; ring++) {
      for (const [dx, dy] of dirs) {
        const cx = snapValue(sx + dx * step * ring, false);
        const cy = snapValue(sy + dy * step * ring, false);
        if (!occupied(cx, cy)) return { x: cx, y: cy };
      }
    }
    return { x: sx, y: sy }; // give up gracefully; overlap is better than a hang
  }

  /** Out of its rack, but still the same hardware: U height and 0U mount stay on the unit. */
  function unmountCommand(d: Device): Command {
    return new UpdateDeviceCommand(
      d.id,
      { rackId: d.rackId, ru: d.ru, side: d.side, bay: d.bay },
      { rackId: undefined, ru: undefined, side: undefined, bay: undefined },
    );
  }

  /** Rooms to show without racks, given these. */
  const emptyNow = (): string[] =>
    emptyRooms([...model.locations.values()], [...model.racks.values()], [...model.devices.values()]);

  /**
   * Racks moving between places, and what comes with it, as one step. A length NexMap
   * estimated says nothing once its cable runs between two rooms, so it goes. A room that
   * loses its last rack stays where it was in the row.
   */
  function commitPlaces(
    label: string,
    changes: {
      racks?: readonly RackPatch[];
      newRacks?: readonly Rack[];
      goneRacks?: readonly string[];
      newPlaces?: readonly Location[];
      places?: readonly { id: string; after: Partial<Location> }[];
      gone?: readonly string[];
      /** The rooms from left to right, where it is that what changes. */
      order?: readonly string[];
      /** Whatever else belongs to the step: gear, cables. */
      more?: readonly Command[];
      reindex?: boolean;
    },
  ): void {
    const pick = <T extends object>(from: T, like: Partial<T>): Partial<T> =>
      Object.fromEntries(Object.keys(like).map((k) => [k, from[k as keyof T]])) as Partial<T>;
    const racks = [...model.racks.values()];
    const locations = [...model.locations.values()];
    const rackPatch = new Map((changes.racks ?? []).map((p) => [p.id, p.after]));
    const placePatch = new Map((changes.places ?? []).map((p) => [p.id, p.after]));
    const goneRacks = new Set(changes.goneRacks);
    const gone = new Set(changes.gone);
    const before = rackAreas(racks, locations, emptyNow());
    const patched = <T extends { id: string }>(list: readonly T[], by: ReadonlyMap<string, Partial<T>>): T[] =>
      list.map((x) => ({ ...x, ...by.get(x.id) }));
    const racksAfter = patched<Rack>([...racks.filter((r) => !goneRacks.has(r.id)), ...(changes.newRacks ?? [])], rackPatch);
    let newPlaces = [...(changes.newPlaces ?? [])];
    const placesAfter = () => [...patched<Location>(locations.filter((l) => !gone.has(l.id)), placePatch), ...newPlaces];
    const mark = (place: Location, marks: RoomMarks) => {
      const extra = withMarks(place.extra, marks);
      if (placePatch.has(place.id) || model.locations.has(place.id)) placePatch.set(place.id, { ...placePatch.get(place.id), extra });
      else newPlaces = newPlaces.map((l) => (l.id === place.id ? { ...l, extra } : l));
    };
    const filled = new Set(rackAreas(racksAfter, placesAfter()).areas.map((a) => a.id));
    for (const a of before.areas) {
      if (a.id === null || a.racks.length === 0 || filled.has(a.id) || gone.has(a.id)) continue;
      const place = placesAfter().find((l) => l.id === a.id)!;
      // A building whose racks went to its rooms is no room of its own any more.
      if (place.kind !== 'room' && placesAfter().some((l) => l.parentId === a.id)) continue;
      mark(place, { kept: true });
    }
    // The rooms keep their order. Those without racks have only their own note of it.
    const order = changes.order ? [...changes.order] : before.areas.flatMap((a) => (a.id !== null && !gone.has(a.id) ? [a.id] : []));
    for (const l of newPlaces) if (roomMarks(l).at !== undefined) order.splice(roomMarks(l).at!, 0, l.id);
    const placed = placesAfter();
    const after = rackAreas(racksAfter, placed, emptyRooms(placed, racksAfter, [...model.devices.values()]));
    const shown = after.areas.flatMap((a) => (a.id === null ? [] : [a.id]));
    const known = new Set(order);
    const want = [...order.filter((id) => shown.includes(id)), ...shown.filter((id) => !known.has(id))];
    if (want.join() !== shown.join()) {
      for (const a of after.areas) {
        if (a.id !== null && a.racks.length === 0) mark(placed.find((l) => l.id === a.id)!, { at: want.indexOf(a.id) });
      }
    }
    // Gear said to be where its rack was comes along.
    const along = [...model.devices.values()].flatMap((d) => {
      const from = d.rackId && d.locationId ? model.racks.get(d.rackId)?.locationId : undefined;
      const to = d.rackId ? rackPatch.get(d.rackId) : undefined;
      return from && from === d.locationId && to && 'locationId' in to ? [new UpdateDeviceCommand(d.id, { locationId: from }, { locationId: to.locationId })] : [];
    });
    const lost = lostEstimates([...model.devices.values()], [...model.rackCables.values()], before, after);
    const cmds: Command[] = [
      ...newPlaces.map((l) => new AddLocationCommand(l)),
      ...(changes.newRacks ?? []).map((r) => new AddRackCommand({ ...r, ...rackPatch.get(r.id) })),
      ...[...placePatch].filter(([id]) => model.locations.has(id)).map(([id, to]) => new UpdateLocationCommand(id, pick(model.locations.get(id)!, to), to)),
      ...[...rackPatch].filter(([id]) => model.racks.has(id) && !goneRacks.has(id)).map(([id, to]) => new UpdateRackCommand(id, pick(model.racks.get(id)!, to), to)),
      ...along,
      ...lost.map((c) => new UpdateRackCableCommand(c.id, { lengthFt: c.lengthFt }, { lengthFt: undefined })),
      ...(changes.more ?? []),
      ...[...goneRacks].map((id) => new DeleteRackCommand(id)),
      ...[...gone].map((id) => new DeleteLocationCommand(id)),
    ];
    if (cmds.length === 0) return;
    history.commitCoalesceBoundary();
    commit(cmds.length === 1 ? cmds[0]! : transaction(label, cmds), { reindex: changes.reindex });
    history.commitCoalesceBoundary();
    get().runValidation();
    if (lost.length > 0) {
      set({ flash: `${count(lost.length, 'cable now runs', 'cables now run')} between rooms, so ${lost.length === 1 ? 'its' : 'their'} estimated length was removed. Measure the way ${lost.length === 1 ? 'it takes' : 'they take'}.` });
    }
  }

  /** What deleting racks takes along: their callouts go, their gear comes out of them. */
  function rackRemains(ids: readonly string[]): { more: Command[]; gear: Device[] } {
    const gone = new Set(ids);
    const callouts = [...model.objects.values()].filter((o) => o.kind === 'text' && o.rackScope && gone.has(o.rackScope)).map((o) => o.id);
    // Its gear stays, unplaced: a rackId naming no rack would hide it from every view.
    const gear = [...model.devices.values()].filter((d) => d.rackId && gone.has(d.rackId));
    return { more: [...(callouts.length > 0 ? [new DeleteCommand([], [], callouts)] : []), ...gear.map(unmountCommand)], gear };
  }

  /** A room's devices, rows and places on their way out of it, as everything but its racks goes. */
  function leaveRoom(roomId: string, label: string, racks: 'keep' | 'delete' | { to: string }, withNote: boolean): void {
    const room = model.locations.get(roomId);
    if (!room) return;
    const into = typeof racks === 'object' ? model.locations.get(racks.to) : undefined;
    if (typeof racks === 'object' && (!into || into.id === roomId || wouldCycle([...model.locations.values()], roomId, into.id))) return;
    const all = { locations: [...model.locations.values()], racks: [...model.racks.values()], devices: [...model.devices.values()], rackCables: [...model.rackCables.values()], links: [...model.links.values()] };
    const has = roomContents(all, roomId);
    // To another room everything goes as it stands, rows and all; else it goes to what is round this one.
    const target = into?.id ?? room.parentId;
    const rowIds = new Set(has.rows.map((l) => l.id));
    const goes = new Set([roomId, ...(into ? [] : rowIds)]);
    const places = [...has.rows.filter(() => into), ...has.places]
      .filter((l) => goes.has(l.parentId!))
      .map((l) => ({ id: l.id, after: { parentId: target } as Partial<Location> }));
    const more: Command[] = all.devices
      .filter((d) => d.locationId !== undefined && goes.has(d.locationId))
      .map((d) => new UpdateDeviceCommand(d.id, { locationId: d.locationId }, { locationId: target }));
    if (into && withNote && room.notes?.trim()) places.push({ id: into.id, after: { notes: [into.notes?.trim(), room.notes.trim()].filter(Boolean).join('\n') } });
    const ids = has.racks.map((r) => r.id);
    let patches: RackPatch[] = [];
    if (into) {
      const order = planPlaceRacks(all.racks, all.locations, ids, into.id, { keep: emptyNow() });
      const direct = new Set(has.racks.filter((r) => r.locationId === roomId).map((r) => r.id));
      patches = order.flatMap(({ id, after: { locationId: _, ...after } }) => {
        const to = { ...after, ...(direct.has(id) ? { locationId: into.id } : {}) };
        return Object.keys(to).length > 0 ? [{ id, after: to }] : [];
      });
    } else if (racks === 'keep') {
      patches = planPlaceRacks(all.racks, all.locations, ids, null, { keep: emptyNow() });
    }
    let kept = 0;
    if (racks === 'delete') {
      const free = get().deletable(has.gear.map((d) => d.id)).deviceIds;
      const freed = new Set(free);
      // Locked gear is not deleted, here as anywhere: it waits under Unplaced gear.
      const remains = rackRemains(ids);
      kept = remains.gear.length - free.length;
      settleRuleGuard();
      more.push(...remains.more);
      if (freed.size > 0) more.push(new DeleteCommand(free));
      set({ selection: new Set([...get().selection].filter((id) => !freed.has(id))), selectedPort: null });
    }
    commitPlaces(label, {
      racks: patches,
      places,
      more,
      goneRacks: racks === 'delete' ? ids : [],
      gone: [roomId, ...(into ? [] : rowIds)],
      reindex: racks === 'delete',
    });
    if (kept > 0) set({ flash: `${count(kept, 'locked unit was', 'locked units were')} not deleted. ${kept === 1 ? 'It is' : 'They are'} under Unplaced gear.` });
  }

  /** New racks with their gear, at the end of a room, as one step. */
  function commitCopies(label: string, made: { racks: Rack[]; devices: Device[]; cables: RackCable[] }, places: Location[], to: (r: Rack) => string | undefined): void {
    const locations = [...model.locations.values(), ...places];
    // Not in their room yet, or they would say where it stands: a new one says that itself.
    const racks = [...model.racks.values(), ...made.racks.map((r) => ({ ...r, locationId: undefined }))];
    const roomId = made.racks[0] ? to(made.racks[0]) : undefined;
    const patches = planPlaceRacks(racks, locations, made.racks.map((r) => r.id), roomId ?? null, { keep: [...emptyNow(), ...places.map((l) => l.id)] })
      .map((p) => {
        const own = made.racks.find((r) => r.id === p.id);
        return own ? { id: p.id, after: { ...p.after, locationId: to(own) } } : p;
      });
    commitPlaces(label, {
      newPlaces: places,
      newRacks: made.racks,
      racks: patches,
      more: [...made.devices.map((d) => new AddDeviceCommand(d)), ...made.cables.map((c) => new AddRackCableCommand(c))],
    });
    for (const d of made.devices) index.insert(d.id, deviceBox(d));
  }

  /** The room a choice stands for, and the place to make for it. */
  function roomFor(room: RoomChoice): { id: string | null; made: Location[] } {
    if ('id' in room) return { id: room.id !== null && model.locations.has(room.id) ? room.id : null, made: [] };
    const place = createLocation(room.name.trim(), 'room', { extra: withMarks(undefined, { kept: true }) });
    return { id: place.id, made: [place] };
  }
  const setMarks = (place: Location, marks: RoomMarks): { id: string; after: Partial<Location> } =>
    ({ id: place.id, after: { extra: withMarks(place.extra, marks) } });

  /** Generated content for a title-block / legend, from current project data. */
  function docBlockContent(role: 'title-block' | 'legend', rackId?: string): CalloutBlock[] {
    // YYYY-MM-DD of the last save. A project never saved still carries the seed date: use today.
    const { updatedAt } = model.project;
    const date = (updatedAt === SEED_DATE ? new Date().toISOString() : updatedAt).slice(0, 10);
    if (role === 'title-block') {
      const rack = rackId ? model.racks.get(rackId) : undefined;
      const deviceCount = rackId
        ? [...model.devices.values()].filter((d) => d.rackId === rackId).length
        : model.devices.size;
      // The rack's own placement, derived — never stored, so a rename upstream is
      // reflected the next time the block is regenerated.
      const locationPath = rack
        ? locationPathOf([...model.locations.values()], rack.locationId)
        : '';
      return titleBlockBlocks({
        projectName: model.project.name,
        rackName: rack?.name,
        date,
        ...(locationPath ? { location: locationPath } : {}),
        deviceCount,
      });
    }
    const cables = rackId
      ? [...model.rackCables.values()].filter(
          (c) => model.devices.get(c.aEnd.deviceId)?.rackId === rackId,
        )
      : [...model.rackCables.values()];
    return legendBlocks(legendEntries(cables.map((c) => {
      const kind = cableFacts(c, deviceOf).kind;
      return { ...c, ...(kind ? { kindName: kindName(kind) } : {}) };
    })));
  }

  /** Create + place a generated document-block callout (column for a rack, else free). */
  function addDocBlock(role: 'title-block' | 'legend', rackId?: string): string {
    const blocks = docBlockContent(role, rackId);
    const width = role === 'legend' ? 240 : 220;
    const height =
      calloutRowsOrPlaceholder(blocks, 14).reduce((s, r) => s + r.size * 1.25, 0) + 12;
    let x = 60;
    let y = 60;
    if (rackId) {
      x = bayOrigin().x + BAY_W + 40;
      y = bayOrigin().y;
      for (const o of model.objects.values()) {
        if (o.kind === 'text' && o.rackScope === rackId) y = Math.max(y, o.y + o.height + 12);
      }
    }
    const obj = createTextObject(x, y, firstLayerId(), {
      width,
      height,
      blocks,
      role,
      ...(rackId ? { rackScope: rackId } : {}),
    });
    history.dispatch(new AddObjectCommand(obj), model);
    if (!rackId) index.insert(obj.id, objBox(obj)); // free callouts join the flat index
    history.commitCoalesceBoundary();
    set({
      rev: get().rev + 1,
      selection: new Set([obj.id]),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
    });
    return obj.id;
  }

  /** The ids the view leaves out: gear that is only in a rack, and all but the open site. */
  function outOfView(): ReadonlySet<string> {
    const { rev, hideRackOnly } = get();
    if (!hideRackOnly && !outsideSite) return NOTHING;
    const by = `${hideRackOnly}|${get().openedSite?.level}|${get().openedSite?.key}`;
    if (unseen?.rev === rev && unseen.by === by) return unseen.ids;
    const ids = new Set(outsideSite);
    if (hideRackOnly) for (const d of model.devices.values()) if (belongs(d) === 'rack') ids.add(d.id);
    for (const l of model.links.values()) if (ids.has(l.sourceId) || ids.has(l.targetId)) ids.add(l.id);
    unseen = { rev, by, ids };
    return ids;
  }
  const onCanvas = (e: { id: string; layerId: string }) => get().isLayerVisible(e.layerId) && !outOfView().has(e.id);
  /** Another project, or none of its sites open. */
  const wholeDesign = () => {
    outsideSite = null;
    unseen = null;
    return { openedSite: null, hideRackOnly: false, siteLevel: null } as const;
  };
  /** Drawn again, and the design is what it was: nothing to save. */
  const viewOnly = () => ({ rev: get().rev + 1, docRevision: get().docRevision });
  /** Something the view hides is asked for by name: show it. */
  function bringIntoView(ids: readonly string[]): Partial<ProjectStore> {
    const out = ids.filter((id) => outOfView().has(id));
    if (out.length === 0) return {};
    const rack = out.some((id) => {
      const l = model.links.get(id);
      return [id, l?.sourceId, l?.targetId].some((x) => x && model.devices.has(x) && belongs(model.devices.get(x)!) === 'rack');
    });
    const beyond = outsideSite && out.some((id) => outsideSite!.has(id) || model.links.has(id));
    if (beyond) outsideSite = null;
    unseen = null;
    return { ...viewOnly(), ...(beyond ? { openedSite: null } : {}), ...(rack && get().hideRackOnly ? { hideRackOnly: false } : {}) };
  }

  function commit(command: Command, opts: { reindex?: boolean } = {}): void {
    history.dispatch(command, model);
    if (opts.reindex) rebuildIndex();
    set({
      rev: get().rev + 1,
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
    });
  }

  /**
   * Paste a cut back as a move (#51). Returns false — leaving the paste to the copy
   * path — once any cut entity is back in the project (the move already landed, or
   * the cut was undone): re-adding those ids would clash, and a second set of the
   * same addresses is a copy's job, which drops them.
   *
   * The entities land as they were cut, where they were cut from. Links and cables
   * come back when both their ends exist; into ANOTHER project only those inside
   * the cut do, since an outside id there names a different device. A crossing
   * link whose outside port was removed meanwhile keeps the link, not the stale
   * port ref; a cable needs both ports. A layer or rack that's gone falls back to
   * the first layer / the unplaced tray, as does a rack slot taken meanwhile.
   */
  function pasteCut(cut: NonNullable<typeof cutPayload>): boolean {
    const back = (id: string) => model.devices.has(id) || model.objects.has(id) || model.links.has(id);
    if (cut.movables.some((m) => back(m.id)) || cut.links.some((l) => back(l.id))) return false;
    if (cut.movables.length === 0 && cut.links.length === 0) return false;
    const sameProject = cut.projectId === model.project.id;
    const layerOf = (id: string) => (model.layers.has(id) ? id : firstLayerId());
    const cutIds = new Set(cut.movables.map((m) => m.id));

    const devices: Device[] = [];
    const objects: CanvasObject[] = [];
    for (const m of cut.movables) {
      if (m.kind !== 'device') {
        objects.push({ ...m, layerId: layerOf(m.layerId) });
        continue;
      }
      let d: Device = { ...m, layerId: layerOf(m.layerId) };
      const rack = d.rackId != null ? model.racks.get(d.rackId) : undefined;
      if (
        d.rackId != null &&
        (!rack || !canFit(rack, [...model.devices.values(), ...devices], slotOf(d), d.id).ok)
      ) {
        d = { ...d, rackId: undefined, ru: undefined, mount: undefined, side: undefined, bay: undefined };
      }
      devices.push(d);
    }

    const pasted = new Map(devices.map((d) => [d.id, d]));
    const deviceOf = (id: string) => pasted.get(id) ?? model.devices.get(id);
    const hasPort = (deviceId: string, ifaceId: string | undefined) =>
      ifaceId != null && (deviceOf(deviceId)?.interfaces ?? []).some((i) => i.id === ifaceId);
    const reachable = (a: string, b: string) =>
      !!deviceOf(a) && !!deviceOf(b) && (sameProject || (cutIds.has(a) && cutIds.has(b)));

    const links: Link[] = [];
    for (const l of cut.links) {
      if (!reachable(l.sourceId, l.targetId)) continue;
      let next: Link = { ...l, layerId: layerOf(l.layerId) };
      if (next.sourceIfaceId != null && !hasPort(next.sourceId, next.sourceIfaceId))
        next = { ...next, sourceIfaceId: undefined };
      if (next.targetIfaceId != null && !hasPort(next.targetId, next.targetIfaceId))
        next = { ...next, targetIfaceId: undefined };
      links.push(next);
    }
    const cables = cut.cables.filter(
      (c) =>
        !model.rackCables.has(c.id) &&
        reachable(c.aEnd.deviceId, c.bEnd.deviceId) &&
        hasPort(c.aEnd.deviceId, c.aEnd.ifaceId) &&
        hasPort(c.bEnd.deviceId, c.bEnd.ifaceId),
    );

    history.dispatch(
      transaction('Paste', [
        ...devices.map((d) => new AddDeviceCommand(d)),
        ...objects.map((o) => new AddObjectCommand(o)),
        ...links.map((l) => new AddLinkCommand(l)),
        ...cables.map((c) => new AddRackCableCommand(c)),
      ]),
      model,
    );
    for (const d of devices) index.insert(d.id, deviceBox(d));
    for (const o of objects) index.insert(o.id, objBox(o));
    history.commitCoalesceBoundary();
    set({
      rev: get().rev + 1,
      selection: new Set([...devices, ...objects].map((m) => m.id)),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
    });
    return true;
  }

  /**
   * Change the declared rules as one undoable step (⌘Z / ⌘⇧Z cover rules like any
   * edit). `label` names the step: "Declare …", "Retract …", "Change …".
   */
  function commitRules(label: string, after: Partial<RulesState>): void {
    const before: RulesState = {
      invariants: get().invariantsEnabled,
      customRules: get().customRules,
      enforced: get().rulesEnforced,
    };
    const invariants = after.invariants ?? before.invariants;
    const customRules = after.customRules ?? before.customRules;
    // A pending edit is judged under the rules it was made under, not the new ones.
    history.commitCoalesceBoundary();
    judgePendingEdit();
    // A rule that's no longer declared can't stay enforced.
    const declared = new Set([...invariants, ...customRules.map((r) => r.id)]);
    const enforced = new Set([...(after.enforced ?? before.enforced)].filter((id) => declared.has(id)));
    const next: RulesState = { invariants, customRules, enforced };
    history.commitCoalesceBoundary();
    history.dispatch(new SetRulesCommand(label, before, next, writeRules), model);
    history.commitCoalesceBoundary();
    set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo });
  }

  /** The rules command's writer: rules change the document (schema v6+) → dirty. */
  function writeRules(r: RulesState): void {
    set({
      invariantsEnabled: new Set(r.invariants),
      customRules: [...r.customRules],
      rulesEnforced: new Set(r.enforced),
      dirty: true,
    });
  }

  /** Identity of the declared rule set (rules are immutable; add/remove changes ids). */
  function declaredKey(): string {
    // min is part of a rule's identity here: tightening one is a rule change, not an edit.
    return `${[...get().invariantsEnabled].sort().join(',')}|${get()
      .customRules.map((r) => `${r.id}:${r.min}`)
      .join(',')}`;
  }

  /**
   * Rule guard. Once an edit settles (not mid-typing), compare the declared rules'
   * verdict with the last settled one: rules that held and now don't get a banner
   * naming the step ("That edit broke …. ⌘Z puts it back."). Declaring or retracting
   * a rule, or opening another document, re-baselines silently. A guard banner whose
   * rules all hold again (the typo got finished) clears itself.
   */
  function guardRules(violations: readonly InvariantViolation[]): {
    flash?: string | null;
    /** Take back everything since this checkpoint: it broke an enforced rule. */
    revert?: { pushes: number; travels: number };
    /** If it can't be taken back (history moved another way): warn instead, and re-baseline. */
    unblocked?: { flash: string; ids: string[] };
  } {
    const broken = new Set(violations.map((v) => v.id));
    if (!history.editOpen) {
      const key = declaredKey();
      const prev = ruleGuard;
      ruleGuard = { key, epoch: history.epoch, seq: history.seq, broken, cp: history.checkpoint() };
      if (prev && prev.key === key && prev.epoch === history.epoch && prev.seq !== history.seq) {
        const broke = violations.filter((v) => !prev.broken.has(v.id));
        // Enforced rules hold the line against forward edits; an undo/redo is time
        // travel the user asked for, so it only warns.
        const enforced = broke.filter((v) => get().rulesEnforced.has(v.id));
        if (enforced.length > 0 && history.last.kind === 'do') {
          // The new baseline (already set) only stands if the revert fails; runValidation
          // puts `prev` back once the edit is taken back.
          return {
            flash: blockedMessage(enforced, history.last),
            revert: prev.cp,
            unblocked: { flash: brokeMessage(broke, history.last), ids: broke.map((v) => v.id) },
          };
        }
        if (broke.length > 0) {
          const text = brokeMessage(broke, history.last);
          guardFlash = { text, ids: broke.map((v) => v.id) };
          return { flash: text };
        }
      }
    }
    if (guardFlash && get().flash === guardFlash.text && guardFlash.ids.every((id) => !broken.has(id))) {
      guardFlash = null;
      return { flash: null };
    }
    return {};
  }

  /** Put copies of `source` beside the originals, selected, as one undo step. */
  function addCopies(
    label: string,
    source: { movables: Array<Device | CanvasObject>; links: Link[] },
    offset: number,
    layerOf: (layerId: string) => string,
  ): void {
    const names = [...model.devices.values()].map((d) => d.name);
    const taken = new Set(names.map((n) => n.trim().toLowerCase()));
    const made: string[] = [];
    const copies = cloneSelection(source, {
      offset,
      layerOf,
      clone: cloneMovable,
      nameOf: (d) => {
        const free = !taken.has(d.name.trim().toLowerCase());
        const name = nextNameLike(free ? d.name : nameForNew(d, () => d.name, made), taken);
        made.push(name);
        return name;
      },
    });
    const movables = remapCloneGroups(copies.movables);
    history.dispatch(
      transaction(label, [
        ...movables.map((c) => (c.kind === 'device' ? new AddDeviceCommand(c) : new AddObjectCommand(c))),
        ...copies.links.map((l) => new AddLinkCommand(l)),
      ]),
      model,
    );
    for (const c of movables) index.insert(c.id, c.kind === 'device' ? deviceBox(c) : objBox(c));
    history.commitCoalesceBoundary();
    const n = copies.addressesLeft;
    set({
      rev: get().rev + 1,
      selection: new Set(movables.map((c) => c.id)),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
      ...(n > 0
        ? { flash: `Copied without IP addresses: ${n === 1 ? 'the copy needs its own' : `${n} copies need their own`}.` }
        : {}),
    });
  }

  /**
   * A new device's name: the declared naming standard's next free name ("FW-4") when
   * one covers it, else `fallback()`. `extra` reserves names for devices being made
   * in the same step (Harden's twins).
   */
  function nameForNew(
    device: { type: string; role?: string },
    fallback: () => string,
    extra: readonly string[] = [],
  ): string {
    const taken = [...[...model.devices.values()].map((d) => d.name), ...extra];
    return nextStandardName(get().customRules, device, taken) ?? fallback();
  }

  /**
   * "Held up by", cached. It's quadratic for the SPOF rule and depends only on the
   * rules, each device's type, role and name, and which devices are linked — not on
   * positions or addresses — so dragging or re-addressing reuses the last answer.
   */
  function supportsFor(ctx: InvariantContext, brokenNow: ReadonlySet<string>): Map<string, RuleSupport[]> {
    const rules = { invariants: get().invariantsEnabled, customRules: get().customRules };
    if (rules.invariants.size === 0 && rules.customRules.length === 0) return new Map();
    const key = [
      [...rules.invariants].sort().join(','),
      rules.customRules.map((r) => `${r.id}:${r.kind}:${r.fromRole}:${r.toRole}:${r.min}`).join(','),
      ctx.devices.map((d) => `${d.id}:${d.type}:${d.role ?? ''}:${d.name}`).join('|'),
      ctx.links.map((l) => `${l.sourceId}>${l.targetId}`).join('|'),
    ].join('#');
    if (supportsCache?.key === key) return supportsCache.value;
    const value = computeRuleSupports(ctx, rules, brokenNow);
    supportsCache = { key, value };
    return value;
  }

  /** The design the rules are checked against (see `ruleContext`). */
  function ruleCtx(of: ModelState = model): InvariantContext {
    return {
      devices: [...of.devices.values()],
      links: [...of.links.values()],
      subnets: [...of.subnets.values()],
      rackCables: [...of.rackCables.values()],
    };
  }

  /**
   * Judge an edit the rule guard hasn't seen yet (still inside the 300 ms
   * validation debounce) before anything re-baselines it — otherwise an edit that
   * broke an enforced rule could slip into the baseline unchecked.
   */
  function judgePendingEdit(): void {
    if (ruleGuard && ruleGuard.epoch === history.epoch && ruleGuard.seq !== history.seq && !history.editOpen) {
      get().runValidation();
    }
  }

  /** Settle the guard on the current design without a banner (before a step that reports itself). */
  function settleRuleGuard(): void {
    judgePendingEdit();
    const ctx = ruleCtx();
    const declared = { invariants: get().invariantsEnabled, customRules: get().customRules };
    ruleGuard = {
      key: declaredKey(),
      epoch: history.epoch,
      seq: history.seq,
      broken: new Set(evaluateDeclared(ctx, declared).map((v) => v.id)),
      cp: history.checkpoint(),
    };
  }

  /**
   * Restore an authored placement rule: move each offending device's management IP
   * into the rule's subnet, in one undoable step. 0 for any other id. Refuses (and
   * says why) when the subnet ref names no subnet or several.
   */
  function restorePlacement(id: string): number {
    const rule = get().customRules.find((r) => r.id === id);
    if (rule?.kind !== 'placement') return 0;
    const devices = [...model.devices.values()];
    const subnets = [...model.subnets.values()];
    const plan = planPlacement(rule, devices, subnets);
    // A VLAN rule's layer-2 half: ports that put the role on another VLAN get retagged.
    const retags = planPortRetag(rule, devices, [...model.links.values()], [...model.rackCables.values()]);
    const label = customRuleLabel(rule);
    const problem = plan.unplaced.length > 0 ? (placementTargetProblem(rule.subnet, subnets) ?? 'the subnet is full') : null;
    if (plan.assignments.length === 0 && retags.length === 0) {
      if (problem) set({ flash: `Couldn’t restore ${label} — ${problem}.` });
      return 0;
    }
    const cmds: Command[] = plan.assignments.map((a) => {
      const d = model.devices.get(a.deviceId)!;
      return new UpdateDeviceCommand(a.deviceId, { managementIp: d.managementIp }, { managementIp: a.ip });
    });
    // Interface tags are a device's `interfaces` array: one update per device.
    const ifaceTags = new Map<string, Map<string, number>>();
    for (const { tag, vlan } of retags) {
      if ('linkId' in tag.on) {
        const l = model.links.get(tag.on.linkId)!;
        cmds.push(new UpdateLinkCommand(l.id, { vlan: l.vlan }, { vlan: String(vlan) }));
      } else {
        const m = ifaceTags.get(tag.on.deviceId) ?? ifaceTags.set(tag.on.deviceId, new Map()).get(tag.on.deviceId)!;
        m.set(tag.on.ifaceId, vlan);
      }
    }
    for (const [deviceId, tags] of ifaceTags) {
      const existing = model.devices.get(deviceId)!.interfaces ?? [];
      const next = existing.map((i) => (tags.has(i.id) ? { ...i, vlan: tags.get(i.id)! } : i));
      cmds.push(new UpdateDeviceCommand(deviceId, { interfaces: existing }, { interfaces: next }));
    }
    history.dispatch(transaction(`Restore: ${label}`, cmds), model);
    history.commitCoalesceBoundary();
    const n = plan.assignments.length;
    const parts: string[] = [];
    if (n > 0) {
      parts.push(`Re-addressed ${n} device${n === 1 ? '' : 's'} into ${placementTargetName(rule.subnet, subnets)}`);
    }
    if (retags.length > 0) {
      const where = retags.slice(0, 2).map((r) => r.tag.where).join(', ');
      const more = retags.length > 2 ? ` and ${retags.length - 2} more` : '';
      const verb = n > 0 ? 'retagged' : 'Retagged';
      parts.push(`${verb} ${retags.length} port${retags.length === 1 ? '' : 's'} to VLAN ${retags[0]!.vlan} (${where}${more})`);
    }
    const left = plan.unplaced.length;
    const leftNote = left > 0 ? ` — ${left} not re-addressed: ${problem}` : '';
    set({
      rev: get().rev + 1,
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
      flash: `${parts.join(' and ')}${leftNote}.`,
    });
    get().runValidation();
    return n + retags.length;
  }

  /**
   * Build twins (not yet dispatched): each a copy of `src` — type and role, never the
   * IP (a duplicate address is a real error) — placed beside it, nudged clear of the
   * others in this batch, and wired to `neighborIds`. Shared by the SPOF fix and the
   * count-rule restore so both make the same kind of backup.
   */
  function buildTwins(steps: readonly { src: Device; neighborIds: readonly string[] }[]): {
    cmds: Command[];
    twins: Device[];
  } {
    const layer = firstLayerId();
    const { width: W, height: H } = DEFAULT_DEVICE_SIZE;
    const GAP = W + 40;
    const cmds: Command[] = [];
    const twins: Device[] = [];
    // Twins placed this batch aren't in the model yet, so freeSpotNear (which only
    // avoids committed devices) can't see them — track their boxes and nudge clear.
    const reserved: { x: number; y: number }[] = [];
    for (const { src, neighborIds } of steps) {
      let c = freeSpotNear({ x: src.x + src.width / 2 + 128, y: src.y + src.height / 2 });
      for (
        let guard = 0;
        guard < 48 && reserved.some((r) => Math.abs(r.x - c.x) < GAP && Math.abs(r.y - c.y) < H + 24);
        guard++
      ) {
        c = freeSpotNear({ x: c.x + GAP, y: c.y });
      }
      reserved.push(c);
      const name = nameForNew(
        src,
        () =>
          uniqueName(src.name.trim() || defaultDeviceName(src.type), [
            ...[...model.devices.values()].map((d) => d.name),
            ...twins.map((t) => t.name),
          ]),
        twins.map((t) => t.name),
      );
      const twin = createDevice(src.type, c.x - W / 2, c.y - H / 2, layer, {
        name,
        ...(src.role ? { role: src.role } : {}),
      });
      twins.push(twin);
      cmds.push(new AddDeviceCommand(twin));
      for (const nId of neighborIds) cmds.push(new AddLinkCommand(newLink(twin.id, nId, layer)));
    }
    return { cmds, twins };
  }

  /**
   * Restore an authored naming rule: rename each offender to the template with the
   * next free number, in reading order (see planNaming), in one undoable step. 0 for
   * any other id. Refuses, and says why, when the template has no single `#` to fill
   * in (a `*`, or several `#`).
   */
  function restoreNaming(id: string): number {
    const rule = get().customRules.find((r) => r.id === id);
    if (rule?.kind !== 'naming') return 0;
    const label = customRuleLabel(rule);
    if (!namingCanGenerate(rule.pattern)) {
      set({ flash: `Couldn’t restore ${label} — Conductor can only fill in one “#” (no “*”), so rename these yourself.` });
      return 0;
    }
    const plan = planNaming(rule, [...model.devices.values()]);
    if (plan.renames.length === 0) return 0;
    const cmds: Command[] = plan.renames.map((r) => {
      const d = model.devices.get(r.deviceId)!;
      return new UpdateDeviceCommand(r.deviceId, { name: d.name }, { name: r.name });
    });
    history.dispatch(transaction(`Restore: ${label}`, cmds), model);
    history.commitCoalesceBoundary();
    const n = plan.renames.length;
    const shown = plan.renames.slice(0, 3).map((r) => r.name).join(', ');
    set({
      rev: get().rev + 1,
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
      flash: `Renamed ${n} device${n === 1 ? '' : 's'} to fit “${rule.pattern}”: ${shown}${n > 3 ? ', …' : ''}.`,
    });
    get().runValidation();
    return n;
  }

  /**
   * Restore an authored count rule: copy the best-connected counted device until
   * there are enough (see planCount), in one undoable step. 0 for any other id.
   * Refuses, and says why, when there's nothing to copy yet.
   */
  function restoreCount(id: string): number {
    const rule = get().customRules.find((r) => r.id === id);
    if (rule?.kind !== 'count') return 0;
    const plan = planCount(rule, [...model.devices.values()], [...model.links.values()]);
    const label = customRuleLabel(rule);
    const src = plan.sourceId ? model.devices.get(plan.sourceId) : undefined;
    if (!src) {
      if (plan.copies > 0) {
        set({ flash: `Couldn’t restore ${label} — there’s no “${rule.fromRole.trim()}” to copy yet. Add one first.` });
      }
      return 0;
    }
    const { cmds, twins } = buildTwins(
      Array.from({ length: plan.copies }, () => ({ src, neighborIds: plan.neighborIds })),
    );
    history.dispatch(transaction(`Restore: ${label}`, cmds), model);
    for (const t of twins) index.insert(t.id, deviceBox(t));
    history.commitCoalesceBoundary();
    const n = twins.length;
    set({
      rev: get().rev + 1,
      selection: new Set(twins.map((t) => t.id)),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      dirty: true,
      flash: `Added ${n} “${rule.fromRole.trim()}” (cop${n === 1 ? 'y' : 'ies'} of ${src.name.trim() || src.type}, wired the same; unaddressed).`,
    });
    get().runValidation();
    return n;
  }

  return {
    rev: 0,
    selection: new Set<string>(),
    selectedPort: null,
    issues: [],
    showHealth: false,
    setShowHealth(on) {
      if (get().showHealth !== on) set({ showHealth: on });
    },
    invariantsEnabled: new Set<string>(),
    customRules: [],
    rulesEnforced: new Set<string>(),
    ruleCheckRev: 0,
    invariantViolations: [],
    ruleSupports: new Map(),
    health: {
      issues: [],
      score: 100,
      spofIds: [],
      componentCount: 0,
      scanDerived: false,
      criticalLinkPairs: [],
      conflictLinkIds: [],
    },
    canUndo: false,
    canRedo: false,
    dirty: false,
    docIdentity: 0,
    docRevision: 0,
    sample: false,
    readOnly: false,
    mode: 'select',
    projection: 'flat',
    flowMode: false,
    flowFailed: [],
    flowTarget: null,
    projectName: model.project.name,
    activeLayerId: firstLayerId(),
    activeViewId: null,
    cameraTick: 0,
    frameTick: 0,
    hideRackOnly: false,
    openedSite: null,
    siteLevel: null,
    focusTarget: null,
    focusTick: 0,
    revealIds: [],
    revealTick: 0,
    flash: null,

    setFlash(message) {
      set({ flash: message });
    },

    addDeviceAt(type, x, y) {
      const standard = nextStandardName(get().customRules, { type }, [...model.devices.values()].map((d) => d.name));
      const device = createDevice(type, x, y, firstLayerId(), standard ? { name: standard } : {});
      history.dispatch(new AddDeviceCommand(device), model);
      index.insert(device.id, deviceBox(device));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return device.id;
    },

    addText(x, y) {
      const obj = createTextObject(x, y, firstLayerId());
      history.dispatch(new AddObjectCommand(obj), model);
      index.insert(obj.id, objBox(obj));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([obj.id]),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return obj.id;
    },

    annotateRack(rackId, side) {
      const rack = model.racks.get(rackId);
      if (!rack) return 0;
      // Only devices on the visible face — a leader can't reach a device the
      // elevation isn't currently showing.
      const devices = [...model.devices.values()].filter(
        (d) =>
          d.rackId === rackId &&
          d.ru != null &&
          (side == null || (d.side ?? 'front') === side),
      );
      const existing = [...model.objects.values()].filter(
        (o): o is TextObject => o.kind === 'text' && o.rackScope === rackId,
      );
      const anchored = new Set(
        existing.map((o) => (o.anchor?.type === 'device' ? o.anchor.id : null)).filter(Boolean),
      );
      // Top of the drawing first; skip already-annotated devices.
      const down = rack && isBracket(rack) ? -1 : 1;
      const todo = devices
        .filter((d) => !anchored.has(d.id))
        .sort((a, b) => down * ((b.ru ?? 0) - (a.ru ?? 0)));
      if (todo.length === 0) return 0;

      const colX = bayOrigin().x + BAY_W + 40;
      const W = 220;
      const H = 40;
      const GAP = 12;
      // Continue below the lowest existing callout in the column (no overlaps).
      let y = bayOrigin().y;
      for (const o of existing) y = Math.max(y, o.y + o.height + GAP);

      const cmds = todo.map((d) => {
        const blocks: CalloutBlock[] = [{ kind: 'heading', spans: [{ text: d.name }] }];
        const vm = [d.vendor, d.model].filter(Boolean).join(' ');
        if (vm) blocks.push({ kind: 'subheading', spans: [{ text: vm }] });
        const obj = createTextObject(colX, y, firstLayerId(), {
          width: W,
          height: H,
          blocks,
          rackScope: rackId,
          anchor: { type: 'device', id: d.id },
          leader: { ...DEFAULT_LEADER },
        });
        y += H + GAP;
        return new AddObjectCommand(obj);
      });
      commit(transaction('Annotate devices', cmds));
      history.commitCoalesceBoundary();
      return cmds.length;
    },

    addTitleBlock(rackId) {
      return addDocBlock('title-block', rackId);
    },
    addLegend(rackId) {
      return addDocBlock('legend', rackId);
    },
    regenerateDocBlock(id) {
      const o = model.objects.get(id);
      if (!o || o.kind !== 'text' || !o.role) return;
      const blocks = docBlockContent(o.role, o.rackScope);
      commit(new UpdateObjectCommand(id, { blocks: o.blocks }, { blocks }));
      history.commitCoalesceBoundary();
    },

    addShape(x, y, width, height) {
      const obj = createShapeObject(x, y, width, height, firstLayerId(), {
        label: 'Zone',
      });
      history.dispatch(new AddObjectCommand(obj), model);
      index.insert(obj.id, objBox(obj));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([obj.id]),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return obj.id;
    },

    addImage(href, width, height) {
      // Only an embedded image (a data:image/… URI) may enter the document: a
      // remote source would be fetched by whoever opens an export of it.
      if (!isSafeImageHref(href)) {
        set({ flash: 'That image could not be added — only images stored in the file itself are allowed.' });
        return '';
      }
      // Cap absurd dimensions; underlays render at the back via z=-1000.
      const w = Math.min(width, 4000);
      const h = Math.min(height, 4000);
      const obj = createImageObject(40, 40, w, h, firstLayerId(), href);
      history.dispatch(new AddObjectCommand(obj), model);
      index.insert(obj.id, objBox(obj));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([obj.id]),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return obj.id;
    },

    updateObject(id, before, after) {
      commit(new UpdateObjectCommand(id, before, after));
    },

    getObject(id) {
      return model.objects.get(id);
    },

    objectsAll() {
      return [...model.objects.values()];
    },

    beginDrag() {
      dirtyBeforeDrag = get().dirty;
      const origins = new Map<string, { x: number; y: number }>();
      for (const id of get().selection) {
        const m = movable(id);
        // Locked entities and entities on a locked layer don't move.
        if (m && !m.locked && !model.layers.get(m.layerId)?.locked) {
          origins.set(id, { x: m.x, y: m.y });
        }
      }
      dragOrigins = origins;

      // Links whose BOTH endpoints move translate rigidly: remember their waypoint
      // origins so dragTo can carry the bends along with the group. (Single-endpoint
      // links are skipped here, so they reshape as the moved end follows its node.)
      const linkWp = new Map<
        string,
        { origins: { x: number; y: number }[]; sourceId: string }
      >();
      for (const l of model.links.values()) {
        if (!l.waypoints?.length) continue;
        if (origins.has(l.sourceId) && origins.has(l.targetId)) {
          linkWp.set(l.id, {
            origins: l.waypoints.map((p) => ({ x: p.x, y: p.y })),
            sourceId: l.sourceId,
          });
        }
      }
      dragLinkWaypoints = linkWp;
    },

    dragTo(dx, dy, suspendSnap, scale = 1) {
      if (!dragOrigins) return;
      // Settings can turn grid snapping off; lining up with neighbours still works.
      const freeGrid = suspendSnap || !getSetting('snapToGrid');

      // Alignment snapping: nudge the whole selection so its closest edge/center
      // lands on a nearby static object's edge/center. Skipped when snap is
      // suspended (Alt). Falls back to grid snap on any axis that didn't align.
      let adjX: number | null = null;
      let adjY: number | null = null;
      alignGuides = [];
      if (!suspendSnap && dragOrigins.size > 0) {
        // Proposed (unsnapped) bounding box of the dragged selection.
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [id, origin] of dragOrigins) {
          const m = movable(id);
          if (!m) continue;
          const x = origin.x + dx;
          const y = origin.y + dy;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x + m.width);
          maxY = Math.max(maxY, y + m.height);
        }
        if (Number.isFinite(minX)) {
          const moving = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
          const threshold = 6 / scale; // ~6 screen px regardless of zoom
          const margin = threshold + 8;
          const near = index.query({
            x: moving.x - margin,
            y: moving.y - margin,
            width: moving.width + margin * 2,
            height: moving.height + margin * 2,
          });
          const statics: Box[] = [];
          for (const id of near) {
            if (dragOrigins.has(id)) continue;
            const m = movable(id);
            if (m) statics.push({ x: m.x, y: m.y, width: m.width, height: m.height });
          }
          const snap = computeAlignSnap(moving, statics, threshold);
          adjX = snap.adjX;
          adjY = snap.adjY;
          alignGuides = snap.guides;

          // Equal-spacing snap on any axis edge-alignment didn't already claim. Uses a
          // wider neighbor set since spacing references can be farther than the edge margin.
          if (adjX === null || adjY === null) {
            const wide = 600 / scale;
            const spacingStatics: Box[] = [];
            for (const id of index.query({
              x: moving.x - wide,
              y: moving.y - wide,
              width: moving.width + wide * 2,
              height: moving.height + wide * 2,
            })) {
              if (dragOrigins.has(id)) continue;
              const m = movable(id);
              if (m) spacingStatics.push({ x: m.x, y: m.y, width: m.width, height: m.height });
            }
            const spacing = computeSpacingSnap(moving, spacingStatics, threshold);
            if (adjX === null) adjX = spacing.adjX;
            if (adjY === null) adjY = spacing.adjY;
          }
        }
      }

      for (const [id, origin] of dragOrigins) {
        const x =
          adjX !== null ? origin.x + dx + adjX : snapValue(origin.x + dx, freeGrid);
        const y =
          adjY !== null ? origin.y + dy + adjY : snapValue(origin.y + dy, freeGrid);
        const d = model.devices.get(id);
        if (d) {
          model.devices.set(id, { ...d, x, y });
          index.update(id, { x, y, width: d.width, height: d.height });
          continue;
        }
        const o = model.objects.get(id);
        if (o) {
          model.objects.set(id, { ...o, x, y });
          index.update(id, { x, y, width: o.width, height: o.height });
        }
      }

      // Carry waypoints of fully-grouped links by the same net delta their source
      // node moved, so the connector stays rigid relative to the group.
      if (dragLinkWaypoints) {
        for (const [linkId, info] of dragLinkWaypoints) {
          const link = model.links.get(linkId);
          const srcOrigin = dragOrigins.get(info.sourceId);
          const srcDev = model.devices.get(info.sourceId);
          if (!link || !srcOrigin || !srcDev) continue;
          const ndx = srcDev.x - srcOrigin.x;
          const ndy = srcDev.y - srcOrigin.y;
          model.links.set(linkId, {
            ...link,
            waypoints: info.origins.map((p) => ({ x: p.x + ndx, y: p.y + ndy })),
          });
        }
      }

      set({ rev: get().rev + 1, dirty: true });
    },

    alignGuides() {
      return alignGuides;
    },

    beginResize(id) {
      dirtyBeforeResize = get().dirty;
      const o = model.objects.get(id);
      if (!o || o.locked || model.layers.get(o.layerId)?.locked) {
        resizeOrig = null;
        return;
      }
      resizeOrig = { id, box: { x: o.x, y: o.y, width: o.width, height: o.height } };
    },

    resizeTo(box) {
      if (!resizeOrig) return;
      const o = model.objects.get(resizeOrig.id);
      if (!o) return;
      model.objects.set(o.id, { ...o, ...box });
      index.update(o.id, box);
      set({ rev: get().rev + 1, dirty: true });
    },

    endResize() {
      if (!resizeOrig) return;
      const orig = resizeOrig.box;
      const o = model.objects.get(resizeOrig.id);
      resizeOrig = null;
      if (!o) return;
      const cur = { x: o.x, y: o.y, width: o.width, height: o.height };
      if (
        cur.x === orig.x &&
        cur.y === orig.y &&
        cur.width === orig.width &&
        cur.height === orig.height
      ) {
        return; // nothing changed
      }
      // Model already holds `cur`; record before=orig, after=cur for undo.
      history.dispatch(new UpdateObjectCommand(o.id, orig, cur), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    cancelResize() {
      // Abort path (Escape / pointercancel mid-resize): restore the original
      // box, record nothing.
      if (!resizeOrig) return;
      const { id, box } = resizeOrig;
      resizeOrig = null;
      const o = model.objects.get(id);
      if (!o) return;
      model.objects.set(id, { ...o, ...box });
      index.update(id, { x: box.x, y: box.y, width: box.width, height: box.height });
      set({ rev: get().rev + 1, dirty: dirtyBeforeResize });
    },

    endDrag() {
      alignGuides = [];
      if (!dragOrigins) return;
      // Commit the net move of each entity as ONE atomic history entry.
      const moves: Command[] = [];
      for (const [id, origin] of dragOrigins) {
        const m = movable(id);
        if (!m) continue;
        if (m.x !== origin.x || m.y !== origin.y) {
          moves.push(
            model.devices.has(id)
              ? new MoveDeviceCommand(id, origin, { x: m.x, y: m.y })
              : new MoveObjectCommand(id, origin, { x: m.x, y: m.y }),
          );
        }
      }
      // Record rigid waypoint moves in the SAME transaction so one undo restores
      // both the nodes and the connector bends.
      if (dragLinkWaypoints) {
        for (const [linkId, info] of dragLinkWaypoints) {
          const link = model.links.get(linkId);
          if (!link) continue;
          const before = info.origins;
          const after = link.waypoints ?? [];
          const moved = after.some(
            (p, i) => !before[i] || p.x !== before[i]!.x || p.y !== before[i]!.y,
          );
          if (moved) {
            moves.push(new UpdateLinkCommand(linkId, { waypoints: before }, { waypoints: after }));
          }
        }
      }
      dragLinkWaypoints = null;
      dragOrigins = null;
      if (moves.length === 0) return;
      // Already applied during dragTo; record without disturbing positions.
      history.dispatch(transaction('Move', moves), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    cancelDrag() {
      // Escape / Cmd+Z / pointercancel mid-drag: put everything back exactly
      // where beginDrag found it. No history entry — the gesture never
      // happened. (Undo-over-live-drag was the stale-dragOrigins corruption;
      // this is the abort path the keyboard router calls first.)
      alignGuides = [];
      if (!dragOrigins) return;
      for (const [id, origin] of dragOrigins) {
        const d = model.devices.get(id);
        if (d) {
          model.devices.set(id, { ...d, x: origin.x, y: origin.y });
          index.update(id, { x: origin.x, y: origin.y, width: d.width, height: d.height });
          continue;
        }
        const o = model.objects.get(id);
        if (o) {
          model.objects.set(id, { ...o, x: origin.x, y: origin.y });
          index.update(id, { x: origin.x, y: origin.y, width: o.width, height: o.height });
        }
      }
      if (dragLinkWaypoints) {
        for (const [linkId, info] of dragLinkWaypoints) {
          const link = model.links.get(linkId);
          if (!link) continue;
          model.links.set(linkId, {
            ...link,
            waypoints: info.origins.map((p) => ({ x: p.x, y: p.y })),
          });
        }
      }
      dragLinkWaypoints = null;
      dragOrigins = null;
      set({ rev: get().rev + 1, dirty: dirtyBeforeDrag });
    },

    connect(sourceId, targetId) {
      if (sourceId === targetId) return null;
      if (!model.devices.has(sourceId) || !model.devices.has(targetId)) return null;
      const link = newLink(sourceId, targetId, firstLayerId());
      commit(new AddLinkCommand(link));
      history.commitCoalesceBoundary();
      return link.id;
    },

    addDeviceAndConnect(type, x, y, sourceId) {
      const standard = nextStandardName(get().customRules, { type }, [...model.devices.values()].map((d) => d.name));
      const device = createDevice(type, x, y, firstLayerId(), standard ? { name: standard } : {});
      const cmds: Command[] = [new AddDeviceCommand(device)];
      if (model.devices.has(sourceId)) {
        cmds.push(new AddLinkCommand(newLink(sourceId, device.id, firstLayerId())));
      }
      history.dispatch(transaction('Quick-create device', cmds), model);
      index.insert(device.id, deviceBox(device));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return device.id;
    },

    summonDevice(type, opts) {
      const layer = firstLayerId();
      const hadCamera = currentViewCenter != null;
      // Intent first: with exactly one device selected, the summon means "add a
      // neighbor to THIS" — place it beside the selection and wire to it. Otherwise
      // it lands where you're looking, unconnected: nobody asked for a link.
      const sel = [...get().selection].filter((id) => model.devices.has(id));
      const anchor = opts?.connect !== false && sel.length === 1 ? model.devices.get(sel[0]!) : undefined;
      const seed = anchor
        ? { x: anchor.x + anchor.width / 2 + 128, y: anchor.y + anchor.height / 2 }
        : placementCenter();
      const center = freeSpotNear(seed);
      const { width: W, height: H } = DEFAULT_DEVICE_SIZE;
      // Auto-number duplicates so repeated summons read "Server", "Server 2", …
      // instead of a stack of identical labels.
      const name = nameForNew({ type }, () =>
        uniqueName(
          defaultDeviceName(type),
          [...model.devices.values()].map((d) => d.name),
        ),
      );
      const device = createDevice(type, center.x - W / 2, center.y - H / 2, layer, { name });
      const cmds: Command[] = [new AddDeviceCommand(device)];
      if (anchor) cmds.push(new AddLinkCommand(newLink(anchor.id, device.id, layer)));
      history.dispatch(transaction(`Summon ${device.name}`, cmds), model);
      index.insert(device.id, deviceBox(device));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([device.id]),
        // Only jump the camera when we placed blind (no known viewport); when we
        // placed at the visible center it's already on screen — don't yank the view.
        focusTarget: hadCamera ? get().focusTarget : device.id,
        focusTick: hadCamera ? get().focusTick : get().focusTick + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        ...(anchor ? { flash: `Added ${device.name}, connected to ${anchor.name || 'the selected device'}.` } : {}),
      });
      get().runValidation();
      return device.id;
    },

    insertTemplate(key) {
      const built = buildTemplateObjects(key, placementCenter(), firstLayerId());
      if (!built) return [];
      beforeBigEdit('before-template');
      const { devices, links } = built;
      const cmds: Command[] = [
        ...devices.map((d) => new AddDeviceCommand(d)),
        ...links.map((l) => new AddLinkCommand(l)),
      ];
      history.dispatch(transaction('Insert template', cmds), model);
      for (const d of devices) index.insert(d.id, deviceBox(d));
      history.commitCoalesceBoundary();
      const ids = devices.map((d) => d.id);
      set({
        rev: get().rev + 1,
        selection: new Set(ids),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return ids;
    },

    weaveFabric(ids) {
      // Default to the current selection; only devices can be woven.
      const pool = (ids ?? [...get().selection]).filter((id) => model.devices.has(id));
      if (pool.length < 2) return 0;
      const nodes = pool.map((id) => {
        const d = model.devices.get(id)!;
        return { id, x: d.x + d.width / 2, y: d.y + d.height / 2 };
      });
      // Skip pairs already linked (either direction) so re-weaving is idempotent.
      const existing = new Set<string>();
      for (const l of model.links.values()) {
        existing.add(l.sourceId < l.targetId ? `${l.sourceId}|${l.targetId}` : `${l.targetId}|${l.sourceId}`);
      }
      const layer = firstLayerId();
      const cmds: Command[] = [];
      for (const [a, b] of fabricEdges(nodes)) {
        if (existing.has(`${a}|${b}`)) continue;
        cmds.push(new AddLinkCommand(newLink(a, b, layer)));
      }
      if (cmds.length === 0) return 0;
      history.dispatch(transaction('Weave fabric', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return cmds.length;
    },

    wireToHub(ids) {
      const pool = (ids ?? [...get().selection]).filter((id) => model.devices.has(id));
      if (pool.length < 2) return 0;
      const hubId = pickHub(pool.map((id) => ({ id, type: model.devices.get(id)!.type })));
      if (!hubId) return 0; // zero or several infra nodes — ambiguous, don't guess.
      // Skip pairs already linked (either direction) so re-wiring is idempotent.
      const existing = new Set<string>();
      for (const l of model.links.values()) {
        existing.add(l.sourceId < l.targetId ? `${l.sourceId}|${l.targetId}` : `${l.targetId}|${l.sourceId}`);
      }
      const layer = firstLayerId();
      const cmds: Command[] = [];
      for (const [a, b] of starEdges(hubId, pool)) {
        if (existing.has(`${a}|${b}`)) continue;
        cmds.push(new AddLinkCommand(newLink(a, b, layer)));
      }
      if (cmds.length === 0) return 0;
      history.dispatch(transaction('Wire to hub', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return cmds.length;
    },

    autoAddressDevices(ids) {
      const onlyIds = ids
        ? new Set(ids.filter((id) => model.devices.has(id)))
        : undefined;
      const plan = planAddresses(
        [...model.devices.values()],
        [...model.subnets.values()],
        onlyIds ? { onlyIds } : {},
      );
      if (plan.assignments.length === 0) return 0;
      const cmds: Command[] = [];
      // Synthesize the default subnet first (same transaction) when none existed.
      if (plan.createdSubnetCidr) {
        cmds.push(
          new AddSubnetCommand(
            createSubnet(plan.createdSubnetCidr, {
              name: 'Default',
              gateway: plan.createdSubnetGateway ?? undefined,
            }),
          ),
        );
      }
      for (const a of plan.assignments) {
        const d = model.devices.get(a.deviceId)!;
        cmds.push(
          new UpdateDeviceCommand(a.deviceId, { managementIp: d.managementIp }, { managementIp: a.ip }),
        );
      }
      history.dispatch(transaction('Auto-assign IPs', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return plan.assignments.length;
    },

    segmentSelection(ids) {
      const pool = (ids ?? [...get().selection]).filter((id) => model.devices.has(id));
      const selected = pool.map((id) => model.devices.get(id)!);
      const existingIps = [...model.devices.values()]
        .map((d) => d.managementIp)
        .filter((ip): ip is string => !!ip);
      const plan = planSegment(selected, [...model.subnets.values()], existingIps);
      if (!plan) return 0;
      const name = uniqueName(
        'Segment',
        [...model.subnets.values()].map((s) => s.name).filter((n): n is string => !!n),
      );
      const cmds: Command[] = [
        new AddSubnetCommand(createSubnet(plan.cidr, { name, gateway: plan.gateway ?? undefined })),
      ];
      for (const a of plan.assignments) {
        const d = model.devices.get(a.deviceId)!;
        cmds.push(
          new UpdateDeviceCommand(a.deviceId, { managementIp: d.managementIp }, { managementIp: a.ip }),
        );
      }
      history.dispatch(transaction('Segment into subnet', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return plan.assignments.length;
    },

    connectToInternet(ids) {
      const onlyIds = ids ? new Set(ids.filter((id) => model.devices.has(id))) : undefined;
      const plan = planUplink(
        [...model.devices.values()].map((d) => ({ id: d.id, type: d.type })),
        [...model.links.values()].map((l) => ({ sourceId: l.sourceId, targetId: l.targetId })),
        onlyIds ? { onlyIds } : {},
      );
      if (!plan) return 0;
      const layer = firstLayerId();
      const edge = model.devices.get(plan.edgeId)!;
      const cmds: Command[] = [];
      let ispId = plan.existingIspId;
      let createdIsp: Device | null = null;
      if (!ispId) {
        // Internet reads "up" / upstream — place the new node above the edge device,
        // nudged to a free grid spot so it never lands on top of something.
        const { width: W, height: H } = DEFAULT_DEVICE_SIZE;
        const seed = { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 - 160 };
        const center = freeSpotNear(seed);
        const name = nameForNew({ type: 'isp' }, () =>
          uniqueName(
            defaultDeviceName('isp'),
            [...model.devices.values()].map((dv) => dv.name),
          ),
        );
        createdIsp = createDevice('isp', center.x - W / 2, center.y - H / 2, layer, { name });
        ispId = createdIsp.id;
        cmds.push(new AddDeviceCommand(createdIsp));
      }
      cmds.push(new AddLinkCommand(newLink(ispId, plan.edgeId, layer)));
      history.dispatch(transaction('Connect to internet', cmds), model);
      if (createdIsp) index.insert(createdIsp.id, deviceBox(createdIsp));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([plan.edgeId]),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return 1;
    },

    addRedundantTwin(id) {
      // Resolve one unambiguous target: the given id, else a lone selection.
      let targetId: string | undefined = id;
      if (!targetId) {
        const sel = [...get().selection].filter((s) => model.devices.has(s));
        if (sel.length !== 1) return 0; // zero or several — which device? don't guess.
        targetId = sel[0]!;
      }
      const src = model.devices.get(targetId);
      if (!src) return 0;
      const plan = planTwin(
        targetId,
        [...model.links.values()].map((l) => ({ sourceId: l.sourceId, targetId: l.targetId })),
      );
      if (!plan) return 0; // no neighbors — a twin would be an island, not redundancy.
      const layer = firstLayerId();
      const { width: W, height: H } = DEFAULT_DEVICE_SIZE;
      // Place the twin beside its original (the pair reads as a pair), nudged clear.
      const seed = { x: src.x + src.width / 2 + 128, y: src.y + src.height / 2 };
      const center = freeSpotNear(seed);
      // An unnamed source would give a twin named "" or " 2" — base it on the type.
      const base = src.name.trim() || defaultDeviceName(src.type);
      const name = nameForNew(src, () => uniqueName(base, [...model.devices.values()].map((d) => d.name)));
      // Clone type only — NOT the management IP (a duplicate address would be a real
      // error); the twin lands unaddressed, ready for auto-address.
      const twin = createDevice(src.type, center.x - W / 2, center.y - H / 2, layer, {
        name,
        ...(src.role ? { role: src.role } : {}), // a twin of a "core" is a core
      });
      const cmds: Command[] = [new AddDeviceCommand(twin)];
      for (const nId of plan.neighborIds) {
        cmds.push(new AddLinkCommand(newLink(twin.id, nId, layer)));
      }
      history.dispatch(transaction(`Add redundant ${src.name}`, cmds), model);
      index.insert(twin.id, deviceBox(twin));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        selection: new Set([twin.id]),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return 1;
    },

    scanWeakPoints() {
      const spofs = findSpofs([...model.devices.values()], [...model.links.values()]);
      if (spofs.length === 0) {
        set({ flash: 'No single points of failure — every device has a backup path.' });
        return 0;
      }
      // Select the weak devices (worst first) so they're highlighted and ready to
      // harden; the banner names the count and the worst offender.
      const ids = spofs.map((s) => s.deviceId);
      const worst = model.devices.get(spofs[0]!.deviceId);
      const n = spofs.length;
      set({
        selection: new Set(ids),
        flash:
          `${n} single point${n === 1 ? '' : 's'} of failure` +
          (worst ? ` — worst: ${worst.name} isolates ${spofs[0]!.isolates}` : '') +
          `. Harden with "Add a redundant twin".`,
      });
      return n;
    },

    hardenDesign() {
      const plan = planHardening([...model.devices.values()], [...model.links.values()]);
      if (plan.steps.length === 0) {
        set({
          flash: plan.skippedExternal.length
            ? 'Only the internet/cloud uplink is a single point of failure — add a second provider deliberately.'
            : 'Nothing to harden — no internal single points of failure.',
        });
        return 0;
      }
      const { cmds, twins } = buildTwins(
        plan.steps.flatMap((step) => {
          const src = model.devices.get(step.deviceId);
          return src ? [{ src, neighborIds: step.neighborIds }] : [];
        }),
      );
      if (twins.length === 0) return 0;
      history.dispatch(transaction('Harden the design', cmds), model);
      for (const t of twins) index.insert(t.id, deviceBox(t));
      history.commitCoalesceBoundary();
      const n = twins.length;
      const tail = plan.skippedExternal.length
        ? ' The internet/cloud uplink is still a single point of failure — add a second provider deliberately.'
        : '';
      set({
        rev: get().rev + 1,
        selection: new Set(twins.map((t) => t.id)),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash:
          `Hardened ${n} single point${n === 1 ? '' : 's'} of failure — added ${n} ` +
          `twin${n === 1 ? '' : 's'} (unaddressed; run auto-address next).${tail}`,
      });
      get().runValidation();
      return n;
    },

    assignGateways() {
      const plan = planGateways([...model.subnets.values()], [...model.devices.values()]);
      if (plan.length === 0) {
        set({
          flash:
            'No gateways to assign — every subnet with a lone in-range router/firewall already has one.',
        });
        return 0;
      }
      const cmds: Command[] = plan.map((a) => {
        const s = model.subnets.get(a.subnetId)!;
        return new UpdateSubnetCommand(a.subnetId, { gateway: s.gateway }, { gateway: a.gateway });
      });
      history.dispatch(transaction('Assign gateways', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Assigned ${n} subnet gateway${n === 1 ? '' : 's'} from in-range routers/firewalls.`,
      });
      get().runValidation();
      return n;
    },

    deduplicateIps() {
      const plan = planDeduplicateIps([...model.devices.values()], [...model.subnets.values()]);
      if (plan.length === 0) {
        const stuck = unresolvedDuplicateIp([...model.devices.values()], [...model.subnets.values()]);
        set({
          flash: !stuck
            ? 'No duplicate addresses to resolve.'
            : stuck.why === 'no-subnet'
              ? `Couldn’t change ${stuck.ip}: no subnet in the IP Plan covers it. Add its subnet there, then try again.`
              : `Couldn’t change ${stuck.ip}: its subnet has no free address left.`,
        });
        return 0;
      }
      // Group by device so a device whose management IP and/or several ports move
      // is ONE command (separate commands over the same interfaces array would
      // clobber each other). A target with an ifaceId updates that port; without,
      // the management IP.
      const byDevice = new Map<string, typeof plan>();
      for (const a of plan) {
        const g = byDevice.get(a.deviceId);
        if (g) g.push(a);
        else byDevice.set(a.deviceId, [a]);
      }
      const cmds: Command[] = [];
      for (const [deviceId, targets] of byDevice) {
        const d = model.devices.get(deviceId)!;
        const before: Partial<Device> = {};
        const after: Partial<Device> = {};
        const mgmt = targets.find((t) => !t.ifaceId);
        if (mgmt) {
          before.managementIp = d.managementIp;
          after.managementIp = mgmt.ip;
        }
        const ports = targets.filter((t) => t.ifaceId);
        if (ports.length > 0) {
          const existing = d.interfaces ?? [];
          const ipByIface = new Map(ports.map((t) => [t.ifaceId!, t.ip]));
          before.interfaces = existing;
          after.interfaces = existing.map((i) =>
            ipByIface.has(i.id) ? { ...i, ip: ipByIface.get(i.id)! } : i,
          );
        }
        cmds.push(new UpdateDeviceCommand(deviceId, before, after));
      }
      history.dispatch(transaction('Resolve duplicate IPs', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        selection: new Set(byDevice.keys()),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Re-addressed ${n} interface${n === 1 ? '' : 's'} that shared an address.`,
      });
      get().runValidation();
      return n;
    },

    coverOrphanIps() {
      const plan = planCoveringSubnets(
        [...model.devices.values()],
        [...model.subnets.values()],
      );
      if (plan.length === 0) {
        set({
          flash:
            'No orphan addresses to cover — every device IP sits in a defined subnet (or its /24 would overlap one).',
        });
        return 0;
      }
      const cmds: Command[] = plan.map((p) => new AddSubnetCommand(createSubnet(p.cidr)));
      history.dispatch(transaction('Cover orphan addresses', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Drew ${n} subnet${n === 1 ? '' : 's'} to cover addresses that sat outside every defined range.`,
      });
      get().runValidation();
      return n;
    },

    autoAddressInterfaces() {
      const plan = planInterfaceAddresses(
        [...model.devices.values()],
        [...model.subnets.values()],
      );
      if (plan.length === 0) {
        set({
          flash:
            'No interfaces to address — every port already has an IP, or its device has no management subnet to draw from.',
        });
        return 0;
      }
      // Group by device so each device is one UpdateDeviceCommand.
      const byDevice = new Map<string, Map<string, string>>();
      for (const a of plan) {
        const m = byDevice.get(a.deviceId) ?? new Map<string, string>();
        m.set(a.ifaceId, a.ip);
        byDevice.set(a.deviceId, m);
      }
      const cmds: Command[] = [];
      for (const [deviceId, ipByIface] of byDevice) {
        const d = model.devices.get(deviceId)!;
        const existing = d.interfaces ?? [];
        const next = existing.map((i) =>
          ipByIface.has(i.id) ? { ...i, ip: ipByIface.get(i.id)! } : i,
        );
        cmds.push(new UpdateDeviceCommand(deviceId, { interfaces: existing }, { interfaces: next }));
      }
      history.dispatch(transaction('Auto-address interfaces', cmds), model);
      history.commitCoalesceBoundary();
      const ports = plan.length;
      const deviceCount = byDevice.size;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Addressed ${ports} interface${ports === 1 ? '' : 's'} across ${deviceCount} device${deviceCount === 1 ? '' : 's'}.`,
      });
      get().runValidation();
      return ports;
    },

    deduplicateNames() {
      const plan = planDeduplicateNames([...model.devices.values()]);
      if (plan.length === 0) {
        set({ flash: 'No duplicate names to resolve.' });
        return 0;
      }
      const cmds: Command[] = plan.map((a) => {
        const d = model.devices.get(a.deviceId)!;
        return new UpdateDeviceCommand(a.deviceId, { name: d.name }, { name: a.name });
      });
      history.dispatch(transaction('Resolve duplicate names', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        selection: new Set(plan.map((a) => a.deviceId)),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Renamed ${n} device${n === 1 ? '' : 's'} that shared a name.`,
      });
      get().runValidation();
      return n;
    },

    deduplicateVlans() {
      const plan = planDeduplicateVlans([...model.vlans.values()]);
      if (plan.length === 0) {
        set({ flash: 'No duplicate VLAN IDs to resolve.' });
        return 0;
      }
      const cmds: Command[] = plan.map((a) => {
        const v = model.vlans.get(a.id)!;
        return new UpdateVlanCommand(a.id, { vlanId: v.vlanId }, { vlanId: a.vlanId });
      });
      history.dispatch(transaction('Resolve duplicate VLAN IDs', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Renumbered ${n} VLAN${n === 1 ? '' : 's'} that shared an ID.`,
      });
      get().runValidation();
      return n;
    },

    nameUnnamedDevices() {
      const plan = planNameDevices([...model.devices.values()]);
      if (plan.length === 0) {
        set({ flash: 'No unnamed devices — every device already has a name.' });
        return 0;
      }
      const cmds: Command[] = plan.map((a) => {
        const d = model.devices.get(a.deviceId)!;
        return new UpdateDeviceCommand(a.deviceId, { name: d.name }, { name: a.name });
      });
      history.dispatch(transaction('Name unnamed devices', cmds), model);
      history.commitCoalesceBoundary();
      const n = plan.length;
      set({
        rev: get().rev + 1,
        selection: new Set(plan.map((a) => a.deviceId)),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Named ${n} unnamed device${n === 1 ? '' : 's'}.`,
      });
      get().runValidation();
      return n;
    },

    pruneDanglingLinks() {
      const ids = planPruneDanglingLinks(
        [...model.devices.values()],
        [...model.links.values()],
      );
      if (ids.length === 0) {
        set({ flash: 'No dangling links to prune — every link connects two devices.' });
        return 0;
      }
      history.dispatch(transaction('Prune dangling links', [new DeleteCommand([], ids)]), model);
      history.commitCoalesceBoundary();
      const n = ids.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Pruned ${n} dangling link${n === 1 ? '' : 's'} that pointed at a missing device.`,
      });
      get().runValidation();
      return n;
    },

    clearDanglingIfaces() {
      const plan = planClearDanglingIfaces(
        [...model.devices.values()],
        [...model.links.values()],
      );
      if (plan.length === 0) {
        set({ flash: 'No dangling interface references to clear.' });
        return 0;
      }
      const cmds: Command[] = plan.map((p) => {
        const l = model.links.get(p.linkId)!;
        const before: Partial<Link> = {};
        const after: Partial<Link> = {};
        if (p.clearSource) {
          before.sourceIfaceId = l.sourceIfaceId;
          before.sourceInterface = l.sourceInterface;
          after.sourceIfaceId = undefined;
          after.sourceInterface = undefined;
        }
        if (p.clearTarget) {
          before.targetIfaceId = l.targetIfaceId;
          before.targetInterface = l.targetInterface;
          after.targetIfaceId = undefined;
          after.targetInterface = undefined;
        }
        return new UpdateLinkCommand(p.linkId, before, after);
      });
      history.dispatch(transaction('Clear dangling interface references', cmds), model);
      history.commitCoalesceBoundary();
      const refs = plan.reduce((s, p) => s + (p.clearSource ? 1 : 0) + (p.clearTarget ? 1 : 0), 0);
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Cleared ${refs} dangling interface reference${refs === 1 ? '' : 's'}.`,
      });
      get().runValidation();
      return refs;
    },

    conductorFixCounts() {
      const devices = [...model.devices.values()];
      const links = [...model.links.values()];
      const subnets = [...model.subnets.values()];
      const vlans = [...model.vlans.values()];
      // Clear-ifaces fixes individual port refs, not whole links — count the refs
      // so the suggestion matches what the action reports.
      const refCount = planClearDanglingIfaces(devices, links).reduce(
        (n, r) => n + (r.clearSource ? 1 : 0) + (r.clearTarget ? 1 : 0),
        0,
      );
      return {
        'prune-links': planPruneDanglingLinks(devices, links).length,
        'clear-ifaces': refCount,
        'name-unnamed': planNameDevices(devices).length,
        'dedupe-names': planDeduplicateNames(devices).length,
        'dedupe-vlans': planDeduplicateVlans(vlans).length,
        'dedupe-ips': planDeduplicateIps(devices, subnets).length,
        'cover-orphans': planCoveringSubnets(devices, subnets).length,
        'assign-gateways': planGateways(subnets, devices).length,
      };
    },

    fixAllSafeIssues() {
      if (Object.values(get().conductorFixCounts()).some((n) => n > 0)) beforeBigEdit('before-fixes');
      // Dependency order: remove garbage links first, then clear stale port refs
      // on survivors; name/de-dupe names; then addressing — de-dupe IPs, draw
      // covering subnets, and finally adopt gateways (so it sees the new subnets).
      // Each call is its own validated, undoable step and sets its own flash; we
      // overwrite with a combined banner at the end.
      const results: Array<[number, string]> = [
        [get().pruneDanglingLinks(), 'dangling link'],
        [get().clearDanglingIfaces(), 'dangling interface ref'],
        [get().nameUnnamedDevices(), 'unnamed device'],
        [get().deduplicateNames(), 'duplicate name'],
        [get().deduplicateVlans(), 'duplicate VLAN'],
        [get().deduplicateIps(), 'duplicate IP'],
        [get().coverOrphanIps(), 'new subnet'],
        [get().assignGateways(), 'gateway'],
      ];
      const done = results.filter(([n]) => n > 0);
      const total = done.reduce((s, [n]) => s + n, 0);
      if (total === 0) {
        set({ flash: 'Nothing to auto-fix — no issues with a safe, automatic remedy remain.' });
        return 0;
      }
      const parts = done.map(([n, label]) => `${n} ${label}${n === 1 ? '' : 's'}`);
      set({ flash: `Conductor fixed: ${parts.join(', ')}.` });
      return total;
    },

    importObjects(devices, links) {
      if (devices.length === 0 && links.length === 0) return [];
      beforeBigEdit('before-import');
      const cmds: Command[] = [
        ...devices.map((d) => new AddDeviceCommand(d)),
        ...links.map((l) => new AddLinkCommand(l)),
      ];
      history.dispatch(
        transaction(`Import ${devices.length + links.length} objects`, cmds),
        model,
      );
      for (const d of devices) index.insert(d.id, deviceBox(d));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      return misfitsAmong(links);
    },

    applyMerge(edits) {
      const pick = <T extends object>(o: T, patch: Partial<T>): Partial<T> =>
        Object.fromEntries(Object.keys(patch).map((k) => [k, o[k as keyof T]])) as Partial<T>;
      const cmds: Command[] = [
        ...edits.devices.map((d) => new AddDeviceCommand(d)),
        ...(edits.objects ?? []).map((o) => new AddObjectCommand(o)),
        ...edits.vlans.map((v) => new AddVlanCommand(v)),
        ...edits.devicePatches.flatMap(({ id, patch }) => {
          const d = model.devices.get(id);
          return d ? [new UpdateDeviceCommand(id, pick(d, patch), patch)] : [];
        }),
        ...edits.vlanPatches.flatMap(({ id, patch }) => {
          const v = model.vlans.get(id);
          return v ? [new UpdateVlanCommand(id, pick(v, patch), patch)] : [];
        }),
        ...edits.linkPatches.flatMap(({ id, patch }) => {
          const l = model.links.get(id);
          return l ? [new UpdateLinkCommand(id, pick(l, patch), patch)] : [];
        }),
        ...edits.links.map((l) => new AddLinkCommand(l)),
      ];
      if (cmds.length === 0) return [];
      beforeBigEdit('before-import');
      history.dispatch(transaction(edits.label ?? 'Import command output', cmds), model);
      for (const d of edits.devices) index.insert(d.id, deviceBox(d));
      for (const o of edits.objects ?? []) index.insert(o.id, objBox(o));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
      const touched = new Set([...edits.links, ...edits.linkPatches].map((l) => l.id));
      return misfitsAmong([...model.links.values()].filter((l) => touched.has(l.id)));
    },

    importSemantics(subnets, vlans) {
      if (subnets.length === 0 && vlans.length === 0) return;
      beforeBigEdit('before-import');
      const cmds: Command[] = [
        ...subnets.map((s) => new AddSubnetCommand(s)),
        ...vlans.map((v) => new AddVlanCommand(v)),
      ];
      history.dispatch(transaction(`Import ${cmds.length} entries`, cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      get().runValidation();
    },

    applyNexText(src, opts) {
      const result = parseNexText(src);
      if (result.diagnostics.some((d) => d.severity === 'error')) {
        return { ok: false, changed: false, diagnostics: result.diagnostics };
      }
      const devices = [...model.devices.values()];
      // Locks hold here as for any delete: the same guard decides what may be removed,
      // and the planner reports the rest as kept rather than promising to remove it.
      const linkIds = [...model.links.keys()];
      const free = get().deletable([...devices.map((d) => d.id), ...linkIds]);
      const freeDevices = new Set(free.deviceIds);
      const freeLinks = new Set(free.linkIds);
      const plan = planNexText(
        result,
        {
          devices,
          links: [...model.links.values()],
          subnets: [...model.subnets.values()],
          vlans: [...model.vlans.values()],
          racks: [...model.racks.values()],
          rackCables: [...model.rackCables.values()],
          protectedDeviceIds: new Set(devices.filter((d) => !freeDevices.has(d.id)).map((d) => d.id)),
          protectedLinkIds: new Set(linkIds.filter((id) => !freeLinks.has(id))),
        },
        nexTextHandles(devices),
        { layerId: firstLayerId() },
      );
      // Nothing to do: no dispatch, so no history entry and the redo stack survives.
      if (opts?.dryRun || plan.isEmpty) {
        return { ok: true, changed: false, diagnostics: result.diagnostics, plan };
      }

      beforeBigEdit('before-nextext');
      // One undoable transaction. Removals first (a device's links and rack cables
      // cascade with it, as with any delete), then in-place patches, then additions.
      // Canvas objects, racks and layers are deliberately not part of it.
      const cmds: Command[] = [];
      if (plan.removeDeviceIds.length || plan.removeLinkIds.length) {
        cmds.push(new DeleteCommand(plan.removeDeviceIds, plan.removeLinkIds, []));
      }
      for (const id of plan.removeSubnetIds) cmds.push(new DeleteSubnetCommand(id));
      for (const id of plan.removeVlanIds) cmds.push(new DeleteVlanCommand(id));
      for (const u of plan.deviceUpdates) cmds.push(new UpdateDeviceCommand(u.id, u.before, u.after));
      for (const u of plan.linkUpdates) cmds.push(new UpdateLinkCommand(u.id, u.before, u.after));
      for (const u of plan.subnetUpdates) cmds.push(new UpdateSubnetCommand(u.id, u.before, u.after));
      for (const u of plan.vlanUpdates) cmds.push(new UpdateVlanCommand(u.id, u.before, u.after));
      for (const d of plan.addDevices) cmds.push(new AddDeviceCommand(d));
      for (const l of plan.addLinks) cmds.push(new AddLinkCommand(l));
      for (const sn of plan.addSubnets) cmds.push(new AddSubnetCommand(sn));
      for (const v of plan.addVlans) cmds.push(new AddVlanCommand(v));

      history.commitCoalesceBoundary();
      history.dispatch(transaction('Apply NexText', cmds), model);
      history.commitCoalesceBoundary();
      rebuildIndex();
      resetIssueIds();
      // Devices and links can both go (links also by cascade): keep only what still exists.
      const exists = (id: string) => model.devices.has(id) || model.links.has(id) || model.objects.has(id);
      set({
        rev: get().rev + 1,
        selection: new Set([...get().selection].filter(exists)),
        selectedPort: null,
        issues: validate({
          devices: [...model.devices.values()],
          links: [...model.links.values()],
          vlans: [...model.vlans.values()],
          subnets: [...model.subnets.values()],
          racks: [...model.racks.values()],
          locations: [...model.locations.values()],
          rackCables: [...model.rackCables.values()],
        }),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return { ok: true, changed: true, diagnostics: result.diagnostics, plan };
    },

    defaultLayerId() {
      const active = get().activeLayerId;
      return model.layers.has(active) ? active : firstLayerId();
    },

    layersAll() {
      return [...model.layers.values()].sort((a, b) => a.order - b.order);
    },

    setActiveLayer(id) {
      if (model.layers.has(id)) set({ activeLayerId: id });
    },

    addLayer() {
      const order = Math.max(-1, ...[...model.layers.values()].map((l) => l.order)) + 1;
      const layer = createLayer(`Layer ${model.layers.size + 1}`, order);
      activeViewHiddenLayers = null;
      commit(new AddLayerCommand(layer));
      history.commitCoalesceBoundary();
      set({ activeLayerId: layer.id, activeViewId: null });
      return layer.id;
    },

    renameLayer(id, name) {
      const l = model.layers.get(id);
      if (l) {
        activeViewHiddenLayers = null;
        commit(new UpdateLayerCommand(id, { name: l.name }, { name }));
        set({ activeViewId: null });
      }
    },

    deleteLayer(id) {
      if (model.layers.size <= 1) return; // keep at least one layer
      const fallback = [...model.layers.keys()].find((k) => k !== id)!;
      activeViewHiddenLayers = null;
      commit(new DeleteLayerCommand(id, fallback));
      history.commitCoalesceBoundary();
      const active = get().activeLayerId === id ? fallback : get().activeLayerId;
      set({ activeLayerId: active, activeViewId: null });
    },

    setLayerVisible(id, visible) {
      const l = model.layers.get(id);
      if (l) {
        activeViewHiddenLayers = null;
        commit(new UpdateLayerCommand(id, { visible: l.visible }, { visible }));
        history.commitCoalesceBoundary();
        set({ activeViewId: null });
      }
    },

    setLayerLocked(id, locked) {
      const l = model.layers.get(id);
      if (l) {
        activeViewHiddenLayers = null;
        commit(new UpdateLayerCommand(id, { locked: l.locked }, { locked }));
        history.commitCoalesceBoundary();
        set({ activeViewId: null });
      }
    },

    moveLayer(id, dir) {
      const sorted = [...model.layers.values()].sort((a, b) => a.order - b.order);
      const i = sorted.findIndex((l) => l.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= sorted.length) return;
      const a = sorted[i]!;
      const b = sorted[j]!;
      activeViewHiddenLayers = null;
      history.dispatch(
        transaction('Reorder layers', [
          new UpdateLayerCommand(a.id, { order: a.order }, { order: b.order }),
          new UpdateLayerCommand(b.id, { order: b.order }, { order: a.order }),
        ]),
        model,
      );
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        activeViewId: null,
      });
    },

    isLayerVisible(id) {
      if (activeViewHiddenLayers) return !activeViewHiddenLayers.has(id);
      return model.layers.get(id)?.visible ?? true;
    },

    isLayerLocked(id) {
      return model.layers.get(id)?.locked ?? false;
    },

    viewsAll() {
      return [...model.views.values()];
    },

    reportCamera(c) {
      currentCamera = c;
    },

    reportViewCenter(p) {
      currentViewCenter = p;
    },

    cameraRequest() {
      return pendingCamera;
    },

    addView(name) {
      const hiddenLayers = [...model.layers.values()]
        .filter((l) => !get().isLayerVisible(l.id))
        .map((l) => l.id);
      const view = createView(name, {
        hiddenLayers,
        camera: { ...currentCamera },
        projection: get().projection,
        ...(get().hideRackOnly ? { hideRackOnly: true } : {}),
      });
      model.views.set(view.id, view);
      set({ rev: get().rev + 1, dirty: true, activeViewId: view.id });
      return view.id;
    },

    renameView(id, name) {
      const v = model.views.get(id);
      if (v) {
        model.views.set(id, { ...v, name });
        set({ rev: get().rev + 1, dirty: true });
      }
    },

    deleteView(id) {
      model.views.delete(id);
      set({
        rev: get().rev + 1,
        dirty: true,
        activeViewId: get().activeViewId === id ? null : get().activeViewId,
      });
    },

    applyView(id) {
      const v = model.views.get(id);
      if (!v) return;
      activeViewHiddenLayers = new Set(v.hiddenLayers);
      pendingCamera = v.camera ?? null;
      set({
        rev: get().rev + 1,
        ...wholeDesign(),
        hideRackOnly: v.hideRackOnly === true,
        activeViewId: id,
        projection: v.projection ?? 'flat',
        cameraTick: get().cameraTick + 1,
      });
    },

    copySelection() {
      const ids = [...get().selection].filter((id) => movable(id));
      clipboard = ids.map((id) => ({ ...movable(id)! }));
      clipboardLinks = linksWithin(new Set(ids), model.links.values());
      pasteOffset = 0;
      cutPayload = null;
    },

    cutSelection() {
      // A cut is a move (#51): hold exactly what the delete is about to remove —
      // the unlocked selection plus the links and rack cables that cascade with
      // it — so paste can put the same entities back. Nothing removable (all
      // locked) stays a plain copy, as before.
      const { deviceIds, linkIds, objectIds } = get().deletable([...get().selection]);
      if (deviceIds.length === 0 && linkIds.length === 0 && objectIds.length === 0) {
        get().copySelection();
        return;
      }
      const cutDevices = new Set(deviceIds);
      const linkSet = new Set(linkIds);
      for (const id of deviceIds) for (const lid of model.adjacency.get(id) ?? []) linkSet.add(lid);
      const movables = [...deviceIds, ...objectIds].map((id) => movable(id)!);
      clipboard = movables.map((m) => ({ ...m }));
      clipboardLinks = linksWithin(cutDevices, model.links.values());
      pasteOffset = 0;
      cutPayload = {
        projectId: model.project.id,
        movables,
        links: [...linkSet].map((id) => model.links.get(id)!),
        cables: [...model.rackCables.values()].filter(
          (c) => cutDevices.has(c.aEnd.deviceId) || cutDevices.has(c.bEnd.deviceId),
        ),
      };
      get().deleteSelection();
    },

    hasClipboard() {
      return clipboard.length > 0 || (cutPayload?.links.length ?? 0) > 0;
    },

    clipboardDevices() {
      return clipboard.filter((m): m is Device => m.kind === 'device');
    },

    paste() {
      if (cutPayload && pasteCut(cutPayload)) return;
      if (clipboard.length === 0) return;
      pasteOffset += 24;
      addCopies('Paste', { movables: clipboard, links: clipboardLinks }, pasteOffset, () => firstLayerId());
    },

    toggleLockSelection() {
      const ids = [...get().selection].filter((id) => movable(id));
      if (ids.length === 0) return;
      // If any is unlocked, lock all; else unlock all.
      const anyUnlocked = ids.some((id) => !movable(id)!.locked);
      const cmds = ids.map((id) => {
        const cur = !!movable(id)!.locked;
        return model.devices.has(id)
          ? new UpdateDeviceCommand(id, { locked: cur }, { locked: anyUnlocked })
          : new UpdateObjectCommand(id, { locked: cur }, { locked: anyUnlocked });
      });
      history.dispatch(transaction(anyUnlocked ? 'Lock' : 'Unlock', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    nudgeSelection(dx, dy) {
      const ids = [...get().selection].filter((id) => {
        const m = movable(id);
        return m && !m.locked && !model.layers.get(m.layerId)?.locked;
      });
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const cmds: Command[] = ids.map((id) => {
        const m = movable(id)!;
        return model.devices.has(id)
          ? new MoveDeviceCommand(id, { x: m.x, y: m.y }, { x: m.x + dx, y: m.y + dy })
          : new MoveObjectCommand(id, { x: m.x, y: m.y }, { x: m.x + dx, y: m.y + dy });
      });
      // Fully-grouped links carry their waypoints by the same delta (matches drag).
      for (const l of model.links.values()) {
        if (!l.waypoints?.length) continue;
        if (idSet.has(l.sourceId) && idSet.has(l.targetId)) {
          const before = l.waypoints.map((p) => ({ x: p.x, y: p.y }));
          const after = before.map((p) => ({ x: p.x + dx, y: p.y + dy }));
          cmds.push(new UpdateLinkCommand(l.id, { waypoints: before }, { waypoints: after }));
        }
      }
      history.dispatch(transaction('Nudge', cmds), model);
      for (const id of ids) {
        const m = movable(id)!;
        index.update(id, { x: m.x, y: m.y, width: m.width, height: m.height });
      }
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    alignSelection(edge) {
      const items = [...get().selection]
        .map((id) => movable(id))
        .filter(
          (m): m is Device | CanvasObject =>
            !!m && !m.locked && !model.layers.get(m.layerId)?.locked,
        );
      if (items.length < 2) return;
      const minX = Math.min(...items.map((m) => m.x));
      const maxR = Math.max(...items.map((m) => m.x + m.width));
      const minY = Math.min(...items.map((m) => m.y));
      const maxB = Math.max(...items.map((m) => m.y + m.height));
      const cx = (minX + maxR) / 2;
      const cy = (minY + maxB) / 2;
      const target = (m: Device | CanvasObject): { x: number; y: number } => {
        switch (edge) {
          case 'left':
            return { x: minX, y: m.y };
          case 'right':
            return { x: maxR - m.width, y: m.y };
          case 'hcenter':
            return { x: Math.round(cx - m.width / 2), y: m.y };
          case 'top':
            return { x: m.x, y: minY };
          case 'bottom':
            return { x: m.x, y: maxB - m.height };
          case 'vcenter':
            return { x: m.x, y: Math.round(cy - m.height / 2) };
        }
      };
      const cmds: Command[] = [];
      for (const m of items) {
        const t = target(m);
        if (t.x === m.x && t.y === m.y) continue;
        cmds.push(
          model.devices.has(m.id)
            ? new MoveDeviceCommand(m.id, { x: m.x, y: m.y }, t)
            : new MoveObjectCommand(m.id, { x: m.x, y: m.y }, t),
        );
      }
      if (cmds.length === 0) return;
      history.dispatch(transaction('Align', cmds), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    distributeSelection(axis) {
      const items = [...get().selection]
        .map((id) => movable(id))
        .filter(
          (m): m is Device | CanvasObject =>
            !!m && !m.locked && !model.layers.get(m.layerId)?.locked,
        );
      if (items.length < 3) return;
      const cen = (m: Device | CanvasObject) =>
        axis === 'h' ? m.x + m.width / 2 : m.y + m.height / 2;
      const sorted = [...items].sort((a, b) => cen(a) - cen(b));
      const first = cen(sorted[0]!);
      const last = cen(sorted[sorted.length - 1]!);
      const step = (last - first) / (sorted.length - 1);
      const cmds: Command[] = [];
      for (let i = 1; i < sorted.length - 1; i++) {
        const m = sorted[i]!;
        const targetCenter = first + step * i;
        const t =
          axis === 'h'
            ? { x: Math.round(targetCenter - m.width / 2), y: m.y }
            : { x: m.x, y: Math.round(targetCenter - m.height / 2) };
        if (t.x === m.x && t.y === m.y) continue;
        cmds.push(
          model.devices.has(m.id)
            ? new MoveDeviceCommand(m.id, { x: m.x, y: m.y }, t)
            : new MoveObjectCommand(m.id, { x: m.x, y: m.y }, t),
        );
      }
      if (cmds.length === 0) return;
      history.dispatch(transaction('Distribute', cmds), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    tidyUp(covers) {
      const visible = [...model.devices.values()].filter((d) => !isParked(d) && onCanvas(d));
      const free = (d: Device) => !d.locked && !model.layers.get(d.layerId)?.locked;
      const picked = visible.filter((d) => get().selection.has(d.id) && free(d));
      const only = picked.length > 1 ? new Set(picked.map((d) => d.id)) : null;
      const pos = tidyPositions(
        visible.map((d) => ({
          id: d.id,
          x: d.x,
          y: d.y,
          width: d.width,
          height: d.height,
          fixed: !free(d) || (!!only && !only.has(d.id)),
          covers: covers?.(d),
        })),
        [...model.objects.values()].filter((o) => o.kind === 'shape' && onCanvas(o)),
      );
      if (pos.size === 0) return 0;
      const cmds: Command[] = [];
      for (const [id, to] of pos) {
        const d = model.devices.get(id)!;
        cmds.push(new MoveDeviceCommand(id, { x: d.x, y: d.y }, to));
      }
      for (const l of model.links.values()) {
        const before = l.waypoints;
        if (!before?.length || model.layers.get(l.layerId)?.locked) continue;
        const ends = [l.sourceId, l.targetId].flatMap((id) => {
          const d = model.devices.get(id);
          const to = pos.get(id);
          if (!d) return [];
          const at = (p: { x: number; y: number }) => ({ x: p.x + d.width / 2, y: p.y + d.height / 2 });
          return [{ from: at(d), to: at(to ?? d) }];
        });
        if (!pos.has(l.sourceId) && !pos.has(l.targetId)) continue;
        const after = followBends(before, ends);
        if (after.some((p, i) => p.x !== before[i]!.x || p.y !== before[i]!.y))
          cmds.push(new UpdateLinkCommand(l.id, { waypoints: before }, { waypoints: after }));
      }
      history.dispatch(transaction('Tidy up', cmds), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
      return pos.size;
    },

    groupSelection() {
      const ids = [...get().selection].filter((id) => movable(id));
      if (ids.length < 2) return;
      const gid = nanoid();
      const cmds = ids.map((id) =>
        model.devices.has(id)
          ? new UpdateDeviceCommand(
              id,
              { groupId: model.devices.get(id)!.groupId },
              { groupId: gid },
            )
          : new UpdateObjectCommand(
              id,
              { groupId: model.objects.get(id)!.groupId },
              { groupId: gid },
            ),
      );
      history.dispatch(transaction('Group', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    ungroupSelection() {
      const ids = [...get().selection].filter((id) => movable(id)?.groupId);
      if (ids.length === 0) return;
      const cmds = ids.map((id) =>
        model.devices.has(id)
          ? new UpdateDeviceCommand(
              id,
              { groupId: model.devices.get(id)!.groupId },
              { groupId: undefined },
            )
          : new UpdateObjectCommand(
              id,
              { groupId: model.objects.get(id)!.groupId },
              { groupId: undefined },
            ),
      );
      history.dispatch(transaction('Ungroup', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    groupMembers(id) {
      const gid = movable(id)?.groupId;
      if (!gid) return [id];
      const out: string[] = [];
      for (const d of model.devices.values()) if (d.groupId === gid) out.push(d.id);
      for (const o of model.objects.values()) if (o.groupId === gid) out.push(o.id);
      return out;
    },

    bringToFront() {
      applyZ(get, set, history, model, (sel, allZ) => {
        const top = Math.max(0, ...allZ) + 1;
        // Preserve relative order among the selected.
        return sel.map((d, i) => ({ id: d.id, z: top + i }));
      });
    },
    sendToBack() {
      applyZ(get, set, history, model, (sel, allZ) => {
        const bottom = Math.min(0, ...allZ) - sel.length;
        return sel.map((d, i) => ({ id: d.id, z: bottom + i }));
      });
    },
    bringForward() {
      applyZ(get, set, history, model, (sel) =>
        sel.map((d) => ({ id: d.id, z: (d.z ?? 0) + 1 })),
      );
    },
    sendBackward() {
      applyZ(get, set, history, model, (sel) =>
        sel.map((d) => ({ id: d.id, z: (d.z ?? 0) - 1 })),
      );
    },

    updateDevice(id, before, after) {
      commit(new UpdateDeviceCommand(id, before, after));
    },

    updateLink(id, before, after) {
      const link = model.links.get(id);
      if (link && (after.sourceIfaceId || after.targetIfaceId)) {
        const why = linkMisfit(deviceOf, { ...link, ...after });
        if (why) {
          set({ flash: why });
          return;
        }
      }
      commit(new UpdateLinkCommand(id, before, after));
    },

    rerouteSelectedLinks() {
      const sel = get().selection;
      const boxes = [...model.devices.values()].map((d) => ({ id: d.id, box: deviceBox(d) }));
      const cmds: Command[] = [];
      for (const id of sel) {
        const l = model.links.get(id);
        if (!l) continue;
        const a = model.devices.get(l.sourceId);
        const b = model.devices.get(l.targetId);
        if (!a || !b) continue;
        const ca = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
        const cb = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        const obstacles = boxes
          .filter((o) => o.id !== l.sourceId && o.id !== l.targetId)
          .map((o) => o.box);
        const route = avoidRoute(ca, cb, obstacles);
        const wp = route && route.length > 2 ? route.slice(1, -1) : [];
        const before = l.waypoints ?? [];
        cmds.push(
          new UpdateLinkCommand(
            id,
            { waypoints: before, routing: l.routing },
            { waypoints: wp, routing: 'orthogonal' },
          ),
        );
      }
      if (cmds.length === 0) return;
      history.dispatch(transaction('Reroute', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    editEach(kind, changes) {
      const cmds = changes
        .filter((c) => (kind === 'device' ? model.devices : model.links).has(c.id))
        .map((c) => (kind === 'device' ? new UpdateDeviceCommand(c.id, c.before, c.after) : new UpdateLinkCommand(c.id, c.before, c.after)));
      if (cmds.length === 0) return;
      history.commitCoalesceBoundary();
      commit(transaction(`Edit ${cmds.length} ${kind}s`, cmds));
      history.commitCoalesceBoundary();
      get().runValidation();
    },

    applyLinkLook(linkId) {
      const from = model.links.get(linkId);
      if (!from) return;
      const look = (l: Link) => ({ style: l.style, arrow: l.arrow, routing: l.routing, width: l.width });
      const after = look(from);
      const cmds = [...model.links.values()]
        .filter((l) => JSON.stringify(look(l)) !== JSON.stringify(after))
        .map((l) => new UpdateLinkCommand(l.id, look(l), after));
      if (cmds.length === 0) return;
      history.dispatch(transaction('Restyle links', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    relinkEndpoint(linkId, endpoint, newDeviceId) {
      const link = model.links.get(linkId);
      if (!link || !model.devices.has(newDeviceId)) return false;
      const otherId = endpoint === 'source' ? link.targetId : link.sourceId;
      if (newDeviceId === otherId) return false; // self-loop — reject
      const idKey = endpoint === 'source' ? 'sourceId' : 'targetId';
      const ifaceKey = endpoint === 'source' ? 'sourceIfaceId' : 'targetIfaceId';
      const labelKey = endpoint === 'source' ? 'sourceInterface' : 'targetInterface';
      if (link[idKey] === newDeviceId) return false; // no change
      commit(
        new UpdateLinkCommand(
          linkId,
          { [idKey]: link[idKey], [ifaceKey]: link[ifaceKey], [labelKey]: link[labelKey] },
          { [idKey]: newDeviceId, [ifaceKey]: undefined, [labelKey]: undefined },
        ),
      );
      get().runValidation();
      return true;
    },

    addInterface(deviceId, name) {
      const d = model.devices.get(deviceId);
      if (!d) return null;
      const existing = d.interfaces ?? [];
      const iface = createInterface(name ?? `eth${existing.length}`);
      commit(
        new UpdateDeviceCommand(
          deviceId,
          { interfaces: existing },
          { interfaces: [...existing, iface] },
        ),
      );
      return iface.id;
    },

    updateInterface(deviceId, ifaceId, partial) {
      const d = model.devices.get(deviceId);
      if (!d) return;
      const existing = d.interfaces ?? [];
      const next = existing.map((i) => (i.id === ifaceId ? { ...i, ...partial } : i));
      commit(
        new UpdateDeviceCommand(deviceId, { interfaces: existing }, { interfaces: next }),
      );
    },

    pairPassThrough(deviceId) {
      const d = model.devices.get(deviceId);
      if (!d) return null;
      // Refuse non-panels: the trace engine only passes through patch panels, so
      // coupling a switch would create wiring that is silently never followed.
      if (!isTransitive(d.type)) return null;

      const existing = d.interfaces ?? [];
      const plan = planPassThroughPairs(d);
      if (plan.createRear.length === 0 && plan.couple.length === 0) {
        return { created: 0, coupled: 0 };
      }

      // Copy first: the `before` snapshot must keep pointing at the untouched array.
      const next = existing.map((i) => ({ ...i }));
      const byId = new Map(next.map((i) => [i.id, i]));

      for (const { frontIfaceId, rearIfaceId } of plan.couple) {
        const front = byId.get(frontIfaceId);
        const rear = byId.get(rearIfaceId);
        if (!front || !rear) continue;
        front.side = 'front';
        front.throughTo = rear.id;
        rear.side = 'rear';
        rear.throughTo = front.id;
      }

      for (const { frontIfaceId, name } of plan.createRear) {
        const front = byId.get(frontIfaceId);
        if (!front) continue;
        // `kind` carries the media (RJ45 / LC), which is physically identical on both
        // faces of a pass-through. Speed and VLAN are usage properties, not wiring,
        // so the rear port starts clean.
        const rear = createInterface(name, {
          side: 'rear',
          throughTo: front.id,
          ...(front.kind ? { kind: front.kind } : {}),
        });
        front.side = 'front';
        front.throughTo = rear.id;
        next.push(rear);
      }

      // Boundary BEFORE the commit, not just after. This action emits an
      // UpdateDeviceCommand keyed on `interfaces` — exactly what `addInterface`
      // emits — so without a leading boundary it MERGES BACKWARDS into a preceding
      // run of port additions and one undo wipes the ports too.
      history.commitCoalesceBoundary();
      commit(
        new UpdateDeviceCommand(deviceId, { interfaces: existing }, { interfaces: next }),
      );
      history.commitCoalesceBoundary();
      get().runValidation();
      return { created: plan.createRear.length, coupled: plan.couple.length };
    },

    deleteInterface(deviceId, ifaceId) {
      const d = model.devices.get(deviceId);
      if (!d) return;
      const existing = d.interfaces ?? [];
      const next = existing.filter((i) => i.id !== ifaceId);
      if (next.length === existing.length) return;
      const cmds: Command[] = [
        new UpdateDeviceCommand(deviceId, { interfaces: existing }, { interfaces: next }),
      ];
      // Cascade: clear any link endpoint that referenced this interface.
      for (const l of model.links.values()) {
        const before: Partial<Link> = {};
        const after: Partial<Link> = {};
        if (l.sourceId === deviceId && l.sourceIfaceId === ifaceId) {
          before.sourceIfaceId = l.sourceIfaceId;
          before.sourceInterface = l.sourceInterface;
          after.sourceIfaceId = undefined;
          after.sourceInterface = undefined;
        }
        if (l.targetId === deviceId && l.targetIfaceId === ifaceId) {
          before.targetIfaceId = l.targetIfaceId;
          before.targetInterface = l.targetInterface;
          after.targetIfaceId = undefined;
          after.targetInterface = undefined;
        }
        if (Object.keys(after).length > 0) cmds.push(new UpdateLinkCommand(l.id, before, after));
      }
      // Cascade: drop any rack cable whose endpoint referenced this interface. Folded
      // into the SAME transaction as the port removal so deleting a cabled port and
      // cleaning up its cable undo together — otherwise the cable orphans (stale ifaceId
      // that survives save/load, vanishes from the render, but lingers in the CSV export).
      const validIfaceIds = next.map((i) => i.id);
      const keptCables = pruneCablesForInterfaces([...model.rackCables.values()], deviceId, validIfaceIds);
      for (const c of model.rackCables.values()) {
        if (!keptCables.some((k) => k.id === c.id)) cmds.push(new DeleteRackCableCommand(c.id));
      }
      history.dispatch(transaction('Delete interface', cmds), model);
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
      });
    },

    renameProject(before, after) {
      commit(new RenameProjectCommand(before, after));
      set({ projectName: after });
    },

    brand() {
      if (!brandCache || brandCache.logo !== model.project.logo || brandCache.assets !== model.assets)
        brandCache = { logo: model.project.logo, assets: model.assets, brand: brandOf(model.project, model.assets) };
      return brandCache.brand;
    },

    setLogo(change, label) {
      if (get().readOnly) return false;
      // Looked for in everything the project holds, also in what a newer version put there.
      let rest: string | undefined;
      const usedElsewhere = (id: string) => (rest ??= JSON.stringify({ ...get().getDocument(), assets: [], project: null })).includes(id);
      const full = noRoomFor(model.assets, [change.light, change.dark].filter((p) => !!p));
      if (full) {
        set({ flash: full });
        return false;
      }
      const after = changeLogo(model.project, model.assets, change, usedElsewhere);
      const [was, is] = [model.project.logo, after.project.logo];
      if (was?.light === is?.light && was?.dark === is?.dark && was?.organisation === is?.organisation) return false;
      history.commitCoalesceBoundary();
      commit(new SetLogoCommand(label, { project: model.project, assets: model.assets }, after));
      history.commitCoalesceBoundary();
      return true;
    },

    seedLogo(brand) {
      if (get().docRevision !== 0 || get().readOnly || model.project.logo) return;
      const { project, assets } = changeLogo(model.project, model.assets, wholeLogo(brand));
      model.project = project;
      model.assets = assets;
      set({ selection: get().selection }); // tells who shows it, without counting as a change
    },

    setMode(mode) {
      set({ mode });
    },

    setProjection(p) {
      set({ projection: p });
    },

    setFlowMode(on) {
      // Flow is an interaction mode (#87): entering it drops the selection and any
      // armed tool so no editing chrome sits over the simulation. Nothing here
      // touches the document — leaving Flow only forgets the what-if state.
      if (on) {
        if (!get().flowMode) set({ flowMode: true, mode: 'select', selection: new Set() });
      } else {
        set({ flowMode: false, flowFailed: [], flowTarget: null });
      }
    },
    toggleFlowFailed(id) {
      const cur = get().flowFailed;
      set({ flowFailed: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
    },
    clearFlowFailed() {
      set({ flowFailed: [] });
    },
    setFlowTarget(id) {
      set({ flowTarget: id });
    },

    endEdit() {
      // Close the current coalescing window so the next field edit is its own undo.
      history.commitCoalesceBoundary();
      set({ canUndo: history.canUndo, canRedo: history.canRedo });
      // The edit just settled: if the rule guard hasn't judged it yet, do it now
      // (no rev change follows a blur, so the debounced pass won't).
      if (ruleGuard && ruleGuard.seq !== history.seq) get().runValidation();
    },

    markSaved(saved) {
      if (
        saved &&
        (saved.identity !== get().docIdentity || saved.revision !== get().docRevision)
      ) {
        return false;
      }
      set({ dirty: false });
      return true;
    },

    markUnsaved() {
      set({ dirty: true });
    },

    setReadOnly(on) {
      if (get().readOnly !== on) set({ readOnly: on });
    },

    deleteSelection() {
      const ids = [...get().selection];
      if (ids.length === 0) return;
      const { deviceIds, linkIds, objectIds } = get().deletable(ids);
      if (deviceIds.length === 0 && linkIds.length === 0 && objectIds.length === 0)
        return;
      // Say at once which declared rules this delete breaks (only ones that held
      // before), so losing the second firewall isn't silent: settle the rule guard on
      // the design as it stands, delete, and let validation report the difference.
      history.commitCoalesceBoundary();
      settleRuleGuard();
      commit(new DeleteCommand(deviceIds, linkIds, objectIds), { reindex: true });
      history.commitCoalesceBoundary();
      // Deleting gear can strand the port scope on a device that no longer exists.
      // The inspector also resolves defensively, but clearing here keeps state honest.
      set({ selection: new Set(), selectedPort: null });
      get().runValidation();
    },

    select(ids, additive = false) {
      const next = additive ? new Set(get().selection) : new Set<string>();
      for (const id of ids) next.add(id);
      set({ selection: next, selectedPort: null });
    },

    boxSelect(box, additive = false) {
      const next = additive ? new Set(get().selection) : new Set<string>();
      for (const id of index.query(box)) if (onCanvas(movable(id)!)) next.add(id);
      set({ selection: next, selectedPort: null });
    },

    lassoSelect(points, additive = false) {
      const next = additive ? new Set(get().selection) : new Set<string>();
      const inside = (x: number, y: number) => pointInPolygon(x, y, points);
      for (const d of model.devices.values()) {
        if (onCanvas(d) && inside(d.x + d.width / 2, d.y + d.height / 2)) next.add(d.id);
      }
      for (const o of model.objects.values()) {
        if (onCanvas(o) && inside(o.x + o.width / 2, o.y + o.height / 2)) next.add(o.id);
      }
      set({ selection: next, selectedPort: null });
    },

    selectAll() {
      set({
        // What can be seen: Select all then Delete must not take things nobody was looking at.
        selection: new Set([
          ...[...model.devices.values()].filter((d) => !isParked(d) && onCanvas(d)),
          ...[...model.objects.values()].filter((o) => !(o.kind === 'text' && o.rackScope) && onCanvas(o)),
          ...[...model.links.values()].filter(onCanvas),
        ].map((e) => e.id)),
      });
    },

    clearSelection() {
      set({ selection: new Set(), selectedPort: null });
    },

    selectPort(deviceId, ifaceId) {
      const d = model.devices.get(deviceId);
      if (!d) return false;
      if (!(d.interfaces ?? []).some((i) => i.id === ifaceId)) return false;
      set({ selectedPort: { deviceId, ifaceId } });
      return true;
    },

    clearSelectedPort() {
      if (get().selectedPort) set({ selectedPort: null });
    },

    tracePort(deviceId, ifaceId) {
      return traceFrom([...model.devices.values()], [...model.rackCables.values()], {
        deviceId,
        ifaceId,
      });
    },

    reconcileCabling() {
      return reconcile(
        [...model.devices.values()],
        [...model.links.values()],
        [...model.rackCables.values()],
      );
    },

    portLabel(deviceId, ifaceId) {
      return portPath(
        [...model.locations.values()],
        [...model.racks.values()],
        [...model.devices.values()],
        deviceId,
        ifaceId,
      );
    },

    duplicateSelection() {
      const ids = [...get().selection].filter((id) => movable(id));
      if (ids.length === 0) return;
      const links = linksWithin(new Set(ids), model.links.values());
      addCopies('Duplicate', { movables: ids.map((id) => movable(id)!), links }, 24, (id) => id);
    },

    focusObject(id) {
      // For a link, focus its source device (links have no box of their own).
      const link = model.links.get(id);
      const targetId = link ? link.sourceId : id;
      set({
        ...bringIntoView([id, targetId]),
        selection: new Set([id]),
        focusTarget: targetId,
        focusTick: get().focusTick + 1,
      });
    },

    revealObjects(ids) {
      if (ids.length === 0) return;
      set({ ...bringIntoView(ids), selection: new Set(ids), focusTarget: null, focusTick: get().focusTick + 1 });
    },

    undo() {
      if (history.undo(model)) {
        // Rule steps change nothing on the canvas — say what came back or went.
        if (isRulesStep(history.last.command)) set({ flash: `Undid: ${history.last.label}.` });
        rebuildIndex();
        activeViewHiddenLayers = null;
        const activeLayerId = model.layers.has(get().activeLayerId)
          ? get().activeLayerId
          : (model.layers.keys().next().value ?? 'default');
        set({
          rev: get().rev + 1,
          canUndo: history.canUndo,
          canRedo: history.canRedo,
          dirty: true,
          projectName: model.project.name,
          activeLayerId,
          activeViewId: null,
        });
      }
    },

    redo() {
      if (history.redo(model)) {
        if (isRulesStep(history.last.command)) set({ flash: `Redid: ${history.last.label}.` });
        rebuildIndex();
        activeViewHiddenLayers = null;
        const activeLayerId = model.layers.has(get().activeLayerId)
          ? get().activeLayerId
          : (model.layers.keys().next().value ?? 'default');
        set({
          rev: get().rev + 1,
          canUndo: history.canUndo,
          canRedo: history.canRedo,
          dirty: true,
          projectName: model.project.name,
          activeLayerId,
          activeViewId: null,
        });
      }
    },

    runValidation() {
      resetIssueIds();
      const devices = [...model.devices.values()];
      const links = [...model.links.values()];
      const issues = validate({
        devices,
        links,
        vlans: [...model.vlans.values()],
        subnets: [...model.subnets.values()],
        racks: [...model.racks.values()],
        locations: [...model.locations.values()],
        rackCables: [...model.rackCables.values()],
      });
      // Topology health rides the same debounce — all O(V+E), main-thread (eng-review lock).
      const health = analyzeHealth(devices, links);
      // Declared rules re-evaluate on the same pass (built-in + authored custom);
      // disabled/empty ones cost nothing.
      const invCtx = { ...ruleCtx(), devices, links };
      const invariantViolations = [
        ...evaluateInvariants(invCtx, get().invariantsEnabled),
        ...evaluateCustomRules(get().customRules, invCtx),
      ];
      // What each met rule depends on: one remove-and-re-check per device, so only
      // when something is declared — and only when something it depends on changed.
      const ruleSupports = supportsFor(invCtx, new Set(invariantViolations.map((v) => v.id)));
      const baseline = ruleGuard;
      const guard = guardRules(invariantViolations);
      if (guard.revert && history.revertTo(guard.revert, model)) {
        // Take the edit back, re-check the design as it now stands, then say why.
        ruleGuard = baseline;
        rebuildIndex();
        set({
          rev: get().rev + 1,
          canUndo: history.canUndo,
          canRedo: history.canRedo,
          selection: new Set([...get().selection].filter((id) => model.devices.has(id) || model.links.has(id) || model.objects.has(id))),
        });
        get().runValidation();
        set({ flash: guard.flash ?? null });
        return;
      }
      if (guard.unblocked) guardFlash = { text: guard.unblocked.flash, ids: guard.unblocked.ids };
      set({
        issues,
        health,
        invariantViolations,
        ruleSupports,
        ruleCheckRev: get().ruleCheckRev + 1,
        // No guard verdict → leave whatever banner is up alone.
        ...(guard.revert
          ? { flash: guard.unblocked?.flash ?? null }
          : guard.flash !== undefined
            ? { flash: guard.flash }
            : {}),
      });
    },

    invariantsAll() {
      return BUILT_IN_INVARIANTS;
    },

    toggleInvariant(id) {
      const next = new Set(get().invariantsEnabled);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      const label = BUILT_IN_INVARIANTS.find((i) => i.id === id)?.label ?? id;
      // Declaring/retracting a rule changes the document (schema v6) → dirty, so
      // autosave and Save persist it; and it's one undo step.
      commitRules(`${next.has(id) ? 'Declare' : 'Retract'} ${label}`, { invariants: next });
      get().runValidation();
      const v = get().invariantViolations.find((x) => x.id === id);
      set({ flash: next.has(id) ? `Declared ${label} — ${v ? violationTodo(v) : 'met'}.` : `Retracted ${label}.` });
    },

    restoreInvariant(id) {
      // Each rule delegates to the fixer that already owns its remedy; each of
      // those is its own undoable, validated step and sets its own flash.
      switch (id) {
        case 'no-single-point-of-failure':
          return get().hardenDesign();
        case 'every-device-addressed':
          return get().autoAddressDevices();
        case 'every-device-named':
          return get().nameUnnamedDevices();
        case 'every-subnet-has-gateway':
          return get().assignGateways();
        default:
          return restorePlacement(id) || restoreCount(id) || restoreNaming(id);
      }
    },

    restoreAllInvariants() {
      // Dependency order: count rules and harden mint copies; then name them; then placement rules
      // home their roles into the declared subnets (an unaddressed device lands
      // there directly); then address whatever's left; then adopt gateways once
      // devices are addressed. Re-reading the violations each step lets a rule a
      // twin just broke get mended in this pass.
      const ofKind = (kind: string) =>
        get()
          .customRules.filter((r) => r.kind === kind)
          .map((r) => r.id);
      const placements = ofKind('placement');
      const counts = ofKind('count');
      const namings = ofKind('naming');
      const declared = (id: string) =>
        get().invariantsEnabled.has(id) || placements.includes(id) || counts.includes(id) || namings.includes(id);
      const ORDER = [
        ...counts,
        'no-single-point-of-failure',
        // Naming standards before the generic "every device is named", so a fresh twin
        // gets "FW-3", not "Firewall 2".
        ...namings,
        'every-device-named',
        ...placements,
        'every-device-addressed',
        'every-subnet-has-gateway',
      ];
      let total = 0;
      for (const id of ORDER) {
        if (!declared(id)) continue;
        if (get().invariantViolations.some((v) => v.id === id)) {
          total += get().restoreInvariant(id);
        }
      }
      set({
        flash:
          total === 0
            ? 'Nothing to restore — every declared rule is already met.'
            : `Restored declared rules — ${total} change${total === 1 ? '' : 's'}.`,
      });
      return total;
    },

    addCustomRule(kind, fromRole, toRole, min) {
      const from = fromRole.trim();
      const to = toRole.trim();
      // Saying a declared rule again with a new number changes it, not stacks a twin.
      const restated = hasMinimum(kind)
        ? findRestated(get().customRules, { kind, fromRole: from, toRole: kind === 'count' ? '' : to })
        : undefined;
      if (restated) {
        get().setCustomRuleMin(restated.id, min);
        return;
      }
      // The same placement, isolation or naming rule twice is one rule.
      const twin = hasMinimum(kind)
        ? undefined
        : findRestated(get().customRules, {
            kind,
            fromRole: from,
            toRole: kind === 'isolation' ? to : '',
            ...(kind === 'placement' ? { subnet: placementRef(to) } : {}),
            ...(kind === 'naming' ? { pattern: to } : {}),
          });
      if (twin) {
        set({ flash: `${customRuleLabel(twin)} is already declared.` });
        return;
      }
      const rule =
        kind === 'isolation'
          ? createIsolationRule(from, to)
          : kind === 'placement'
            ? createPlacementRule(from, to) // `toRole` carries the subnet ref
            : kind === 'naming'
              ? createNamingRule(from, to) // `toRole` carries the name template
            : kind === 'count'
              ? createCountRule(from, clampRuleMin('count', min))
              : createConnectivityRule(from, to, clampRuleMin('connectivity', min));
      commitRules(`Declare ${customRuleLabel(rule)}`, { customRules: [...get().customRules, rule] });
      get().runValidation();
      const v = get().invariantViolations.find((x) => x.id === rule.id);
      set({ flash: `Declared ${customRuleLabel(rule)} — ${v ? violationTodo(v) : 'met'}.` });
    },

    importRules(text, fileName) {
      const read = readRulesFile(text);
      if (!read.ok) {
        set({ flash: read.desktop ? read.error : `Couldn’t load rules from “${fileName}” — ${read.error}.` });
        return;
      }
      const m = mergeRules(
        { invariants: get().invariantsEnabled, customRules: get().customRules, enforced: get().rulesEnforced },
        read,
      );
      const total = m.added + m.changed + m.same;
      if (m.added + m.changed + m.newlyEnforced === 0) {
        set({ flash: `All ${plural(total, 'rule')} in “${fileName}” are already declared.` });
        return;
      }
      commitRules(`Import rules from “${fileName}”`, m.next);
      get().runValidation();
      const parts = [
        m.added > 0 ? `${m.added} added` : '',
        m.changed > 0 ? `${m.changed} changed to the file’s minimum` : '',
        m.same > 0 ? `${m.same} already declared` : '',
        m.newlyEnforced > 0 ? `${m.newlyEnforced} now enforced` : '',
      ].filter(Boolean);
      const unmet = get().invariantViolations.length;
      set({
        flash: `Loaded ${plural(total, 'rule')} from “${fileName}”: ${parts.join(', ')} — ${
          unmet === 0 ? 'all met' : `${unmet} not met`
        }.`,
      });
    },

    setCustomRuleMin(id, min) {
      const old = get().customRules.find((r) => r.id === id);
      const next = clampRuleMin(old?.kind ?? 'count', min);
      if (!old || !hasMinimum(old.kind) || !Number.isFinite(next)) return;
      if (next === old.min) {
        set({ flash: `${customRuleLabel(old)} is already declared.` });
        return;
      }
      const rule = { ...old, min: next };
      commitRules(`Change ${customRuleLabel(old)} to ${next}`, {
        customRules: get().customRules.map((r) => (r.id === id ? rule : r)),
      });
      get().runValidation();
      const v = get().invariantViolations.find((x) => x.id === id);
      set({
        flash: `${next > old.min ? 'Tightened' : 'Loosened'} to ${customRuleLabel(rule)} (was ${old.min}) — ${
          v ? violationTodo(v) : 'met'
        }.`,
      });
    },

    ruleContext() {
      return ruleCtx();
    },

    applyRuleFix(fix) {
      if (fix.kind === 'connect') {
        const id = get().connect(fix.deviceId, fix.targetId);
        get().runValidation();
        if (id && model.links.has(id)) {
          set({ flash: `Connected ${fix.deviceName} to ${fix.targetName}. ${keys('⌘Z')} takes the link back.` });
        }
        return;
      }
      if (!model.links.has(fix.linkId)) return;
      get().select([fix.linkId]);
      get().deleteSelection();
      get().runValidation();
      if (!model.links.has(fix.linkId)) set({ flash: `Cut ${fix.linkLabel}. ${keys('⌘Z')} puts the link back.` });
    },

    applyAllRuleFixes() {
      const rules = { invariants: get().invariantsEnabled, customRules: get().customRules };
      let ctx = ruleCtx();
      const cmds: Command[] = [];
      const done: string[] = [];
      const skip = new Set<string>();
      // Plan on a working copy: one fix, re-plan, the next — so the second uplink is
      // chosen knowing about the first. Bounded so a fix that doesn't stick can't spin.
      for (let i = 0; i < 100; i++) {
        // Close breaches before wiring: cuts first, then uplinks. Only plan as far as
        // the next usable fix (skipped ones are why `max` grows), then re-plan.
        const next = (kind: RuleFix['kind']) =>
          ruleFixes(ctx, rules, { kind, max: skip.size + 1 }).find((f) => !skip.has(f.key));
        const fix = next('cut') ?? next('connect');
        if (!fix) break;
        if (fix.kind === 'connect') {
          const link = newLink(fix.deviceId, fix.targetId, firstLayerId());
          cmds.push(new AddLinkCommand(link));
          ctx = { ...ctx, links: [...ctx.links, link] };
          done.push(`connected ${fix.deviceName} to ${fix.targetName}`);
        } else {
          if (get().deletable([fix.linkId]).linkIds.length === 0) {
            skip.add(fix.key); // on a locked layer: leave it, say nothing changed
            continue;
          }
          cmds.push(new DeleteCommand([], [fix.linkId], []));
          ctx = { ...ctx, links: ctx.links.filter((l) => l.id !== fix.linkId) };
          done.push(`cut ${fix.linkLabel}`);
        }
      }
      if (cmds.length === 0) {
        set({ flash: 'No quick fixes to apply — the broken rules need a choice Conductor won’t make for you.' });
        return 0;
      }
      history.commitCoalesceBoundary();
      settleRuleGuard();
      history.dispatch(transaction(`Apply ${cmds.length} rule fix${cmds.length === 1 ? '' : 'es'}`, cmds), model);
      history.commitCoalesceBoundary();
      rebuildIndex();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      get().runValidation();
      // An enforced rule may have taken it back (that banner stands); otherwise say what changed.
      if (history.last.kind === 'do') {
        const shown = done.slice(0, 3).join('; ');
        const more = done.length > 3 ? `; and ${done.length - 3} more` : '';
        const left = get().invariantViolations.length;
        set({
          flash: `Applied ${cmds.length} fix${cmds.length === 1 ? '' : 'es'}: ${shown}${more}. ${
            left === 0 ? 'Every declared rule is met.' : `${left} rule${left === 1 ? '' : 's'} still not met.`
          } ${keys('⌘Z')} undoes all of it.`,
        });
      }
      return cmds.length;
    },

    deletable(ids) {
      // Locked devices/objects, and anything on a locked layer, are protected.
      const layerLocked = (lid: string) => model.layers.get(lid)?.locked ?? false;
      return {
        deviceIds: ids.filter((id) => {
          const d = model.devices.get(id);
          return !!d && !d.locked && !layerLocked(d.layerId);
        }),
        linkIds: ids.filter((id) => {
          const l = model.links.get(id);
          return !!l && !layerLocked(l.layerId);
        }),
        objectIds: ids.filter((id) => {
          const o = model.objects.get(id);
          return !!o && !o.locked && !layerLocked(o.layerId);
        }),
      };
    },

    toggleEnforced(id) {
      const builtIn = BUILT_IN_INVARIANTS.find((i) => i.id === id);
      const custom = get().customRules.find((r) => r.id === id);
      const declared = builtIn ? get().invariantsEnabled.has(id) : !!custom;
      if (!declared) return;
      const label = builtIn ? builtIn.label : customRuleLabel(custom!);
      const next = new Set(get().rulesEnforced);
      const on = !next.has(id);
      if (on) next.add(id);
      else next.delete(id);
      commitRules(`${on ? 'Enforce' : 'Stop enforcing'} ${label}`, { enforced: next });
      get().runValidation();
      const broken = get().invariantViolations.some((v) => v.id === id);
      set({
        flash: on
          ? `Enforcing ${label}: an edit that would break it gets taken back${broken ? ' (it’s broken now; it holds the line once it’s met)' : ''}.`
          : `No longer enforcing ${label}: edits that break it are flagged, not taken back.`,
      });
    },

    removeCustomRule(id) {
      const rule = get().customRules.find((r) => r.id === id);
      if (!rule) return;
      commitRules(`Retract ${customRuleLabel(rule)}`, { customRules: get().customRules.filter((r) => r.id !== id) });
      set({ flash: `Retracted ${customRuleLabel(rule)}.` });
      get().runValidation();
    },

    checkRedundancy(sourceId, targetId) {
      return edgeDisjointPaths(
        [...model.devices.values()],
        [...model.links.values()],
        sourceId,
        targetId,
      );
    },

    openSample(doc) {
      if (get().readOnly) return false;
      get().closeSample();
      judgePendingEdit();
      const behind = { model, baseDoc, activeViewHiddenLayers, siteCameras, outsideSite, state: get(), camera: { ...currentCamera } };
      const steps = history.setAside();
      rawSet({ sample: true });
      get().loadDoc(doc);
      leaveSample = () => {
        steps();
        ({ model, baseDoc, activeViewHiddenLayers, siteCameras, outsideSite } = behind);
        pendingCamera = behind.camera;
        rebuildIndex();
        rawSet({ ...behind.state, rev: get().rev + 1, cameraTick: get().cameraTick + 1, flash: null, sample: false });
      };
      // Not the number the next document will have.
      rawSet({ docIdentity: -1 - behind.state.docIdentity });
      return true;
    },

    closeSample() {
      const leave = leaveSample;
      leaveSample = null;
      leave?.();
    },

    loadDoc(doc) {
      get().closeSample(); // whatever takes its place takes the place of what was open
      // Read the rules first, defensively: they're hand-editable JSON, and a bad
      // field must not throw after the model below has already been swapped in.
      const strings = (x: unknown): string[] =>
        Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [];
      const loadedInvariants = new Set<string>(strings(doc.invariants));
      const loadedCustomRules = (Array.isArray(doc.customRules) ? doc.customRules : [])
        .map(sanitizeStoredRule)
        .filter((r): r is CustomRuleSpec => r !== null);
      const loadedEnforced = strings(doc.enforcedRules);
      // Last moment the outgoing document is still readable (pending autosave).
      for (const fn of [...beforeSwapListeners]) {
        try {
          fn();
        } catch {
          /* a listener's failure must not block the load */
        }
      }
      // Check the new model BEFORE adopting it. A throw after the swap would leave the
      // new document under the old one's identity, and Save would write it into the
      // previous project's file.
      const next = fromDocument(doc);
      resetIssueIds();
      const nextIssues = validate({
        devices: [...next.devices.values()],
        links: [...next.links.values()],
        vlans: [...next.vlans.values()],
        subnets: [...next.subnets.values()],
        racks: [...next.racks.values()],
        locations: [...next.locations.values()],
        rackCables: [...next.rackCables.values()],
      });
      const nextCtx = ruleCtx(next);
      // Declared rules travel with the file (built-in v6 + custom v7): adopt the
      // design's own and evaluate them against the just-loaded model.
      const nextViolations = [
        ...evaluateInvariants(nextCtx, loadedInvariants),
        ...evaluateCustomRules(loadedCustomRules, nextCtx),
      ];
      model = next;
      baseDoc = doc;
      history.clear();
      rebuildIndex();
      activeViewHiddenLayers = null;
      pendingCamera = null;
      siteCameras = new Map();
      set({
        rev: get().rev + 1,
        ...wholeDesign(),
        selection: new Set(),
        issues: nextIssues,
        invariantsEnabled: loadedInvariants,
        customRules: loadedCustomRules,
        rulesEnforced: new Set(
          loadedEnforced.filter((id) => loadedInvariants.has(id) || loadedCustomRules.some((r) => r.id === id)),
        ),
        invariantViolations: nextViolations,
        canUndo: false,
        canRedo: false,
        dirty: false,
        // A different document: new identity, fresh revision (nothing edited yet).
        docIdentity: get().docIdentity + 1,
        docRevision: 0,
        projectName: doc.project.name,
        activeLayerId: model.layers.keys().next().value ?? 'default',
        activeViewId: null,
        projection: 'flat',
        cameraTick: 0,
        frameTick: 0,
      });
    },

    restoreVersion(doc) {
      if (get().readOnly) return;
      const strings = (x: unknown): string[] =>
        Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [];
      const next = { ...doc, project: { ...doc.project, id: model.project.id } };
      const invariants = new Set(strings(doc.invariants));
      const customRules = (Array.isArray(doc.customRules) ? doc.customRules : [])
        .map(sanitizeStoredRule)
        .filter((r): r is CustomRuleSpec => r !== null);
      const declared = new Set([...invariants, ...customRules.map((r) => r.id)]);
      const enforced = new Set(strings(doc.enforcedRules).filter((id) => declared.has(id)));
      const command = new ReplaceDocumentCommand(
        'Restore version',
        fromDocument(next),
        {
          base: next,
          rules: { invariants, customRules, enforced },
        },
        {
          read: () => ({
            base: baseDoc,
            rules: {
              invariants: get().invariantsEnabled,
              customRules: get().customRules,
              enforced: get().rulesEnforced,
            },
          }),
          write: ({ base, rules }) => {
            baseDoc = base;
            writeRules(rules);
          },
        },
      );
      judgePendingEdit();
      history.commitCoalesceBoundary();
      history.dispatch(command, model);
      history.commitCoalesceBoundary();
      // The restored design is the new baseline: an enforced rule it doesn't meet
      // must not take the restore back.
      ruleGuard = null;
      settleRuleGuard();
      rebuildIndex();
      resetIssueIds();
      activeViewHiddenLayers = null;
      siteCameras = new Map();
      set({
        rev: get().rev + 1,
        ...wholeDesign(),
        selection: new Set(),
        selectedPort: null,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        projectName: model.project.name,
        activeLayerId: model.layers.has(get().activeLayerId)
          ? get().activeLayerId
          : (model.layers.keys().next().value ?? 'default'),
        activeViewId: null,
      });
      get().runValidation();
    },

    getDocument() {
      // Declared rules live in store state, not the diagram model — fold them into
      // the serialized doc here so they travel with the file (built-in v6 + custom v7).
      return {
        ...toDocument(model, baseDoc),
        madeWith: MADE_WITH, // every save, export, autosave and version is written from here
        invariants: [...get().invariantsEnabled],
        customRules: get().customRules,
        enforcedRules: [...get().rulesEnforced],
      };
    },

    newProject(now) {
      // loadDoc already leaves it clean, with a new identity (no file, no draft binding).
      get().loadDoc(createEmptyDocument(now));
    },

    visibleDevices(viewport) {
      const ids = index.query(viewport);
      const hidden = outOfView();
      const out: Device[] = [];
      for (const id of ids) {
        const d = model.devices.get(id);
        if (d && !hidden.has(id)) out.push(d);
      }
      return out;
    },

    visibleLinks(viewport) {
      // A link is visible if its drawn route crosses the viewport — not just if an
      // endpoint does: a long cable with both ends off-screen still draws where it
      // passes through (#34). Each link's cached route bounds reject almost every
      // off-screen link in one numeric compare; survivors keep the old fast path
      // (an endpoint device in view), else their route is tested leg by leg — the
      // straight run, the orthogonal elbow, or each waypoint segment.
      const cull = linkCullBounds(get().rev);
      const hidden = outOfView();
      const visible = new Set(index.query(viewport));
      const minX = viewport.x;
      const minY = viewport.y;
      const maxX = viewport.x + viewport.width;
      const maxY = viewport.y + viewport.height;
      const { links, bounds, pads } = cull;
      const out: Link[] = [];
      for (let i = 0; i < links.length; i++) {
        const k = i * 4;
        if (bounds[k]! > maxX || bounds[k + 1]! > maxY || bounds[k + 2]! < minX || bounds[k + 3]! < minY)
          continue;
        const l = links[i]!;
        if (hidden.has(l.id)) continue;
        if (visible.has(l.sourceId) || visible.has(l.targetId)) {
          out.push(l);
          continue;
        }
        const a = model.devices.get(l.sourceId)!;
        const b = model.devices.get(l.targetId)!;
        const pad = pads[i]!;
        const hit =
          pad >= 0
            ? segmentHitsRect(
                a.x + a.width / 2,
                a.y + a.height / 2,
                b.x + b.width / 2,
                b.y + b.height / 2,
                minX - pad,
                minY - pad,
                maxX + pad,
                maxY + pad,
              )
            : polylineIntersectsBox(routePoints(l, a, b), viewport);
        if (hit) out.push(l);
      }
      return out;
    },

    visibleObjects(viewport) {
      // Objects (shapes/zones/text/image underlays) share the spatial index with
      // devices, so the same query culls off-screen ones on large diagrams.
      const hidden = outOfView();
      const out: CanvasObject[] = [];
      for (const id of index.query(viewport)) {
        const o = model.objects.get(id);
        if (o && !hidden.has(id)) out.push(o);
      }
      return out;
    },

    getDevice(id) {
      return model.devices.get(id);
    },

    getLink(id) {
      return model.links.get(id);
    },

    devicesAll() {
      return [...model.devices.values()];
    },

    linkCount: () => model.links.size,
    linksAll() {
      return [...model.links.values()];
    },

    addVlan(vlanId, name) {
      const v = createVlan(vlanId, name);
      commit(new AddVlanCommand(v));
      history.commitCoalesceBoundary();
      return v.id;
    },
    updateVlan(id, before, after) {
      commit(new UpdateVlanCommand(id, before, after));
    },
    deleteVlan(id) {
      commit(new DeleteVlanCommand(id));
      history.commitCoalesceBoundary();
    },
    vlansAll() {
      return [...model.vlans.values()].sort((a, b) => a.vlanId - b.vlanId);
    },

    addSubnet(cidr) {
      const s = createSubnet(cidr);
      commit(new AddSubnetCommand(s));
      history.commitCoalesceBoundary();
      return s.id;
    },
    updateSubnet(id, before, after) {
      commit(new UpdateSubnetCommand(id, before, after));
    },
    deleteSubnet(id) {
      commit(new DeleteSubnetCommand(id));
      history.commitCoalesceBoundary();
    },
    subnetsAll() {
      return [...model.subnets.values()];
    },

    addRack(name) {
      const r = createRack(name);
      commit(new AddRackCommand(r));
      history.commitCoalesceBoundary();
      return r.id;
    },
    updateRack(id, before, patch) {
      // A height is a whole number of U, 1–1000, whoever asks (the Racks table,
      // a template, a script): a taller rack could not be drawn — or reopened.
      const rack = model.racks.get(id);
      // A vertical bracket has fewer still, unless a file came with more.
      const most = rack && isBracket({ ...rack, ...patch }) ? Math.max(BRACKET_MAX_U, rack.ruHeight) : Infinity;
      const after =
        patch.ruHeight === undefined ? patch : { ...patch, ruHeight: Math.min(most, clampRackUnits(patch.ruHeight)) };
      // A full-height rail item (PDU, vertical manager) follows its rack's new height.
      const h = after.ruHeight;
      const follow = rack && h != null && h !== rack.ruHeight
        ? [...model.devices.values()].filter((d) => isFullHeightRail(d, rack))
        : [];
      if (follow.length > 0) {
        commit(
          transaction('Resize rack', [
            new UpdateRackCommand(id, before, after),
            ...follow.map((d) => new UpdateDeviceCommand(d.id, { ruSpan: d.ruSpan }, { ruSpan: h })),
          ]),
        );
        return;
      }
      commit(new UpdateRackCommand(id, before, after));
    },
    rebuildRack(id, to) {
      const rack = model.racks.get(id);
      if (!rack) return { after: {}, moves: [], left: [] };
      const plan = planRebuild(rack, [...model.devices.values()], to);
      const keys = Object.keys(plan.after) as (keyof Rack)[];
      if (keys.length === 0 || plan.left.length > 0) return plan;
      get().asOneStep('Change rack', () => {
        get().updateRack(id, Object.fromEntries(keys.map((k) => [k, rack[k]])) as Partial<Rack>, plan.after);
        for (const { device, ru } of plan.moves) commit(new UpdateDeviceCommand(device.id, { ru: device.ru }, { ru }));
      });
      get().runValidation();
      return plan;
    },
    deleteRack(id) {
      get().deleteRacks([id]);
    },
    deleteRacks(ids) {
      const racks = [...new Set(ids)].flatMap((id) => model.racks.get(id) ?? []);
      if (racks.length === 0) return;
      const { more, gear } = rackRemains(racks.map((r) => r.id));
      commitPlaces(racks.length === 1 ? 'Delete rack' : 'Delete racks', { goneRacks: racks.map((r) => r.id), more });
      if (gear.length > 0) {
        const what = racks.length === 1 && racks[0]!.name ? racks[0]!.name : count(racks.length, 'rack');
        set({ flash: `Deleted ${what}. ${racks.length === 1 ? 'Its' : 'Their'} ${count(gear.length, 'unit is', 'units are')} now under Unplaced gear.` });
      }
    },
    asOneStep(label, edits) {
      history.commitCoalesceBoundary();
      const from = history.checkpoint();
      const out = edits();
      history.squash(from, label);
      history.commitCoalesceBoundary();
      return out;
    },
    addLocation(name, kind, parentId) {
      const l = createLocation(name, kind, parentId ? { parentId } : {});
      commit(new AddLocationCommand(l));
      history.commitCoalesceBoundary();
      get().runValidation();
      return l.id;
    },
    updateLocation(id, before, after) {
      // Another kind can make another area: a room is one, a row in it is not.
      if (after.kind !== undefined) return commitPlaces('Change place', { places: [{ id, after }] });
      commit(new UpdateLocationCommand(id, before, after));
      get().runValidation();
    },
    reparentLocation(id, parentId) {
      if (!model.locations.has(id)) return false;
      // Guard BEFORE writing: a command's contract is reversibility, not legality.
      if (parentId != null && !model.locations.has(parentId)) return false;
      const locs = [...model.locations.values()];
      if (wouldCycle(locs, id, parentId)) return false;
      const current = model.locations.get(id)!;
      if ((current.parentId ?? undefined) === (parentId ?? undefined)) return true;
      commitPlaces('Move place', { places: [{ id, after: { parentId } }] });
      return true;
    },
    deleteLocation(id) {
      if (!model.locations.has(id)) return null;
      const blockers = deleteBlockers(
        [...model.locations.values()],
        [...model.racks.values()],
        [...model.devices.values()],
        id,
      );
      if (isBlocked(blockers)) return blockers;
      commit(new DeleteLocationCommand(id));
      history.commitCoalesceBoundary();
      get().runValidation();
      return null;
    },
    setRackLocation(rackId, locationId) {
      const rack = model.racks.get(rackId);
      if (!rack || rack.locationId === locationId) return;
      get().placeRacks([rackId], locationId ?? null, undefined, true);
    },
    addRackIn(name, fields, room) {
      return get().addRacks({ name, count: 1, fields }, room)[0]!;
    },
    addRacks({ name, count: n, fields, template }, room) {
      const { id: to, made } = roomFor(room);
      const names = nameSequence(name, n, [...model.racks.values()]);
      const devices: Device[] = [];
      const cables: RackCable[] = [];
      const taken = new Set([...model.devices.values()].map((d) => d.name.trim().toLowerCase()));
      const racks = names.map((rackName) => {
        if (!template) return createRack(rackName, clampRackUnits(fields.ruHeight ?? 42), { ...fields });
        const ready = templateRacks(template, 0, firstLayerId());
        const rack: Rack = { ...ready.racks[0]!, name: rackName, order: undefined };
        devices.push(...ready.devices.map((d) => ({ ...d, name: nextNameLike(d.name, taken) })));
        cables.push(...ready.cables);
        return rack;
      });
      commitCopies(n === 1 ? 'Add rack' : 'Add racks', { racks, devices, cables }, made, () => to ?? undefined);
      return racks.map((r) => r.id);
    },
    addArea(name, { parentId, parentName, rackIds = [] } = {}) {
      const locations = [...model.locations.values()];
      const around = parentName?.trim() ? createLocation(parentName.trim(), 'building') : undefined;
      const within = around?.id ?? (parentId && model.locations.has(parentId) ? parentId : undefined);
      // Racks taken out of one room: the new one stands beside it.
      const named = rackAreas([...model.racks.values()], locations, emptyNow()).areas.filter((a) => a.id !== null);
      const from = new Set(rackIds.map((id) => areaIdOf(locations, model.racks.get(id)?.locationId)));
      const beside = from.size === 1 ? named.findIndex((a) => from.has(a.id)) : -1;
      const place = createLocation(name.trim(), 'room', {
        ...(within ? { parentId: within } : {}),
        extra: withMarks(undefined, { kept: true, at: beside < 0 ? named.length : beside + 1 }),
      });
      const made = [...(around ? [around] : []), place];
      commitPlaces('New room', {
        newPlaces: made,
        racks: rackIds.length > 0 ? planPlaceRacks([...model.racks.values()], [...locations, ...made], rackIds, place.id, { keep: [...emptyNow(), place.id] }) : [],
      });
      return place.id;
    },
    placeRacks(rackIds, placeId, before, exact = false) {
      if (placeId !== null && !model.locations.has(placeId)) return;
      const ids = rackIds.filter((id) => model.racks.has(id));
      if (ids.length === 0) return;
      commitPlaces(ids.length === 1 ? 'Move rack' : 'Move racks', {
        racks: planPlaceRacks([...model.racks.values()], [...model.locations.values()], ids, placeId, { before, exact, keep: emptyNow() }),
      });
    },
    emptyRooms: emptyNow,
    moveArea(areaId, to) {
      commitPlaces('Move room', planMoveArea(rackAreas([...model.racks.values()], [...model.locations.values()], emptyNow()), areaId, to));
    },
    setRoomColor(roomId, color) {
      const place = model.locations.get(roomId);
      if (!place || roomMarks(place).color === color) return;
      commitPlaces('Color room', { places: [setMarks(place, { color })] });
    },
    deleteRoom(roomId, racks) {
      leaveRoom(roomId, 'Delete room', racks, false);
    },
    mergeRooms(fromId, intoId) {
      leaveRoom(fromId, 'Merge rooms', { to: intoId }, true);
    },
    clipRacks(ids) {
      return clipRacks(ids, get().racksInOrder(), [...model.devices.values()], [...model.rackCables.values()]);
    },
    pasteRacks(clip, roomId) {
      if (clip.racks.length === 0) return [];
      const to = roomId !== null && model.locations.has(roomId) ? roomId : undefined;
      const made = copyRacks(clip, [...model.racks.values()], () => to);
      const layer = firstLayerId();
      made.devices = made.devices.map((d) => (model.layers.has(d.layerId) ? d : { ...d, layerId: layer }));
      commitCopies(made.racks.length === 1 ? 'Paste rack' : 'Paste racks', made, [], () => to);
      return made.racks.map((r) => r.id);
    },
    cloneRoom(roomId) {
      const room = model.locations.get(roomId);
      if (!room) return null;
      const locations = [...model.locations.values()];
      const all = { locations, racks: get().racksInOrder(), devices: [...model.devices.values()], rackCables: [...model.rackCables.values()], links: [] };
      const { racks, rows } = roomContents(all, roomId);
      const named = rackAreas(all.racks, locations, emptyNow()).areas.filter((a) => a.id !== null);
      const taken = new Set(locations.filter((l) => l.parentId === room.parentId).map((l) => l.name.trim().toLowerCase()));
      const copy = createLocation(nextNameLike(room.name, taken), room.kind, {
        ...(room.parentId ? { parentId: room.parentId } : {}),
        ...(room.notes ? { notes: room.notes } : {}),
        extra: withMarks(room.extra, { kept: true, at: named.findIndex((a) => a.id === roomId) + 1 }),
      });
      const to = new Map([[roomId, copy.id]]);
      const places = [copy];
      for (const row of rows) {
        const twin = { ...row, id: nanoid(), parentId: to.get(row.parentId!)! };
        to.set(row.id, twin.id);
        places.push(twin);
      }
      const made = copyRacks(clipRacks(racks.map((r) => r.id), all.racks, all.devices, all.rackCables), all.racks, (r) => to.get(r.locationId!));
      commitCopies('Duplicate room', made, places, (r) => r.locationId);
      return copy.id;
    },
    setDeviceLocation(deviceId, locationId) {
      const d = model.devices.get(deviceId);
      if (!d) return;
      if (locationId != null && !model.locations.has(locationId)) return;
      commit(
        new UpdateDeviceCommand(deviceId, { locationId: d.locationId }, { locationId }),
      );
      history.commitCoalesceBoundary();
      get().runValidation();
    },
    racksInOrder() {
      return rackAreas([...model.racks.values()], [...model.locations.values()]).racks;
    },
    convertSitesToLocations() {
      const plan = planSiteConversion([...model.racks.values()]);
      if (plan.names.length === 0) return { created: 0, assigned: 0 };

      // Mint the sites first so their ids are known, then point the racks at them —
      // all inside ONE transaction, so undo restores the exact prior state.
      // A site of that name from an earlier conversion takes the new racks too.
      const token = (name: string) => name.trim().toLowerCase();
      const roots = [...model.locations.values()].filter((l) => l.kind === 'site' && !l.parentId);
      const sites = plan.names.map(
        (name) => roots.find((l) => token(l.name) === token(name)) ?? createLocation(name, 'site'),
      );
      const created = sites.filter((l) => !model.locations.has(l.id));
      commitPlaces('Convert sites to locations', {
        newPlaces: created,
        racks: [...plan.assign].filter(([rackId]) => model.racks.has(rackId)).map(([id, nameIdx]) => ({ id, after: { locationId: sites[nameIdx]!.id } })),
      });
      return { created: created.length, assigned: plan.assign.size };
    },
    locationsAll() {
      return [...model.locations.values()];
    },

    cloneRack(rackId) {
      const rack = model.racks.get(rackId);
      if (!rack) return null;
      const made = copyRacks(get().clipRacks([rackId]), [...model.racks.values()], (r) => r.locationId);
      commitCopies('Duplicate rack', made, [], () => rack.locationId);
      return made.racks[0]!.id;
    },
    applyRackTemplate(template, roomId = null) {
      // Append to the end of the current row so applying a template is never destructive.
      const { racks, devices: newDevices, locations, cables } = templateRacks(template, model.racks.size, firstLayerId());
      if (locations.length === 0 && roomId !== null && model.locations.has(roomId)) {
        commitCopies('Apply template', { racks, devices: newDevices, cables }, [], () => roomId);
        return racks.map((r) => r.id);
      }
      const newRackIds = racks.map((r) => r.id);
      const cmds: Command[] = [
        ...locations.map((l) => new AddLocationCommand(l)),
        ...racks.map((r) => new AddRackCommand(r)),
        ...newDevices.map((d) => new AddDeviceCommand(d)),
        ...cables.map((c) => new AddRackCableCommand(c)),
      ];
      if (!cmds.length) return [];
      history.dispatch(transaction('Apply template', cmds), model);
      for (const dv of newDevices) index.insert(dv.id, deviceBox(dv));
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      return newRackIds;
    },
    mountPartsList(rackId, text) {
      const rack = model.racks.get(rackId);
      if (!rack) return { placed: 0, noRoom: 0, unknown: 0 };
      const plan = planMount(rack, [...model.devices.values()], parsePartsList(text));
      const cmds: Command[] = [];
      const made: Device[] = [];
      for (const item of plan.items) {
        if (item.ru == null) continue;
        const preset = item.line.preset!;
        const catalog = item.line.catalog;
        const base = preset.name ?? defaultDeviceName(preset.type);
        const name = nameForNew(
          { type: preset.type },
          () => uniqueName(base, [...[...model.devices.values()].map((d) => d.name), ...made.map((d) => d.name)]),
          made.map((d) => d.name),
        );
        const watts = catalog?.watts ?? preset.watts;
        const weightKg = catalog?.weightKg ?? preset.weightKg;
        const ports = Array.from({ length: preset.ports }, (_, i) => createInterface(preset.portName(i)));
        const dev = createDevice(preset.type, PARKED, PARKED, firstLayerId(), {
          name,
          ...(catalog ? { vendor: catalog.vendor, model: catalog.model } : {}),
          interfaces: (catalog && catalogPorts(ports, catalog.id)) ?? ports,
          rackId: rack.id,
          ru: item.ru,
          ruSpan: item.span,
          mount: item.mount,
          side: item.side,
          bay: item.bay,
          // Each new PDU takes the feed the rack still lacks, so two become A and B.
          ...(isPdu({ type: preset.type, mount: item.mount }) ? { powerFeed: nextPduFeed(rack.id, [...model.devices.values(), ...made]) } : {}),
          ...(preset.accessory ? { rackAccessory: preset.accessory } : {}),
          ...(watts ? { watts } : {}),
          ...(weightKg ? { weightKg } : {}),
          ...(catalog?.depthMm ? { depthMm: catalog.depthMm } : {}),
          ...(item.line.rating
            ? { ratedAmps: item.line.rating.amps, ratedVolts: item.line.rating.volts, ...(item.line.rating.phases === 3 ? { ratedPhases: 3 as const } : {}) }
            : {}),
          ...((item.line.outputW ?? catalog?.outputW) ? { ratedWatts: item.line.outputW ?? catalog?.outputW } : {}),
        });
        made.push(dev);
        cmds.push(new AddDeviceCommand(dev));
      }
      const result = { placed: made.length, noRoom: plan.noRoom.length, unknown: plan.unknown.length };
      const tail = [
        result.noRoom > 0 ? `${result.noRoom} didn't fit` : '',
        result.unknown > 0 ? `${plural(result.unknown, 'line')} not recognised` : '',
      ].filter(Boolean);
      if (cmds.length === 0) {
        set({ flash: `Nothing mounted${tail.length ? ` — ${tail.join(', ')}` : ''}.` });
        return result;
      }
      history.dispatch(transaction(`Mount parts list into ${rack.name}`, cmds), model);
      for (const dv of made) index.insert(dv.id, deviceBox(dv));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        selection: new Set(made.map((d) => d.id)),
        flash: `Mounted ${plural(result.placed, 'device')} in ${rack.name}${tail.length ? ` — ${tail.join(', ')}` : ''}. ${keys('⌘Z')} undoes it.`,
      });
      get().runValidation();
      return result;
    },

    addPdu(rackId, feed) {
      const rack = model.racks.get(rackId);
      const preset = presetByKey('pdu');
      if (!rack || !preset) return null;
      const occ = [...model.devices.values()].filter((d) => d.rackId === rackId);
      let spot: { ru: number; bay: 'left' | 'right'; side: 'front' | 'rear' } | null = null;
      for (const side of ['rear', 'front'] as const) {
        const r = nearestFreeRail(rack, occ, preset.span, 1, side);
        if (r) {
          spot = { ...r, side };
          break;
        }
      }
      if (!spot) {
        set({ flash: `No free rail channel in ${rack.name} for another PDU.` });
        return null;
      }
      const dev = createDevice(preset.type, PARKED, PARKED, firstLayerId(), {
        name: uniqueName(`PDU ${feed}`, [...model.devices.values()].map((d) => d.name)),
        interfaces: Array.from({ length: preset.ports }, (_, i) => createInterface(preset.portName(i))),
        rackId,
        ru: spot.ru,
        ruSpan: preset.span,
        mount: 'rail',
        side: spot.side,
        bay: spot.bay,
        powerFeed: feed,
        ...(preset.weightKg ? { weightKg: preset.weightKg } : {}),
      });
      history.dispatch(transaction(`Add PDU ${feed}`, [new AddDeviceCommand(dev)]), model);
      index.insert(dev.id, deviceBox(dev));
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        selection: new Set([dev.id]),
        flash: `Added ${dev.name} on feed ${feed} — ${spot.side} rail, ${spot.bay} channel, U${spot.ru}.`,
      });
      get().runValidation();
      return dev.id;
    },

    racksAll() {
      return [...model.racks.values()];
    },

    // ─── Rack designer (schema v3) ───────────────────────────────────────────
    placeInRack(deviceId, rackId, slot) {
      const device = model.devices.get(deviceId);
      const rack = model.racks.get(rackId);
      if (!device || !rack) return { ok: false, reason: 'invalid' };
      const occupants = [...model.devices.values()].filter((d) => d.rackId === rackId);
      // Depth is a property of THIS device (its type, and its recorded mm), not whatever
      // the caller passed — derive both so the opposite face is judged correctly.
      const candidate: Slot = {
        ...slot,
        depth: isFullDepth(device.type) ? 'full' : 'shallow',
        depthMm: device.depthMm && device.depthMm > 0 ? device.depthMm : undefined,
      };
      const fit = canFit(rack, occupants, candidate, deviceId);
      if (!fit.ok) return fit;
      const before: Partial<Device> = {
        rackId: device.rackId,
        ru: device.ru,
        ruSpan: device.ruSpan,
        mount: device.mount,
        side: device.side,
        bay: device.bay,
      };
      const after: Partial<Device> = {
        rackId,
        ru: slot.ru,
        ruSpan: slot.ruSpan,
        mount: slot.mount,
        side: slot.side,
        bay: slot.bay,
      };
      commit(new UpdateDeviceCommand(deviceId, before, after));
      history.commitCoalesceBoundary();
      return { ok: true };
    },
    mountNewDevice(type, fields, rackId, slot) {
      const rack = model.racks.get(rackId);
      if (!rack) return null;
      const occupants = [...model.devices.values()].filter((d) => d.rackId === rackId);
      const depth = isFullDepth(type) ? 'full' : 'shallow';
      if (!canFit(rack, occupants, { ...slot, depth }).ok) return null;
      const { ru, ruSpan, mount, side, bay } = slot;
      // Parked far off the network canvas: rack gear isn't part of that drawing.
      const device: Device = {
        ...createDevice(type, PARKED, PARKED, firstLayerId()),
        ...fields,
        rackId, ru, ruSpan, mount, side, bay,
      };
      commit(new AddDeviceCommand(device));
      index.insert(device.id, deviceBox(device));
      history.commitCoalesceBoundary();
      return device.id;
    },
    unmountFromRack(deviceIds) {
      const cmds = (typeof deviceIds === 'string' ? [deviceIds] : deviceIds)
        .map((id) => model.devices.get(id))
        .filter((d): d is Device => d?.rackId != null)
        .map(unmountCommand);
      if (cmds.length === 0) return;
      commit(transaction('Unmount', cmds));
      history.commitCoalesceBoundary();
    },
    shiftInRacks(deviceIds, delta) {
      const plan = planShift([...model.racks.values()], [...model.devices.values()], deviceIds, delta);
      if (!plan.ok || plan.moves.length === 0) return plan;
      commit(
        transaction(
          'Move in rack',
          plan.moves.map((m) => new UpdateDeviceCommand(m.id, { ru: model.devices.get(m.id)!.ru }, { ru: m.ru })),
        ),
      );
      history.commitCoalesceBoundary();
      return plan;
    },
    connectRackCable(aEnd, bEnd, color, label, lengthFt, how, kind) {
      if (!portExists(aEnd) || !portExists(bEnd)) return null;
      const plan = planJoin(joinScene(), { aEnd, bEnd, label, lengthFt, colour: colouring(color) }, how ?? remembered(aEnd, bEnd));
      if ('why' in plan) {
        lastRefusal = plan.why;
        return null;
      }
      if (kind && !plan.add) plan.cables[0]!.kind = kind;
      history.commitCoalesceBoundary();
      commit(transaction('Connect ports', joinCommands(plan)), { reindex: !!plan.add });
      history.commitCoalesceBoundary();
      if (plan.add) get().runValidation();
      return plan.cables[0]!.id;
    },
    connectRackCables(runs, how) {
      const cmds: Command[] = [];
      let made = 0;
      // Later runs must respect earlier ones in the same batch.
      const scene = stagedScene();
      for (const r of runs) {
        const found = question(scene, r.aEnd, r.bEnd, r.lengthFt);
        const plan = planJoin(scene, { ...r, colour: colouring(r.color) }, remembered(r.aEnd, r.bEnd) ?? (found ? how?.(found) : undefined));
        if ('why' in plan) continue;
        scene.stage(plan);
        cmds.push(...joinCommands(plan, scene));
        made++;
      }
      if (!made) return 0;
      commit(transaction('Connect ports', cmds), { reindex: true });
      history.commitCoalesceBoundary();
      return made;
    },
    moveRackCableEnd(id, end, to, lengthFt, how) {
      const cable = model.rackCables.get(id);
      if (!cable || !portExists(to)) return false;
      const scene = { ...joinScene(), cables: [...model.rackCables.values()].filter((c) => c.id !== id) };
      const fixed = end === 'a' ? cable.bEnd : cable.aEnd;
      const [aEnd, bEnd] = end === 'a' ? [to, fixed] : [fixed, to];
      const plan = planJoin(scene, { aEnd, bEnd, label: cable.label, lengthFt: lengthFt ?? cable.lengthFt, colour: colouring(cable.color) }, how ?? remembered(aEnd, bEnd));
      if ('why' in plan) {
        lastRefusal = plan.why;
        return false;
      }
      history.commitCoalesceBoundary(); // two re-plugs in a row are two undos
      commit(transaction('Move plug', recable(cable, plan)), { reindex: !!plan.add });
      history.commitCoalesceBoundary();
      return true;
    },
    settleRackCable(id, how) {
      const cable = model.rackCables.get(id);
      if (!cable) return 'That cable is gone.';
      if ('asIs' in how) {
        history.commitCoalesceBoundary();
        commit(new UpdateRackCableCommand(id, { asIs: cable.asIs }, { asIs: true }));
      } else {
        const scene = { ...joinScene(), cables: [...model.rackCables.values()].filter((c) => c.id !== id) };
        const plan = planJoin(scene, { aEnd: cable.aEnd, bEnd: cable.bEnd, label: cable.label, lengthFt: cable.lengthFt, colour: colouring(cable.color) }, how);
        if ('why' in plan) return plan.why;
        history.commitCoalesceBoundary();
        commit(transaction('Put a cable right', recable(cable, plan)), { reindex: !!plan.add });
      }
      history.commitCoalesceBoundary();
      get().runValidation();
      return null;
    },
    settleRackCables(ids, how) {
      const cmds: Command[] = [];
      let made = 0;
      const scene = stagedScene();
      for (const id of ids) {
        const cable = model.rackCables.get(id);
        const found = cable && question(scene, cable.aEnd, cable.bEnd, cable.lengthFt);
        const answer = found?.needed ? how(found) : undefined;
        if (!cable || !answer) continue;
        if ('asIs' in answer) {
          cmds.push(new UpdateRackCableCommand(id, { asIs: cable.asIs }, { asIs: true }));
          made++;
          continue;
        }
        const plan = planJoin({ ...scene, cables: scene.cables.filter((c) => c.id !== id) }, { aEnd: cable.aEnd, bEnd: cable.bEnd, label: cable.label, lengthFt: cable.lengthFt, colour: colouring(cable.color) }, answer);
        if ('why' in plan) {
          lastRefusal = plan.why;
          continue;
        }
        scene.cables.splice(scene.cables.findIndex((c) => c.id === id), 1);
        scene.stage(plan);
        cmds.push(...recable(cable, plan, scene));
        made++;
      }
      if (!made) return 0;
      history.commitCoalesceBoundary();
      commit(transaction('Put cables right', cmds), { reindex: true });
      history.commitCoalesceBoundary();
      get().runValidation();
      return made;
    },
    settleLink(id, how) {
      const link = model.links.get(id);
      if (!link) return 'That connection is gone.';
      const cmds: Command[] = [];
      let box: Device | undefined;
      if ('asIs' in how) cmds.push(new UpdateLinkCommand(id, { asIs: link.asIs }, { asIs: true }));
      else {
        const [aEnd, bEnd] = [
          { deviceId: link.sourceId, ifaceId: link.sourceIfaceId ?? '' },
          { deviceId: link.targetId, ifaceId: link.targetIfaceId ?? '' },
        ];
        if (!portExists(aEnd) || !portExists(bEnd)) return 'Choose a port at both ends first: only a port of the device can hold a module.';
        // The diagram knows nothing of sockets that are taken, so only this pair is looked at.
        const plan = planJoin({ ...joinScene(), cables: [], racks: () => [] }, { aEnd, bEnd, colour: () => '#64748b' }, how);
        if ('why' in plan) return plan.why;
        cmds.push(...joinCommands({ ...plan, add: undefined, cables: [] }));
        const names = (e: RackCableEnd) => deviceOf(e.deviceId)?.interfaces?.find((i) => i.id === e.ifaceId)?.name;
        if (plan.add) {
          box = { ...plan.add, topologyRole: 'both', layerId: link.layerId };
          const [near, far] = box.interfaces!;
          cmds.push(
            new AddDeviceCommand(box),
            new UpdateLinkCommand(id, { targetId: link.targetId, targetIfaceId: link.targetIfaceId, targetInterface: link.targetInterface }, { targetId: box.id, targetIfaceId: near!.id, targetInterface: near!.name }),
            new AddLinkCommand(createLink(box.id, link.targetId, link.layerId, { sourceIfaceId: far!.id, sourceInterface: far!.name, targetIfaceId: link.targetIfaceId, targetInterface: link.targetInterface, ...(link.bandwidth ? { bandwidth: link.bandwidth } : {}), ...(link.vlan ? { vlan: link.vlan } : {}), ...(link.mode ? { mode: link.mode } : {}) })),
          );
        } else if (how.way.port) {
          const c = plan.cables[0]!;
          cmds.push(new UpdateLinkCommand(id, { sourceIfaceId: link.sourceIfaceId, sourceInterface: link.sourceInterface, targetIfaceId: link.targetIfaceId, targetInterface: link.targetInterface }, { sourceIfaceId: c.aEnd.ifaceId, sourceInterface: names(c.aEnd), targetIfaceId: c.bEnd.ifaceId, targetInterface: names(c.bEnd) }));
        } else if (how.way.kind) {
          const type = kindName(how.way.kind);
          cmds.push(new UpdateLinkCommand(id, { linkType: link.linkType }, { linkType: type }));
        }
      }
      history.commitCoalesceBoundary();
      commit(transaction('Put a connection right', cmds), { reindex: !!box });
      history.commitCoalesceBoundary();
      get().runValidation();
      return null;
    },
    rememberJoin(joinCase, key) {
      const { [joinCase]: _old, ...joins } = model.portMemory.joins;
      if (key === (_old ?? null)) return;
      commit(new UpdatePortMemoryCommand(key ? 'Remember what goes in between' : 'Ask again', model.portMemory, { ...model.portMemory, joins: key ? { ...joins, [joinCase]: key } : joins }));
      history.commitCoalesceBoundary();
    },
    joinChoices: () => model.portMemory.joins,
    joinRefusal: () => lastRefusal,
    buildDevice(deviceId, build, label, more) {
      const d = model.devices.get(deviceId);
      if (!d) return;
      const cmds = buildCommands(d, build, more);
      history.commitCoalesceBoundary();
      commit(transaction(label, cmds));
      history.commitCoalesceBoundary();
      get().runValidation();
    },
    applyPortLayout(ids, layout, name) {
      const inUse = usedPortIds();
      const cmds = ids.flatMap((id) => {
        const d = model.devices.get(id);
        if (!d || d.locked) return [];
        const { redundancy, ...build } = applyLayout(d, layout, inUse);
        return buildCommands(d, build, { redundancy });
      });
      const n = ids.filter((id) => model.devices.has(id) && !model.devices.get(id)!.locked).length;
      if (!cmds.length) return 0;
      history.commitCoalesceBoundary();
      commit(transaction(`Apply ${name}`, cmds));
      history.commitCoalesceBoundary();
      get().runValidation();
      return n;
    },
    savePortLayout(deviceId, name) {
      const d = model.devices.get(deviceId);
      const as = name.trim().slice(0, 80);
      if (!d || !as) return;
      const others = model.portMemory.layouts.filter((l) => l.name.toLowerCase() !== as.toLowerCase());
      commit(new UpdatePortMemoryCommand(`Save layout ${as}`, model.portMemory, { ...model.portMemory, layouts: [...others, layoutOf(d, as)] }));
      history.commitCoalesceBoundary();
    },
    deletePortLayout(id) {
      const gone = model.portMemory.layouts.find((l) => l.id === id);
      if (!gone) return;
      commit(new UpdatePortMemoryCommand(`Delete layout ${gone.name}`, model.portMemory, { ...model.portMemory, layouts: model.portMemory.layouts.filter((l) => l.id !== id) }));
      history.commitCoalesceBoundary();
    },
    portLayouts: () => model.portMemory.layouts,
    updateRackCable(id, before, after) {
      commit(new UpdateRackCableCommand(id, before, after));
    },
    autoLengthRackCables() {
      const areas = rackAreas([...model.racks.values()], [...model.locations.values()]);
      const cmds: Command[] = [];
      let apart = 0;
      for (const c of model.rackCables.values()) {
        if (c.lengthFt != null) continue; // respect a length the user typed
        const a = model.devices.get(c.aEnd.deviceId);
        const b = model.devices.get(c.bEnd.deviceId);
        if (!a || !b) continue;
        const est = estimateCableLengthFt(a, b, areas);
        if (areas.apart(a.rackId, b.rackId)) apart++;
        if (est == null) continue;
        cmds.push(new UpdateRackCableCommand(c.id, { lengthFt: undefined }, { lengthFt: est }));
      }
      const left = apart > 0 ? `${count(apart, 'cable runs', 'cables run')} between rooms and ${apart === 1 ? 'has' : 'have'} no length. The drawing can’t tell it: measure the way ${apart === 1 ? 'it takes' : 'they take'}.` : null;
      if (left) set({ flash: left });
      if (!cmds.length) return 0;
      history.dispatch(transaction('Auto-length cables', cmds), model);
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      return cmds.length;
    },

    patchFromTopology(how) {
      const plan = planPatches(
        [...model.devices.values()],
        [...model.links.values()],
        [...model.rackCables.values()],
        rackAreas([...model.racks.values()], [...model.locations.values()]),
      );
      const tail = [
        plan.notRacked > 0
          ? `${plan.notRacked} link${plan.notRacked === 1 ? ' has an end' : 's have an end'} outside a rack`
          : '',
        ...plan.noFreePort.map((s) => `${s.device.name} is out of free ports`),
        ...plan.portConflicts.map(
          (p) => `${p.device.name}:${p.port} is already cabled${p.cableLabel ? ` (${p.cableLabel})` : ''} — free it or rename the link's port`,
        ),
        ...plan.misfits.map((m) => m.why.replace(/\.$/, '')),
      ].filter(Boolean);
      if (!plan.items.length) {
        const why = plan.portConflicts.length + plan.misfits.length > 0
          ? 'Nothing patched'
          : plan.alreadyPatched > 0 ? 'Every link between racked gear already has a cable' : 'No links between racked gear to patch';
        set({ flash: `${why}${tail.length ? ` — ${tail.join(', ')}` : ''}.` });
        return 0;
      }
      const scene = stagedScene();
      const open: string[] = [];
      const cmds: Command[] = plan.items.flatMap((it) => {
        const found = question(scene, it.aEnd, it.bEnd, it.lengthFt ?? undefined);
        const said = found ? (remembered(it.aEnd, it.bEnd) ?? how?.(found)) : undefined;
        const joined = planJoin(scene, { aEnd: it.aEnd, bEnd: it.bEnd, label: it.label, lengthFt: it.lengthFt ?? undefined, colour: (kind) => colourOfKind(kind) || PATCH_COLOR }, said);
        if ('why' in joined) {
          open.push(joined.why.replace(/\.$/, ''));
          return [];
        }
        scene.stage(joined);
        return joinCommands(joined, scene);
      });
      tail.push(...open);
      history.dispatch(transaction('Patch cables from topology', cmds), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      const n = plan.items.length;
      const range = n === 1 ? plan.items[0]!.label : `${plan.items[0]!.label}–${plan.items[n - 1]!.label}`;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Patched ${n} link${n === 1 ? '' : 's'} as ${range}${tail.length ? ` — ${tail.join(', ')}` : ''}. ${keys('⌘Z')} undoes it.`,
      });
      return n;
    },

    addRackGearToDiagram(ids) {
      const plan = planOntoDiagram([...model.devices.values()], [...model.links.values()], [...model.rackCables.values()], ids);
      const n = plan.moves.length;
      if (n === 0) {
        set({ flash: 'Everything in your racks that belongs on the diagram is on it.' });
        return 0;
      }
      const layer = firstLayerId();
      history.dispatch(
        transaction('Add rack gear to the diagram', [
          ...plan.moves.map((m) => new MoveDeviceCommand(m.id, m.from, m.to)),
          // Asked for by name, though it would stay in the rack by itself: now it is in both.
          ...plan.both.map((d) => new UpdateDeviceCommand(d.id, { topologyRole: d.topologyRole }, { topologyRole: 'both' })),
          ...plan.links.map((l) => new AddLinkCommand({ ...newLink(l.sourceId, l.targetId, layer), ...l })),
        ]),
        model,
      );
      rebuildIndex();
      history.commitCoalesceBoundary();
      const k = plan.links.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        selection: ids ? new Set(ids) : new Set(),
        revealIds: plan.moves.map((m) => m.id),
        revealTick: get().revealTick + 1,
        flash: `Added ${n} device${n === 1 ? '' : 's'}${k ? ` and the ${k === 1 ? 'connection' : `${k} connections`} cabled between them` : ''}. ${keys('⌘Z')} undoes it.`,
      });
      get().runValidation();
      return n;
    },

    addToDiagram(ids) {
      return ids.length === 0 ? 0 : get().addRackGearToDiagram(ids);
    },

    takeOffDiagram(ids) {
      const found = ids.flatMap((id) => model.devices.get(id) ?? []).filter((d) => d.rackId && !isParked(d) && !d.locked && !model.layers.get(d.layerId)?.locked);
      const free = found.filter((d) => (model.adjacency.get(d.id)?.size ?? 0) === 0);
      const linked = found.length - free.length;
      const kept = linked > 0 ? ` ${plural(linked, 'device')} ${linked === 1 ? 'has' : 'have'} links here and ${linked === 1 ? 'stays' : 'stay'}. Delete those links first.` : '';
      if (free.length === 0) {
        if (kept) set({ flash: kept.trim() });
        return 0;
      }
      history.dispatch(transaction('Take off the diagram', free.map((d) => new MoveDeviceCommand(d.id, { x: d.x, y: d.y }, { x: PARKED, y: PARKED }))), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        selection: new Set(),
        flash: `Took ${plural(free.length, 'device')} off the diagram. ${free.length === 1 ? 'It is' : 'They are'} still in the rack.${kept}`,
      });
      get().runValidation();
      return free.length;
    },

    setHideRackOnly(on) {
      if (get().hideRackOnly === on) return;
      unseen = null;
      set({ hideRackOnly: on, ...viewOnly() });
      // Nothing that is out of sight stays selected, or Delete would take it.
      const hidden = outOfView();
      set({ selection: new Set([...get().selection].filter((id) => !hidden.has(id))) });
    },

    showSites(level) {
      set({ siteLevel: level, ...(level ? { selection: new Set<string>(), selectedPort: null } : {}) });
    },

    openSite(level, key) {
      const devices = [...model.devices.values()];
      const { sites } = sitesOf({ devices, racks: [...model.racks.values()], locations: [...model.locations.values()] }, level);
      const site = sites.find((s) => s.key === key);
      if (!site || site.devices.length === 0) return false;
      const was = get().openedSite;
      siteCameras.set(was ? `${was.level}|${was.key}` : null, { ...currentCamera });
      const objects = [...model.objects.values()];
      const own = new Set([...site.devices, ...objectsWith(site.devices, objects, key)].map((e) => e.id));
      outsideSite = new Set([...devices, ...objects].filter((e) => !own.has(e.id)).map((e) => e.id));
      unseen = null;
      const camera = siteCameras.get(`${level}|${key}`);
      pendingCamera = camera ?? null;
      set({
        ...viewOnly(),
        openedSite: { level, key, name: site.name },
        siteLevel: null,
        selection: new Set(),
        selectedPort: null,
        ...(camera ? { cameraTick: get().cameraTick + 1 } : { frameTick: get().frameTick + 1 }),
      });
      return true;
    },

    closeSite() {
      const was = get().openedSite;
      if (!was) return;
      siteCameras.set(`${was.level}|${was.key}`, { ...currentCamera });
      outsideSite = null;
      unseen = null;
      const camera = siteCameras.get(null);
      pendingCamera = camera ?? null;
      set({
        ...viewOnly(),
        openedSite: null,
        ...(camera ? { cameraTick: get().cameraTick + 1 } : { frameTick: get().frameTick + 1 }),
      });
    },

    isShown(id) {
      return !outOfView().has(id);
    },

    tidyBySite(opts, covers) {
      const plan = planSiteTidy(model, (layerId) => get().isLayerVisible(layerId), covers, opts, firstLayerId());
      if (plan.sites === 0) return null;
      const { commands, ...result } = plan;
      siteCameras = new Map();
      if (commands.length === 0) return result;
      history.commitCoalesceBoundary();
      history.dispatch(transaction('Tidy up by site', commands), model);
      rebuildIndex();
      history.commitCoalesceBoundary();
      outsideSite = null;
      unseen = null;
      set({
        rev: get().rev + 1,
        openedSite: null,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        selection: new Set(),
        frameTick: get().frameTick + 1,
      });
      get().runValidation();
      return result;
    },

    balancePower() {
      const proposal = proposePowerBalance([...model.devices.values()]);
      if (!proposal.flips.length) return 0;
      const cmds: Command[] = proposal.flips.map(
        (f) => {
          const d = model.devices.get(f.deviceId)!;
          return new UpdateDeviceCommand(f.deviceId, { powerFeed: f.from, ...(d.parts ? { parts: d.parts } : {}) }, feedPatch(d, f.to));
        },
      );
      history.dispatch(transaction('Balance power feeds', cmds), model);
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      return cmds.length;
    },

    fillDepthsFromCatalog() {
      const fills = planCatalogDepths([...model.devices.values()]);
      if (!fills.length) {
        set({ flash: 'No devices to fill — every catalog model already has its depth.' });
        return 0;
      }
      const cmds: Command[] = fills.map(
        (f) => new UpdateDeviceCommand(f.deviceId, { depthMm: undefined }, { depthMm: f.depthMm }),
      );
      history.dispatch(transaction('Fill depths from the catalog', cmds), model);
      history.commitCoalesceBoundary();
      const n = fills.length;
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        dirty: true,
        flash: `Filled datasheet depths for ${n} device${n === 1 ? '' : 's'}. ${keys('⌘Z')} undoes it.`,
      });
      return n;
    },

    bulkUpdateDevices(ids, patch) {
      const after = pickBulkPatch(patch);
      const keys = Object.keys(after) as (keyof typeof after)[];
      if (!keys.length) return 0;
      const cmds: Command[] = [];
      for (const id of ids) {
        const d = model.devices.get(id);
        if (!d) continue; // skip stale/unknown ids rather than aborting the batch
        // Capture only the keys we change as `before` so undo restores exactly those.
        const own: Partial<Device> = 'powerFeed' in after && suppliesOf(d).length > 0 ? { ...after, ...feedPatch(d, after.powerFeed) } : after;
        const before: Partial<Device> = {};
        let changed = false;
        for (const k of Object.keys(own) as (keyof Device)[]) {
          if (d[k] !== own[k]) {
            (before as Record<string, unknown>)[k] = d[k];
            changed = changed || k !== 'parts' || !!d.parts;
          }
        }
        if (changed) cmds.push(new UpdateDeviceCommand(id, before, own));
      }
      if (!cmds.length) return 0;
      history.dispatch(transaction('Bulk edit devices', cmds), model);
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      return cmds.length;
    },

    bulkPrefixAssetTags(ids, prefix) {
      const clean = prefix.trim();
      if (!ids.length || !clean) return 0;
      const cmds: Command[] = [];
      let next = 1;
      for (const id of ids) {
        const d = model.devices.get(id);
        if (!d) continue;
        const assetTag = `${clean}-${String(next).padStart(3, '0')}`;
        next += 1;
        if (d.assetTag === assetTag) continue;
        cmds.push(new UpdateDeviceCommand(id, { assetTag: d.assetTag }, { assetTag }));
      }
      if (!cmds.length) return 0;
      history.dispatch(transaction('Assign asset tags', cmds), model);
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
      return cmds.length;
    },

    setDevicePhoto(deviceId, dataUri) {
      const d = model.devices.get(deviceId);
      if (!d) return;
      const nextExtra = { ...(d.extra ?? {}) };
      if (dataUri) nextExtra.rackPhotoDataUri = dataUri;
      else delete nextExtra.rackPhotoDataUri;
      const after = Object.keys(nextExtra).length ? nextExtra : undefined;
      // Boundary so each photo set/remove is its own undo step (UpdateDeviceCommand otherwise
      // coalesces consecutive same-device edits).
      history.dispatch(new UpdateDeviceCommand(deviceId, { extra: d.extra }, { extra: after }), model);
      history.commitCoalesceBoundary();
      set({ rev: get().rev + 1, canUndo: history.canUndo, canRedo: history.canRedo, dirty: true });
    },
    disconnectRackCable(id) {
      commit(new DeleteRackCableCommand(id));
      history.commitCoalesceBoundary();
    },
    rackCablesAll() {
      return [...model.rackCables.values()];
    },
    getRackCable(id) {
      return model.rackCables.get(id);
    },
    pruneInterfaceCables(deviceId, validIfaceIds) {
      const existing = [...model.rackCables.values()];
      const pruned = pruneCablesForInterfaces(existing, deviceId, validIfaceIds);
      const removed = existing.filter((c) => !pruned.some((p) => p.id === c.id));
      if (removed.length === 0) return;
      // One undoable transaction so a port-set change + its cable cleanup undo together.
      commit(
        transaction(
          'Prune orphaned cables',
          removed.map((c) => new DeleteRackCableCommand(c.id)),
        ),
      );
      history.commitCoalesceBoundary();
    },

    hitTest(x, y) {
      const hidden = outOfView();
      return index.hit(x, y).filter((id) => !hidden.has(id));
    },

    queryBox(box) {
      const hidden = outOfView();
      return index.query(box).filter((id) => !hidden.has(id));
    },

    contentBounds() {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const includeBox = (x: number, y: number, width = 0, height = 0) => {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + width);
        maxY = Math.max(maxY, y + height);
      };
      const hidden = outOfView();
      for (const d of model.devices.values()) if (!isParked(d) && !hidden.has(d.id)) includeBox(d.x, d.y, d.width, d.height);
      for (const o of model.objects.values()) {
        if (o.kind === 'text' && o.rackScope) continue; // lives on a rack elevation
        if (hidden.has(o.id)) continue;
        includeBox(o.x, o.y, o.width, o.height);
      }
      for (const l of model.links.values()) {
        if (!hidden.has(l.id)) for (const p of l.waypoints ?? []) includeBox(p.x, p.y);
      }
      if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    },
  };
});

/** Test-only escape hatch to inspect internal model size. */
export function __debugModelSize(): { devices: number; links: number; indexed: number } {
  return { devices: model.devices.size, links: model.links.size, indexed: index.size };
}

/** Generate a stable id (re-exported so UI code doesn't import nanoid directly). */
export function newId(): string {
  return nanoid();
}

// Dev-only handle for debugging and E2E driving. Stripped from production builds.
if (import.meta.env.DEV) {
  (globalThis as unknown as { __nexmap?: typeof useProjectStore }).__nexmap =
    useProjectStore;
}
