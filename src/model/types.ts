/**
 * NexMap data model.
 *
 * Invariants (from docs/archive/2026-05-mvp-plan.md §2 / spec Data Model):
 *  - Every object has a stable string ID.
 *  - Links reference device IDs, never names — renaming never breaks a connection.
 *  - Unknown/future fields are preserved through load→save via `extra` (DA-D1).
 *  - Links connect DEVICE IDs, optionally refining each end to a first-class port
 *    via `sourceIfaceId`/`targetIfaceId` (schema v2), with the free-text endpoint
 *    labels kept in sync as the display/export fallback.
 *
 * READ THIS BEFORE TRUSTING A VERSION COMMENT: the `(schema vN …)` annotations on
 * individual fields record the version each field was INTRODUCED in — they are
 * historical provenance, NOT the current version. The current on-disk version is
 * `SCHEMA_VERSION` in `schema.ts` and nowhere else. (This bit someone already: v3
 * annotations are the newest ones on `Rack`/`RackCable`, but v4 shipped after them
 * for callouts, and v5 for locations.)
 */

export type DeviceType =
  | 'router'
  | 'switch'
  | 'firewall'
  | 'access-point'
  | 'wireless-controller'
  | 'server'
  | 'storage'
  | 'load-balancer'
  | 'end-user'
  | 'printer'
  | 'iot'
  | 'isp'
  | 'cloud'
  | 'vm'
  | 'container'
  | 'rack'
  | 'patch-panel'
  | 'ups'
  | 'camera'
  // Endpoints and edge gear (schema-additive: an older build draws them as generic).
  | 'laptop'
  | 'ip-phone'
  | 'mobile'
  | 'modem'
  | 'nas'
  // Cloud objects (Phase 6).
  | 'vpc'
  | 'cloud-subnet'
  | 'internet-gateway'
  | 'nat-gateway'
  | 'route-table'
  | 'security-group'
  | 'vpn-gateway'
  | 'k8s'
  | 'managed-db'
  | 'object-storage'
  | 'generic';

export type Severity = 'info' | 'warn' | 'error' | 'critical';

/** Fields preserved verbatim across load→save even if this app version is unaware of them. */
export type ExtraFields = Record<string, unknown>;

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  order: number;
}

/**
 * A first-class network interface/port on a device (schema v2). Embedded under its
 * device (`Device.interfaces`) so deletes cascade for free and there is no orphan-
 * interface class of bug. Links reference an interface by `{deviceId, ifaceId}`.
 */
export interface Interface {
  id: string;
  /** Port name, e.g. "Gi0/1", "eth0", "Te1/1/1". */
  name: string;
  /** Free-text media/kind for v1 (ethernet, fiber, sfp+, …). */
  kind?: string;
  /** Link speed, e.g. "1G", "10G". */
  speed?: string;
  /**
   * Access (or native) VLAN id tagged on this port, 1–4094 (schema v3 additive). Absent →
   * untagged/unset. Drives the rack VLAN-mismatch health check and the cable schedule.
   */
  vlan?: number;
  /**
   * Which face of the device this port sits on (schema v8). Absent → 'front'.
   * A patch panel models BOTH faces: front jacks and rear punchdowns are separate
   * ports coupled by `throughTo`, because each side is cabled independently.
   */
  side?: 'front' | 'rear';
  /**
   * Internally coupled partner port ON THE SAME DEVICE (schema v8) — a patch-panel
   * pass-through, i.e. the front jack and the rear punchdown of one physical
   * circuit.
   *
   * MUST be symmetric: `a.throughTo === b.id && b.throughTo === a.id`. Asymmetry,
   * self-reference, a dangling id, and a cross-device id are all validation ERRORS
   * and are IGNORED by the trace engine — a trace that stops early is honest,
   * whereas guessing which half of a broken pair to believe would invent a path
   * the cabling does not have.
   */
  throughTo?: string;
  /**
   * Per-port IP address (schema v5 additive). An IPv4 address, optionally with a
   * /prefix, e.g. "10.0.0.2" or "10.0.0.2/24". Absent → the port is unaddressed.
   * Participates in the same duplicate/invalid/outside-subnet validations as a
   * device's management IP.
   */
  ip?: string;
  /**
   * The module in this port's cage: a key of model/modules.ts ("10gbase-t") or somebody's own
   * words. Additive and optional: absent → none recorded.
   */
  module?: string;
  /** The part of the device this port is on (`DevicePart.id`). Additive; absent → the device itself. */
  partId?: string;
  notes?: string;
  extra?: ExtraFields;
}

