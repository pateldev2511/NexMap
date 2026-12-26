# The `.nexmap` file format

A `.nexmap` file is a single **UTF-8 JSON object** — the serialized NexMap
document. It is plain, diffable, and self-contained: there are no external
references, no binary blobs except inline data URIs, and nothing that requires a
server to interpret. You own these files; NexMap only ever reads and writes them
locally.

> Status: pre-1.0. The current shape is **schema v8** (`SCHEMA_VERSION` in
> [`src/model/schema.ts`](../src/model/schema.ts)). The format may still evolve,
> but the compatibility rules in this document are stable and enforced by tests
> (`src/model/migrate.ts`, `src/model/migrate.test.ts`, and
> `src/model/formatDoc.test.ts`, which loads the example below).

## Top-level shape

```jsonc
{
  "schemaVersion": 8,            // integer; gates migration and the too-new guard
  "appVersion": "0.7.0",         // the NexMap release that created the file; informational
  "madeWith": "nexmap-web",      // the app that wrote the file; see "Web and desktop"
  "project":  { "id", "name", "createdAt", "updatedAt", "description", "units" },
  "layers":   [ { "id", "name", "visible", "locked", "order" } ],
  "devices":  [ Device, ... ],   // each with `interfaces: [Interface, ...]`
  "links":    [ Link, ... ],     // logical links between devices
  "objects":  [ TextObject | ShapeObject | ImageObject, ... ],
  "vlans":    [ Vlan, ... ],
  "subnets":  [ Subnet, ... ],
  "racks":    [ Rack, ... ],
  "rackCables": [ RackCable, ... ], // physical patch cables, separate from links (v3)
  "views":    [ View, ... ],
  "locations": [ Location, ... ], // site → building → floor → room → row tree (v8)
  "invariants":  [ "rule-id", ... ],  // built-in rules the design declares (v6)
  "customRules": [ CustomRuleSpec, ... ], // authored role-based rules (v7)
  "enforcedRules": [ "rule-id", ... ], // optional: declared rules that are enforced
  "portLayouts":  [ PortLayout, ... ], // optional: saved fronts and backs of devices
  "joinChoices":  { "case": "way" },   // optional: remembered answers about what goes in between
  "interfaces":   [],            // reserved, preserved verbatim
  "assets":       [ Asset, ... ], // pictures; entries of an unknown kind are preserved verbatim
  "customFields": []             // reserved, preserved verbatim
}
```

The authoritative TypeScript types live in
[`src/model/types.ts`](../src/model/types.ts). A few load-bearing invariants:

- **Every object has a stable string `id`.** IDs are referenced, never names —
  renaming a device never breaks a link.
- **A password-protected file** is an envelope instead: `{"format":
  "nexmap-protected", "version": 1, "madeWith": "nexmap-web", "kdf": {...}, "cipher": {...}, "data":
  "<base64>"}`. `data` is the document described here, encrypted with
  AES-256-GCM; see `src/persistence/vault.ts`.
- **Links reference device IDs** (`sourceId` / `targetId`), with optional
  first-class interface refs (`sourceIfaceId` / `targetIfaceId`) and free-text
  fallbacks for imported endpoints.
- **Addresses live on interfaces as well as devices.** `Device.ip` is the
  management address; `Interface.ip` (v5) is a per-port address in CIDR form.
- **How a link is drawn** is optional: `routing` (`straight`, `orthogonal`,
  `curved`), `splitVlans` (a line per VLAN in `vlan`) and `labelAt` (0 at the
  source, 1 at the target). Builds that don't know a value ignore it.
- **Rack cables are physical, links are logical.** A `RackCable` joins two
  mounted devices' ports; the patch planner relates the two.
- **Where a device belongs** is optional: `Device.topologyRole` is `logical` (on the network),
  `physical-only` (only in its rack) or `both`. Without it, NexMap works it out, and doesn't write the
  answer to the file. Builds that don't know `both` work it out.
- **The frame of a site** that tidying by site draws is an ordinary zone whose `extra.siteFrame` is the
  key of that site. A view's optional `hideRackOnly` hides gear that belongs only in a rack.
- **Racks on a wall and rooms need no fields of their own.** A rack hangs on a
  wall when `postType` is `wall`; a `presetId` that starts with `wall-open` makes
  it an open frame, and one that starts with `bracket` a vertical bracket, whose U1 is at the wall
  and whose `depthMm` is its length along the wall. Its ports point up, or where the optional `portsFace` says:
  `down`, `left` or `right`, seen from the room. Builds that don't know brackets show a wall cabinet
  of that height and keep the `presetId`. Its room is the nearest `room` round its `locationId`, or that
  location itself. The place's `extra` may hold `roomColor` (`#rrggbb`), `rackRoom` (`true`: it stays
  among the racks when it is empty) and `rackRoomAt` (which room of the row it is while it is empty,
  from 0). Builds that don't know them keep them. The height above the floor is not stored.
