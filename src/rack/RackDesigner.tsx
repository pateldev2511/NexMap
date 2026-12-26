import { emptyPicker } from '@/lib/emptyPicker';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { keys } from '@/lib/platform';
import { useProjectStore, type RoomChoice } from '@/store/projectStore';
import { ContextMenu, type MenuItem } from '@/canvas/ContextMenu';
import { createInterface, defaultDeviceName } from '@/model/schema';
import { DEFAULT_OUTLET_MEDIA, isPowerDevice } from '@/model/powerPorts';
import { rasterize, downloadBlob } from '@/io/export/raster';
import { buildPagedPdf } from '@/io/export/pdf';
import { localDate } from '@/io/export/diagram';
import { pdfLogo } from '@/io/export/pdfLogo';
import { logoAbove } from '@/io/export/logoArt';
import { LogoSwitch } from '@/ui/logo/LogoSwitch';
import { useLogoSwitch } from '@/ui/logo/useBrand';
import { handoffPages } from './handoffPages';
import { RackCanvas, type RejectInfo, type RackGestureApi } from './RackCanvas';
import { RackRow } from './RackRow';
import { keyboardRouter } from '@/input/router';
import { announce } from '@/ui/announce';
import { requestDialog } from '@/ui/appEvents';
import { NexIcon } from '@/ui/icons/NexIcon';
import { getPanelOpen, setPanelOpen } from '@/lib/prefs';
import { useMediaQuery } from '@/ui/useMediaQuery';
import { playFx } from '@/fx/fx';
import type { CablingHost } from './cablingHost';
import { landing, moveLanding, type AimAt, type Landing } from './placing';
import { followingPairs, usedPorts, type PortPair } from './portSnap';
import { RACK_WHEEL_HINT_EVENT, RACK_WHEEL_HINT_TEXT } from './wheelHint';

const loadRack3D = () => import('./Rack3D');
const Rack3D = lazy(loadRack3D);

/** How long the "cabled — keep going?" strip stays up. */
const RUN_STRIP_MS = 9000;
/** Rejected-drop flash duration — keep in sync with the CSS pulse. */
const REJECT_FLASH_MS = 2400;
/** One-time wheel-migration toast auto-dismiss. */
const WHEEL_HINT_MS = 8000;
import { ConnectPortsDialog, type CableSeedEnd } from './ConnectPortsDialog';
import { CABLE_COLORS, colourOfKind, nextInTurn } from './cableColors';
import { cableViews, cableSwatch, type CableView, type FamilyView } from './cableLook';
import { CableLegend } from './CableLegend';
import { question, type How } from './joining';
import type { Between } from '@/model/between';
import { cableNotes, type CableNote } from '@/model/cableChecks';
import { cableFacts, cableWords, FAMILIES, type CableFamily } from '@/model/cableKind';
import { feedOfSupplies, feedPatch, hasParts, partsWords, suppliesOf } from '@/model/parts';
import { supplyFates } from './powerCords';
import { deviceLayout, freshLayout } from './deviceLayouts';
import { LAYOUT_GROUP, LAYOUT_PRESETS } from './layoutPresets';
import { JoinWindow } from '@/ui/JoinWindow';
import { useSetting } from '@/lib/settings';
import { cableScheduleCsv, type ExportMode } from './buildRackSvg';
import { buildHandoffSvg, cableCountLabel, exportFailureMessage, handoffFileName, handoffScope, type ExportScopeKind, type HandoffSvgOptions } from './rackExport';
import { analyzeCabling } from './rackHealth';
import { cableMisfit } from '@/model/portFit';
import { rackBudget, fleetBudget } from './rackBudget';
import { cordsIntoPdu, isPdu, isRackUps, nextPduFeed, powerFeedAnalysis } from './rackPower';
import { analyzeRackPower, feedFailure, feedFailureSummary, kw, powerCordCsv, powerStripCsv, unitFate } from './powerCords';
import { slotOf, canFit, nearestFreeU, nearestFreeRail, isFullDepth, isFullHeightRail, type FitResult, type Slot } from './rackModel';
import { RACK_DEVICE_PRESETS, RACK_PRESET_GROUPS, presetSpan, type RackDevicePreset } from './rackDevicePresets';
import { cableLanes, managerSpanLabel, routeLabel } from './cableLanes';
import { isCableManager } from './panelKind';
import { planPatches } from './patchPlan';
import { isBracket } from './wall';
import { FLOOR_PRESETS, RACK_PRESETS, WALL_PRESETS, rackFieldsFromPreset, DEFAULT_RACK_PRESET } from './rackTypes';
import { rackName } from './rackProject';
import { RackTemplatePicker } from './RackTemplatePicker';
import { catalogById, catalogFields, catalogForType, catalogPatch, catalogSpecLabel } from './rackCatalog';
import type { RackTemplate } from './rackTemplates';
import { PartsListPanel } from './PartsListPanel';
import { COLOR_BY_MODES, colorByLegend, failedFeed, type ColorByMode } from './rackColorBy';
import { rackInsights, type RackInsight } from './rackInsights';
import { rackHealthScore } from './rackHealthScore';
import { bomCsv, buildBom } from './rackBom';
import { rackHits, stepHit } from './rackSearch';
import { gearSpan, isMounted, placingFor, positionLabel, unplacedGear, type PlacingGear } from './unplaced';
import { onJoinPorts, onRackAction, type RackAction } from './rackCommands';
import { RackSettings } from './RackSettings';
import { AddRackDialog, NewAreaDialog, type NewRacks } from './AreaForms';
import { contentsOf, DeleteRoomDialog, isBare, PickRoomDialog, RoomDetails, RoomsList, type RoomActions } from './RoomForms';
import type { PickHow, SignOf } from './RowSigns';
import type { RackClip } from './rooms';
import { areaKey, count, farLabel, groupRuns, rackAreas, runsOut, type AreaIndex, type RackArea } from './areas';
import { amountOrNone, positiveOrNone } from './numberField';
import { panelSockets } from '@/model/coupling';
import { PairPorts } from '@/ui/PairPorts';
import { BelongsField } from '@/ui/Inspector/BelongsField';
import { LocationsPanel } from '@/ui/LeftSidebar/LocationsPanel';
import { hasBulkChanges } from './rackBulk';
import { validatePhoto, isRasterPhotoDataUri, PHOTO_ACCEPT } from './rackPhotoUpload';
import { deviceFaceParts, RACK_ART_DEFS } from './rackDeviceArt';
import { estimateCableLengthFt } from './cableLength';
import type { Device, Rack, RackCable, RackCableEnd, TextObject } from '@/model/types';
import styles from './RackDesigner.module.css';

/** Human-readable reason for a rejected drop. */
function rejectReason(fit: FitResult, mount: 'rack' | 'rail' = 'rack'): string {
  if (fit.ok) return '';
  switch (fit.reason) {
    case 'occupied':
      return mount === 'rail' ? 'That rail channel is taken here' : 'That U is occupied';
    case 'bay-conflict':
      return 'That half-bay is taken';
    case 'out-of-bounds':
      return "Won't fit there";
    default:
      return 'Invalid slot';
  }
}

const PRESET_THUMB_CATALOG: Record<string, string> = {
  'sw-48': 'arista-7050sx3-48',
  'sw-24': 'cisco-c9300-24t',
  'sw-16': 'ubnt-usw-pro-48',
  'sw-8': 'netgear-gs724t',
  'sw-4': 'netgear-gs724t',
  'sw-core': 'cisco-n9336c',
  router: 'cisco-isr4331',
  firewall: 'forti-100f',
  lb: 'f5-i2800',
  wlc: 'cisco-c9800-40',
  'server-2u': 'dell-r750',
  'server-1u': 'dell-r650',
  storage: 'dell-me5024',
  ups: 'apc-srt2200',
  'patch-24': 'panduit-24',
  'patch-48': 'panduit-48',
};

type ScheduleRowsProps = {
  cables: RackCable[];
  devices: Device[];
  views: ReadonlyMap<string, CableView>;
  notes: ReadonlyMap<string, CableNote | undefined>;
  routes: ReturnType<typeof cableLanes>['routes'];
  index: AreaIndex;
  kind: CableFamily | '';
  selected: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
};
/** The rows of the cable schedule. Memoized: there can be hundreds, and picking a device changes none of them. */
const ScheduleRows = memo(function ScheduleRows({ cables, devices, views, notes, routes, index, kind, selected, onSelect, onHover }: ScheduleRowsProps) {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const portName = (dev: Device | undefined, ifId: string) => dev?.interfaces?.find((i) => i.id === ifId)?.name ?? ifId;
  return cables.filter((c) => !kind || views.get(c.id)?.family === kind).map((c) => {
    const v = views.get(c.id)!;
    const note = notes.get(c.id);
    const [a, b] = [byId.get(c.aEnd.deviceId), byId.get(c.bEnd.deviceId)];
    return (
      <div
        key={c.id}
        className={`${styles.cable} ${selected === c.id ? styles.cableOn : ''}`}
        onMouseEnter={() => onHover(c.id)}
        onMouseLeave={() => onHover(null)}
        onClick={() => onSelect(selected === c.id ? null : c.id)}
      >
        <svg className={styles.piece} viewBox="0 0 34 14" width={27} height={11} role="img" aria-label={FAMILIES[v.family].label} dangerouslySetInnerHTML={{ __html: `<title>${FAMILIES[v.family].label}</title>${cableSwatch(v)}` }} />
        <span className={styles.ep}>{a?.name}:{portName(a, c.aEnd.ifaceId)} → {b?.name}:{portName(b, c.bEnd.ifaceId)}</span>
        {c.label && <span className={styles.lbl}>{c.label}</span>}
        {c.lengthFt != null ? <span className={styles.lbl}>{c.lengthFt}ft</span> : index.apart(a?.rackId, b?.rackId) && <span className={styles.lbl} title="It runs between two rooms. Measure the way it takes.">length not known</span>}
        <button
          className={styles.x}
          aria-label="Remove cable"
          onClick={(e) => {
            e.stopPropagation();
            useProjectStore.getState().disconnectRackCable(c.id);
            onSelect(null);
          }}
        >
          ×
        </button>
        {note && (
          <span className={styles.fixNote}>
            {note.text}
            {note.fixable && <button className={styles.btn} style={{ fontSize: 11 }} onClick={(e) => { e.stopPropagation(); requestDialog({ dialog: 'join', cableId: c.id }); }}>Put right…</button>}
          </span>
        )}
        {!!routes.get(c.id)?.length && (
          <span className={styles.route}>via {routeLabel(routes.get(c.id)!)}</span>
        )}
      </div>
    );
  });
});

const GearThumb = memo(function GearThumb({ preset, device }: { preset?: RackDevicePreset; device?: Device }) {
  // 0U gear is a tall strip: its thumbnail lies on its side.
  const rail = (preset?.mount ?? device?.mount) === 'rail';
  const span = (preset ? preset.span : device?.ruSpan) ?? 1;
  // Half-width at real scale, so ports and bays keep their true proportions; the name is beside it.
  const panel = rail ? { x: 0, y: 5, w: 16, h: 112 } : { x: 12, y: 5, w: 300, h: span <= 1 ? 42 : Math.min(132, 30 * span + 8) };
  const [vw, vh] = rail ? [122, 26] : [324, panel.h + 12];
  const thumbModel = preset ? catalogById(PRESET_THUMB_CATALOG[preset.key] ?? '') : undefined;
  const source: Device = (rail && device ? { ...device, ruSpan: 6 } : device) ?? {
    id: `thumb-${preset?.key ?? 'device'}`,
    kind: 'device',
    type: preset?.type ?? 'generic',
    name: preset?.label ?? 'Device',
    ...(thumbModel ? { vendor: thumbModel.vendor, model: thumbModel.model } : {}),
    x: 0,
    y: 0,
    width: 56,
    height: 40,
    layerId: 'thumb',
    ruSpan: rail ? 6 : span,
    ...(rail ? { mount: 'rail' as const } : {}),
    ...(preset?.accessory ? { rackAccessory: preset.accessory } : {}),
    interfaces: Array.from({ length: Math.min(preset?.ports ?? 0, 48) }, (_, i) => ({ id: `p${i}`, name: preset?.portName(i) ?? `p${i}` })),
  };
  return (
    <svg className={styles.gearThumb} viewBox={`0 0 ${vw} ${vh}`} aria-hidden="true">
      <g transform={rail ? 'translate(0 21) rotate(-90)' : undefined} dangerouslySetInnerHTML={{ __html: RACK_ART_DEFS + deviceFaceParts(source, panel, 'front', true).join('') }} />
    </svg>
  );
});

const INSIGHT_GROUPS = ['Critical', 'Planning', 'Inventory', 'Cabling'] as const;
type InsightGroup = (typeof INSIGHT_GROUPS)[number];

function insightGroup(insight: RackInsight): InsightGroup {
  if (insight.severity === 'error') return 'Critical';
  if (
    insight.action === 'auto-length' ||
    insight.action === 'review-health' ||
    insight.action === 'review-cabling'
  )
    return 'Cabling';
  if (insight.action === 'add-asset-tag' || /asset|owner|serial|warranty|inventory/i.test(`${insight.title} ${insight.detail}`)) {
    return 'Inventory';
  }
  return 'Planning';
}

/** How far the costing is: a total only ever covers what has a price. */
function priced(devices: Device[]): string {
  const { pricedCount: n, totalPriceUsd } = buildBom(devices);
  if (n === 0) return 'no prices yet (Asset tab)';
  const total = totalPriceUsd.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  return n === devices.length ? `${total} in all` : `${total} for the ${n} with a price`;
}

function missingInventoryFields(d: Device): string[] {
  const missing: string[] = [];
  if (!d.assetTag) missing.push('asset tag');
  if (!d.owner) missing.push('owner');
  if (!d.serial) missing.push('serial');
  if (!d.vendor || !d.model) missing.push('model');
  if (!d.warrantyExpiry) missing.push('warranty');
  return missing;
}

function inventoryCompleteness(devices: Device[]) {
  const mounted = devices.filter((d) => d.rackId != null);
  const total = mounted.length * 5;
  if (total === 0) return { pct: 100, missing: 0, mounted: 0 };
  const missing = mounted.reduce((sum, d) => sum + missingInventoryFields(d).length, 0);
  return { pct: Math.round(((total - missing) / total) * 100), missing, mounted: mounted.length };
}

/**
 * Rack elevation designer (schema v3). Replaces the toy RackView. Click a library
 * preset to arm it, click a U slot to drop (auto-populated ports), click a device to
 * select, drag it vertically to reposition. List-first cabling. Export PNG + CSV.
 */
/** Asks how long a cable between two areas is, right after it was made. */
function LengthAsk({ onFocus, onDone }: { onFocus: () => void; onDone: (ft: number | null) => void }) {
  const [text, setText] = useState('');
  const feet = Math.round(Number(text));
  const ok = text.trim() !== '' && Number.isFinite(feet) && feet > 0;
  return (
    <form className={styles.lengthAsk} onSubmit={(e) => { e.preventDefault(); if (ok) onDone(feet); }}>
      <label>
        How long is it?
        <input
          type="number"
          min={1}
          inputMode="numeric"
          placeholder="ft"
          aria-label="Length of the new cable in feet"
          value={text}
          onFocus={onFocus}
          onBlur={(e) => { if (!e.currentTarget.form?.contains(e.relatedTarget)) onDone(ok ? feet : null); }}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="submit" className={styles.stripBtn} disabled={!ok}>Save</button>
    </form>
  );
}

type RackPane = 'library' | 'rack' | 'inspect';
const RACK_PANES: { id: RackPane; label: string }[] = [
  { id: 'library', label: 'Library' },
  { id: 'rack', label: 'Rack' },
  { id: 'inspect', label: 'Inspect' },
];