/** What a part of a device is. An unknown one is kept, and drawn as a plain module. */
export type PartKind =
  /** Ports that are built in. */
  | 'ports'
  | 'supply'
  | 'network-card'
  | 'storage-adapter'
  | 'management'
  | 'console'
  | 'usb'
  | 'stacking'
  | 'uplinks'
  | 'line-card'
  | 'fans'
  /** An empty place for a part, with a blank over it. */
  | 'bay';

/**
 * A part of a device, such as a power supply, a card or a block of ports: it has a place on
 * one side, and goes in and out as one thing with the ports that name it (`Interface.partId`).
 * Additive and optional: a device without parts is drawn and counted as before.
 */
export interface DevicePart {
  id: string;
  kind: PartKind;
  /** As printed beside it: "PSU 1", "Slot 2", "iDRAC". */
  name?: string;
  /** Absent → front. */
  side?: 'front' | 'rear';
  /**
   * Its left and top edge, in millimetres from the top left corner of that side as one looks at
   * it (a full-width face is 450 wide, a U 44.45 high). Absent → wherever there is room.
   */
  x?: number;
  y?: number;
  /** Rows its ports stand in. Absent → one, or two from nine ports up. */
  rows?: number;
  /** How its ports are named, such as "Gi1/0/{n}". */
  pattern?: string;
  /** What a supply can give, in watts. */
  watts?: number;
  /** The feed a supply's cord goes to. Absent → worked out: the first to A, the next to B. */
  feed?: 'A' | 'B';
  /** Whether it can be changed while the device runs. */
  hotSwap?: boolean;
  extra?: ExtraFields;
}

/** How many of its supplies a device can lose and go on: none, one, or half of them. */
export type Redundancy = 'none' | 'n+1' | 'n+n';

/** The ports and parts of a device, kept in the design under a name to give to others. */
export interface PortLayout {
  id: string;
  name: string;
  /** The type of device it was made for, and its height in U. */
  type: DeviceType;
  ruSpan?: number;
  redundancy?: Redundancy;
  parts: DevicePart[];
  interfaces: Interface[];
  extra?: ExtraFields;
}