- **What a device is built of** is optional. `Device.parts` lists its parts: `id`, `kind` (`ports`, `supply`,
  `network-card`, `storage-adapter`, `management`, `console`, `usb`, `stacking`, `uplinks`, `line-card`, `fans` or `bay`,
  an empty place), and optionally `name`, `side` (`front` or `rear`; absent is front), `x` and `y` (millimetres from the top
  left corner of that side; a full-width face is 450 wide and a U 44.45 high; absent is wherever there is room), `rows`,
  `pattern` (`Gi1/0/{n}`), and for supplies `watts`, `feed` (`A` or `B`) and `hotSwap`. `Interface.partId` names the part a
  port is on. `Device.redundancy` is `none`, `n+1` or `n+n`. Where a device has supplies, NexMap keeps `powerFeed` in
  step with their feeds, so builds that don't know parts count the power as well as they can. A device without parts is
  drawn as before, and nothing of this is written for it.
- **What goes in between two ports.** `Interface.kind` is the connector, in words such as `SFP+`, `LC single-mode` or
  `C14`. `Interface.module` is what is in a cage: a key such as `10gbase-t` (all of them are in
  [`src/model/modules.ts`](../src/model/modules.ts)) or somebody's own words. `RackCable.kind` is what the cable is, only
  when somebody or an answer said so: `cat5e`, `cat6`, `cat6a`, `cat8`, `om3`, `om4`, `om5`, `os2`, `dac`, `aoc`, `breakout`,
  `stacking`, `power`, `console`, `coax`, `usb` or `phone`. Without it, it is worked out from the ends and never written.
  Up to four cables of the kind `breakout` may share a QSFP or MPO port. `asIs: true` on a rack cable or a link marks one
  that lacks something on purpose. A media converter is an ordinary device of type `generic` with two ports and a supply.
- **`joinChoices`** (optional, top level) keeps answers for the design, by case: `{ "cage-jack": "copper-1g" }`; `as-is`
  leaves them as they are. **`portLayouts`** (optional, top level) are fronts and backs somebody saved: `id`, `name`,
  `type`, `ruSpan`, `redundancy`, `parts` and `interfaces`. Both are absent while they are empty. Builds that don't know
  any of these fields keep them; one that deletes a part-aware device's port leaves `partId` pointing at nothing,
  which counts as no part.
- **The project's logo** is optional: `project.logo` is `{ "light", "dark", "organisation" }`, each of them optional too. `light` and `dark` are
  ids of entries in `assets`: the picture for light and for dark backgrounds. One that is missing, is of another kind or can't be read is ignored and kept.
- **A picture in `assets`** has an `id`, the `kind` `picture`, an `href` (`data:image/png;base64,…` or `data:image/webp;base64,…`, nothing else, at most
  512 KB and 2048 pixels a side), its `width` and `height`, and `edge`: up to six colours along its outline with their share, such as
  `{ "color": "#10213a", "share": 0.82 }`, to tell whether it can be seen on a background; empty when nothing of it is see-through.
  The `id` is `picture-` and the first 40 hexadecimal digits of the SHA-256 of the picture's bytes; one that doesn't match is not shown. Builds that don't
  know logos (up to 0.13.1) keep all of this and show nothing.
- **Text objects carry ordered `blocks`** (v4), not flat `text`/`heading` fields.

## A complete v8 file

This file is loaded by a test on every run, so it stays valid:

```json
{
  "schemaVersion": 8,
  "appVersion": "0.7.0",
  "madeWith": "nexmap-web",
  "project": {
    "id": "proj-example",
    "name": "Two-device example",
    "createdAt": "2026-11-07T00:00:00.000Z",
    "updatedAt": "2026-11-07T00:00:00.000Z",
    "description": "",
    "units": "px"
  },
  "layers": [{ "id": "layer-default", "name": "Default", "visible": true, "locked": false, "order": 0 }],
  "devices": [
    {
      "id": "dev-edge",
      "kind": "device",
      "type": "router",
      "name": "edge-rtr",
      "x": 120,
      "y": 80,
      "width": 56,
      "height": 40,
      "layerId": "layer-default",
      "ip": "10.0.0.1",
      "interfaces": [{ "id": "if-edge-ge0", "name": "ge-0/0/0", "ip": "10.0.0.1/24" }]
    },
    {
      "id": "dev-core",
      "kind": "device",
      "type": "switch",
      "name": "core-sw",
      "x": 320,
      "y": 80,
      "width": 56,
      "height": 40,
      "layerId": "layer-default",
      "ip": "10.0.0.2",
      "interfaces": [{ "id": "if-core-1", "name": "Gi1/0/1" }]
    }
  ],
  "links": [
    {
      "id": "link-uplink",
      "kind": "link",
      "sourceId": "dev-edge",
      "targetId": "dev-core",
      "sourceIfaceId": "if-edge-ge0",
      "targetIfaceId": "if-core-1",
      "layerId": "layer-default"
    }
  ],
  "objects": [],
  "vlans": [],
  "subnets": [{ "id": "net-lan", "cidr": "10.0.0.0/24", "name": "LAN", "gateway": "10.0.0.1" }],
  "racks": [],
  "rackCables": [],
  "views": [],
  "invariants": [],
  "customRules": [],
  "locations": [],
  "interfaces": [],
  "assets": [],
  "customFields": []
}
```