export function RackDesigner() {
  const rev = useProjectStore((s) => s.rev);
  const selection = useProjectStore((s) => s.selection);
  const s = useProjectStore.getState;

  // Racks in left-to-right row order (the optional `order` field, else insertion order).
  // Room by room: racks grouped by where they are (areas.ts), with the rooms that are empty.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const index = useMemo(() => rackAreas(s().racksAll(), s().locationsAll(), s().emptyRooms()), [rev]);
  const racks = index.racks;
  /** The one area looked at, by key; null for all of them. */
  const [aloneKey, setAloneKey] = useState<string | null>(null);
  const alone = aloneKey === null ? undefined : index.areas.find((a) => areaKey(a) === aloneKey);
  const shownAreas = useMemo(() => (alone ? [alone] : index.areas), [alone, index]);
  const shownRacks = alone ? alone.racks : racks;
  /** The Add a rack window: the room to start from, and gear that waits for the rack. */
  const [adding, setAdding] = useState<{ areaId: string | null; gear?: PlacingGear } | null>(null);
  /** The New room window, with the racks to put in it. */
  const [newArea, setNewArea] = useState<readonly string[] | null>(null);
  /** The room whose details are shown, by key. */
  const [roomKey, setRoomKey] = useState<string | null>(null);
  const room = roomKey === null ? undefined : index.areas.find((a) => areaKey(a) === roomKey);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [revealRoom, setRevealRoom] = useState<{ key: string; tick: number } | null>(null);
  /** A question about a room or some racks that is open. */
  const [ask, setAsk] = useState<{ delete: string } | { merge: string } | { move: readonly string[] } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  /** Racks picked in the row, to move or delete together. */
  const [pickedIds, setPicked] = useState<ReadonlySet<string>>(new Set());
  const picked = useMemo(() => new Set(racks.filter((r) => pickedIds.has(r.id)).map((r) => r.id)), [racks, pickedIds]);
  const pickFrom = useRef<string | null>(null);
  /** Racks copied here, as they were then. */
  const [clip, setClip] = useState<RackClip | null>(null);
  const roomsRef = useRef<HTMLDetailsElement>(null);
  const [rackId, setRackId] = useState<string>(racks[0]?.id ?? '');
  const rack = racks.find((r) => r.id === rackId) ?? racks[0];
  // The side-by-side canvas (all racks, both faces) is the DEFAULT; clicking a rack drills
  // into the focused single-rack editor for port-level work.
  const [view, setView] = useState<'focus' | 'row' | '3d'>('row');
  // Side panels, collapsible on a wide screen. Narrow ones show one pane at a time instead
  // (see `pane`), which never overwrites the saved desktop choice.
  const narrow = useMediaQuery('(max-width: 900px)');
  const [docked, setDocked] = useState(() => ({
    library: getPanelOpen('rackLibrary', true),
    details: getPanelOpen('rackDetails', true),
  }));
  const panelOpen = (p: 'library' | 'details') => narrow || docked[p];
  const togglePanel = (p: 'library' | 'details') => {
    setPanelOpen(p === 'library' ? 'rackLibrary' : 'rackDetails', !docked[p]);
    setDocked((d) => ({ ...d, [p]: !d[p] }));
  };
  /** The Cable tool: press anywhere on a device to pull a cable from its next free port. */
  const [cableTool, setCableTool] = useState(false);
  const [flash, setFlash] = useState<CablingHost['flash']>(null);
  /** The cable just made, so the same run can be repeated or filled in one click. */
  const [lastRun, setLastRun] = useState<{ pair: PortPair; color: string; note: string; rev: number; id?: string } | null>(null);
  /** The strip is being asked for a length. */
  const [asking, setAsking] = useState(false);
  const [showRear, setShowRear] = useState(true);
  const [armed, setArmed] = useState<PlacingGear | null>(null);
  /** Preset being dragged out of the library (a drop target can't read it mid-drag). */
  const [dragPreset, setDragPreset] = useState<PlacingGear | null>(null);
  const placing = dragPreset ?? armed;
  const [connecting, setConnecting] = useState(false);
  const [connectingFrom, setConnectingFrom] = useState<CableSeedEnd | undefined>();
  const [newType, setNewType] = useState<string>(DEFAULT_RACK_PRESET.id);
  const [reject, setReject] = useState<RejectInfo | null>(null);
  const [side, setSideState] = useState<'front' | 'rear'>('front');
  const [bayPick, setBay] = useState<'full' | 'left' | 'right'>('full');
  const [selCable, setSelCable] = useState<string | null>(null);
  /** The schedule row under the pointer: highlighted on the rack, not selected. */
  const [hoverCable, setHoverCable] = useState<string | null>(null);
  /** Kinds of cable that are dimmed or hidden here, and whether all take the colour of their kind. */
  const [families, setFamilies] = useState<FamilyView>({});
  const [byKind, setByKind] = useState(false);
  const [showLayouts, setShowLayouts] = useState(false);
  /** The kind the cable schedule lists alone. */
  const [listKind, setListKind] = useState<CableFamily | ''>('');
  /** Two ports that need something in between, waiting for an answer. */
  const [joining, setJoining] = useState<{ found: Between; count?: number; at: { x: number; y: number } | null; run: (how: How) => string | null } | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  /** Where the pointer last let go, for the window that opens there. */
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const up = (e: PointerEvent) => { lastPoint.current = { x: e.clientX, y: e.clientY }; };
    const key = () => { lastPoint.current = null; };
    window.addEventListener('pointerup', up, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showParts, setShowParts] = useState(false);
  const [colorBy, setColorBy] = useState<ColorByMode>('gear');
  const [search, setSearch] = useState('');
  const [deviceSearch, setDeviceSearch] = useState('');
  /** Which hit Enter last jumped to; `tick` re-reveals the same one. */
  const [foundAt, setFoundAt] = useState<number | null>(null);
  const [reveal, setReveal] = useState<{ id: string; tick: number } | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const logo = useLogoSwitch();
  const [exportMode, setExportMode] = useState<ExportMode>('diagram');
  const [bulkPatch, setBulkPatch] = useState<Partial<Device>>({});
  const [assetPrefix, setAssetPrefix] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<ExportScopeKind>('fleet');
  const [exportArea, setExportArea] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<{ kind: 'busy' | 'error'; text: string; retry?: () => void } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'placement' | 'hardware' | 'power' | 'cabling' | 'asset'>('placement');
  const [rowReject, setRowReject] = useState<string | null>(null);
  /** The device that was refused for want of a port, while the words about it are there. */
  const [portless, setPortless] = useState<string | null>(null);
  // Narrow screens (<900px, CSS-only breakpoint) show ONE panel at a time. Panels
  // are hidden by CSS, never unmounted, so scroll/zoom/search/inspector tab survive.
  const [pane, setPane] = useState<RackPane>('rack');
  const paneFocusPending = useRef(false);
  // Flash timers are tracked so a new flash restarts the clock and none outlive the component.
  const rejectTimer = useRef<number | null>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const rowRejectTimer = useRef<number | null>(null);
  const hintTimer = useRef<number | null>(null);
  const clearTimer = (ref: { current: number | null }) => {
    if (ref.current != null) window.clearTimeout(ref.current);
    ref.current = null;
  };
  useEffect(
    () => () => {
      clearTimer(rejectTimer);
      clearTimer(rowRejectTimer);
      clearTimer(hintTimer);
    },
    [],
  );
  const expireReject = () => {
    clearTimer(rejectTimer);
    rejectTimer.current = window.setTimeout(() => setReject(null), REJECT_FLASH_MS);
  };
  const libRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const paneTabRefs = useRef<Partial<Record<RackPane, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (!paneFocusPending.current) return;
    paneFocusPending.current = false;
    const el = { library: libRef, rack: stageRef, inspect: sideRef }[pane].current;
    el?.focus({ preventScroll: true });
  }, [pane]);
  // Templates / parts overlays live inside the rack pane — show it when one opens.
  useEffect(() => {
    if (showTemplates || showParts) setPane('rack');
  }, [showTemplates, showParts]);
  function choosePane(next: RackPane) {
    paneFocusPending.current = next !== pane;
    setPane(next);
  }
  /** Close the drawer or panel that covers the rack, if one is open. */
  function closeOverlay(): boolean {
    if (!exportOpen && !showParts && !showTemplates) return false;
    setExportOpen(false);
    setShowParts(false);
    setShowTemplates(false);
    return true;
  }
  /** Escape from a field in one: the keyboard router leaves text fields and selects alone. */
  function overlayEscape(e: React.KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.stopPropagation();
    closeOverlay();
  }
  /** Escape inside Library/Inspect returns to the rack, unless something more specific owns Escape. */
  function paneEscape(e: React.KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented || pane === 'rack') return;
    if (armed || selCable || connecting || showTemplates || showParts || exportOpen) return;
    e.stopPropagation(); // keep the global router from also clearing the selection
    // Not choosePane(): that would move focus into the stage after this handler,
    // and the keyboard user should land back on the tab they can continue from.
    paneFocusPending.current = false;
    setPane('rack');
    paneTabRefs.current.rack?.focus();
  }

  // Snapshot the store collections ONCE per revision. devicesAll()/rackCablesAll() each
  // return a fresh array, so memoizing them on `rev` is what makes every downstream memo
  // (budget, searchHits, cabling, inRack) actually cache instead of recomputing per render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const devices = useMemo(() => s().devicesAll(), [rev]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cables = useMemo(() => s().rackCablesAll(), [rev]);
  // Logical topology, for the physical/logical reconciliation insights (W5).
  // Snapshotted on `rev` like devices/cables above, for the same reason.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const links = useMemo(() => s().linksAll(), [rev]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const joins = useMemo(() => s().joinChoices(), [rev]);
  const views = useMemo(() => cableViews(cables, devices, { families, byKind }), [cables, devices, families, byKind]);
  /** The cables that are drawn now: of the racks in view, or of the one rack. */
  const legendViews = useMemo(() => {
    const seen = new Set((view === 'focus' ? [rack] : shownRacks).map((r) => r?.id));
    const rackOf = new Map(devices.map((d) => [d.id, d.rackId]));
    return new Map(cables.flatMap((c) => (seen.has(rackOf.get(c.aEnd.deviceId)) || seen.has(rackOf.get(c.bEnd.deviceId)) ? [[c.id, views.get(c.id)!] as const] : [])));
  }, [view, rack, shownRacks, devices, cables, views]);
  const listFamilies = useMemo(() => (Object.keys(FAMILIES) as CableFamily[]).filter((f) => [...views.values()].some((v) => v.family === f)), [views]);
  const rackOfDevice = useMemo(() => new Map(devices.map((d) => [d.id, d.rackId])), [devices]);
  const noteOf = useMemo(() => {
    const byId = new Map(devices.map((d) => [d.id, d]));
    return new Map(cables.map((c) => [c.id, cableNotes(c, (id) => byId.get(id))[0]]));
  }, [devices, cables]);
  const selectedId = [...selection][0] ?? null;
  const multi = selection.size >= 2;
  const selected = selectedId ? devices.find((d) => d.id === selectedId) : undefined;
  const inRack = useMemo(() => devices.filter((d) => d.rackId === rack?.id), [devices, rack?.id]);
  // Rack-scoped callouts for the focused rack (re-derived on any model change via rev).
  const rackCallouts = useMemo(
    () =>
      s()
        .objectsAll()
        .filter((o): o is TextObject => o.kind === 'text' && o.rackScope === rack?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rev, rack?.id],
  );
  /** The focused rack's cables to other areas, and where each goes. */
  const awayRuns = useMemo(() => {
    const home = index.areaOf(rack?.id);
    return home && rack ? groupRuns(index, home, runsOut(index, new Set([rack.id]), devices, cables)) : [];
  }, [index, rack, devices, cables]);
  const away = useMemo(() => new Map(awayRuns.flatMap((g) => g.runs.map((r) => [r.cable.id, farLabel(g)] as const))), [awayRuns]);
  const budget = useMemo(() => (rack ? rackBudget(rack, devices) : null), [rack, devices]);
  // "If feed A fails" color mode: what the failure takes down across every rack.
  const failure = useMemo(() => {
    const feed = failedFeed(colorBy);
    return feed ? feedFailure(racks, devices, feed) : null;
  }, [colorBy, racks, devices]);
  // Cross-rack device search → ids to highlight in the row view. Deep match: name, type,
  // vendor, model, role, owner, asset tag, serial, status, mgmt IP, VLAN (rackSearch.ts).
  const found = useMemo(() => rackHits(devices, racks, deviceSearch), [devices, racks, deviceSearch]);
  const searchHits = useMemo(() => new Set(found.map((d) => d.id)), [found]);
  const unplaced = useMemo(() => unplacedGear(devices, racks), [devices, racks]);
  // What the racks show as selected: an unplaced unit isn't in them, and shouldn't dim them.
  const shown = useMemo(() => new Set(devices.filter((d) => selection.has(d.id) && isMounted(d, racks)).map((d) => d.id)), [devices, racks, selection]);
  const shownId = selectedId != null && shown.has(selectedId) ? selectedId : null;
  // Physical-cabling health (warns, never blocks).
  const cabling = useMemo(() => analyzeCabling(devices, cables), [devices, cables]);
  // Which cable manager dresses each cord, and how full each manager in this rack is.
  const lanes = useMemo(() => cableLanes(devices, cables), [devices, cables]);
  const rackFill = useMemo(() => lanes.fill.filter((f) => f.manager.rackId === rack?.id), [lanes, rack?.id]);
  // Which PDU outlet each cord in this rack plugs into (derived, never stored).
  // The focused rack's power, worked out once per change: cords, strip and UPS loads, and
  // what each feed's failure does. The Power tab reads these instead of recomputing per render.
  const rackPower = useMemo(() => (rack ? analyzeRackPower(rack, inRack) : null), [rack, inRack]);
  const powerCords = useMemo(() => rackPower?.cords ?? [], [rackPower]);
  const rackFailures = useMemo(
    () => (rack ? { A: feedFailure([rack], inRack, 'A'), B: feedFailure([rack], inRack, 'B') } : null),
    [rack, inRack],
  );
  // Logical links between racked gear that don't have a patch cable yet.
  const patchable = useMemo(
    () => planPatches(devices, s().linksAll(), cables, index).items.length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [devices, cables, index, rev],
  );
  const insights = useMemo(
    () => rackInsights({ racks, devices, cables, links, issues: cabling.issues, activeRackId: rack?.id, selectedDeviceId: selectedId, areas: index }),
    [index, racks, devices, cables, links, cabling.issues, rack?.id, selectedId],
  );
  // Rack health score for the focused rack's header chip (0-100 + biggest risk).
  const health = useMemo(
    () => (rack ? rackHealthScore(rack, devices, cables, cabling.issues) : null),
    [rack, devices, cables, cabling.issues],
  );
  // The area the drawer covers: the one picked there, else the one on screen.
  const areaToExport = index.areas.find((a) => areaKey(a) === exportArea && a.racks.length > 0) ?? alone ?? index.areaOf(rack?.id);
  // What the Export handoff drawer's artifacts cover: the focused rack, or every rack.
  const handoff = useMemo(
    () => (rack ? handoffScope(exportScope, rack, racks, devices, cables, index, areaToExport) : null),
    [exportScope, rack, racks, devices, cables, index, areaToExport],
  );
  // Device counts per face — surfaced on the Front/Rear toggle so flipping to an empty
  // face never looks like your gear vanished.
  const faceCounts = useMemo(() => {
    let front = 0;
    let rear = 0;
    for (const d of inRack) {
      if (slotOf(d).side === 'rear') rear++;
      else front++;
    }
    return { front, rear };
  }, [inRack]);
  const inventory = useMemo(() => inventoryCompleteness(devices), [devices]);
  const selectedMissing = useMemo(() => (selected ? missingInventoryFields(selected) : []), [selected]);
  const groupedInsights = useMemo(() => {
    const groups = new Map<InsightGroup, RackInsight[]>();
    for (const key of INSIGHT_GROUPS) groups.set(key, []);
    for (const insight of insights) groups.get(insightGroup(insight))!.push(insight);
    return groups;
  }, [insights]);
  const bestArmedU = useMemo(() => {
    if (!rack || !armed) return null;
    const span = presetSpan(armed, rack.ruHeight);
    const target = Math.min(21, rack.ruHeight);
    if ((armed.mount ?? 'rack') === 'rail') return nearestFreeRail(rack, inRack, span, target, side, bayPick)?.ru ?? null;
    const depth = isFullDepth(armed.type) ? 'full' : 'shallow';
    return nearestFreeU(rack, inRack, span, target, side, bayPick, depth);
  }, [armed, bayPick, inRack, rack, side]);

  /** Switch faces and drop any selection that belongs to the face we're leaving. */
  function setSide(next: 'front' | 'rear') {
    if (next === side) return;
    setSideState(next);
    setSelCable(null);
  }

  // Keyboard: canvas-shortcut stage of the shared router. Text targets never
  // reach this (the router steps aside, SELECT included), and Escape / Cmd+Z
  // during an in-flight rack gesture is consumed by the router's gesture-
  // cancel stage via the RackGestureApi the mounted canvas fills in.
  // Declared BEFORE the no-racks early return so hook order stays stable;
  // nudge()/deleteSelected() are hoisted function declarations.
  const rackGestureApi = useRef<RackGestureApi | null>(null);
  // Last placed preset — double-clicking an empty bay repeats it (M4c).
  const lastPresetRef = useRef<RackDevicePreset | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const handleRackKey = (e: KeyboardEvent): boolean => {
    if (e.code === 'Space') {
      e.preventDefault();
      setSpaceHeld(true);
      return true;
    }
    if (e.key === 'Escape' && closeOverlay()) return true;
    if (e.key === 'Escape') {
      // Innermost-only, one layer per press: armed cable-source port →
      // armed preset → highlighted cable → selection (behavior change 3).
      if (rackGestureApi.current?.clearArmed?.()) return true;
      if (armed) {
        setArmed(null);
        return true;
      }
      if (selCable) {
        setSelCable(null);
        return true;
      }
      if (cableTool) {
        setCableTool(false);
        return true;
      }
      if (s().selection.size > 0) {
        s().select([]);
        return true;
      }
      if (picked.size > 0) {
        setPicked(new Set());
        return true;
      }
      if (roomKey !== null) {
        setRoomKey(null);
        return true;
      }
      if (alone) {
        showArea(null);
        return true;
      }
      return false;
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'c' && selection.size === 0 && !window.getSelection()?.toString()) {
        const ids = racksInHand();
        if (ids.length > 0) {
          e.preventDefault();
          copyRacks(ids);
          return true;
        }
      }
      if (key === 'v' && clip) {
        e.preventDefault();
        pasteRacks((room ?? alone ?? index.areaOf(rack?.id))?.id ?? null);
        return true;
      }
    }
    if (e.key === 'F2' && roomKey) {
      e.preventDefault();
      renameRoom(roomKey);
      return true;
    }
    if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      toggleCableTool();
      return true;
    }
    // A picked cable goes first even while its device is selected (the Cabling tab), the
    // same innermost-first order as Escape.
    if (selCable && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      unplugCable(selCable);
      return true;
    }
    if (!selectedId && (e.key === 'Delete' || e.key === 'Backspace')) {
      if (picked.size > 0) deletePicked([...picked]);
      else if (room && room.id !== null) removeRoom(room);
      else return false;
      e.preventDefault();
      return true;
    }
    if (!selectedId) return false;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      nudge(1);
      return true;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      nudge(-1);
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
      return true;
    }
    return false;
  };
  const rackKeyRef = useRef(handleRackKey);
  rackKeyRef.current = handleRackKey;
  useEffect(
    () =>
      keyboardRouter.registerCanvas('rack', {
        cancelActiveGesture: () => rackGestureApi.current?.cancel(),
        hasActiveGesture: () => rackGestureApi.current?.active() ?? false,
        handleKey: (e) => rackKeyRef.current(e),
        handleKeyUp: (e) => {
          if (e.code === 'Space') setSpaceHeld(false);
        },
      }),
    [],
  );

  // One-time "scroll now pans" toast for returning users (behavior change 1).
  const [wheelHint, setWheelHint] = useState<string | null>(null);
  useEffect(() => {
    const onHint = () => {
      setWheelHint(RACK_WHEEL_HINT_TEXT);
      announce(RACK_WHEEL_HINT_TEXT); // live region: role=status mounted WITH text is often silent to SRs
      clearTimer(hintTimer);
      hintTimer.current = window.setTimeout(() => setWheelHint(null), WHEEL_HINT_MS);
    };
    window.addEventListener(RACK_WHEEL_HINT_EVENT, onHint);
    return () => window.removeEventListener(RACK_WHEEL_HINT_EVENT, onHint);
  }, []);

  // Fetch the 3D chunk while idle: opening it is instant, and the service worker has it
  // cached for offline use even if it was never opened online.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 2500));
    idle(() => void loadRack3D().catch(() => undefined));
  }, []);

  useEffect(() => {
    if (!lastRun || asking) return; // never while somebody types in it
    const t = window.setTimeout(() => setLastRun(null), RUN_STRIP_MS);
    return () => window.clearTimeout(t);
  }, [lastRun, asking]);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 900); // don't replay on a view switch
    return () => window.clearTimeout(t);
  }, [flash]);

  // One on from the LAST cable's colour (not the count: after filling 48 ports the count
  // lands on the same colour again, and two bundles become one blur).
  const lastColor = cables[cables.length - 1]?.color;
  const aimAt = useMemo<AimAt | null>(
    () =>
      placing &&
      ((id, face, u) => {
        const target = racks.find((r) => r.id === id);
        if (!target) return null;
        const moving = placing.deviceId ? devices.find((d) => d.id === placing.deviceId) : undefined;
        return moving
          ? landing(placingFor(moving, target.ruHeight), target, devices, face, u, { id: moving.id, bay: 'full', depthMm: moving.depthMm })
          : landing(placing, target, devices, face, u);
      }),
    [placing, racks, devices],
  );

  const aimMove = useCallback(
    (id: string, toRack: string, face: 'front' | 'rear', u: number) => {
      const d = devices.find((x) => x.id === id);
      const target = racks.find((r) => r.id === toRack);
      return d && target ? moveLanding(d, target, devices, face, u, racks) : null;
    },
    [racks, devices],
  );

  useSetting('cableCopper'); // the cable in hand follows the setting
  const colorOfNext = colourOfKind('cat6') || nextInTurn(lastColor);
  const cablingHost = useMemo<CablingHost>(
    () => ({
      tool: cableTool,
      nextColor: colorOfNext,
      flash,
      connect: (a, b) => cablingApi.current.connect(a, b),
      move: (id, end, to) => cablingApi.current.move(id, end, to),
      unplug: (id) => cablingApi.current.unplug(id),
      reject: (reason) => cablingApi.current.reject(reason),
      noPort: (id) => cablingApi.current.noPort(id),
    }),
    [cableTool, colorOfNext, flash],
  );
  const cablingApi = useRef({
    connect: connectPorts,
    move: movePlug,
    unplug: unplugCable,
    reject: rejectCable,
    noPort: refuseWithoutPort,
  });
  cablingApi.current = { connect: connectPorts, move: movePlug, unplug: unplugCable, reject: rejectCable, noPort: refuseWithoutPort };

  // Only while it is still the latest edit — otherwise its Undo would undo something else.
  const run = lastRun?.rev === rev ? lastRun : null;
  // How much further the last run could go, recomputed as ports fill up.
  const nextPairs = useMemo(() => {
    const a = devices.find((d) => d.id === lastRun?.pair.a.deviceId);
    const b = devices.find((d) => d.id === lastRun?.pair.b.deviceId);
    return lastRun && a && b ? followingPairs(a, b, lastRun.pair, usedPorts(cables)) : [];
  }, [lastRun, devices, cables]);

  // The command palette's rack entries. Declared before the early return; the actions
  // themselves are hoisted, like the keyboard's.
  const rackActionRef = useRef(runRackAction);
  rackActionRef.current = runRackAction;
  useEffect(() => onRackAction((a) => rackActionRef.current(a)), []);
  useEffect(() => onJoinPorts((a, b) => void cablingApi.current.connect(a, b)), []);

  // ── No racks yet: warm empty state ─────────────────────────────────────────
  if (!rack && index.areas.length > 0) {
    // Rooms, and nothing in them yet: the row to fill, with the list beside it.
    return (
      <div className={`${styles.root} ${styles.noLibrary}`} data-pane={pane === 'library' ? 'rack' : pane}>
        <div className={styles.toolbar}>
          <div className={styles.brandBlock}>
            <span className={styles.title}>Rack designer</span>
            <span>No racks yet</span>
          </div>
          <div className={styles.commandGroup} aria-label="Rack commands">{roomButtons()}</div>
        </div>
        <div id="rack-pane-rack" ref={stageRef} tabIndex={-1} role="region" aria-label="Rack" className={styles.stage}>
          {templatesOverlay()}
          <RackRow {...rowProps()} racks={shownRacks} devices={devices} cables={cables} selectedId={null} searchHits={searchHits} showRear={showRear} colorBy="gear"
            onSelect={() => undefined} onReorder={() => undefined} gestureApi={rackGestureApi} />
        </div>
        <div className={styles.side} id="rack-pane-inspect" ref={sideRef} tabIndex={-1} role="region" aria-label="Inspector" onKeyDown={paneEscape}>
          <div className={styles.sec}>
            {room && <h3>This room</h3>}
            {roomPanels()}
          </div>
        </div>
        {roomOverlays()}
        {paneTabs(RACK_PANES.filter((p) => p.id !== 'library'))}
      </div>
    );
  }
  if (!rack) {
    return (
      <div className={`${styles.root} ${styles.noLibrary} ${styles.noDetails}`}>
        <div className={styles.toolbar}>
          <span className={styles.title}>Rack designer</span>
        </div>
        <div className={styles.stage} style={{ alignItems: 'flex-start' }}>
          <div className={styles.emptyState}>
            <div className={styles.hint} style={{ maxWidth: 'none' }}>
              No racks yet. Pick a rack type and start mounting gear, or make the rooms first.
              {unplaced.length > 0 && ` ${unplaced.length} unplaced unit${unplaced.length === 1 ? ' is' : 's are'} waiting for one.`}
              <div className={styles.cta}>
                <select aria-label="Kind of rack" value={newType} onChange={(e) => setNewType(e.target.value)}>
                  <optgroup label="On the floor">{FLOOR_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
                  <optgroup label="On a wall">{WALL_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
                </select>{' '}
                <button className={`${styles.btn} ${styles.primary}`} onClick={createRack}>+ New rack</button>{' '}
                <button className={styles.btn} onClick={() => setNewArea([])}>+ New room</button>
              </div>
            </div>
            <div className={styles.templatesWrap}>
              <RackTemplatePicker onApply={applyTemplate} />
            </div>
          </div>
        </div>
        {roomOverlays()}
      </div>
    );
  }

  /** Adding racks and rooms, in the toolbar of both screens. */
  function roomButtons() {
    return (
      <>
        <button className={styles.btn} title="Add racks, on the floor or on a wall, in the room you are looking at" onClick={() => startRack()}>+ Rack</button>
        <button className={styles.btn} title="Make a room for racks, such as Reception" onClick={() => setNewArea([])}>+ Room</button>
        <button className={`${styles.btn} ${showTemplates ? styles.primary : ''}`} title="Insert a pre-made rack template" onClick={() => setShowTemplates((v) => !v)}>Templates</button>
      </>
    );
  }

  function templatesOverlay() {
    return showTemplates && (
      <div className={styles.templateOverlay} onClick={() => setShowTemplates(false)} onKeyDown={overlayEscape}>
        <div onClick={(e) => e.stopPropagation()}>
          <RackTemplatePicker into={here()?.name} onApply={applyTemplate} onClose={() => setShowTemplates(false)} />
        </div>
      </div>
    );
  }

  /** What the row needs to show rooms and to work with them. */
  function rowProps() {
    return {
      index,
      areas: shownAreas,
      alone: alone !== undefined,
      onShowArea: showArea,
      onPlaceRacks: placeRacks,
      onMoveArea: (id: string, dir: -1 | 1) => moveRoom(id, dir),
      onNewArea: (ids: readonly string[]) => setNewArea(ids),
      onRoom: openRoom,
      onAddRack: (id: string | null) => startRack(id),
      onMenu: openMenu,
      onRowMenu: (x: number, y: number) => setMenu({ x, y, items: rowMenu() }),
      renaming,
      onRenaming: setRenaming,
      onRename: (id: string, name: string) => {
        const place = s().locationsAll().find((l) => l.id === id);
        if (!place) return;
        s().updateLocation(id, { name: place.name }, { name });
        s().endEdit();
        announce(`Renamed to ${name}.`);
      },
      picked,
      onPick: pickRack,
      onPickBox: (ids: string[], add: boolean) => setPicked((p) => new Set(add ? [...p, ...ids] : ids)),
      onPlaceInRoom: (id: string) => {
        if (placing) setAdding({ areaId: id, gear: placing });
        setArmed(null);
        setDragPreset(null);
      },
      roomKey,
      revealRoom,
      onFocusRack: (id: string) => { setRackId(id); setRoomKey(null); setView('focus'); },
    };
  }

  /** The room somebody means without saying so: the one picked, the one shown alone, or the rack's. */
  function here(): RackArea | undefined {
    return room ?? alone ?? index.areaOf(rack?.id);
  }

  /** The details of the picked room, then the list of all of them. */
  function roomPanels() {
    return (
      <>
        {room && <RoomDetails key={areaKey(room)} area={room} index={index} alone={room === alone} actions={roomActions()} onClose={() => setRoomKey(null)} />}
        <details ref={roomsRef} className={styles.places} open={index.areas.length > 0}>
          <summary>Rooms</summary>
          <RoomsList index={index} openKey={roomKey} aloneKey={alone ? aloneKey : null} actions={roomActions()} onNew={() => setNewArea([])} />
        </details>
        <details className={styles.places}>
          <summary>Locations</summary>
          <LocationsPanel picks="gear" />
        </details>
      </>
    );
  }

  function roomActions(): RoomActions {
    return {
      open: (a) => {
        openRoom(a);
        if (alone && alone !== a) setAloneKey(null);
        toRoom(areaKey(a));
      },
      addRack: startRack,
      alone: showArea,
      duplicate: duplicateRoom,
      merge: (a) => setAsk({ merge: a.id! }),
      remove: removeRoom,
      menu: (a, x, y) => openMenu({ room: a.id }, x, y),
      openRack: (id) => { setRackId(id); setRoomKey(null); setView('focus'); setPane('rack'); },
    };
  }

  /** The windows and menus about racks and rooms. */
  function roomOverlays() {
    const asked = ask && !('move' in ask) ? index.areas.find((a) => a.id === ('delete' in ask ? ask.delete : ask.merge)) : undefined;
    const inside = newArea?.length ? s().locationsAll().find((l) => l.id === index.areaOf(newArea[0])?.id)?.parentId : undefined;
    return (
      <>
        {adding && <AddRackDialog areaId={adding.areaId} gear={adding.gear?.label} onAdd={addRacks} onClose={() => setAdding(null)} />}
        {newArea && <NewAreaDialog index={index} rackIds={newArea} insideId={inside} onMake={makeArea} onClose={() => setNewArea(null)} />}
        {ask && 'delete' in ask && asked && (
          <DeleteRoomDialog area={asked} index={index} onClose={() => setAsk(null)} onDelete={(how) => { setAsk(null); deleteRoom(asked, how); }} />
        )}
        {ask && 'merge' in ask && asked && (
          <PickRoomDialog
            title={`Merge ${asked.name} into`}
            hint={`Everything in ${asked.name} goes to the room you pick, with its note. Then ${asked.name} is gone.`}
            index={index}
            without={asked.id!}
            onClose={() => setAsk(null)}
            onPick={(id) => {
              const into = index.areas.find((a) => a.id === id);
              setAsk(null);
              if (!into?.id) return;
              s().mergeRooms(asked.id!, into.id);
              setRoomKey(areaKey(into));
              toRoom(areaKey(into));
              announce(`Merged ${asked.name} into ${into.name}.`);
              playFx('place');
            }}
          />
        )}
        {ask && 'move' in ask && (
          <PickRoomDialog
            title={ask.move.length === 1 ? `Move ${racks.find((r) => r.id === ask.move[0])?.name || 'the rack'} to` : `Move ${ask.move.length} racks to`}
            index={index}
            noRoom
            onClose={() => setAsk(null)}
            onNew={() => { const ids = ask.move; setAsk(null); setNewArea(ids); }}
            onPick={(id) => { const ids = ask.move; setAsk(null); placeRacks(ids, id); toRoom(id ?? ''); }}
          />
        )}
        {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />, document.body)}
      </>
    );
  }

  /** On a narrow screen, the tabs that show one pane at a time. */
  function paneTabs(panes: typeof RACK_PANES) {
    return (
      <div className={styles.paneTabs} role="tablist" aria-label="Rack designer panels">
        {panes.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`rack-tab-${id}`}
            ref={(el) => {
              paneTabRefs.current[id] = el;
            }}
            aria-selected={pane === id}
            aria-controls={`rack-pane-${id}`}
            aria-label={id === 'inspect' && selection.size > 0 ? `Inspect, ${selection.size} selected` : undefined}
            tabIndex={pane === id ? 0 : -1}
            data-tour={`rack-pane-${id}`}
            className={styles.paneTab}
            onClick={() => choosePane(id)}
            onKeyDown={(e) => {
              const i = panes.findIndex((x) => x.id === id);
              const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? panes.length - 1 : null;
              if (n == null) return;
              e.preventDefault();
              const next = panes[(n + panes.length) % panes.length]!.id;
              setPane(next);
              paneTabRefs.current[next]?.focus();
            }}
          >
            {label}
            {id === 'inspect' && selection.size > 0 && (
              <span className={styles.paneBadge} aria-hidden="true">{selection.size}</span>
            )}
          </button>
        ))}
      </div>
    );
  }

  /** Open Add a rack for a room, or for the one that is in view. */
  function startRack(areaId: string | null = here()?.id ?? null) {
    setAdding({ areaId });
  }

  /** Bring a room into view in the row. */
  function toRoom(key: string) {
    if (view === 'focus') setView('row');
    setRevealRoom((t) => ({ key, tick: (t?.tick ?? 0) + 1 }));
  }

  function openRoom(area: RackArea) {
    s().select([]);
    setSelCable(null);
    setRoomKey(areaKey(area));
  }

  /** The list of all rooms, wherever it is hidden at the moment. */
  function showRooms() {
    s().select([]);
    setSelCable(null);
    setArmed(null);
    if (!docked.details) togglePanel('details');
    if (narrow) setPane('inspect');
    // After the panel is there.
    window.setTimeout(() => {
      const el = roomsRef.current;
      if (!el) return;
      el.open = true;
      el.scrollIntoView({ block: 'nearest' });
      el.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
    }, 60);
  }

  function renameRoom(key: string) {
    if (view !== 'row') setView('row');
    setPane('rack');
    setRevealRoom((t) => ({ key, tick: (t?.tick ?? 0) + 1 }));
    setRenaming(key);
  }

  function moveRoom(id: string, dir: -1 | 1 | 'start' | 'end') {
    const named = index.areas.filter((a) => a.id !== null);
    const at = named.findIndex((a) => a.id === id);
    s().moveArea(id, dir === 'start' ? 0 : dir === 'end' ? named.length - 1 : at + dir);
    const now = rackAreas(s().racksAll(), s().locationsAll(), s().emptyRooms()).areas.findIndex((a) => a.id === id);
    announce(`${named[at]?.name ?? 'The room'} is now room ${now + 1} of ${named.length}.`);
  }

  function duplicateRoom(area: RackArea) {
    if (area.id === null) return;
    const id = s().cloneRoom(area.id);
    if (!id) return;
    const name = s().locationsAll().find((l) => l.id === id)?.name ?? '';
    setAloneKey(null);
    setRoomKey(id);
    toRoom(id);
    announce(`Made ${name}, a copy of ${area.name}.`);
    playFx('place');
  }

  /** Delete a room: at once when nothing is in it, else after asking what becomes of that. */
  function removeRoom(area: RackArea) {
    if (area.id === null) return;
    if (isBare(contentsOf(area.id))) deleteRoom(area, 'keep');
    else setAsk({ delete: area.id });
  }

  function deleteRoom(area: RackArea, racks: 'keep' | 'delete' | { to: string }) {
    s().deleteRoom(area.id!, racks);
    if (roomKey === area.id) setRoomKey(null);
    const text = `Deleted ${area.name}. Undo brings it back.`;
    if (!s().flash) s().setFlash(text);
    announce(text);
    playFx('remove');
  }

  /** Click with Shift: from the last one to this. With Ctrl, or a finger: this one, on or off. */
  function pickRack(id: string, how: PickHow) {
    const from = shownRacks.findIndex((r) => r.id === pickFrom.current);
    const to = shownRacks.findIndex((r) => r.id === id);
    const next = new Set(picked);
    if (how === 'range' && from >= 0 && picked.has(pickFrom.current!)) {
      for (const r of shownRacks.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(r.id);
    } else {
      if (next.has(id)) next.delete(id);
      else next.add(id);
      pickFrom.current = id;
    }
    s().select([]);
    setPicked(next);
    announce(next.size === 0 ? 'No racks picked.' : `${count(next.size, 'rack')} picked.`);
  }

  /** The racks a command is about: the picked ones, else the one that is open by itself. */
  function racksInHand(): string[] {
    if (picked.size > 0 && view === 'row') return [...picked];
    return view === 'focus' && rack ? [rack.id] : [];
  }

  function copyRacks(ids: readonly string[]) {
    setClip(s().clipRacks(ids));
    announce(`Copied ${count(ids.length, 'rack')}. Paste puts ${ids.length === 1 ? 'it' : 'them'} in the room you pick.`);
  }

  function pasteRacks(areaId: string | null, what: RackClip | null = clip) {
    if (!what) return;
    const ids = s().pasteRacks(what, areaId);
    if (!ids[0]) return;
    setRackId(ids[0]);
    setPicked(new Set());
    const to = rackAreas(s().racksAll(), s().locationsAll()).areaOf(ids[0]);
    if (to) {
      if (alone && areaKey(to) !== aloneKey) setAloneKey(null);
      toRoom(areaKey(to));
    }
    announce(`Added ${count(ids.length, 'rack')}${to?.id ? ` in ${to.name}` : ''}.`);
    playFx('place');
  }

  function deletePicked(ids: readonly string[]) {
    announce(`Deleted ${count(ids.length, 'rack')}. Undo brings ${ids.length === 1 ? 'it' : 'them'} back.`);
    s().deleteRacks(ids);
    setPicked(new Set());
    playFx('remove');
  }

  function openMenu(what: SignOf, x: number, y: number) {
    if ('rack' in what) return setMenu({ x, y, items: rackMenu(what.rack) });
    const area = index.areas.find((a) => a.id === what.room);
    if (area) setMenu({ x, y, items: roomMenu(area) });
  }

  function pasteItem(areaId: string | null): MenuItem[] {
    return clip ? [{ label: `Paste ${count(clip.racks.length, 'rack')}`, shortcut: keys('⌘V'), onClick: () => pasteRacks(areaId) }] : [];
  }

  function roomMenu(area: RackArea): MenuItem[] {
    const { id } = area;
    const named = index.areas.filter((a) => a.id !== null);
    const at = named.indexOf(area);
    const look: MenuItem = { label: alone === area ? 'Show all rooms' : 'Look at it alone', separatorBefore: true, onClick: () => showArea(area) };
    if (id === null) {
      return [
        { label: 'Add a rack…', onClick: () => startRack(null) },
        ...pasteItem(null),
        { label: 'Make a room of these racks…', onClick: () => setNewArea(area.racks.map((r) => r.id)) },
        { label: 'Move these racks to a room…', disabled: named.length === 0, onClick: () => setAsk({ move: area.racks.map((r) => r.id) }) },
        look,
      ];
    }
    return [
      { label: 'Add a rack…', onClick: () => startRack(id) },
      ...pasteItem(id),
      { label: 'Details', separatorBefore: true, onClick: () => { openRoom(area); if (!docked.details) togglePanel('details'); if (narrow) setPane('inspect'); } },
      { label: 'Rename', shortcut: 'F2', onClick: () => renameRoom(id) },
      { ...look, separatorBefore: false },
      { label: 'Move left', separatorBefore: true, disabled: at <= 0, onClick: () => moveRoom(id, -1) },
      { label: 'Move right', disabled: at === named.length - 1, onClick: () => moveRoom(id, 1) },
      ...(named.length > 3
        ? [
            { label: 'Move to the start', disabled: at <= 0, onClick: () => { moveRoom(id, 'start'); toRoom(id); } },
            { label: 'Move to the end', disabled: at === named.length - 1, onClick: () => { moveRoom(id, 'end'); toRoom(id); } },
          ]
        : []),
      { label: 'Duplicate', separatorBefore: true, onClick: () => duplicateRoom(area) },
      { label: 'Merge into…', disabled: named.length < 2, onClick: () => setAsk({ merge: id }) },
      { label: 'Delete room…', separatorBefore: true, onClick: () => removeRoom(area) },
    ];
  }

  function rackMenu(id: string): MenuItem[] {
    const ids = picked.has(id) ? racks.filter((r) => picked.has(r.id)).map((r) => r.id) : [id];
    const many = ids.length > 1;
    const them = many ? `these ${ids.length} racks` : 'this rack';
    return [
      { label: 'Open', disabled: many, onClick: () => { setRackId(id); setRoomKey(null); setView('focus'); } },
      { label: picked.has(id) ? 'Take out of the pick' : 'Pick it, to do more at once', onClick: () => pickRack(id, 'toggle') },
      { label: `Move ${them} to a room…`, separatorBefore: true, onClick: () => setAsk({ move: ids }) },
      { label: `Make a room of ${them}…`, onClick: () => setNewArea(ids) },
      { label: 'Duplicate', separatorBefore: true, onClick: () => pasteRacks(index.areaOf(id)?.id ?? null, s().clipRacks(ids)) },
      { label: 'Copy', shortcut: keys('⌘C'), onClick: () => copyRacks(ids) },
      { label: many ? `Delete ${ids.length} racks` : 'Delete rack', separatorBefore: true, onClick: () => deletePicked(ids) },
    ];
  }

  function rowMenu(): MenuItem[] {
    return [
      { label: 'Add a rack…', onClick: () => startRack() },
      { label: 'New room…', onClick: () => setNewArea([]) },
      ...pasteItem(here()?.id ?? null),
      { label: 'All rooms', separatorBefore: true, onClick: showRooms },
    ];
  }

  function createRack() {
    const preset = RACK_PRESETS.find((p) => p.id === newType) ?? DEFAULT_RACK_PRESET;
    addRacks({ name: rackName(preset), count: 1, fields: rackFieldsFromPreset(preset) }, { id: null });
  }

  /** Add racks from the window: their kind, their names and the room they go in, as one step. */
  function addRacks(what: NewRacks, to: RoomChoice) {
    const gear = adding?.gear;
    const ids = s().asOneStep('Add rack', () => {
      const made = s().addRacks(what, to);
      if (gear) mountInNew(gear, made[0]!);
      return made;
    });
    const id = ids[0]!;
    const made = rackAreas(s().racksAll(), s().locationsAll()).areaOf(id);
    if (made) {
      if (alone && areaKey(made) !== aloneKey) setAloneKey(areaKey(made));
      setRevealRoom((t) => ({ key: areaKey(made), tick: (t?.tick ?? 0) + 1 }));
    }
    setRackId(id);
    setAdding(null);
    announce(`Added ${ids.length > 1 ? `${ids.length} racks` : what.name}${made?.id ? ` in ${made.name}` : ''}.`);
    playFx('place');
  }

  /** Gear that was let go in an empty room, into the rack made for it. */
  function mountInNew(gear: PlacingGear, id: string) {
    const target = s().racksAll().find((r) => r.id === id)!;
    const existing = gear.deviceId ? devices.find((d) => d.id === gear.deviceId) : undefined;
    const preset = existing ? placingFor(existing, target.ruHeight) : gear;
    const span = presetSpan(preset, target.ruHeight);
    const mount = preset.mount ?? 'rack';
    const depth = isFullDepth(preset.type) ? 'full' : 'shallow';
    const inIt = s().devicesAll().filter((d) => d.rackId === id);
    const want = Math.min(21, target.ruHeight);
    const rail = mount === 'rail' ? nearestFreeRail(target, inIt, span, want, 'front', 'full') : null;
    const ru = mount === 'rail' ? rail?.ru : nearestFreeU(target, inIt, span, want, 'front', 'full', depth);
    if (ru == null) return s().setFlash(`${preset.label} doesn’t fit in ${target.name}. Add a taller rack for it.`);
    mountPreset(preset, id, { ru, ruSpan: span, mount, side: 'front', bay: rail?.bay ?? 'full', depth });
  }

  function makeArea(name: string, opts: { parentId?: string; parentName?: string; rackIds: string[] }) {
    const id = s().addArea(name, opts);
    setNewArea(null);
    setAloneKey(null);
    setPicked(new Set());
    s().select([]);
    setRoomKey(id);
    toRoom(id);
    announce(`Made the room ${name.trim()}${opts.rackIds.length ? ` with ${count(opts.rackIds.length, 'rack')}` : ''}.`);
    playFx('place');
  }

  /** Racks let go over the row, or sent to a room: at this place of it, before that rack. */
  function placeRacks(ids: readonly string[], placeId: string | null, before?: string) {
    const from = new Set(ids.map((id) => index.areaOf(id)));
    // Let go before a rack, they stand in its row; sent to their own room, they stay in theirs.
    s().placeRacks(ids, placeId, before, before !== undefined || !index.areas.some((a) => a.id === placeId));
    const to = rackAreas(s().racksAll(), s().locationsAll()).areaOf(ids[0]);
    if (to && (from.size > 1 || !from.has(index.areas.find((a) => a.id === to.id)))) {
      announce(`Moved ${ids.length === 1 ? racks.find((r) => r.id === ids[0])?.name || 'the rack' : `${ids.length} racks`} to ${to.name}.`);
    }
    if (ids.some((id) => picked.has(id))) setPicked(new Set());
    playFx('place');
  }

  function showArea(area: RackArea | null) {
    setAloneKey(area && aloneKey !== areaKey(area) ? areaKey(area) : null);
    if (area && !area.racks.some((r) => r.id === rack?.id) && area.racks[0]) setRackId(area.racks[0].id);
    if (area && view === 'focus') setView('row');
    announce(area && aloneKey !== areaKey(area) ? `Showing ${area.name} alone.` : 'Showing all rooms.');
  }

  function runRackAction(action: RackAction) {
    if (action === 'add-rack') return startRack();
    if (action === 'new-area') return setNewArea([]);
    if (action === 'all-areas') return showArea(null);
    if (action === 'rooms') return showRooms();
    if (action === 'rename-room' || action === 'duplicate-room' || action === 'merge-room' || action === 'delete-room') {
      const area = here();
      if (!area || area.id === null) return s().setFlash('Click the name of a room first. There is none in view.');
      if (action === 'rename-room') return renameRoom(area.id);
      if (action === 'duplicate-room') return duplicateRoom(area);
      if (action === 'merge-room') return setAsk({ merge: area.id });
      return removeRoom(area);
    }
    if (action === 'paste-racks') return clip ? pasteRacks(here()?.id ?? null) : s().setFlash('No racks are copied yet. Copy one first, from its menu.');
    if (!rack) {
      if (action === 'export') s().setFlash('There is no rack to export yet. Add one first.');
      return;
    }
    switch (action) {
      case 'templates': return setShowTemplates(true);
      case 'parts-list': return setShowParts(true);
      case 'clone': return cloneCurrentRack();
      case 'move-racks': return setAsk({ move: picked.size > 0 ? [...picked] : [rack.id] });
      case 'copy-racks': return copyRacks(picked.size > 0 ? [...picked] : [rack.id]);
      case 'connect': return openConnectFromSelected();
      case 'cable-tool': return toggleCableTool();
      case 'ports': return selectedId ? requestDialog({ dialog: 'ports', deviceId: selectedId, deviceIds: [...selection].slice(1) }) : s().setFlash('Select a device first.');
      case 'put-cables-right': return putCablesRight();
      case 'by-kind': return setByKind((on) => !on);
      case 'export': return openExport();
      case 'view-row': return setView('row');
      case 'view-single': return setView('focus');
      case 'view-3d': return setView('3d');
      case 'flip-face':
        setView('focus');
        return setSide(side === 'front' ? 'rear' : 'front');
      case 'toggle-names': return toggleNames();
      case 'annotate':
        setView('focus');
        s().annotateRack(rack.id, side);
        return;
      case 'title-block':
        setView('focus');
        s().addTitleBlock(rack.id);
        return;
      case 'legend':
        setView('focus');
        s().addLegend(rack.id);
        return;
      case 'find':
        setPane('rack');
        if (view === '3d') setView('row');
        // After the palette has closed and handed focus back.
        window.setTimeout(() => findRef.current?.focus(), 0);
    }
  }

  function toggleNames() {
    if (rack) s().updateRack(rack.id, { hideFaceplateText: rack.hideFaceplateText }, { hideFaceplateText: !rack.hideFaceplateText });
  }

  function deleteCurrentRack() {
    if (!rack) return;
    announce(`Deleted ${rack.name}. Undo brings it back.`);
    setSelCable(null);
    s().deleteRack(rack.id);
    playFx('remove');
  }

  /** Enter in Find: select the next hit (Shift: the one before) and bring it into view. */
  function jumpToHit(dir: 1 | -1) {
    if (found.length === 0) return;
    const at = stepHit(foundAt == null || foundAt >= found.length ? null : foundAt, found.length, dir);
    const d = found[at]!;
    setFoundAt(at);
    focusDevice(d.id);
    setReveal((r) => ({ id: d.id, tick: (r?.tick ?? 0) + 1 }));
    announce(`${at + 1} of ${found.length}: ${d.name}, ${positionLabel(d, racks)}`);
  }

  function applyTemplate(t: RackTemplate) {
    const ids = s().applyRackTemplate(t, here()?.id ?? null);
    const made = rackAreas(s().racksAll(), s().locationsAll()).areaOf(ids[0]);
    if (alone && areaKey(made ?? { id: null }) !== aloneKey) setAloneKey(null);
    if (ids[0]) setRackId(ids[0]);
    if (made) toRoom(areaKey(made));
    setView('row');
    setShowTemplates(false);
  }

  /** Shared by click-to-place AND drag-and-drop: validate, then create + mount, or reject. */
  function placePreset(gear: PlacingGear, u: number) {
    if (!rack) return;
    const existing = gear.deviceId ? devices.find((d) => d.id === gear.deviceId) : undefined;
    const preset = existing ? placingFor(existing, rack.ruHeight) : gear;
    // The bay / channel picker shows only while a preset is armed, so it applies only to
    // that preset; anything else (a library drag) fills the bay or picks a channel itself.
    const bay = armed?.key === preset.key ? bayPick : 'full';
    const span = presetSpan(preset, rack.ruHeight);
    const mount = preset.mount ?? 'rack';
    const depth = isFullDepth(preset.type) ? 'full' : 'shallow';
    const ru = Math.min(u, rack.ruHeight - span + 1);
    const occ = devices.filter((d) => d.rackId === rack.id);
    // A rail item goes in the channel the bay picks; with no pick, the right channel if
    // it has room at this U, else the left (so a second PDU becomes the B feed).
    const useBay = mount === 'rack' || bay !== 'full'
      ? bay
      : (['right', 'left'] as const).find((ch) => canFit(rack, occ, { ru, ruSpan: span, mount, side, bay: ch, depth }).ok) ?? 'right';
    const slot = { ru, ruSpan: span, mount, side, bay: useBay, depth, ...(existing?.depthMm ? { depthMm: existing.depthMm } : {}) } as const;
    if (!existing) lastPresetRef.current = preset; // a unit there is only one of can't be repeated
    // Pre-check BEFORE creating anything — never leave an orphan device on rejection.
    const fit = canFit(rack, occ, slot);
    if (!fit.ok) {
      setReject({
        u: slot.ru,
        span,
        reason: rejectReason(fit, mount),
        pulseU: mount === 'rail'
          ? nearestFreeRail(rack, occ, span, slot.ru, side, bay)?.ru ?? null
          : nearestFreeU(rack, occ, span, slot.ru, side, useBay, depth),
      });
      announce(`Placement rejected: ${rejectReason(fit, mount)}`);
      expireReject();
      playFx('reject');
      return;
    }
    setReject(null);
    mountPreset(preset, rack.id, slot);
  }

  /** Create + mount a preset in one undo. The slot has already been checked or snapped. */
  function mountPreset(preset: PlacingGear, rackId: string, slot: Slot) {
    if (preset.deviceId) {
      if (!s().placeInRack(preset.deviceId, rackId, slot).ok) return;
      mounted(preset.deviceId, rackId, slot);
      return;
    }
    // Give it a DISTINGUISHABLE auto-numbered name (so the cable
    // schedule reads "sw-01:Gi1/0/1", not five identical "Switch" rows), auto-populate
    // ports, all in one undoable edit.
    const base = preset.name ?? defaultDeviceName(preset.type);
    const used = new Set(devices.map((d) => d.name));
    let n = devices.filter((d) => d.name === base || d.name.startsWith(`${base} `)).length + 1;
    while (used.has(`${base} ${n}`)) n++;
    const name = `${base} ${n}`;
    const layout = preset.layout ? deviceLayout(preset.layout) : undefined;
    const model = layout?.catalog ? catalogById(layout.catalog) : undefined;
    const built = layout && freshLayout(layout);
    const ifaces = built ? built.interfaces : preset.ports > 0
      ? Array.from({ length: preset.ports }, (_, i) =>
          createInterface(preset.portName(i), isPowerDevice(preset.type) ? { kind: DEFAULT_OUTLET_MEDIA } : {}),
        )
      : [];
    const id = s().mountNewDevice(
      preset.type,
      {
        name,
        interfaces: ifaces,
        watts: preset.watts || undefined,
        weightKg: preset.weightKg || undefined,
        ...(model ? catalogFields(model) : {}),
        ...(built ? { parts: built.parts, redundancy: built.redundancy, powerFeed: feedOfSupplies({ parts: built.parts }) } : {}),
        rackAccessory: preset.accessory,
        // A new PDU takes the feed the rack still lacks: the first is A, the second B.
        ...(isPdu({ type: preset.type, mount: slot.mount }) ? { powerFeed: nextPduFeed(rackId, devices) } : {}),
      },
      rackId,
      slot,
    );
    if (!id) return;
    lastPresetRef.current = preset;
    mounted(id, rackId, slot);
  }

  /** Follow a unit to where it was just placed. */
  function mounted(id: string, rackId: string, slot: Slot) {
    setRackId(rackId);
    setSideState(slot.side);
    setSelCable(null);
    s().select([id]);
    playFx('place');
  }

  /** Gear dragged to a new slot in 3D. Its cables stay plugged in. */
  function moveLanded(id: string, l: Landing) {
    const d = devices.find((x) => x.id === id);
    if (d && d.rackId === l.rackId && d.ru === l.slot.ru && slotOf(d).side === l.slot.side) return;
    if (!l.ok || !s().placeInRack(id, l.rackId, l.slot).ok) {
      rejectCable(l.ok ? 'That slot was just taken' : l.label);
      return;
    }
    setRackId(l.rackId);
    setSideState(l.slot.side);
    playFx('place');
  }

  /** A drop from the row or 3D view, onto the slot its ghost was showing. */
  function placeLanding(l: Landing) {
    if (!placing) return;
    if (l.ok) {
      mountPreset(placing, l.rackId, l.slot);
      setArmed(null);
    } else {
      rejectCable(l.label);
    }
  }

  /** Click-to-place: drop the currently armed preset at U, then disarm. */
  function placeAt(u: number) {
    if (!armed) return;
    placePreset(armed, u);
    setArmed(null);
  }

  /** Drag-and-drop: drop a specific preset (by key) at U. Arming is irrelevant. */
  function dropPreset(key: string, u: number) {
    const preset = dragPreset?.key === key ? dragPreset : [...RACK_DEVICE_PRESETS, ...LAYOUT_PRESETS].find((p) => p.key === key);
    if (preset) placePreset(preset, u);
  }

  /** Move a unit to U `u` of its own rack, whichever rack is focused. */
  function moveTo(id: string, u: number) {
    const d = devices.find((x) => x.id === id);
    const rack = racks.find((r) => r.id === d?.rackId);
    if (!d || !rack) return;
    const slot = slotOf(d);
    const ru = Math.min(u, rack.ruHeight - slot.ruSpan + 1);
    const fit = s().placeInRack(id, rack.id, { ...slot, ru });
    if (!fit.ok) {
      // Behavior change #5: a rejected drag-move (or blocked nudge) flashes
      // the slot + reason and pulses the nearest U that WOULD fit — never a
      // silent no-op. (This path used to discard the FitResult.)
      const others = devices.filter((x) => x.rackId === rack.id && x.id !== id);
      setReject({
        u: ru,
        span: slot.ruSpan,
        reason: rejectReason(fit, slot.mount),
        pulseU: nearestFreeU(rack, others, slot.ruSpan, ru, slot.side, slot.bay, slot.depth, undefined, slot.mount, slot.depthMm),
      });
      if (view === 'focus') {
        announce(`Move rejected: ${rejectReason(fit, slot.mount)}`);
        playFx('reject');
      } else {
        rejectCable(rejectReason(fit, slot.mount)); // the flashed slot shows only in the single rack
      }
      expireReject();
    } else if (ru !== slot.ru) {
      playFx('place');
    }
  }

  /** The selected devices (a selection made on the network canvas can hold links too). */
  const selectedIds = () => devices.filter((d) => selection.has(d.id)).map((d) => d.id);

  /** Nudge the selection one U up or down the drawing (keyboard / inspector), each unit in its own rack. No-op at the end of one. */
  function nudge(up: 1 | -1) {
    // In a vertical bracket U1 is at the top of the drawing, by the wall.
    const homes = new Set(devices.filter((d) => (multi ? selection.has(d.id) : d.id === selected?.id)).map((d) => d.rackId));
    const own = racks.filter((r) => homes.has(r.id));
    const delta = own.length > 0 && own.every(isBracket) ? -up : up;
    if (!multi) {
      const own = racks.find((r) => r.id === selected?.rackId);
      if (!own || !selected || !isMounted(selected, racks)) return;
      const cur = slotOf(selected).ru;
      const next = Math.max(1, Math.min(own.ruHeight - slotOf(selected).ruSpan + 1, cur + delta));
      if (next !== cur) moveTo(selected.id, next);
      return;
    }
    const plan = s().shiftInRacks(selectedIds(), delta);
    if (plan.ok) {
      if (plan.moves.length > 0) playFx('place');
      return;
    }
    if (plan.fit.ok || plan.fit.reason === 'out-of-bounds') return;
    const blocked = devices.find((d) => d.id === plan.id);
    rejectCable(`${blocked?.name ?? 'A device'} has no room to move`);
  }
  function deleteSelected() {
    const ids = selectedIds();
    if (ids.length === 0) return;
    s().select(ids);
    s().deleteSelection();
    playFx('remove');
  }
  function unmountSelected() {
    s().unmountFromRack(selectedIds());
    announce('Out of the rack. It is listed under Unplaced gear.');
  }
  function renameSelected(name: string) {
    if (!selected) return;
    s().updateDevice(selected.id, { name: selected.name }, { name });
  }

  function updateSelected<K extends keyof Device>(key: K, value: Device[K]) {
    if (!selected) return;
    s().updateDevice(
      selected.id,
      { [key]: selected[key] } as Partial<Device>,
      { [key]: value } as Partial<Device>,
    );
  }

  function commitSelectedEdit() {
    s().endEdit();
  }

  function applyCatalogModel(modelId: string) {
    if (!selected) return;
    const model = catalogById(modelId);
    if (!model) return;
    const { before, after } = catalogPatch(selected, model);
    s().updateDevice(selected.id, before, after);
    s().endEdit();
  }

  function deviceCableRows(deviceId: string) {
    return cables.filter((c) => c.aEnd.deviceId === deviceId || c.bEnd.deviceId === deviceId);
  }

  function focusDevice(deviceId: string) {
    const d = devices.find((x) => x.id === deviceId);
    if (!d) return;
    setPicked(new Set());
    if (d.rackId) setRackId(d.rackId);
    // Looking at another area alone, the unit would be selected out of sight.
    const home = index.areaOf(d.rackId);
    if (alone && home && home !== alone) setAloneKey(areaKey(home));
    setSideState(slotOf(d).side);
    setSelCable(null);
    s().select([deviceId]);
  }

  /** Canvas device click: plain = focus one; shift/cmd/ctrl = toggle into a multi-selection. */
  function selectDevice(id: string | null, additive?: boolean) {
    setSelCable(null);
    if (!id) {
      s().select([]);
      return;
    }
    if (additive) {
      const sel = new Set(selection);
      if (sel.has(id)) sel.delete(id);
      else sel.add(id);
      s().select([...sel]);
      return;
    }
    focusDevice(id);
  }

  function applyBulk() {
    const n = s().bulkUpdateDevices([...selection], bulkPatch);
    if (n > 0) setBulkPatch({});
    return n;
  }

  function assignAssetTags() {
    const n = s().bulkPrefixAssetTags([...selection], assetPrefix);
    if (n > 0) setAssetPrefix('');
    return n;
  }

  function openConnectFromSelected() {
    if (selected) setConnectingFrom({ deviceId: selected.id });
    else setConnectingFrom(undefined);
    setInspectorTab('cabling');
    setConnecting(true);
  }

  function focusFirstMissingAsset() {
    const target = devices.find((d) => d.rackId != null && !d.assetTag);
    if (target) focusDevice(target.id);
    setInspectorTab('asset');
  }

  /** Validate + read a chosen photo file into a data-URI and store it on the selected device. */
  function onPhotoFile(file: File | undefined | null) {
    if (!file || !selected) return;
    const v = validatePhoto(file.type, file.size);
    if (!v.ok) {
      setPhotoError(v.error ?? 'Invalid image.');
      return;
    }
    setPhotoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const uri = typeof reader.result === 'string' ? reader.result : '';
      if (isRasterPhotoDataUri(uri)) s().setDevicePhoto(selected.id, uri);
      else setPhotoError('Could not read that image.');
    };
    reader.onerror = () => setPhotoError('Could not read that image.');
    reader.readAsDataURL(file);
  }

  function handleInsight(insight: RackInsight) {
    if (insight.action === 'auto-length') {
      s().autoLengthRackCables();
      return;
    }
    if (insight.action === 'fill-depths') {
      s().fillDepthsFromCatalog();
      return;
    }
    if (insight.action === 'add-asset-tag') {
      if (insight.deviceId) focusDevice(insight.deviceId);
      setInspectorTab('asset');
      return;
    }
    if (insight.action === 'balance-power') {
      // The imbalance insight is actionable: actually rebalance A/B. The single-corded
      // insight is a hardware-redundancy problem a feed flip can't fix — just navigate.
      if (insight.id === 'power-imbalance') {
        const moved = s().balancePower();
        if (moved === 0 && selectedId) setInspectorTab('power');
      } else {
        if (selectedId) setInspectorTab('power');
      }
      return;
    }
    if (insight.action === 'add-pdu' && insight.rackId) {
      const feed = insight.id.endsWith('-B') ? 'B' : 'A';
      const id = s().addPdu(insight.rackId, feed);
      if (id) {
        setRackId(insight.rackId);
        const d = s().devicesAll().find((x) => x.id === id);
        if (d) setSideState(slotOf(d).side);
      }
      return;
    }
    if (insight.action === 'review-pdu' && insight.rackId && insight.deviceId) {
      const d = devices.find((x) => x.id === insight.deviceId);
      setRackId(insight.rackId);
      if (d) setSideState(slotOf(d).side);
      focusDevice(insight.deviceId);
      setInspectorTab('power');
      return;
    }
    if (insight.action === 'go-to-u' && insight.deviceId && insight.rackId && insight.targetU != null) {
      const d = devices.find((x) => x.id === insight.deviceId);
      const target = racks.find((r) => r.id === insight.rackId);
      if (!d || !target) return;
      const sl = slotOf(d);
      s().placeInRack(insight.deviceId, insight.rackId, { ...sl, ru: insight.targetU });
      setView('focus');
      focusDevice(insight.deviceId);
      return;
    }
    if (insight.action === 'measure-cable' && insight.cableId) {
      const c = cables.find((x) => x.id === insight.cableId);
      setAloneKey(null);
      if (view === '3d') setView('row');
      setSelCable(insight.cableId);
      s().select([]);
      setPane('rack');
      announce(c?.label ? `Selected ${c.label}. Type its length.` : 'Selected the cable. Type its length.');
      window.setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Cable length in feet"]')?.focus(), 60);
      return;
    }
    if (insight.action === 'put-cables-right') return putCablesRight();
    if (insight.action === 'review-cabling') {
      const deviceId = insight.deviceId ?? insight.objectIds?.find((id) => devices.some((d) => d.id === id));
      if (deviceId) focusDevice(deviceId);
      setInspectorTab('cabling');
      return;
    }
    if (insight.action === 'review-health') {
      const cableId = insight.objectIds?.find((id) => cables.some((c) => c.id === id));
      const deviceId = insight.objectIds?.find((id) => devices.some((d) => d.id === id));
      if (deviceId) focusDevice(deviceId);
      if (cableId) setSelCable(cableId);
      setInspectorTab('cabling');
      return;
    }
    if (insight.rackId) {
      setRackId(insight.rackId);
      setView('row');
    }
  }

  /** Select a cable from the canvas or the strip, instead of any device. */
  function selectCable(id: string | null) {
    setSelCable(id);
    if (id) s().select([]);
  }

  function toggleCableTool() {
    setCableTool((on) => !on);
    setArmed(null);
    playFx('toggle');
  }

  function lengthBetween(a: RackCableEnd, b: RackCableEnd): number | undefined {
    const da = devices.find((d) => d.id === a.deviceId);
    const db = devices.find((d) => d.id === b.deviceId);
    return da && db ? estimateCableLengthFt(da, db, index) ?? undefined : undefined;
  }

  /** Whether a cable's ends are in different areas, so that nothing here can tell its length. */
  const endsApart = (a: RackCableEnd, b: RackCableEnd) => {
    return index.apart(rackOfDevice.get(a.deviceId), rackOfDevice.get(b.deviceId));
  };

  const misfitOf = (a: RackCableEnd, b: RackCableEnd) => cableMisfit((id) => devices.find((d) => d.id === id), a, b);

  function portLabel(end: RackCableEnd): string {
    const d = devices.find((x) => x.id === end.deviceId);
    return `${d?.name ?? '?'} ${d?.interfaces?.find((i) => i.id === end.ifaceId)?.name ?? ''}`.trim();
  }

  /** Celebrate + offer to continue. Shared by a new cable, a repeat, and a fill. */
  function landed(ids: string[], pair: PortPair, color: string, note: string) {
    setFlash({ ids, tick: performance.now() });
    setLastRun({ pair, color, note, rev: s().rev, id: ids.length === 1 ? ids[0] : undefined });
    announce(note);
    playFx('plug');
  }

  /**
   * Connect two physical ports. ONE implementation shared by every cabling surface
   * (single rack, row, 3D) — duplicating it would let the views drift on colour cycling,
   * length estimation, or what gets selected afterwards.
   */
  function connectPorts(a: RackCableEnd, b: RackCableEnd, how?: How): boolean {
    const lengthFt = lengthBetween(a, b);
    const needs = how ? null : askFor([{ a, b, lengthFt }]);
    if (needs) {
      openJoin(needs, (answer) => (connectPorts(a, b, answer) ? null : s().joinRefusal() || 'That didn’t work.'));
      return true;
    }
    const before = new Set(cables.map((c) => c.id));
    const id = s().connectRackCable(a, b, null, undefined, lengthFt, how);
    if (!id) {
      rejectCable(misfitOf(a, b) ?? (s().joinRefusal() || 'Those two ports can’t be connected'));
      return false;
    }
    const made = s().rackCablesAll().filter((c) => !before.has(c.id));
    const first = made.find((c) => c.id === id)!;
    const what = cableWords(cableFacts(first, (x) => s().getDevice(x)));
    const color = first.color;
    // Leave nothing selected: the edit bar would open right over the next ports to be
    // cabled. The strip offers Edit instead.
    setSelCable(null);
    s().select([]);
    landed(
      made.map((c) => c.id),
      { a, b },
      color,
      `${portLabel(a)} → ${portLabel(b)} · ${what}${made.length > 1 ? ', with a converter' : ''}${lengthFt ? ` · ${lengthFt} ft` : endsApart(a, b) ? ' · length not known' : ''}`,
    );
    return true;
  }

  /** The one question for these pairs that the design has no answer to yet: the first kind there is. */
  function askFor(pairs: { a: RackCableEnd; b: RackCableEnd; lengthFt?: number }[]): { found: Between; count: number } | null {
    const byId = new Map(devices.map((d) => [d.id, d]));
    const scene = { deviceOf: (x: string) => byId.get(x), devices: () => devices, racks: () => racks, cables };
    let first: Between | null = null;
    let count = 0;
    for (const p of pairs) {
      const found = question(scene, p.a, p.b, p.lengthFt);
      if (!found?.needed || joins[found.case]) continue;
      first ??= found;
      if (found.case === first.case) count++;
    }
    return first && { found: pairs.length > 1 ? { ...first, ways: first.ways.filter((w) => !w.port) } : first, count };
  }

  /** `run` gives back why it didn't work, and then the window stays. */
  function openJoin(needs: { found: Between; count: number }, run: (how: How) => string | null) {
    setJoinError(null);
    setJoining({ ...needs, at: narrow ? null : lastPoint.current, run });
    announce(`${needs.found.why} Choose what goes in between.`);
  }

  function movePlug(id: string, end: 'a' | 'b', to: RackCableEnd, how?: How): boolean {
    const c = cables.find((x) => x.id === id);
    if (!c) return false;
    const fixed = end === 'a' ? c.bEnd : c.aEnd;
    const lengthFt = lengthBetween(fixed, to);
    const needs = how ? null : askFor([end === 'a' ? { a: to, b: fixed, lengthFt } : { a: fixed, b: to, lengthFt }]);
    if (needs) {
      openJoin(needs, (answer) => (movePlug(id, end, to, answer) ? null : s().joinRefusal() || 'That didn’t work.'));
      return true;
    }
    if (!s().moveRackCableEnd(id, end, to, lengthFt, how)) {
      rejectCable(misfitOf(fixed, to) ?? (s().joinRefusal() || 'That port can’t take this cable'));
      return false;
    }
    setSelCable(null);
    setLastRun(null);
    setFlash({ ids: [id], tick: performance.now() });
    announce(`Moved to ${portLabel(to)}`);
    playFx('plug');
    return true;
  }

  function unplugCable(id: string) {
    s().disconnectRackCable(id);
    setSelCable(null);
    setLastRun(null);
    announce('Cable unplugged. Undo brings it back.');
    playFx('remove');
  }

  function rejectCable(reason: string, device: string | null = null) {
    clearTimer(rowRejectTimer);
    setRowReject(reason);
    setPortless(device);
    announce(reason);
    playFx('reject');
    // With a button beside it, time to read and to press it.
    rowRejectTimer.current = window.setTimeout(() => setRowReject(null), device ? 8000 : REJECT_FLASH_MS);
  }

  function refuseWithoutPort(id: string) {
    const d = devices.find((x) => x.id === id);
    if (!d) return;
    if ((d.interfaces?.length ?? 0) > 0) return rejectCable(`${d.name} has no free port on this side for that cable.`);
    rejectCable(`${d.name} has no ports yet, so no cable can go in.`, s().readOnly ? null : id);
  }

  /** Repeat the last run on the next `count` port pairs, as one undo. */
  function continueRun(count: number, how?: How) {
    if (!lastRun) return;
    const pairs = nextPairs.slice(0, count);
    const needs = how ? null : askFor(pairs.map((p) => ({ ...p, lengthFt: lengthBetween(p.a, p.b) })));
    if (needs) {
      openJoin(needs, (answer) => (continueRun(count, answer), null));
      return;
    }
    const before = new Set(cables.map((c) => c.id));
    const made = s().connectRackCables(
      pairs.map((p) => ({
        aEnd: p.a,
        bEnd: p.b,
        color: lastRun.color, // one bundle, one colour
        lengthFt: lengthBetween(p.a, p.b),
      })),
      how && sameWay(how),
    );
    if (!made) return rejectCable(s().joinRefusal() || 'None of those ports can be joined.');
    const ids = s().rackCablesAll().map((c) => c.id).filter((id) => !before.has(id));
    const last = pairs[pairs.length - 1]!;
    selectCable(null);
    landed(
      ids,
      last,
      lastRun.color,
      made === 1 ? `${portLabel(last.a)} → ${portLabel(last.b)}` : `${made} cables run`,
    );
  }

  /** One answer for many cables: the same way for each pair, found by its key as the modules differ by port. */
  const sameWay = (how: How) => (found: Between): How | undefined => {
    if ('asIs' in how) return how;
    const way = found.ways.find((w) => w.key === how.way.key);
    return way && { way };
  };

  /** Patch what the diagram has. Each kind of question is asked once, for all its cables. */
  function patchAll(answers: Partial<Record<Between['case'], How>> = {}) {
    const items = planPatches(devices, s().linksAll(), cables, index).items;
    const open = askFor(items.filter((it) => {
      const byId = new Map(devices.map((d) => [d.id, d]));
      const found = question({ deviceOf: (x) => byId.get(x), devices: () => devices, racks: () => racks, cables }, it.aEnd, it.bEnd, it.lengthFt ?? undefined);
      return found && !answers[found.case];
    }).map((it) => ({ a: it.aEnd, b: it.bEnd, lengthFt: it.lengthFt ?? undefined })));
    if (open) {
      openJoin({ ...open, found: { ...open.found, ways: open.found.ways.filter((w) => !w.port) } }, (how) => {
        patchAll({ ...answers, [open.found.case]: how });
        return null;
      });
      return;
    }
    s().patchFromTopology((found) => (answers[found.case] ? sameWay(answers[found.case]!)(found) : undefined));
  }

  /** Every cable that lacks something, one question for each kind of pair. */
  function putCablesRight(answers: Partial<Record<Between['case'], How>> = {}) {
    const open = cables.filter((c) => noteOf.get(c.id)?.code === 'rack-port-between');
    if (open.length === 0) return s().setFlash('No cable here lacks anything in between.');
    const byId = new Map(devices.map((d) => [d.id, d]));
    const scene = { deviceOf: (x: string) => byId.get(x), devices: () => devices, racks: () => racks, cables: [] };
    const found = open.map((c) => ({ c, q: question(scene, c.aEnd, c.bEnd, c.lengthFt) })).filter((x) => x.q?.needed);
    const ask = found.find((x) => !answers[x.q!.case]);
    if (ask) {
      const same = found.filter((x) => x.q!.case === ask.q!.case).length;
      openJoin({ found: { ...ask.q!, ways: ask.q!.ways.filter((w) => !w.port) }, count: same }, (how) => {
        putCablesRight({ ...answers, [ask.q!.case]: how });
        return null;
      });
      return;
    }
    const n = s().settleRackCables(found.map((x) => x.c.id), (f) => (answers[f.case] ? sameWay(answers[f.case]!)(f) : undefined));
    s().setFlash(n ? `${count(n, 'cable')} put right.${n < found.length ? ` ${s().joinRefusal()}` : ''} ${keys('⌘Z')} undoes it.` : s().joinRefusal() || 'Nothing changed.');
  }

  /** Move a rack one place left or right in its room, into the next row where its own ends. */
  function reorderRack(id: string, dir: -1 | 1) {
    const area = index.areaOf(id);
    const mates = area?.racks ?? racks;
    const i = mates.findIndex((r) => r.id === id);
    const next = mates[i + dir];
    if (i < 0 || !next) return;
    const own = mates[i]!.locationId ?? null;
    if (area?.rows.length && next.locationId !== own) s().placeRacks([id], next.locationId ?? null, mates[i + 1]?.id, true);
    else s().placeRacks([id], own, dir < 0 ? next.id : mates[i + 2]?.id, true);
  }

  /** Drop a device into another rack at the nearest free U (keeps its span/side/bay).
      Surfaces a rejection (and does NOT move) when the target rack has no room — never a
      silent no-op. On success, follow the device to its new rack so the move is visible. */
  function moveDeviceToRack(deviceId: string, targetRackId: string, follow = true, preferredU?: number): boolean {
    const d = devices.find((x) => x.id === deviceId);
    const target = racks.find((r) => r.id === targetRackId);
    // Within its own rack only a pointed-at U means anything.
    if (!d || !target || (d.rackId === targetRackId && d.ru != null && preferredU == null)) return false;
    const from = racks.find((r) => r.id === d.rackId);
    const loose = isMounted(d, racks) ? null : placingFor(d, target.ruHeight);
    // A full-height rail item takes the target rack's height, not its old one.
    const sl = { ...slotOf(d), ...(loose ? { ruSpan: presetSpan(loose, target.ruHeight) } : from && isFullHeightRail(d, from) ? { ruSpan: target.ruHeight } : {}) };
    const occ = devices.filter((x) => x.rackId === targetRackId);
    // A pointer drag (row view) says WHERE the user pointed; the panel's
    // "Move to rack" control has no cursor, so it keeps the device's old U.
    const wanted = Math.max(1, Math.min(preferredU ?? sl.ru, target.ruHeight - sl.ruSpan + 1));
    // A rail item takes whichever channel of the target rack has room nearest.
    const railSpot = sl.mount === 'rail' ? nearestFreeRail(target, occ, sl.ruSpan, wanted, sl.side, 'full', deviceId) : null;
    const u = sl.mount === 'rail'
      ? railSpot?.ru ?? null
      : nearestFreeU(target, occ, sl.ruSpan, wanted, sl.side, sl.bay, sl.depth, deviceId, 'rack', sl.depthMm);
    const showReject = (reason: string) => {
      announce(`Move rejected: ${reason}`);
      playFx('reject');
      setReject({ u: wanted, span: sl.ruSpan, reason, pulseU: null });
      setRowReject(reason);
      setPortless(null);
      expireReject();
      clearTimer(rowRejectTimer);
      rowRejectTimer.current = window.setTimeout(() => setRowReject(null), REJECT_FLASH_MS);
    };
    if (u == null) { showReject(`No room in ${target.name}`); return false; }
    const fit = s().placeInRack(deviceId, targetRackId, { ...sl, ru: u, ...(railSpot ? { bay: railSpot.bay } : {}) });
    if (!fit.ok) { showReject(rejectReason(fit, sl.mount)); return false; }
    if (follow) setRackId(targetRackId);
    setSideState(sl.side);
    setSelCable(null);
    s().select([deviceId]);
    playFx('place');
    return true;
  }

  function cloneCurrentRack() {
    if (!rack) return;
    const id = s().cloneRack(rack.id);
    if (!id) return;
    setRackId(id);
    announce(`Added ${s().racksAll().find((r) => r.id === id)?.name ?? 'a copy'}.`);
  }

  /** Open the drawer scoped to what's on screen: the focused rack, or the whole row. */
  function openExport() {
    setExportScope(alone && view !== 'focus' ? 'area' : view === 'row' ? 'fleet' : 'rack');
    setExportArea(null);
    setExportNote(null);
    setExportOpen(true);
  }

  /**
   * Render + download one artifact. A failure says what didn't export and why, keeps the
   * drawer open, and offers Retry — never a click that silently does nothing.
   */
  async function runExport(what: string, file: string, make: () => Blob | Promise<Blob>) {
    const retry = () => void runExport(what, file, make);
    setExportNote({ kind: 'busy', text: `Exporting ${what}…` });
    try {
      downloadBlob(await make(), file);
      setExportNote(null);
    } catch (err) {
      const text = exportFailureMessage(what, err, handoff!);
      setExportNote({ kind: 'error', text, retry });
      announce(text);
    }
  }

  // Racks whose names are hidden are drawn for somebody who shouldn't know whose they are.
  const namesHidden = !!handoff && handoff.racks.length > 0 && handoff.racks.every((r) => r.hideFaceplateText);
  const exportBrand = logo.on && !namesHidden ? logo.brand : null;

  /** The export SVG for the drawer's scope, honoring the focus view's face and the export mode. */
  function svgOptions(background: string, mode: ExportMode): HandoffSvgOptions {
    // Every rack-scoped callout across the project; each renderer keeps only its own.
    const allCallouts = s()
      .objectsAll()
      .filter((o): o is TextObject => o.kind === 'text' && !!o.rackScope);
    return {
      mode,
      background,
      ...(view === 'focus' && handoff!.kind === 'rack' ? { singleFace: { side } } : {}),
      showRear,
      callouts: allCallouts,
    };
  }
  const exportSvg = (background: string, mode: ExportMode) =>
    buildHandoffSvg(handoff!, devices, cables, svgOptions(background, mode));

  const areaColumn = index.areas.length > 0 ? (id: string) => index.areaOf(id)?.name ?? '' : undefined;
  const csvBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });
  const artifactName = (mode: ExportMode) => (mode === 'diagram' ? 'elevation' : 'install packet');
  function exportPng(mode: ExportMode = exportMode) {
    if (!handoff) return;
    void runExport(`the ${handoff.label} ${artifactName(mode)} PNG`, handoffFileName(handoff, mode === 'diagram' ? 'elevation' : 'install-packet', 'png'), () =>
      rasterize(logoAbove(exportSvg('#0c1015', mode), exportBrand, '#0c1015'), { scale: 2, mimeType: 'image/png', background: null }).then((r) => r.blob),
    );
  }
  function exportPdf(mode: ExportMode = exportMode) {
    if (!handoff) return;
    const pageSize = /^en-(US|CA)$/i.test(navigator.language) ? 'letter' : 'a4';
    void runExport(`the ${handoff.label} ${artifactName(mode)} PDF`, handoffFileName(handoff, mode === 'diagram' ? 'elevation' : 'install-packet', 'pdf'), async () =>
      buildPagedPdf(
        handoffPages(handoff, devices, cables, { ...svgOptions('#ffffff', mode), pageSize }),
        { pageSize, orientation: 'portrait', scale: 2 },
        [],
        s().projectName,
        localDate(),
        undefined,
        await pdfLogo(exportBrand),
      ).then((r) => r.blob),
    );
  }
  function exportCsv() {
    if (!handoff) return;
    void runExport(`the ${handoff.label} cable schedule`, handoffFileName(handoff, 'cables', 'csv'), () =>
      csvBlob(cableScheduleCsv(devices, handoff.cables, { ...handoff.schedule, racks, locations: s().locationsAll() })),
    );
  }
  function exportPowerCords() {
    if (!handoff) return;
    void runExport(`the ${handoff.label} power-cord list`, handoffFileName(handoff, 'power-cords', 'csv'), () =>
      csvBlob(powerCordCsv(handoff.racks, devices, areaColumn)),
    );
  }
  function exportPowerStrips() {
    if (!handoff) return;
    void runExport(`the ${handoff.label} power-strip list`, handoffFileName(handoff, 'power-strips', 'csv'), () =>
      csvBlob(powerStripCsv(handoff.racks, devices, areaColumn)),
    );
  }
  function exportBom() {
    if (!handoff) return;
    void runExport(`the ${handoff.bom.label} BOM`, handoffFileName(handoff, 'bom', 'csv'), () => csvBlob(bomCsv(handoff.bom.devices, handoff.cables)));
  }

  /** Every rack as a choice, under the area it is in. */
  const rackOptions = (label: (r: Rack) => string) => {
    const option = (r: Rack) => <option key={r.id} value={r.id}>{label(r)}</option>;
    return index.areas.length > 0
      ? index.areas.filter((a) => a.racks.length > 0).map((a) => <optgroup key={areaKey(a)} label={a.name}>{a.racks.map(option)}</optgroup>)
      : racks.map(option);
  };

  const cableActions = (() => {
  const c = selCable ? cables.find((x) => x.id === selCable) : null;
  if (!c) return undefined;
  return {
    setColor: (color: string) =>
      s().updateRackCable(c.id, { color: c.color }, { color }),
    setLabel: (label: string) =>
      s().updateRackCable(c.id, { label: c.label }, { label: label || undefined }),
    setLength: (lengthFt: number | null) =>
      s().updateRackCable(
        c.id,
        { lengthFt: c.lengthFt },
        { lengthFt: lengthFt ?? undefined },
      ),
    remove: () => {
      unplugCable(c.id);
    },
    colors: [...CABLE_COLORS],
    ...(() => {
      const f = cableFacts({ ...c, kind: undefined }, (id) => devices.find((d) => d.id === id));
      return { byEnds: f.kind ? cableWords(f) : 'not known' };
    })(),
    setKind: (kind: string) => {
      s().updateRackCable(c.id, { kind: c.kind }, { kind: kind || undefined });
      s().endEdit();
    },
    notes: cableNotes(c, (id) => devices.find((d) => d.id === id)),
    putRight: () => requestDialog({ dialog: 'join', cableId: c.id }),
    hasWays: question({ deviceOf: (id) => devices.find((d) => d.id === id), devices: () => devices, racks: () => racks, cables: [] }, c.aEnd, c.bEnd) !== null,
  };
})();

  return (
    <div
      className={`${styles.root} ${panelOpen('library') ? '' : styles.noLibrary} ${panelOpen('details') ? '' : styles.noDetails}`}
      data-pane={pane}
    >
      {wheelHint && (
        <div
          aria-hidden="true" /* announced via the shared live region instead */
          style={{
            position: 'fixed',
            bottom: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            background: 'var(--chrome-bg)',
            color: 'var(--chrome-fg)',
            border: '1px solid var(--chrome-border)',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 12,
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
          }}
        >
          <span>{wheelHint}</span>
          <button
            onClick={() => setWheelHint(null)}
            aria-label="Dismiss"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--chrome-fg-muted)',
              cursor: 'pointer',
              fontSize: 14,
              padding: 0,
            }}
          >
            ×
          </button>
        </div>
      )}
      <div className={styles.toolbar}>
        <div className={styles.brandBlock}>
          <span className={styles.title}>Rack designer</span>
          <span>{view === 'focus' ? `${rack.name} · ${side}` : `${shownRacks.length} rack${shownRacks.length === 1 ? '' : 's'} · ${view === '3d' ? '3D' : 'row'} view`}</span>
        </div>
        {!narrow && <div className={styles.commandGroup} aria-label="Panels">
          {([['library', 'Gear', 'library'], ['details', 'Details', 'inspector']] as const).map(([p, label, icon]) => (
            <button
              key={p}
              className={`${styles.btn} ${styles.toolBtn} ${panelOpen(p) ? styles.panelOn : ''}`}
              aria-pressed={panelOpen(p)}
              title={`${panelOpen(p) ? 'Hide' : 'Show'} the ${p === 'library' ? 'gear library' : 'details panel'}`}
              data-tour={`rack-${p}-toggle`}
              onClick={() => togglePanel(p)}
            >
              <NexIcon name={icon} size={15} />{label}
            </button>
          ))}
        </div>}
        <div className={styles.commandGroup} aria-label="Rack commands">
          {roomButtons()}
          <button className={`${styles.btn} ${showParts ? styles.primary : ''}`} title="Paste a parts list and mount it into this rack" disabled={!rack} onClick={() => setShowParts((v) => !v)}>Parts list</button>
          <button className={styles.btn} title="Duplicate the focused rack with its gear + cabling" onClick={cloneCurrentRack}>Clone</button>
        </div>
        <div className={styles.commandGroup} aria-label="Plan and view controls">
          {index.areas.length > 0 && view !== 'focus' && (
            <select
              value={alone ? areaKey(alone) : 'all:'}
              aria-label="Rooms to show"
              className={styles.areaPick}
              title="Look at one room alone"
              onChange={(e) => (e.target.value === 'list:' ? showRooms() : showArea(index.areas.find((a) => areaKey(a) === e.target.value) ?? null))}
            >
              <option value="all:">All rooms</option>
              {index.areas.map((a) => <option key={areaKey(a)} value={areaKey(a)}>{a.name}</option>)}
              <option value="list:">List of rooms…</option>
            </select>
          )}
          <div className={styles.seg} title="Workspace view">
            <button className={view === 'row' ? styles.on : ''} aria-pressed={view === 'row'} onClick={() => setView('row')}>Row view</button>
            <button className={view === 'focus' ? styles.on : ''} aria-pressed={view === 'focus'} onClick={() => setView('focus')}>Single rack</button>
            <button className={view === '3d' ? styles.on : ''} aria-pressed={view === '3d'} onClick={() => setView('3d')}>
              <NexIcon name="iso" size={14} />3D
            </button>
          </div>
          <button
            className={`${styles.btn} ${styles.toolBtn} ${cableTool ? styles.primary : ''}`}
            aria-pressed={cableTool}
            data-tour="rack-cable"
            title="Cable tool (C): click or drag from one device to another, at any zoom. It finds the free ports."
            onClick={toggleCableTool}
          >
            <NexIcon name="plug" size={15} />Cable
          </button>
          {view === '3d' ? null : view === 'row' ? (
            <>
              <button className={`${styles.btn} ${!showRear ? styles.primary : ''}`} title="Show or hide the rear face of every rack" onClick={() => setShowRear((v) => !v)}>
                {showRear ? 'Hide rear' : 'Show rear'}
              </button>
              <select className={styles.colourPick} data-tour="rack-feeds" value={colorBy} onChange={(e) => setColorBy(e.target.value as ColorByMode)} title="Tint devices by an attribute to scan the fleet">
                {COLOR_BY_MODES.map((m) => <option key={m.value} value={m.value}>Color: {m.label}</option>)}
              </select>
            </>
          ) : (
            <>
              <select value={rack.id} onChange={(e) => setRackId(e.target.value)} title="Jump to another rack">
                {rackOptions((r) => `${r.name} · ${r.ruHeight}U`)}
              </select>
              <div className={styles.seg} title="Mounting face — devices on opposite faces don't collide.">
                <button className={side === 'front' ? styles.on : ''} aria-pressed={side === 'front'} onClick={() => setSide('front')}>
                  Front{faceCounts.front > 0 && <span className={styles.badge}>{faceCounts.front}</span>}
                </button>
                <button className={side === 'rear' ? styles.on : ''} aria-pressed={side === 'rear'} data-tour="rack-rear" onClick={() => setSide('rear')}>
                  Rear{faceCounts.rear > 0 && <span className={styles.badge}>{faceCounts.rear}</span>}
                </button>
              </div>
              <button
                className={styles.btn}
                title="Add a name callout for every device on this face (skips ones already labeled)"
                onClick={() => s().annotateRack(rack.id, side)}
              >
                Annotate all
              </button>
              <button
                className={styles.btn}
                title="Add a document title block (project, rack, date) to the elevation"
                onClick={() => s().addTitleBlock(rack.id)}
              >
                Title block
              </button>
              <button
                className={styles.btn}
                title="Add a legend of the rack's cable colors"
                onClick={() => s().addLegend(rack.id)}
              >
                Legend
              </button>
              <button
                className={`${styles.btn} ${rack.hideFaceplateText ? styles.primary : ''}`}
                title="Hide device name labels on the faceplates so names read from the callout column"
                aria-pressed={!!rack.hideFaceplateText}
                onClick={toggleNames}
              >
                {rack.hideFaceplateText ? 'Show names' : 'Hide names'}
              </button>
              {armed && (armed.mount ?? 'rack') === 'rack' && (
                <div className={styles.seg} title="Half-width bay: two devices share one U">
                  <button className={bayPick === 'full' ? styles.on : ''} onClick={() => setBay('full')}>Full</button>
                  <button className={bayPick === 'left' ? styles.on : ''} onClick={() => setBay('left')}>L</button>
                  <button className={bayPick === 'right' ? styles.on : ''} onClick={() => setBay('right')}>R</button>
                </div>
              )}
              {armed && armed.mount === 'rail' && (
                <div className={styles.seg} title="Rail channel: each face has a left and a right 0U channel">
                  <button className={bayPick === 'full' ? styles.on : ''} onClick={() => setBay('full')}>Auto</button>
                  <button className={bayPick === 'left' ? styles.on : ''} onClick={() => setBay('left')}>L</button>
                  <button className={bayPick === 'right' ? styles.on : ''} onClick={() => setBay('right')}>R</button>
                </div>
              )}
            </>
          )}
        </div>
        <div className={styles.spacer} />
        <div className={styles.commandGroup} aria-label="Export controls">
          <button className={`${styles.btn} ${styles.primary}`} title="Open export presets" onClick={openExport}>Export handoff</button>
        </div>
      </div>

      {/* library */}
      <div
        className={styles.lib}
        id="rack-pane-library"
        ref={libRef}
        tabIndex={-1}
        role="region"
        aria-label="Device library"
        onKeyDown={paneEscape}
      >
        <div className={styles.panelTabs} aria-label="Rack library sections">
          <button className={styles.activeTab}>Library</button>
          <button onClick={() => setShowTemplates(true)}>Templates</button>
        </div>
        <input
          className={styles.libSearch}
          placeholder="Search gear…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search device library"
        />
        {unplaced.length > 0 && (
          <div>
            <h4>Unplaced gear · {unplaced.length}</h4>
            {unplaced
              .filter((d) => d.name.toLowerCase().includes(search.trim().toLowerCase()))
              .map((d) => {
                const gear = placingFor(d);
                const on = armed?.deviceId === d.id;
                return (
                  <div key={d.id} className={styles.unplaced}>
                    <button
                      className={`${styles.chip} ${on ? styles.armed : ''}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/rack-preset', gear.key);
                        e.dataTransfer.effectAllowed = 'copy';
                        setReject(null);
                        setDragPreset(gear);
                      }}
                      onDragEnd={() => setDragPreset(null)}
                      onClick={() => {
                        setReject(null);
                        setCableTool(false);
                        setArmed(on ? null : gear);
                        setSelCable(null);
                        s().select([d.id]); // not focusDevice: keep the face being worked on
                        if (!on) setPane('rack');
                      }}
                      aria-pressed={on}
                      title={`Click, then click a slot, or drag onto one — ${d.name}`}
                    >
                      <span className={styles.thumbWrap}><GearThumb device={d} /></span>
                      <span className={styles.chipText}>
                        <b>{d.name}</b>
                        <small>{[d.vendor, d.model].filter(Boolean).join(' ') || d.type}</small>
                      </span>
                      <span className={styles.u}>{gear.mount === 'rail' ? '0U' : `${gear.span}U`}</span>
                    </button>
                    <button className={styles.x} aria-label={`Delete ${d.name}`} title="Delete from the project" onClick={() => { if (on) setArmed(null); s().select([d.id]); s().deleteSelection(); playFx('remove'); }}>×</button>
                  </div>
                );
              })}
          </div>
        )}
        {/* (Dead decorative filter pills deleted — M3: chrome earns its
            pixels or goes. Search + groups already do the filtering.) */}
        {[...RACK_PRESET_GROUPS, LAYOUT_GROUP].map((group) => {
          const items = [...RACK_DEVICE_PRESETS, ...LAYOUT_PRESETS].filter(
            (p) => p.group === group && p.label.toLowerCase().includes(search.trim().toLowerCase()),
          );
          if (items.length === 0) return null;
          return (
          <div key={group}>
            {group === LAYOUT_GROUP ? (
              // Closed until asked for: thirty drawings with every port cost more than the rest of the library.
              <h4>
                <button className={styles.groupToggle} aria-expanded={showLayouts || !!search.trim()} onClick={() => setShowLayouts(!showLayouts)}>
                  {showLayouts || search.trim() ? '▾' : '▸'} {group} · {items.length}
                </button>
              </h4>
            ) : <h4>{group}</h4>}
            {(group !== LAYOUT_GROUP || showLayouts || search.trim() ? items : []).map((p) => (
              <button
                key={p.key}
                data-gear={p.key}
                className={`${styles.chip} ${armed?.key === p.key ? styles.armed : ''}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/rack-preset', p.key);
                  e.dataTransfer.effectAllowed = 'copy';
                  setReject(null);
                  setDragPreset(p);
                }}
                onDragEnd={() => setDragPreset(null)}
                onClick={() => {
                  setReject(null);
                  setCableTool(false);
                  setArmed(armed?.key === p.key ? null : p);
                  if (armed?.key !== p.key) setPane('rack'); // arm → go place it
                }}
                aria-pressed={armed?.key === p.key}
                title={`Click to arm, or drag onto a slot — ${p.label}`}
              >
                <span className={styles.thumbWrap}><GearThumb preset={p} /></span>
                <span className={styles.chipText}>
                  <b>{p.label}</b>
                  <small>
                    {p.fullHeight ? 'Full height' : `${p.span}U`} · {p.ports} port{p.ports === 1 ? '' : 's'}
                    {p.watts > 0 ? ` · ${p.watts}W` : ''}
                    {p.weightKg > 0 ? ` · ${p.weightKg}kg` : ''}
                  </small>
                </span>
                <span className={styles.u}>{p.mount === 'rail' ? '0U' : `${p.span}U`}</span>
              </button>
            ))}
          </div>
          );
        })}
        <div className={styles.dragHint}>
          <b>Drag gear to rack</b>
          <span>Best-fit slots and conflicts are highlighted as you place equipment.</span>
        </div>
      </div>

      {/* canvas */}
      <div id="rack-pane-rack" ref={stageRef} tabIndex={-1} role="region" aria-label="Rack" className={`${styles.stage} ${armed && view === 'focus' ? styles.placing : ''}`}>
        {showParts && rack && (
          <div className={styles.templateOverlay} onClick={() => setShowParts(false)} onKeyDown={overlayEscape}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 640 }}>
              <PartsListPanel rack={rack} onClose={() => setShowParts(false)} />
            </div>
          </div>
        )}
        {templatesOverlay()}
        <div className={styles.stageBar}>
        <div className={styles.workflowRail} aria-label="Next actions">
          <button
            title={armed ? `Mount ${armed.label}` : `${budget?.freeU ?? 0}U free in ${rack.name}`}
            className={`${styles.workflowAction} ${armed ? styles.workflowHot : ''}`}
            onClick={() => {
              if (armed && bestArmedU != null) {
                placePreset(armed, bestArmedU);
                setArmed(null);
              } else {
                setView('focus');
                setInspectorTab('placement');
              }
            }}
          >
            <b>{armed && bestArmedU != null ? `Place at U${bestArmedU}` : 'Place gear'}</b>
            <span>{armed ? `${armed.label}${bestArmedU == null ? ' needs a free slot' : ''}` : `${budget?.freeU ?? 0}U free in ${rack.name}`}</span>
          </button>
          <button className={styles.workflowAction} onClick={openConnectFromSelected} title="Cable two ports from a list">
            <b>Cable ports</b>
            <span>{selected ? `Start from ${selected.name}` : `${cables.length} cable${cables.length === 1 ? '' : 's'} in schedule`}</span>
          </button>
          <button
            className={`${styles.workflowAction} ${insights.some((i) => i.action === 'balance-power') ? styles.workflowWarn : ''}`}
            title={insights.find((i) => i.action === 'balance-power')?.title ?? 'Review feed balance'}
            onClick={() => {
              const power = insights.find((i) => i.action === 'balance-power');
              if (power) handleInsight(power);
              else setInspectorTab('power');
            }}
          >
            <b>Fix power</b>
            <span>{insights.find((i) => i.action === 'balance-power')?.title ?? 'Review feed balance'}</span>
          </button>
          <button
            className={styles.workflowAction}
            title={`Inventory ${inventory.pct}% complete, ${inventory.missing} missing fields`}
            onClick={focusFirstMissingAsset}
          >
            <b>Add asset tags</b>
            <span>{inventory.pct}% complete · {inventory.missing} missing fields</span>
          </button>
        </div>
          {view !== '3d' && (
            <div className={styles.find}>
              <input
                ref={findRef}
                className={styles.workspaceSearch}
                placeholder="Find any device…"
                title="Name, model, owner, asset tag, serial or VLAN. Enter jumps to the next match."
                value={deviceSearch}
                onChange={(e) => { setDeviceSearch(e.target.value); setFoundAt(null); }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  jumpToHit(e.shiftKey ? -1 : 1);
                }}
                aria-label="Search devices across racks by name, model, owner, asset tag, serial, or VLAN"
              />
              {deviceSearch.trim() !== '' && (
                <span className={styles.findCount} role="status">
                  {found.length === 0 ? 'No matches' : `${Math.min(foundAt ?? 0, found.length - 1) + 1} of ${found.length}`}
                </span>
              )}
            </div>
          )}
          {view === 'focus' && (
            <div className={styles.rackMiniStats}>
              {health && (
                <button
                  type="button"
                  className={`${styles.healthChip} ${styles[`health_${health.band}`]}`}
                  title={`${health.biggestRisk}${health.untagged > 0 ? ` ${count(health.untagged, 'device')} without an asset tag or model, which takes nothing away.` : ''} Press for what would help.`}
                  aria-label={`Rack health ${health.score} of 100. ${health.biggestRisk} Show suggestions.`}
                  onClick={() => {
                    if (!docked.details) togglePanel('details');
                    if (narrow) setPane('inspect');
                    requestAnimationFrame(() => suggestionsRef.current?.scrollIntoView({ block: 'start' }));
                  }}
                >
                  <i className={styles.healthDot} aria-hidden="true" />
                  <b>{health.score}</b>/100
                  {health.band !== 'ok' && <em>{health.biggestRisk.replace(/\.$/, '')}</em>}
                </button>
              )}
              <span><b>{budget?.freeU ?? 0}</b>U free</span>
              <span><b>{((budget?.watts ?? 0) / 1000).toFixed(2)}</b> kW</span>
            </div>
          )}
        </div>
        <CableLegend views={legendViews} families={families} onFamilies={setFamilies} byKind={byKind} onByKind={setByKind} joins={joins} onForget={(c) => s().rememberJoin(c, null)} />
        {view === 'row' ? (
          <>
            {(() => {
              const f = fleetBudget(shownRacks, devices);
              const pct = f.totalU > 0 ? Math.round((f.usedU / f.totalU) * 100) : 0;
              const pf = powerFeedAnalysis(alone ? devices.filter((d) => alone.racks.some((r) => r.id === d.rackId)) : devices);
              return (
                <div className={styles.capacityStrip} role="status" aria-label="Fleet capacity" data-demote="chrome">
                  <span><small>Racks</small><b>{f.rackCount}</b></span>
                  <span><small>Space</small><b>{f.freeU}U</b><em>{f.usedU}/{f.totalU}U · {pct}% used</em></span>
                  <span><small>Power</small><b>{(f.watts / 1000).toFixed(2)} kW</b><em>{f.maxWatts > 0 ? `/ ${(f.maxWatts / 1000).toFixed(2)} kW cap` : 'uncapped'}</em></span>
                  <span><small>Weight</small><b>{f.weightKg.toFixed(0)} kg</b></span>
                  {pf.normalA + pf.normalB > 0 && (
                    <span><small>A/B Feed</small><b>A {(pf.normalA / 1000).toFixed(2)} · B {(pf.normalB / 1000).toFixed(2)}</b></span>
                  )}
                  {pf.singleCorded > 0 && <span title="They go dark if that feed fails. A second supply on the other feed prevents it."><small>On one feed</small><b>{count(pf.singleCorded, 'device')}</b></span>}
                  {f.anyOver && <span className={styles.capOver}><small>Capacity</small><b>Over cap</b></span>}
                </div>
              );
            })()}
            {colorBy !== 'gear' && (() => {
              const legend = colorByLegend(devices, colorBy, failure);
              if (legend.length === 0 && !failure) return null;
              return (
                <>
                {failure && <div className={styles.failureVerdict} role="status">{feedFailureSummary(failure, devices)}</div>}
                {legend.length > 0 && <div className={styles.capacityStrip} style={{ marginTop: -6 }} role="group" aria-label="Color legend" data-demote="chrome">
                  {legend.map((e) => (
                    <span key={e.value} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 11, height: 11, borderRadius: 3, background: e.color, display: 'inline-block' }} />
                      {e.value}
                    </span>
                  ))}
                </div>}
                </>
              );
            })()}
            <RackRow
              {...rowProps()}
              racks={shownRacks}
              devices={devices}
              cables={cables}
              cableViews={views}
              activeRackId={rack.id}
              selectedId={shownId}
              selectedIds={shown}
              searchHits={searchHits}
              showRear={showRear}
              colorBy={colorBy}
              failure={failure}
              onSelect={(id, additive) => {
                if (additive && id) { selectDevice(id, true); return; }
                if (id) focusDevice(id);
                else s().select([]);
              }}
              onReorder={reorderRack}
              cabling={cablingHost}
              aimAt={aimAt}
              onPlace={placeLanding}
              reveal={reveal}
              selectedCableId={selCable ?? hoverCable}
              onSelectCable={selectCable}
              cableActions={cableActions}
              onMoveDeviceToRack={(deviceId, targetRackId, wantedU) => moveDeviceToRack(deviceId, targetRackId, false, wantedU)}
              gestureApi={rackGestureApi}
            />
          </>
        ) : view === '3d' ? (
          <Suspense fallback={<div className={styles.room3d}><p className={styles.hint}>Setting up the room…</p></div>}>
            <Rack3D
              racks={shownRacks}
              index={index}
              areas={shownAreas}
              devices={devices}
              cables={cables}
              cableViews={views}
              selectedId={shownId}
              selectedCableId={selCable}
              host={cablingHost}
              aimMove={aimMove}
              onMove={moveLanded}
              aimAt={aimAt}
              onPlace={placeLanding}
              onSelect={(id) => (id ? selectDevice(id) : s().select([]))}
              onSelectCable={selectCable}
              gestureApi={rackGestureApi}
            />
          </Suspense>
        ) : (
          <>
            {awayRuns.length > 0 && (
              <div className={styles.runsOut} role="group" aria-label="Cables to other rooms">
                <span>Cables to other rooms</span>
                {awayRuns.map((g) => (
                  <button key={g.key} type="button" title="Go to that rack" onClick={() => { setRackId(g.farRack.id); setSelCable(null); }}>
                    <b>{g.runs.length}</b> to {farLabel(g)} <span aria-hidden="true">→</span>
                  </button>
                ))}
              </div>
            )}
            <div className={styles.focusCanvasWrap}>
              <RackCanvas
                callouts={rackCallouts}
                away={away}
                onQuickPlace={(u) => {
                  const p = armed ?? lastPresetRef.current;
                  if (p) placePreset(p, u);
                }}
                gestureApi={rackGestureApi}
                spaceHeld={spaceHeld}
                deviceActions={
                  selected
                    ? {
                        nudge,
                        unmount: unmountSelected,
                        remove: deleteSelected,
                        racks: multi ? [] : racks.map((r) => ({ id: r.id, name: r.name })),
                        moveToRack: (rid) => {
                          if (rid !== rack.id) moveDeviceToRack(selected.id, rid);
                        },
                      }
                    : undefined
                }
                cableActions={cableActions}
                rack={rack}
                devices={devices}
                cables={cables}
                cableViews={views}
                selectedId={shownId}
                selectedIds={shown}
                reveal={reveal}
                selectedCableId={selCable ?? hoverCable}
                side={side}
                armed={armed != null}
                reject={reject}
                onPlaceAt={placeAt}
                onDropPreset={dropPreset}
                onSelect={selectDevice}
                onMarquee={(ids, additive) => { setSelCable(null); s().select(ids, additive); }}
                cabling={cablingHost}
                onSelectCable={selectCable}
                onMoveTo={moveTo}
              />
            </div>
          </>
        )}
        {(rowReject || run || cableTool || (armed && view !== 'focus') || (picked.size > 0 && view === 'row')) && (
          <div className={styles.strip} data-canvas-chrome>
            {rowReject ? (
              <>
                <span className={styles.stripBad} role="status">{rowReject}</span>
                {portless && (
                  <button className={`${styles.stripBtn} ${styles.stripGo}`} onClick={() => { setRowReject(null); requestDialog({ dialog: 'ports', deviceId: portless }); }}>
                    Add ports…
                  </button>
                )}
              </>
            ) : armed && view !== 'focus' ? (
              <>
                <NexIcon name="rack" size={15} />
                <span className={styles.stripText}>Click a rack to mount the {armed.label}.</span>
                {bestArmedU != null && (
                  <button className={`${styles.stripBtn} ${styles.stripGo}`} onClick={() => { placePreset(armed, bestArmedU); setArmed(null); }}>
                    Pick for me · U{bestArmedU}
                  </button>
                )}
                <button className={styles.stripBtn} onClick={() => setArmed(null)}>Cancel</button>
              </>
            ) : picked.size > 0 && view === 'row' && !run ? (
              <>
                <NexIcon name="rack" size={15} />
                <span className={styles.stripText}>{count(picked.size, 'rack')} picked</span>
                <button className={`${styles.stripBtn} ${styles.stripGo}`} onClick={() => setAsk({ move: racks.filter((r) => picked.has(r.id)).map((r) => r.id) })}>Move to room…</button>
                <button className={styles.stripBtn} onClick={() => setNewArea([...picked])}>Make a room of {picked.size === 1 ? 'it' : 'these'}…</button>
                <button className={styles.stripBtn} onClick={() => copyRacks([...picked])}>Copy</button>
                <button className={styles.stripBtn} onClick={() => deletePicked([...picked])}>Delete</button>
                <button className={styles.stripBtn} onClick={() => setPicked(new Set())}>Clear</button>
              </>
            ) : run ? (
              <>
                <i className={styles.stripDot} style={{ background: run.color }} />
                <span className={styles.stripText}>{run.note}</span>
                {run.id && !asking && (() => {
                  const c = cables.find((x) => x.id === run.id);
                  const has = c && question({ deviceOf: (id) => devices.find((d) => d.id === id), devices: () => devices, racks: () => racks, cables: [] }, c.aEnd, c.bEnd);
                  return has ? <button className={styles.stripBtn} title="Another kind of cable, or modules and fibre" onClick={() => requestDialog({ dialog: 'join', cableId: run.id })}>Other ways…</button> : null;
                })()}
                {nextPairs.length > 0 && (
                  <button className={styles.stripBtn} onClick={() => continueRun(1)} title={`${portLabel(nextPairs[0]!.a)} → ${portLabel(nextPairs[0]!.b)}`}>
                    Next pair
                  </button>
                )}
                {nextPairs.length > 1 && (
                  <button className={`${styles.stripBtn} ${styles.stripGo}`} onClick={() => continueRun(nextPairs.length)}>
                    Fill {nextPairs.length} more
                  </button>
                )}
                {run.id && endsApart(run.pair.a, run.pair.b) && (
                  <LengthAsk
                    onFocus={() => setAsking(true)}
                    onDone={(ft) => {
                      setAsking(false);
                      if (ft == null) return;
                      s().updateRackCable(run.id!, { lengthFt: undefined }, { lengthFt: ft });
                      announce(`Length noted: ${ft} ft.`);
                    }}
                  />
                )}
                {run.id && (
                  <button className={styles.stripBtn} title="Label, color and length" onClick={() => selectCable(run.id!)}>
                    Edit
                  </button>
                )}
                <button className={styles.stripBtn} onClick={() => { s().undo(); setSelCable(null); setLastRun(null); playFx('unplug'); }}>
                  Undo
                </button>
              </>
            ) : (
              <>
                <NexIcon name="plug" size={15} />
                <span className={styles.stripText}>Click a device, then another. Free ports are picked for you.</span>
                <button className={styles.stripBtn} onClick={toggleCableTool}>Done</button>
              </>
            )}
          </div>
        )}
      </div>

      {/* sidebar */}
      <div
        className={styles.side}
        data-demote="panel"
        id="rack-pane-inspect"
        ref={sideRef}
        tabIndex={-1}
        role="region"
        aria-label="Inspector"
        onKeyDown={paneEscape}
      >
        <div className={styles.sec}>
          <h3>{multi ? `Bulk edit · ${selection.size} devices` : selected || armed ? 'Selected device' : room ? 'This room' : 'This rack'}</h3>
          {multi ? (
            <div className={styles.inspectorPane}>
              <p className={styles.bulkHint}>
                Set a field on all {selection.size} selected devices at once. Leave a field
                blank to keep it unchanged. One undo reverts the whole batch.
              </p>
              <div className={styles.bulkQuick} aria-label="Bulk edit presets">
                <button className={styles.btn} onClick={() => setBulkPatch((p) => ({ ...p, status: 'active' }))}>Mark active</button>
                <button className={styles.btn} onClick={() => setBulkPatch((p) => ({ ...p, status: 'maintenance' }))}>Maintenance</button>
                <button className={styles.btn} onClick={() => setBulkPatch((p) => ({ ...p, powerFeed: 'AB' }))}>A+B feed</button>
              </div>
              <button className={styles.connectBtn} style={{ marginTop: 0 }} title="A layout chosen there goes to all of them" onClick={() => { const [first, ...rest] = [...selection]; requestDialog({ dialog: 'ports', deviceId: first, deviceIds: rest }); }}>Ports and parts for all…</button>
              <div className={styles.field}>
                <label>Status</label>
                <select
                  value={(bulkPatch.status as string) ?? ''}
                  onChange={(e) => setBulkPatch((p) => ({ ...p, status: (e.target.value || undefined) as Device['status'] }))}
                >
                  <option value="">Keep unchanged…</option>
                  <option value="active">Active</option>
                  <option value="planned">Planned</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="decommissioned">Decommissioned</option>
                </select>
              </div>
              <div className={styles.field}>
                <label>Power feed</label>
                <select
                  value={(bulkPatch.powerFeed as string) ?? ''}
                  onChange={(e) => setBulkPatch((p) => ({ ...p, powerFeed: (e.target.value || undefined) as Device['powerFeed'] }))}
                >
                  <option value="">Keep unchanged…</option>
                  <option value="A">Feed A (single)</option>
                  <option value="B">Feed B (single)</option>
                  <option value="AB">A + B (redundant)</option>
                </select>
              </div>
              <div className={styles.field}>
                <label>Owner</label>
                <input
                  value={(bulkPatch.owner as string) ?? ''}
                  placeholder="Keep unchanged…"
                  onChange={(e) => setBulkPatch((p) => ({ ...p, owner: e.target.value === '' ? undefined : e.target.value }))}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="bulk-belongs">Belongs</label>
                <BelongsField id="bulk-belongs" devices={devices.filter((d) => selection.has(d.id))} className={styles.stack} buttonClass={styles.btn} />
              </div>
              <div className={styles.field}>
                <label>Warranty expiry</label>
                <input
                  type="date"
                  value={(bulkPatch.warrantyExpiry as string) ?? ''}
                  onChange={(e) => setBulkPatch((p) => ({ ...p, warrantyExpiry: e.target.value === '' ? undefined : e.target.value }))}
                />
              </div>
              <div className={styles.field}>
                <label>Price of each (USD)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  aria-label="Price of each (USD)"
                  value={bulkPatch.priceUsd ?? ''}
                  placeholder="Keep unchanged…"
                  onChange={(e) => setBulkPatch((p) => ({ ...p, priceUsd: positiveOrNone(e.target.value) }))}
                />
              </div>
              <div className={styles.field}>
                <label>Asset tag prefix</label>
                <input
                  value={assetPrefix}
                  placeholder="e.g. DC1-R01"
                  onChange={(e) => setAssetPrefix(e.target.value)}
                />
                <button
                  className={styles.btn}
                  disabled={!assetPrefix.trim()}
                  onClick={assignAssetTags}
                  title="Assign sequential tags to selected devices (one undo)"
                >
                  Assign {selection.size} tags
                </button>
              </div>
              <div className={styles.rowBtns}>
                <button
                  className={`${styles.btn} ${styles.primary}`}
                  disabled={!hasBulkChanges(bulkPatch)}
                  onClick={applyBulk}
                  title="Apply the set fields to every selected device (one undo)"
                >
                  Apply to {selection.size}
                </button>
                <button className={styles.btn} onClick={() => s().select([])}>Clear selection</button>
              </div>
            </div>
          ) : selected ? (
            <>
              <div className={styles.deviceHero}>
                <span className={styles.thumbWrap}><GearThumb device={selected} /></span>
                <div>
                  <input
                    className={styles.nameInput}
                    value={selected.name}
                    aria-label="Device name"
                    onChange={(e) => renameSelected(e.target.value)}
                    onBlur={() => s().endEdit()}
                  />
                  <span>{selected.vendor || selected.model ? [selected.vendor, selected.model].filter(Boolean).join(' ') : selected.type}</span>
                  <div className={styles.completeness} title={selectedMissing.length ? `Missing ${selectedMissing.join(', ')}` : 'Inventory fields complete'}>
                    <span style={{ width: `${Math.round(((5 - selectedMissing.length) / 5) * 100)}%` }} />
                  </div>
                  <small>{selectedMissing.length ? `Missing ${selectedMissing.join(', ')}` : 'Inventory complete'}</small>
                </div>
              </div>
              <div className={styles.inspectorTabs} aria-label="Selected device sections">
                {(['placement', 'hardware', 'power', 'cabling', 'asset'] as const).map((tab) => (
                  <button
                    key={tab}
                    className={inspectorTab === tab ? styles.activeTab : ''}
                    aria-pressed={inspectorTab === tab}
                    data-tour={`rack-tab-${tab}`}
                    onClick={() => setInspectorTab(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              {inspectorTab === 'placement' && (
                <div className={styles.inspectorPane}>
                  <div className={styles.kv}><span>Type</span><b>{selected.type}</b></div>
                  <div className={styles.kv}><span>Position</span><b>{positionLabel(selected, racks)}</b></div>
                  <div className={styles.kv}><span>Ports</span><b>{panelSockets(selected).length}</b></div>
                  <div className={styles.field}>
                    <label htmlFor="gear-belongs">Belongs</label>
                    <BelongsField id="gear-belongs" devices={[selected]} className={styles.stack} buttonClass={styles.btn} />
                  </div>
                  <div className={styles.rowBtns}>
                    {isMounted(selected, racks) && (
                      <>
                        <button className={styles.btn} title="Move up 1U (↑)" onClick={() => nudge(1)}>↑ U</button>
                        <button className={styles.btn} title="Move down 1U (↓)" onClick={() => nudge(-1)}>↓ U</button>
                        <button className={styles.btn} title="Take it out of the rack. It stays under Unplaced gear." onClick={unmountSelected}>Unmount</button>
                      </>
                    )}
                    <button className={styles.btn} title="Delete (⌫)" onClick={deleteSelected}>Delete</button>
                  </div>
                  {(racks.length > 1 || !isMounted(selected, racks)) && (
                    <div className={styles.field}>
                      <label>{isMounted(selected, racks) ? 'Move to rack' : 'Place in rack'}</label>
                      <select
                        value={isMounted(selected, racks) ? selected.rackId : ''}
                        onChange={(e) => moveDeviceToRack(selected.id, e.target.value)}
                        aria-label="Move device to another rack"
                      >
                        {!isMounted(selected, racks) && <option value="">{`Choose a rack (${gearSpan(selected)}U)…`}</option>}
                        {rackOptions((r) => r.name)}
                      </select>
                    </div>
                  )}
                </div>
              )}
              {inspectorTab === 'hardware' && (
                <div className={styles.inspectorPane}>
                  {catalogForType(selected.type).length > 0 && (
                    <div className={styles.field}>
                      <label>Hardware model</label>
                      <select value="" aria-label="Apply a catalog model" onChange={(e) => { if (e.target.value) applyCatalogModel(e.target.value); }}>
                        <option value="">Apply known model…</option>
                        {catalogForType(selected.type).map((m) => (
                          <option key={m.id} value={m.id}>{m.vendor} {m.model} ({catalogSpecLabel(m)})</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button className={styles.connectBtn} style={{ marginTop: 0 }} data-tour="ports-open" onClick={() => requestDialog({ dialog: 'ports', deviceId: selected.id })}>Ports and parts…</button>
                  <div className={styles.emptyMicro}>{hasParts(selected) ? partsWords(selected) : `${selected.interfaces?.length ?? 0} ports. Compose its front and back, or take a ready-made layout.`}</div>
                  <div className={styles.field}><label>Vendor</label><input value={selected.vendor ?? ''} onChange={(e) => updateSelected('vendor', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Model</label><input value={selected.model ?? ''} onChange={(e) => updateSelected('model', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Role</label><input value={selected.role ?? ''} onChange={(e) => updateSelected('role', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  {selected.type === 'generic' && (
                    <div className={styles.field}>
                      <label>Accessory</label>
                      <select
                        value={isCableManager(selected) ? 'cable-manager' : 'none'}
                        aria-label="Rack accessory"
                        title="A cable manager routes patch cords; on the 0U rail it runs vertically"
                        onChange={(e) => {
                          const on = e.target.value === 'cable-manager';
                          // Clearing a unit whose name reads like a manager ("cm-01") needs an explicit 'none'.
                          const off = isCableManager({ ...selected, rackAccessory: undefined }) ? 'none' : undefined;
                          updateSelected('rackAccessory', on ? 'cable-manager' : off);
                          commitSelectedEdit();
                        }}
                      >
                        <option value="none">None</option>
                        <option value="cable-manager">Cable manager</option>
                      </select>
                    </div>
                  )}
                  <div className={styles.field}>
                    <label>Airflow</label>
                    <select
                      value={selected.airflow ?? 'front-to-rear'}
                      aria-label="Airflow direction"
                      onChange={(e) => { updateSelected('airflow', (e.target.value === 'front-to-rear' ? undefined : e.target.value) as Device['airflow']); commitSelectedEdit(); }}
                    >
                      <option value="front-to-rear">Front → rear (standard)</option>
                      <option value="rear-to-front">Rear → front (reversed)</option>
                      <option value="side">Side / passive</option>
                    </select>
                  </div>
                  {(() => {
                    const photo = isRasterPhotoDataUri(selected.extra?.rackPhotoDataUri)
                      ? (selected.extra!.rackPhotoDataUri as string)
                      : null;
                    return (
                      <div className={styles.field}>
                        <label>Photo</label>
                        {photo ? (
                          <div className={styles.photoRow}>
                            <img className={styles.photoThumb} src={photo} alt={`${selected.name} photo`} />
                            <button
                              className={styles.btn}
                              onClick={() => { s().setDevicePhoto(selected.id, null); setPhotoError(null); }}
                            >
                              Remove
                            </button>
                          </div>
                        ) : (
                          <label className={styles.photoDrop}>
                            <span>Drop a photo or click — PNG/JPEG/WebP, ≤512 KB</span>
                            <input
                              type="file"
                              accept={PHOTO_ACCEPT}
                              hidden
                              onClick={emptyPicker}
                              onChange={(e) => onPhotoFile(e.target.files?.[0])}
                            />
                          </label>
                        )}
                        {photoError && <span className={styles.fieldError} role="alert">{photoError}</span>}
                      </div>
                    );
                  })()}
                </div>
              )}
              {inspectorTab === 'power' && (
                <div className={styles.inspectorPane}>
                  <div className={styles.field}><label>Watts</label><input type="number" min={0} value={selected.watts ?? ''} onChange={(e) => updateSelected('watts', amountOrNone(e.target.value))} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Weight (kg)</label><input type="number" min={0} value={selected.weightKg ?? ''} onChange={(e) => updateSelected('weightKg', amountOrNone(e.target.value))} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Depth (mm)</label><input type="number" min={0} value={selected.depthMm ?? ''} onChange={(e) => updateSelected('depthMm', (e.target.value === '' || Number(e.target.value) <= 0 ? undefined : Number(e.target.value)) as Device['depthMm'])} onBlur={commitSelectedEdit} aria-label="Depth (mm)" /></div>
                  <div className={styles.field}>
                    <label>{isPdu(selected) ? 'On feed' : isRackUps(selected) ? 'Backs feed' : 'Power feed'}</label>
                    <select value={selected.powerFeed ?? 'A'} onChange={(e) => { const patch = feedPatch(selected, e.target.value as Device['powerFeed']); s().updateDevice(selected.id, { powerFeed: selected.powerFeed, ...('parts' in patch ? { parts: selected.parts } : {}) }, patch); commitSelectedEdit(); }}>
                      <option value="A">{isPdu(selected) || isRackUps(selected) ? 'Feed A' : 'Feed A (single)'}</option>
                      <option value="B">{isPdu(selected) || isRackUps(selected) ? 'Feed B' : 'Feed B (single)'}</option>
                      {!isPdu(selected) && <option value="AB">{isRackUps(selected) ? 'Both (dual input, not checked)' : 'A + B (redundant)'}</option>}
                    </select>
                  </div>
                  {isRackUps(selected) && (
                    <div className={styles.field}><label>Output (W)</label><input type="number" min={0} value={selected.ratedWatts ?? ''} onChange={(e) => updateSelected('ratedWatts', (e.target.value === '' || Number(e.target.value) <= 0 ? undefined : Number(e.target.value)) as Device['ratedWatts'])} onBlur={commitSelectedEdit} aria-label="UPS output watts" placeholder="Nameplate W, not VA" /></div>
                  )}
                  {isRackUps(selected) && rackPower && selected.rackId === rackPower.rackId && (() => {
                    const l = rackPower.upsLoads.find((x) => x.upsIds.includes(selected.id));
                    if (!l) return <div className={styles.powerBalance}>{selected.powerFeed === 'AB' ? 'A dual-input UPS backs no single feed, so its load isn’t checked.' : 'Add its output rating to check the feed it backs.'}</div>;
                    const other = l.feed === 'A' ? 'B' : 'A';
                    const pct = (w: number) => ` (${Math.round((w / l.ratedW) * 100)}%)`;
                    return (
                      <div className={`${styles.powerBalance} ${l.failoverW > l.ratedW ? styles.powerOver : ''}`} aria-label="UPS load">
                        Feed {l.feed} load {kw(l.normalW)}{pct(l.normalW)} · {kw(l.failoverW)}{pct(l.failoverW)} if feed {other} fails · {kw(l.ratedW)} output{l.upsIds.length > 1 ? ` across ${l.upsIds.length} UPSes` : ''}
                      </div>
                    );
                  })()}
                  {isPdu(selected) && (
                    <div className={styles.field}>
                      <label>Rating</label>
                      <span className={styles.ratingPair}>
                        <input type="number" min={0} value={selected.ratedAmps ?? ''} onChange={(e) => updateSelected('ratedAmps', (e.target.value === '' || Number(e.target.value) <= 0 ? undefined : Number(e.target.value)) as Device['ratedAmps'])} onBlur={commitSelectedEdit} aria-label="Rated amps" placeholder="A" />
                        <span>A ×</span>
                        <input type="number" min={0} value={selected.ratedVolts ?? ''} onChange={(e) => updateSelected('ratedVolts', (e.target.value === '' || Number(e.target.value) <= 0 ? undefined : Number(e.target.value)) as Device['ratedVolts'])} onBlur={commitSelectedEdit} aria-label="Rated volts" placeholder="V" />
                        <span>V</span>
                      </span>
                    </div>
                  )}
                  {isPdu(selected) && (
                    <div className={styles.field}>
                      <label>Circuit</label>
                      <select value={selected.ratedPhases === 3 ? '3' : '1'} onChange={(e) => { updateSelected('ratedPhases', (e.target.value === '3' ? 3 : undefined) as Device['ratedPhases']); commitSelectedEdit(); }} aria-label="Circuit phases">
                        <option value="1">Single-phase</option>
                        <option value="3">Three-phase (volts line-to-line)</option>
                      </select>
                    </div>
                  )}
                  {isPdu(selected) && (() => {
                    const l = rackPower?.pduLoads.find((x) => x.pduId === selected.id);
                    if (!l) return null;
                    const other = l.feed === 'A' ? 'B' : 'A';
                    const pct = (w: number) => (l.ratedW ? ` (${Math.round((w / l.ratedW) * 100)}%)` : '');
                    const over = l.ratedW != null && l.failoverW > l.ratedW;
                    return (
                      <div className={`${styles.powerBalance} ${over ? styles.powerOver : ''}`} aria-label="PDU load">
                        Load {kw(l.normalW)}{pct(l.normalW)} · {kw(l.failoverW)}{pct(l.failoverW)} if feed {other} fails
                        {l.ratedW != null ? ` · rated ${kw(l.ratedW)}` : ' · add a rating to check it'}
                      </div>
                    );
                  })()}
                  {rackPower && selected.rackId === rackPower.rackId && (() => {
                    // This rack's feeds, not the whole fleet's.
                    const pf = powerFeedAnalysis(rackPower.devices);
                    return <div className={styles.powerBalance}>This rack: A {kw(pf.normalA)} · B {kw(pf.normalB)} · {pf.singleCorded} on one feed</div>;
                  })()}
                  {(() => {
                    // Where this unit's cords plug in, or what plugs into this PDU.
                    const nameOf = (id: string | null) => (id ? devices.find((d) => d.id === id)?.name ?? id : '');
                    if (isPdu(selected)) {
                      const used = new Map(powerCords.filter((c) => c.pduId === selected.id).map((c) => [c.outlet, c.deviceId]));
                      const outlets = selected.interfaces ?? [];
                      if (outlets.length === 0) return null;
                      return (
                        <div className={styles.cordList} aria-label="Power cords">
                          <small>Outlets · {used.size} of {outlets.length} used</small>
                          {outlets.map((o) => (
                            <span key={o.id}><b>{o.name}</b> {used.has(o.name) ? nameOf(used.get(o.name)!) : <i>free</i>}</span>
                          ))}
                        </div>
                      );
                    }
                    const mine = powerCords.filter((c) => c.deviceId === selected.id);
                    if (!cordsIntoPdu(selected) || mine.length === 0 || !powerCords.some((c) => c.pduId)) return null;
                    return (
                      <div className={styles.cordList} aria-label="Power cords">
                        <small>Plugs into</small>
                        {mine.map((c) => (
                          <span key={`${c.feed}${c.supply?.id ?? ''}`}><b>{c.supply ? `${c.supply.name}, feed ${c.feed}` : `Feed ${c.feed}`}</b> {c.pduId ? `${nameOf(c.pduId)} · ${c.outlet}` : <i>no free outlet</i>}</span>
                        ))}
                      </div>
                    );
                  })()}
                  {rackPower && selected.rackId === rackPower.rackId && suppliesOf(selected).length > 0 && (() => {
                    const fates = supplyFates(rackPower, selected.id);
                    if (fates.length === 0) return null;
                    return (
                      <div className={styles.cordList} aria-label="If a supply fails">
                        <small>If a supply fails</small>
                        {fates.map((f) => (
                          <span key={f.id} className={f.bad ? styles.fateBad : undefined}><b>{f.name}</b> carries {kw(f.watts)}{f.most ? ` of ${kw(f.most)}` : ''}; without it, {selected.name} {f.without}</span>
                        ))}
                      </div>
                    );
                  })()}
                  {rackPower && rackFailures && selected.rackId === rackPower.rackId && (() => {
                    // What this unit does when each feed fails (the row view's failure lens, for one unit).
                    const fates = (['A', 'B'] as const).flatMap((f) => {
                      const t = unitFate(rackPower, selected.id, f, rackFailures[f]);
                      return t ? [{ f, t }] : [];
                    });
                    if (fates.length === 0) return null;
                    return (
                      <div className={styles.cordList} aria-label="If a feed fails">
                        <small>If a feed fails</small>
                        {fates.map(({ f, t }) => (
                          <span key={f} className={t.bad ? styles.fateBad : undefined}><b>Feed {f}</b> {t.text}</span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
              {inspectorTab === 'cabling' && (
                <div className={styles.inspectorPane}>
                  {deviceCableRows(selected.id).length === 0 && <div className={styles.emptyMicro}>No cables touch this device yet.</div>}
                  {deviceCableRows(selected.id).map((c) => {
                    const a = devices.find((d) => d.id === c.aEnd.deviceId);
                    const b = devices.find((d) => d.id === c.bEnd.deviceId);
                    const pn = (dev: typeof a, ifId: string) => dev?.interfaces?.find((i) => i.id === ifId)?.name ?? ifId;
                    return (
                      <div key={c.id} className={`${styles.cable} ${selCable === c.id ? styles.cableOn : ''}`} onClick={() => setSelCable(selCable === c.id ? null : c.id)}>
                        <span className={styles.sw} style={{ background: c.color }} />
                        <span className={styles.ep}>{a?.name}:{pn(a, c.aEnd.ifaceId)} → {b?.name}:{pn(b, c.bEnd.ifaceId)}</span>
                        {c.lengthFt != null ? <span className={styles.lbl}>{c.lengthFt}ft</span> : endsApart(c.aEnd, c.bEnd) && <span className={styles.lbl} title="It runs between two rooms. Measure the way it takes.">length not known</span>}
                      </div>
                    );
                  })}
                  <button className={styles.connectBtn} onClick={openConnectFromSelected}>+ Cable from this device…</button>
                  <PairPorts device={selected} className={styles.connectBtn} />
                </div>
              )}
              {inspectorTab === 'asset' && (
                <div className={styles.inspectorPane}>
                  <div className={styles.field}>
                    <label>Status</label>
                    <select value={selected.status ?? 'active'} onChange={(e) => { updateSelected('status', (e.target.value === 'active' ? undefined : e.target.value) as Device['status']); commitSelectedEdit(); }}>
                      <option value="active">Active</option>
                      <option value="planned">Planned</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="decommissioned">Decommissioned</option>
                    </select>
                  </div>
                  <div className={styles.field}><label>Serial</label><input value={selected.serial ?? ''} onChange={(e) => updateSelected('serial', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Asset tag</label><input value={selected.assetTag ?? ''} onChange={(e) => updateSelected('assetTag', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Owner</label><input value={selected.owner ?? ''} onChange={(e) => updateSelected('owner', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Warranty expiry</label><input type="date" value={selected.warrantyExpiry ?? ''} onChange={(e) => updateSelected('warrantyExpiry', e.target.value)} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Price (USD)</label><input type="number" min={0} step="any" aria-label="Price (USD)" title="For one of these. The bill of materials adds them up." value={selected.priceUsd ?? ''} onChange={(e) => updateSelected('priceUsd', positiveOrNone(e.target.value))} onBlur={commitSelectedEdit} /></div>
                  <div className={styles.field}><label>Notes</label><textarea value={selected.notes ?? ''} onChange={(e) => updateSelected('notes', e.target.value)} onBlur={commitSelectedEdit} /></div>
                </div>
              )}
            </>
          ) : armed ? (
            <div className={styles.emptyMicro}>Click a U slot to drop {armed.label}, or drag it from the left.</div>
          ) : (
            <>
              {!room && <RackSettings key={rack.id} rack={rack} onDelete={deleteCurrentRack} />}
              {roomPanels()}
              <div className={styles.emptyMicro}>Select gear to manage it, or drag equipment from the library to build the rack.</div>
            </>
          )}
        </div>
        <div className={styles.sec} ref={suggestionsRef}>
          <h3 className={styles.secHead}>
            Smart suggestions · {insights.length}
            {cables.some((c) => c.lengthFt == null && !endsApart(c.aEnd, c.bEnd)) && (
              <button
                className={styles.btn}
                style={{ fontSize: 11 }}
                title="Apply every non-destructive fix at once (currently: estimate missing cable lengths). One undo."
                onClick={() => s().autoLengthRackCables()}
              >
                Fix all safe
              </button>
            )}
          </h3>
          {INSIGHT_GROUPS.map((group) => {
            const items = groupedInsights.get(group) ?? [];
            if (!items.length) return null;
            return (
              <div key={group} className={styles.insightGroup}>
                <div className={styles.insightGroupHead}>
                  <b>{group}</b>
                  <span>{items.length}</span>
                </div>
                {items.slice(0, 4).map((insight) => (
                  <div key={insight.id} className={`${styles.insight} ${styles[`insight_${insight.severity}`]}`}>
                    <div>
                      <b>{insight.title}</b>
                      <span>{insight.detail}</span>
                      <em>{group === 'Critical' ? 'Prevents install-day surprises.' : group === 'Inventory' ? 'Keeps audit and labels complete.' : group === 'Cabling' ? 'Keeps schedule, export, and rack view aligned.' : 'Improves planning confidence.'}</em>
                    </div>
                    <button className={styles.btn} onClick={() => handleInsight(insight)}>{insight.actionLabel}</button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <div className={styles.sec} style={{ flex: 1 }}>
          <h3 className={styles.secHead}>
            Cable schedule · {cables.length}
            {cables.some((c) => c.lengthFt == null && !endsApart(c.aEnd, c.bEnd)) && (
              <button
                className={styles.btn}
                style={{ fontSize: 11 }}
                title="Estimate length (ft) from rack geometry for every cable without one"
                onClick={() => s().autoLengthRackCables()}
              >
                Auto-length
              </button>
            )}
            {patchable > 0 && (
              <button
                className={styles.btn}
                style={{ fontSize: 11 }}
                title="Cable every link between rack-mounted gear: free ports, P-### labels, estimated lengths. One undo."
                onClick={() => patchAll()}
              >
                Patch {patchable} from topology
              </button>
            )}
          </h3>
          {rackFill.length > 0 && (
            <div className={styles.laneFill} aria-label="Cable managers">
              {rackFill.map((f) => (
                f.capacity == null ? (
                  <span
                    key={f.manager.id}
                    title={`${f.manager.name} carries ${f.cables} cords along ${managerSpanLabel(f.manager)}. Size it with the vendor's capacity calculator.`}
                  >
                    {f.manager.name} {managerSpanLabel(f.manager)} · {f.cables}
                  </span>
                ) : (
                  <span
                    key={f.manager.id}
                    className={f.cables > f.capacity ? styles.laneOver : undefined}
                    title={`${f.manager.name} at U${f.manager.ru} dresses ${f.cables} of about ${f.capacity} cords`}
                  >
                    {f.manager.name} U{f.manager.ru} · {f.cables}/{f.capacity}
                  </span>
                )
              ))}
            </div>
          )}
          {cables.length === 0 && (
            <div className={styles.emptyMicro}>No cables yet.</div>
          )}
          {listFamilies.length > 1 && (
            <label className={styles.cableFilter}>
              Kind
              <select value={listKind} onChange={(e) => setListKind(e.target.value as CableFamily | '')} aria-label="Kind of cable to list">
                <option value="">All</option>
                {listFamilies.map((f) => <option key={f} value={f}>{FAMILIES[f].label}</option>)}
              </select>
            </label>
          )}
          <ScheduleRows cables={cables} devices={devices} views={views} notes={noteOf} routes={lanes.routes} index={index} kind={listKind} selected={selCable} onSelect={setSelCable} onHover={setHoverCable} />
          <button className={styles.connectBtn} onClick={openConnectFromSelected}>+ Connect ports…</button>
        </div>
      </div>

      {roomOverlays()}
      {joining && (
        <JoinWindow
          found={joining.found}
          count={joining.count}
          at={joining.at}
          error={joinError}
          onClose={() => setJoining(null)}
          onChoose={(how, remember) => {
            const now = joining;
            setJoining(null);
            // Remembered first, so that the strip's Undo takes back the cable and not the answer.
            if (remember) s().rememberJoin(now.found.case, 'asIs' in how ? 'as-is' : how.way.key);
            const why = now.run(how);
            if (why) {
              if (remember) s().undo();
              setJoinError(why);
              setJoining(now);
            }
          }}
        />
      )}
      {exportOpen && handoff && (
        <div className={styles.exportBackdrop} onClick={() => setExportOpen(false)} onKeyDown={overlayEscape}>
          <div className={styles.exportDrawer} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Export handoff">
            <div className={styles.exportHead}>
              <div>
                <h3>Export handoff</h3>
                <p data-testid="export-scope-summary">{handoff.label} · {handoff.mounted.length} devices · {cableCountLabel(handoff)}</p>
              </div>
              <button className={styles.x} aria-label="Close export drawer" onClick={() => setExportOpen(false)}>×</button>
            </div>
            <div className={styles.field}>
              <label>Covers</label>
              <div className={styles.seg} role="group" aria-label="Export scope">
                <button className={exportScope === 'rack' ? styles.on : ''} aria-pressed={exportScope === 'rack'} onClick={() => setExportScope('rack')}>
                  This rack · {rack.name}
                </button>
                {index.areas.length > 0 && areaToExport && (
                  <button className={exportScope === 'area' ? styles.on : ''} aria-pressed={exportScope === 'area'} onClick={() => setExportScope('area')}>
                    One room
                  </button>
                )}
                <button className={exportScope === 'fleet' ? styles.on : ''} aria-pressed={exportScope === 'fleet'} onClick={() => setExportScope('fleet')}>
                  All racks · {racks.length}
                </button>
              </div>
            </div>
            {exportScope === 'area' && areaToExport && (
              <div className={styles.field}>
                <label htmlFor="export-area">Room</label>
                <select id="export-area" value={areaKey(areaToExport)} onChange={(e) => setExportArea(e.target.value)}>
                  {index.areas.filter((a) => a.racks.length > 0).map((a) => <option key={areaKey(a)} value={areaKey(a)}>{a.name}</option>)}
                </select>
              </div>
            )}
            {exportNote && (
              <div className={exportNote.kind === 'error' ? styles.exportError : styles.exportBusy} role={exportNote.kind === 'error' ? 'alert' : 'status'}>
                <span>{exportNote.text}</span>
                {exportNote.retry && (
                  <div className={styles.rowBtns}>
                    <button className={styles.btn} onClick={exportNote.retry}>Retry</button>
                    <button className={styles.btn} onClick={() => setExportNote(null)}>Dismiss</button>
                  </div>
                )}
              </div>
            )}
            <div className={styles.field}>
              <label>Diagram content</label>
              <select value={exportMode} onChange={(e) => setExportMode(e.target.value as ExportMode)}>
                <option value="diagram">Diagram</option>
                <option value="diagram+table">Diagram + cable table</option>
                <option value="table-only">Cable table only</option>
              </select>
            </div>
            {logo.brand && (
              <div className={styles.field}>
                <LogoSwitch {...logo} brand={logo.brand} label="Logo" leftOut={namesHidden ? 'Left out, because names are hidden on these racks.' : null} where="On the PDF and PNG files. Lists have no place for one." />
              </div>
            )}
            <div className={styles.exportPresetGrid}>
              <div className={styles.exportPreset}>
                <b>Install packet</b>
                <span>Rack elevation plus cable, power-cord and power-strip tables for field work.</span>
                <small className={styles.exportScope}>
                  {handoff.label}: {cableCountLabel(handoff)}{handoff.kind === 'rack' && handoff.crossRack ? ', far rack named' : ''} → {handoffFileName(handoff, 'install-packet', 'pdf')}
                </small>
                <div className={styles.rowBtns}>
                  <button className={styles.btn} onClick={() => { setExportMode('diagram+table'); exportPdf('diagram+table'); }}>PDF</button>
                  <button className={styles.btn} onClick={() => { setExportMode('diagram+table'); exportPng('diagram+table'); }}>PNG</button>
                </div>
              </div>
              <div className={styles.exportPreset}>
                <b>Cable schedule</b>
                <span>Endpoint list with color, label, and length, plus each power cord's PDU outlet and each strip's load.</span>
                <small className={styles.exportScope}>
                  {handoff.label}: {cableCountLabel(handoff)} → {handoffFileName(handoff, 'cables', 'csv')}
                </small>
                <div className={styles.rowBtns}>
                  <button className={styles.btn} onClick={exportCsv}>CSV</button>
                  <button className={styles.btn} title="Which PDU outlet each unit's power cords plug into" onClick={exportPowerCords}>Power cords</button>
                  <button className={styles.btn} title="Each PDU's rating and load, now and if the other feed fails" onClick={exportPowerStrips}>Power strips</button>
                  <button className={styles.btn} onClick={() => s().autoLengthRackCables()}>Auto-length</button>
                </div>
              </div>
              <div className={styles.exportPreset}>
                <b>Inventory audit</b>
                <span>Every item to buy, with models and prices.</span>
                <small className={styles.exportScope}>
                  BOM: {handoff.bom.label}, {handoff.bom.devices.length} device{handoff.bom.devices.length === 1 ? '' : 's'}, {priced(handoff.bom.devices)} → {handoffFileName(handoff, 'bom', 'csv')}
                </small>
                <div className={styles.rowBtns}>
                  <button className={styles.btn} onClick={exportBom}>BOM</button>
                </div>
              </div>
              <div className={styles.exportPreset}>
                <b>Labels</b>
                <span>Stickers and flags for cables, devices and patch panels, on Avery sheets or label-printer tape.</span>
                <small className={styles.exportScope}>{handoff.label}: {cableCountLabel(handoff)}, {handoff.mounted.length} devices → PDF or print</small>
                <div className={styles.rowBtns}>
                  <button className={styles.btn} onClick={() => requestDialog({ dialog: 'labels', ...(handoff.rack ? { rackId: handoff.rack.id } : handoff.kind === 'area' ? { areaId: handoff.areas[0]!.id ?? '' } : {}) })}>Print labels…</button>
                </div>
              </div>
              <div className={styles.exportPreset}>
                <b>Rack elevation</b>
                <span>Visible rack artwork for diagrams and reviews.</span>
                <small className={styles.exportScope}>
                  {handoff.label}{view === 'focus' && handoff.kind === 'rack' ? `, ${side} face` : ''} → {handoffFileName(handoff, exportMode === 'diagram' ? 'elevation' : 'install-packet', 'png')}
                </small>
                <div className={styles.rowBtns}>
                  <button className={styles.btn} onClick={() => exportPdf()}>PDF</button>
                  <button className={`${styles.btn} ${styles.primary}`} onClick={() => exportPng()}>PNG</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {paneTabs(RACK_PANES)}

      {connecting && (
        <ConnectPortsDialog
          rackId={rack.id}
          initialA={connectingFrom}
          onClose={() => {
            setConnecting(false);
            setConnectingFrom(undefined);
          }}
        />
      )}
    </div>
  );
}