export interface Device {
  id: string;
  kind: 'device';
  type: DeviceType;
  name: string;
  /** Top-left in canvas coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  layerId: string;
  // Core device properties. Custom/integration-specific fields live in `extra`.
  vendor?: string;
  model?: string;
  role?: string;
  /** Legacy free-text location label (pre-v5). Retained; see `locationId`. */
  location?: string;
  /**
   * Position in the location tree (schema v5). Absent → unplaced. Lets gear that
   * is NOT rack-mounted (wall ports, APs, phones) carry a real address, which is
   * what makes a fully-qualified port path like "HQ/28/LA/APA4/01" possible.
   */
  locationId?: string;
  managementIp?: string;
  notes?: string;
  /**
   * Rich-text component description (sanitized HTML, schema v2 additive). UNTRUSTED on
   * load — always run through sanitizeHtml() before rendering with dangerouslySetInnerHTML.
   */
  descriptionHtml?: string;
  /**
   * On-canvas icon size multiplier (schema v2 additive). 1 = default. Drives the
   * rendered icon scale in both flat and iso projections. Absent = 1 (back-compat).
   */
  iconScale?: number;
  /**
   * Height in px the floating info card sits above the node, driving the dotted
   * leader line (schema v2 additive). Absent = DEFAULT_LABEL_HEIGHT.
   */
  labelHeight?: number;
  fill?: string;
  /** Rack placement (Phase 4): rack id, lowest occupied RU (1-based), height in U. */
  rackId?: string;
  ru?: number;
  ruSpan?: number;
  /**
   * Rack slot qualifiers (schema v3, additive). `ru`/`ruSpan` remain the CANONICAL
   * vertical position; these only add the mount face, half-width bay, and mount kind.
   * Absent → rack-mounted, front, full-width (back-compat for v2 racked devices).
   *  - mount 'rail' = 0U side channel (PDU / vertical cable manager); does NOT consume U.
   *  - bay 'left'/'right' = two half-width devices share one U; 'full' spans the whole bay.
   */
  mount?: 'rack' | 'rail';
  side?: 'front' | 'rear';
  bay?: 'full' | 'left' | 'right';
  /** Power draw (watts) and weight (kg) for the rack power/weight budget. Optional. */
  watts?: number;
  weightKg?: number;
  /** Chassis depth (mm) for rack depth-fit. Additive and optional: absent → not checked. */
  depthMm?: number;
  /**
   * What a passive rack accessory is, when its device type can't say (a cable manager is
   * type 'generic'). Lets cable runs be routed through managers; on the 0U rail it is a
   * vertical manager. 'none' says a unit is NOT one even though its name reads like one
   * ("cm-01"). Additive and optional.
   */
  rackAccessory?: 'cable-manager' | 'none';
  /**
   * Where this device belongs: on the network diagram, only in its rack, or both (additive
   * and optional). Absent → worked out: power gear without an address, patch panels, cable
   * managers and port-less rack fillers only in the rack; everything else on the network.
   * Read through `belongs` (model/topologyRole.ts), which ignores any other value.
   */
  topologyRole?: 'logical' | 'physical-only' | 'both';
  /** Unit list price (USD) for the bill-of-materials cost rollup (schema v3 additive). Optional. */
  priceUsd?: number;
  /** Airflow direction for hot-aisle hinting (schema v3 additive). Absent → front-to-rear. */
  airflow?: 'front-to-rear' | 'rear-to-front' | 'side';
  /**
   * Which power feed(s) this device cords into (schema v3 additive): 'A' or 'B' = single-
   * corded to that feed (a single point of failure); 'AB' = dual-corded / redundant PSUs
   * (survives losing either feed). Absent → single feed 'A' (back-compat).
   */
  powerFeed?: 'A' | 'B' | 'AB';
  /** What it is built of. Absent → its ports are drawn where such devices usually have them. Additive. */
  parts?: DevicePart[];
  /** How many of its supplies it can lose. Absent → worked out: half when they are on both feeds. Additive. */
  redundancy?: Redundancy;
  /**
   * A PDU's input rating: the circuit's amps and volts, as printed on the strip or its
   * breaker. Single-phase capacity is amps × volts; three-phase is √3 × amps × volts,
   * with volts line-to-line (208, 400). Additive and optional: absent → the strip's load
   * isn't checked; absent phases → single-phase.
   */
  ratedAmps?: number;
  ratedVolts?: number;
  ratedPhases?: 1 | 3;
  /**
   * A rack UPS's output rating in watts (its nameplate W, not VA). The UPS backs the feed
   * in `powerFeed`; the load on that feed is checked against it. Additive and optional:
   * absent → not checked.
   */
  ratedWatts?: number;
  /**
   * Lifecycle state (schema v3 additive). Absent → 'active'. Drives a status tint on the
   * rack art so planned/decommissioned gear reads differently from live gear.
   */
  status?: 'planned' | 'active' | 'maintenance' | 'decommissioned';
  /** Asset-tracking fields (schema v3 additive). Free-text, optional. */
  serial?: string;
  assetTag?: string;
  owner?: string;
  /** Warranty expiry as an ISO date string (YYYY-MM-DD). */
  warrantyExpiry?: string;
  /** Locked devices can't be moved or deleted until unlocked. */
  locked?: boolean;
  /** Stacking order; higher renders on top. Default 0. */
  z?: number;
  /** Devices sharing a groupId select and move together. */
  groupId?: string;
  /** First-class interfaces/ports (schema v2). Empty array on migrated v1 devices. */
  interfaces?: Interface[];
  extra?: ExtraFields;
}