## Schema history

| Version | Change | Kind |
| --- | --- | --- |
| v1 → v2 | first-class interfaces: every device gets `interfaces: []` | additive |
| v2 → v3 | Rack Designer: `racks`, `rackCables` | additive |
| v3 → v4 | rich callouts: text `text`/`heading`/`subheading` fold into `blocks` | rewrite |
| v4 → v5 | per-port addresses: `Interface.ip` | additive |
| v5 → v6 | declared rules: `invariants` | additive |
| v6 → v7 | authored role-based rules: `customRules` | additive |
| v7 → v8 | location hierarchy: `locations`, `Rack.locationId`, `Device.locationId`; patch-panel pass-throughs: `Interface.side`, `Interface.throughTo` | additive |

Examples elsewhere in the docs or tests that show an older `schemaVersion` are
historical; NexMap still opens them by migrating forward.

## Compatibility rules (the contract)

These are guaranteed and tested:

1. **Forward-compatible by preservation.** Unknown fields are never dropped.
   Entities carry an `extra` bag, and the reserved top-level arrays
   (`interfaces`, `assets`, `customFields`) round-trip verbatim. A file written
   by a newer build that added a field will keep that field when an older build
   loads and re-saves it — *as long as the schema version still matches*.

2. **Older schema → migrate forward.** On load, a document below the current
   `schemaVersion` is migrated one version at a time through the registry in
   `migrate.ts`. Migrations keep every piece of content: most only add fields;
   v3→v4 rewrites a text object's flat fields into equivalent `blocks`.

3. **Newer schema → refuse, never downgrade.** If `schemaVersion` is higher than
   the running app supports, the load is **rejected** rather than silently
   re-saved — re-saving would drop the newer fields and destroy data.

4. **Hostile input is neutralized.** Prototype-pollution keys
   (`__proto__`, `constructor`, `prototype`) are stripped recursively before the
   JSON touches the model. Rich-text descriptions and SVG image underlays are
   sanitized with DOMPurify on load and on render.
   A field of the wrong kind (an object where text belongs, a port without an `id`)
   is repaired or dropped, and the user is told. Unknown device `type`s are kept if
   they are a plain key (letters, digits, `-`, `_`), else read as `generic`; `ru`
   and `ruSpan` are limited to ±10,000.

5. **Loading never throws.** `loadDocument(raw)` returns a discriminated result
   (`ok` / `corrupt` / `too-new` / `invalid` / `desktop`) so the UI can explain failures
   instead of crashing.

## Web and desktop

The NexMap web app and the NexMap desktop app are separate programs, and their projects are
not interchangeable even where the JSON looks alike. `madeWith` says which one wrote a file:
`"nexmap-web"` or `"nexmap-desktop"` (`src/model/origin.ts`).

- The web app writes `"nexmap-web"` into everything another NexMap could read: saved files,
  the ZIP package, safe copies, rules files (`.nexrules`), autosave drafts and version history.
- A password envelope carries the same field outside the encrypted part. It is not
  authenticated; the document inside is checked as well once it is unlocked.
- A file marked `"nexmap-desktop"` is refused at every way in, before its schema is looked at.
- A file without the field is older than the mark. It opens as before and is marked when saved.
- The field didn't change the schema version.

## `appVersion`

New documents are stamped with the running release (`package.json` `version`,
injected at build time). The field records where a document originated: loading
never branches on it, and opening, migrating or re-saving a file keeps the value
it already has, including files created by other tools.

## Round-trip

`save` serializes the in-memory model to this JSON; `loadDocument` parses,
sanitizes, migrates, and validates it back. The pair is loss-preserving for
known fields and preservation-safe for unknown ones — the basis for trusting your
files across app versions.