export interface Link {
  id: string;
  kind: 'link';
  name?: string;
  /** Device IDs. */
  sourceId: string;
  targetId: string;
  /**
   * Endpoint interface references (schema v2): the id of an Interface on the source/
   * target device. The free-text *Interface labels below are kept in sync for display
   * and export, and remain the fallback when no first-class interface is assigned.
   */
  sourceIfaceId?: string;
  targetIfaceId?: string;
  /** Free-text endpoint labels (kept in sync with the assigned interface's name). */
  sourceInterface?: string;
  targetInterface?: string;
  linkType?: string;
  bandwidth?: string;
  /** Trunk carries multiple VLANs; access carries one. */
  mode?: 'access' | 'trunk';
  /**
   * True when this edge was inferred from reachability (e.g. a scan) rather than a
   * confirmed L2 adjacency. Topology-health reads it to caveat SPOF/redundancy results.
   * Optional + additive — no schema bump (older builds simply ignore it).
   */
  inferred?: boolean;
  layerId: string;
  /** Intermediate reroute points (canvas coords); path runs source → waypoints → target. */
  waypoints?: { x: number; y: number }[];
  /** Arrowhead placement. */
  arrow?: 'none' | 'end' | 'both';
  /** Line style. */
  style?: 'solid' | 'dashed';
  /** Manual stroke color (overrides health-derived tint). Schema v2 additive. */
  color?: string;
  /** Manual stroke width in px (overrides bandwidth-derived width). Schema v2 additive. */
  width?: number;
  /** Routing: straight polyline (default), orthogonal elbow, or a smooth curve. */
  routing?: 'straight' | 'orthogonal' | 'curved';
  /** Its ports are joined although something is missing in between, on purpose. Additive. */
  asIs?: boolean;
  /** Draw each carried VLAN as its own coloured, labelled line. Additive. */
  splitVlans?: boolean;
  /** Where the label sits, 0 (source) to 1 (target). Absent = wherever it is clear. Additive. */
  labelAt?: number;
  // Extra connector labels (rendered stacked at the midpoint).
  vlan?: string;
  nativeVlan?: string;
  lacp?: string;
  circuitId?: string;
  extra?: ExtraFields;
}

/**
 * Non-device canvas objects (Phase 1): freeform text notes and shapes/zones.
 * Share the position/lock/group fields with devices so the editor can move,
 * select, lock, and delete them through the same flows.
 */
interface BaseCanvasObject {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  layerId: string;
  z?: number;
  locked?: boolean;
  groupId?: string;
  extra?: ExtraFields;
}

/** Inline formatting marks on a run of text (schema v4). */
export type RichMark = 'bold' | 'italic' | 'code';

/** A contiguous run of text with optional inline marks. */
export interface RichSpan {
  text: string;
  marks?: RichMark[];
}

/** Per-block horizontal alignment. Absent = left. */
export type BlockAlign = 'left' | 'center' | 'right';

/** Heading / subheading / body paragraph — a single line of rich spans. */
export interface CalloutParaBlock {
  kind: 'heading' | 'subheading' | 'paragraph';
  spans: RichSpan[];
  align?: BlockAlign;
}

/** Bulleted or numbered list — each item is its own line of rich spans. */
export interface CalloutListBlock {
  kind: 'bullets' | 'numbers';
  items: RichSpan[][];
  align?: BlockAlign;
}

/** Preformatted monospace block; newlines preserved verbatim. */
export interface CalloutCodeBlock {
  kind: 'code';
  text: string;
}

/** One block of callout content. Ordered top-to-bottom in TextObject.blocks. */
export type CalloutBlock = CalloutParaBlock | CalloutListBlock | CalloutCodeBlock;

/**
 * What a callout points at. Presence of a (resolvable) anchor turns a plain note
 * into a "callout" with a leader line. Resolution is LAZY at render time — a
 * dangling `device` id simply draws no leader (the box stays visible).
 */
export type CalloutAnchor =
  | { type: 'device'; id: string } // a device or canvas object, by id
  | { type: 'point'; x: number; y: number } // a fixed scene point
  | null; // free note, no leader

/** Visual style of the leader line. */
export interface LeaderStyle {
  color: string;
  dash: 'dotted' | 'dashed' | 'solid';
  width: number;
}

/**
 * A freeform annotation / callout (schema v4). Content is an ordered list of rich
 * blocks — the former flat `text`/`heading`/`subheading` fields were folded into
 * `blocks` by the v3→v4 migration (see model/migrate.ts). All rendering goes
 * through `calloutRows()` in model/callout.ts so the live canvas, the iso view,
 * and SVG export stay pixel-identical.
 */
export interface TextObject extends BaseCanvasObject {
  kind: 'text';
  blocks: CalloutBlock[];
  fontSize?: number;
  color?: string;
  /** When set, this note is a callout pointing at `anchor` via a leader line. */
  anchor?: CalloutAnchor;
  /** Leader styling; defaults applied at render time when a leader is drawn. */
  leader?: LeaderStyle;
  /**
   * When set to a rack id, this callout belongs to that rack's elevation (rendered
   * on the rack focus canvas + elevation export) instead of the free diagram canvas.
   */
  rackScope?: string;
  /**
   * Marks a generated document-block callout. Content is snapshot at generation and
   * then freely editable; a "Regenerate" action replaces it. Otherwise an ordinary
   * callout.
   */
  role?: 'title-block' | 'legend';
}

export interface ShapeObject extends BaseCanvasObject {
  kind: 'shape';
  shape: 'rect' | 'ellipse';
  label?: string;
  fill?: string;
  stroke?: string;
}

export interface ImageObject extends BaseCanvasObject {
  kind: 'image';
  /** Data URL (sanitized for SVG; raster for png/jpg/webp). */
  href: string;
  opacity?: number;
}

export type CanvasObject = TextObject | ShapeObject | ImageObject;

/** First-class network semantics (Phase 4). */
export interface Vlan {
  id: string;
  /** 802.1Q VLAN ID (valid 1–4094). */
  vlanId: number;
  name: string;
  color?: string;
  zone?: string;
  notes?: string;
  extra?: ExtraFields;
}

export interface Subnet {
  id: string;
  /** CIDR, e.g. "10.0.0.0/24". */
  cidr: string;
  name?: string;
  gateway?: string;
  /** Associated VLAN ID (802.1Q). */
  vlanId?: number;
  zone?: string;
  notes?: string;
  extra?: ExtraFields;
}

/** A saved perspective (Phase 5 multi-view): which layers show + the camera. */
export interface View {
  id: string;
  name: string;
  /** Layer IDs hidden in this view. */
  hiddenLayers: string[];
  camera?: { tx: number; ty: number; scale: number };
  /**
   * Render projection for this view (Phase 9). `blueprint` is the drafting skin
   * over flat geometry. Absent = flat (back-compat); an older build that doesn't
   * know `blueprint` falls back to flat, since it only special-cases `iso`.
   */
  projection?: 'flat' | 'iso' | 'blueprint';
  /** Gear that belongs only in a rack is hidden. Additive and optional. */
  hideRackOnly?: boolean;
}

/**
 * Rungs of the location tree (schema v5). Deliberately permissive: nesting a
 * 'floor' under a 'room' is legal and only WARNS in validation — real estate is
 * messy and a hard rule would fight users rather than help them.
 */
export type LocationKind = 'site' | 'building' | 'floor' | 'room' | 'row';

/**
 * A node in the spatial hierarchy (schema v5) — site → building → floor → room →
 * row. Racks and devices point AT a location via `locationId`; the location never
 * lists its members, so there is exactly one place to update on a move.
 *
 * The fully-qualified path ("HQ/28/SL/RK001_M") is always DERIVED by walking
 * `parentId`, never stored — storing it would duplicate state and go stale on
 * rename. Cycles are a validation ERROR and are never silently broken.
 */
export interface Location {
  id: string;
  name: string;
  kind: LocationKind;
  /** Absent → a root node. A `parentId` cycle is a validation ERROR. */
  parentId?: string;
  /**
   * Short token used to build the fully-qualified path, e.g. "HQ", "28". Falls
   * back to `name` when absent. Duplicate codes among SIBLINGS make the path
   * ambiguous and warn.
   */
  code?: string;
  notes?: string;
  extra?: ExtraFields;
}

export interface Rack {
  id: string;
  name: string;
  /** Total rack units (e.g. 42). */
  ruHeight: number;
  /**
   * Legacy free-text site label (pre-v5). RETAINED alongside `locationId`, never
   * auto-converted: dropping a populated field would violate the data-safety rule
   * in migrate.ts. An explicit, undoable in-app action converts these to real
   * `Location` nodes when the user asks.
   */
  site?: string;
  /** Position in the location tree (schema v5). Absent → unplaced. */
  locationId?: string;
  notes?: string;
  /** Rack form factor (schema v3, additive). Absent → four-post 19". */
  postType?: 'two-post' | 'four-post' | 'wall';
  widthIn?: 19 | 23;
  /** Id of the rackTypes preset this rack was created from (schema v3). */
  presetId?: string;
  /** Vertical bracket only: the way the ports point, seen from the room. Absent → up. Additive. */
  portsFace?: 'down' | 'left' | 'right';
  /** Capacity caps for the power/weight budget (additive, optional). */
  maxWatts?: number;
  maxWeightKg?: number;
  /**
   * Usable mounting depth, front rail to rear (mm). Additive and optional: absent →
   * depth isn't checked (an open two-post rack has no depth limit).
   */
  depthMm?: number;
  /** Left-to-right order in the multi-rack row view; absent → insertion order. */
  order?: number;
  /**
   * Suppress the device NAME labels on faceplates (canvas + elevation export) so
   * names read from the callout column instead. Brand badges / port numbers stay.
   */
  hideFaceplateText?: boolean;
  extra?: ExtraFields;
}

/**
 * A reference to one physical port — a device plus one of its interfaces. Used for
 * cable endpoints, trace hops, and the selected-port scope in the inspector.
 */
export interface PortRef {
  deviceId: string;
  ifaceId: string;
}

/**
 * One end of a rack cable: a physical port on a device (schema v3). An alias rather
 * than an empty extending interface, which lint rightly flags as redundant.
 */
export type RackCableEnd = PortRef;

/**
 * A physical patch cable between two device ports (schema v3). Kept in its OWN
 * `rackCables[]` collection, NOT in `links[]`, so the physical layer never pollutes
 * the logical topology (validation, health, NexText, topology render are untouched).
 * Endpoints reference embedded `Device.interfaces` by id; deleting/regenerating a
 * device or its interfaces cascade-prunes the cables that referenced them.
 */
export interface RackCable {
  id: string;
  aEnd: RackCableEnd;
  bEnd: RackCableEnd;
  /** Literal hex (e.g. "#22d3ee"); reuses the existing Link color control. */
  color: string;
  label?: string;
  /** Optional, user-entered run length in feet (v1: no auto-compute). */
  lengthFt?: number;
  /**
   * What the cable is ("cat6a", "om4", "dac", see model/cableKind.ts), when somebody said so.
   * Additive: absent → worked out from its ends, and what is worked out is never written here.
   */
  kind?: string;
  /** Joined although something is missing in between, on purpose. Additive. */
  asIs?: boolean;
  extra?: ExtraFields;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  description: string;
  units: 'px';
  /** Whose project it is. Optional and additive; read it with model/logo.ts, never directly. */
  logo?: ProjectLogo;
}

/** Which entries of `assets` are the project's logo, and the name that goes with it. */
export interface ProjectLogo {
  /** Id of the picture for light backgrounds. */
  light?: string;
  /** Id of the picture for dark backgrounds. */
  dark?: string;
  organisation?: string;
}

/**
 * The serialized `.nexmap` document. Arrays for portability/diffability.
 * Reserved collections are kept as `unknown[]` so the schema is forward-stable
 * and can round-trip future content without dropping it.
 */
/**
 * An authored, parameterized invariant (schema v7). Kinds:
 *  - 'connectivity': "every `fromRole` connects to at least `min` `toRole`"
 *  - 'isolation':    "no `fromRole` may reach any `toRole`" (path-level, `min` unused)
 *  - 'placement':    "every `fromRole` lives in `subnet`"
 *  - 'count':        "at least `min` `fromRole`" (role or device type)
 * The shape leaves room for more; an unknown kind is preserved and skipped.
 */
export interface CustomRuleSpec {
  id: string;
  kind: 'connectivity' | 'isolation' | 'placement' | 'count' | 'naming';
  /** The role the rule is about (count, naming: matches a device's role OR its type). */
  fromRole: string;
  /** Target role (connectivity/isolation); unused ('') for placement and count. */
  toRole: string;
  /** Connectivity: minimum neighbors. Count: minimum devices. Else 0. */
  min: number;
  /** Placement only: the subnet a role must live in, by name or exact CIDR. */
  subnet?: string;
  /**
   * Naming only: the name template, e.g. "FW-#" — `#` stands for a number, `*` for
   * anything; the rest is literal. Additive (no schema bump): older builds keep the
   * rule and report it "not checked".
   */
  pattern?: string;
}

export interface NexMapDocument {
  schemaVersion: number;
  appVersion: string;
  /** The app that wrote it (see model/origin.ts). Absent in files from before the mark. */
  madeWith?: string;
  project: ProjectMeta;
  layers: Layer[];
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  vlans: Vlan[];
  subnets: Subnet[];
  racks: Rack[];
  /** Physical rack cables (schema v3). Separate from logical `links[]`. */
  rackCables: RackCable[];
  /**
   * Spatial hierarchy (schema v5). Flat array; the tree is expressed by each
   * node's `parentId`, so reparenting is a single-field write and the file stays
   * diffable. Empty on every document migrated from v4.
   */
  locations: Location[];
  views: View[];
  /**
   * Declarative invariants the design has opted into, by id (schema v6). The rules
   * a design asserts about itself travel with the file; unknown ids are preserved
   * and simply ignored, so a rule added in a newer build round-trips safely.
   */
  invariants: string[];
  /** Authored, parameterized rules (role-based connectivity, schema v7). */
  customRules: CustomRuleSpec[];
  /**
   * Ids of declared rules (built-in or authored) the design enforces: an edit that
   * would break one is taken back. Optional and additive — no schema bump; a build
   * that predates it opens the file fine and simply doesn't enforce.
   */
  enforcedRules?: string[];
  /** Ports and parts somebody saved to use for other devices. Optional and additive. */
  portLayouts?: PortLayout[];
  /**
   * What goes in between two kinds of port, by case (model/between.ts), as answered with "don't
   * ask again in this design". Optional and additive.
   */
  joinChoices?: Record<string, string>;
  // Forward-declared, unused yet — preserved verbatim on load→save.
  interfaces: unknown[];
  /**
   * Pictures and the like, each with an `id` and a `kind`. The only kind this build knows is
   * `picture` (pictures/stored.ts); every other entry is kept as it is.
   */
  assets: unknown[];
  customFields: unknown[];
}

export interface ValidationIssue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  /** Object IDs this issue points at, for jump-to-object (DA-DES-2.5). */
  objectIds: string[];
  /** For an address finding (duplicate IP): the canonical address, so the UI can open the field that holds it. */
  address?: string;
  /** The cable or connection that something can be put in between of, to put it right. */
  fixes?: { cableId?: string; linkId?: string };
}
