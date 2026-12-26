# Changelog

All notable changes to NexMap are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). NexMap is pre-1.0, so
minor/patch semantics are not yet enforced.

## [Unreleased]

## [0.14.1] - 2026-12-26

### Fixed

- **The stress-test hid what it was about.** On a laptop or a phone, its verdict stood on top of the devices that had gone dark. The
  verdict is flatter now, and the diagram moves up to make room. If you have zoomed in on a part, that part stays where it is.
- "A new version of NexMap is available" came up although the page was already the new version. It now only comes when there is
  something to reload for.

## [0.14.0] - 2026-12-26

### A project's own logo

- **Project logo**: give a project the logo of the organisation it is for, one for light and one for dark backgrounds, and its
  name. One is enough: where it would hardly be seen it stands on a quiet plate, and it is never recoloured or stretched.
- It goes on every export that has a place for it: above a picture, in the title block of a blueprint, at the top of every
  PDF page, of the HTML viewer and of the documentation, on rack sheets and in the ZIP package. A **Logo** switch turns it off. Labels
  can have it too.
- In the app it is beside the project's name, in presentations and on the cards of autosaved projects.
- **Use for new projects**, or take the logo of another project.
- An export without names leaves the logo out and says so, and so does a safe copy. A project with a password shows no logo until it
  is opened.
- PNG, JPEG, WebP and SVG, up to 10 MB. Every picture is checked and drawn anew away from the page, so nothing but its pixels gets into a
  project: no code, no place or camera from a photo, and a file made to cause trouble is stopped.
- Projects with a logo open in older versions, which keep it and don't show it.

### What's new, in the app

- The first time a newer version runs, a window says what is new and what was fixed, also in the versions you skipped. Read it
  again under **More → What's new**, with every version there has been. It works offline.

### A warmer welcome

- **A short tour** in your first design, and one with your first rack: a few cards that point at the real thing, with something to
  try. It never gets in the way, Escape ends it, and **More → Take the tour** shows it again, on a sample.
- **Show me**, in the window with what is new, goes through ports and parts, what goes in between two ports and the kinds of
  cable. The sample is thrown away afterwards, and your project is as you left it.
- The **guided example** shows its mistake in the same way.
- **Health** says in words what its number means, and **Add a backup** puts a second device beside a weak one.

### Fixed

- Names, notes and cables can be read when you export on a dark background. They stayed dark.
- **A cable from the front of one device to the back of another** was missing from the exported rack drawing and from **Single rack**.
  With **Hide rear** it seemed to end in the middle of the device. Now it ends in a ring where it goes through the rack.
- **A missing asset tag or model no longer lowers the health of a rack.** It is only mentioned, so the score of many racks goes up. The
  biggest risk stands beside the number, and pressing it shows what helps.
- A small network that hangs on one router is no longer shown as if something was wrong with it. Most are like that.
- The cable tool said nothing when a device has no ports. It says so now, with a button to add them.
- A power supply that takes the place of another goes on the feed that has none. Two on one feed count as a risk, also when nobody has
  typed what they draw.
- The library finds devices by other names too, such as "tablet", "wifi" or "cctv".
- Devices pasted in another tab: NexMap says that their connections stay behind. In some browsers nothing was pasted.
- In the racks, names in the library are no longer cut short, the list of rack sizes suits the dark theme, and in a window of 1280 the
  buttons at the top fit in one line.
- On a phone, the line at the bottom broke in two and was cut off.

## [0.13.1] - 2026-12-26

- Picking a device in a very full rack is faster: up to twice as fast with 800 cables in view.
- An RJ45 port and an MPO port no longer offer a media converter, and single-mode and multimode MPO no mode converter. Such boxes
  are not in common use, so NexMap says why the two don't fit.
- An RJ45 port without a speed, joined to a 25G port with a copper module, takes Cat 6 and not Cat 8. With a 10G copper
  module it is Cat 6A.
- The second management port of the Cisco Nexus 9336C-FX2 is SFP+. Devices you have keep their ports.
- No warning about a telephone line that ends at a phone system, a DSLAM or an intercom.
- How far DAC, AOC, breakout, USB and console cables reach is now said with "usually": other lengths are sold.

## [0.13.0] - 2026-12-26

### Compose the front and back of a device

- **Ports and parts**: any device, drawn as it is, with everything on it to add, move, change, copy, number again or take
  out. By mouse, touch or keyboard, each change one step to undo. Ports in use are never removed without asking.
- **Parts that bring their ports**: power supplies, network cards, Fibre Channel adapters, management (iDRAC, iLO, XCC,
  IPMI), console, USB, stacking and uplink modules, line cards and fan trays. Empty bays show as blanks.
- **Ready-made layouts** for servers with 1, 2 or 4 supplies, switches with and without stacking, spines, firewalls, routers,
  storage, UPS units and more, and for ten models by their data sheets. Keep your own, and give one to many
  devices at once. New gear comes with them from the library too.
- **The back of a rack is a place to cable**: supplies with their inlets, cards in slots, the management port apart. In the row,
  the single rack, 3D and every export.
- **Power follows the supplies**: a cord and a feed for each, what each one carries, and what goes dark when one of them,
  or a feed, fails. N, N+1 and N+N.

### What goes in between

- Join an SFP port and an RJ45 port, and NexMap says why that needs something and offers what is really used: a copper module, a
  media converter, or another free port. The same for fibre, QSFP to SFP (breakout cable or adapter), single-mode to
  multimode and more, each with its limits.
- What you choose becomes part of the design: the module in its port, the converter as a small device in the rack, all in
  the bill of materials, the cable schedule and the exports. One question for many cables, and an answer can be kept for the design.
- **Connect as it is** stays possible. It is marked and listed.
- Designs you have don't change. The checks list what is missing, with **Put right…** for one or for all.
- NexMap now knows coax, console, USB, stacking, telephone, Fibre Channel and DC connectors, and more power plugs. It never
  offers a cord from a C13 outlet to a C20 inlet.

### Tell cables apart

- Copper, fibre, DAC, AOC, breakout, stacking, power, console, coax, USB and telephone cables each have their own width,
  plug, texture and sign, so they tell apart in black and white too. The kind is worked out from the two ends, and you can set it.
- A list of the kinds in view: dim or hide each, or colour all cables by kind. Tooltips say kind, length, ends and modules.
- New cables get the colour of their kind, such as aqua or yellow for fibre. **Settings → Cables** has them all.
- Notes for runs that are too long for their kind and speed, such as Cat 6 past 55 m at 10G.
- **Color by → Kind of cable** on the diagram.

### Also

- `show interfaces status`, NetBox and JSON imports fill in connectors and modules. The cable schedule, the links CSV, the
  documentation and the bill of materials carry them.

## [0.12.0] - 2026-12-25

### Networks with several sites

- **Sites overview**: each site as one card, with its number of devices, its worst finding and its links to the
  others. Choose what counts: sites, buildings, floors or rooms. Find one by its name or by a device in it, on a map or
  as a list, by mouse, touch or keyboard.
- **Open one site** and the canvas shows its own drawing, as you drew it and where you left it, with a list of the links
  that leave it. Looking changes nothing in the design.
- **Tidy up by site** keeps the devices of each site together and leads the links between them round the others. Locked things
  stay. After a small change it moves only what it must. One step to undo.
- The **Place** of many devices can be set at once.

### A handoff people can read

- **A PDF with a page for each site**, building, floor, room, zone or saved view: an overview with page numbers in front,
  a legend on each page, and where every link that leaves it goes on. Every device is on exactly one of them.
- **Each page is shown before it is made**, with the size of its text on paper and a warning when that is too small to
  read. Leave pages out with a tick, let pages turn to fit, or let NexMap arrange a crowded one anew, on paper only.
- A long export says how far it is, and can be stopped.

### Network, rack or both

- **Belongs** says where a device has its place: on the network, only in the rack, or both, for one device or many, in
  both designers. NexMap works it out until you say otherwise. A UPS with an address of its own now counts as on the network.
- **Pick gear from the racks for the diagram**, power and panels too. It stays one device. **Take off the diagram** is the way back.
- **Hide gear that is only in the rack** from the diagram, under the layers. Exports have it until you say otherwise there.
- Findings say what is missing: no link, no link and no cable, or cabled and not on the diagram, with a button that puts it there.

### Also new

- **Guided example**: a small office with one mistake. Find it and fix it in two steps, by keyboard or touch, on a phone too.
- **Vertical brackets can face down, left or right**, in the drawings, exports and in 3D.

### Changed

- The overview page of a PDF by zones is one card for each page, instead of the whole diagram too small to read. The whole diagram
  is still there to tick.
- A PDF turns its paper the way the drawing is largest, unless you choose.

### Fixed

- **On a phone, the tabs under the diagram scroll by themselves.** Those to the right, such as Validation, could not be reached with a
  finger, and what they showed was pushed out of sight.
- Gear from the racks that is put on the diagram comes into view when it stands elsewhere.
- File pickers are emptied before they open and no longer while the file is read, and the picker for rules files stays in the page until it answers. Safari
  could do nothing after a file was chosen.
- Long PDF exports give back the memory of each page at once.

## [0.11.0] - 2026-12-25

### Vertical wall brackets

- **A new kind of rack on a wall: the vertical bracket**, 1U to 6U, which holds gear upright against the wall. Choose it
  when you add a rack, or under **How it is built** for one you have.
- It is drawn from above, with every port to read and to cable, and below that from the front, as it hangs, to
  scale: how far it stands off the wall and how far down its gear reaches. The same in the row, the single
  rack, exports and prints. In 3D it hangs on the wall with its ports up.
- Suggestions for gear that is longer than the bracket, too heavy for it, or mounted where it has no rails.
- Changing a taller rack to a bracket moves gear to free units, or says what has no room. It is one step to undo.
- A new example, **Behind the door (4U bracket)**.

### Hidden layers in every export

- The documentation, the lists and the ZIP package now leave out what is on hidden layers, as the pictures do, unless
  you tick **Include what is on them**. They say what was left out, count the space and addresses it takes,
  and name none of it: not in findings, rules, port lists or cables. Only `project.nexmap` in the package has everything.
- The rules in HTML and PDF exports no longer name devices on hidden layers.

### Firefox and Safari

- NexMap is now tested in Firefox, in WebKit (the engine of Safari) and at phone size too. What that found is
  fixed. The faults named for Safari were seen in that engine, and may not all have shown in Safari itself.
- **Firefox** could lose the last change when the page was reloaded or closed within a second of it.
- **Safari**: pasting on the canvas did nothing outside a text field.
- **Safari**: after a drag was called off with <kbd>Escape</kbd>, the next one could select the lettering, and then
  finish although it was called off.
- **Safari**: NexMap could say that it is ready to work offline when only a few of its files were
  stored, after a first visit with a bad connection.
- **Safari**: pinching on a trackpad zooms racks and 3D now, not the whole page. On an iPhone or iPad a pinch on the network
  diagram no longer counts twice.

### Fixed

- A safe copy keeps an open wall frame open.

## [0.10.0] - 2026-12-25

### Rooms

- **What was called an area is now a room**, everywhere. Command search still finds "area".
- **A room holds as many racks as you like.** Press the plus beside its name. **Add a rack** asks which room,
  adds several at once with names that count on, and takes ready-made racks too. Gear dropped
  on an empty room gets a rack. Racks can be copied and pasted into a room.
- **Pick several racks** with Shift, Ctrl or a box, and drag them to another room, send them there, make a room
  of them, copy or delete them.
- **Each room has a menu** (right-click, or the three dots) and details, by mouse, keyboard and touch: rename it in place,
  give it a colour, a note and a building, move it along the row, duplicate it, merge it into another, delete it.
- **Deleting a room asks what becomes of its racks**: keep them without a room, move them to another, or delete
  them with their gear. It names what else is there. Undo brings all of it back.
- **An empty room stays** until you delete it, on screen and in the file, also before there is any rack.
- **A list of all rooms** with racks, space, power, weight, cables and note, with a field to find one among many.
- Racks in **rows** of a room stand row by row, with the row's name under them, on screen and on drawings.
- Three new examples with several racks in one room: a server room with three racks, a building with two
  cabinets on each floor, and two halls with rows.

### Changed

- **Compare versions** lists rooms and other places that were added, removed or changed.
- The row zooms out further, so that many rooms fit side by side.
- A cloned rack is named by counting on, and no longer takes the addresses, serial numbers, asset tags and place on
  the diagram of the first with it.

### Fixed

- Choosing another area in the details of a rack could move whole areas about in the row.
- The panels in a cloned rack lost the connection between their front and rear ports.
- A deleted rack that came back with undo could stand in another place in the row.
- Gear with a place of its own stayed behind when its rack moved to another room.

## [0.9.1] - 2026-12-24

### Fixed

- After you call off dragging a rack with <kbd>Escape</kbd>, letting go of the mouse no longer
  opens that rack.

## [0.9.0] - 2026-12-24

### Racks on a wall

- **On the floor or on a wall** is a clear choice when you add a rack and in its details. **+ Rack** opens
  a window with the usual sizes, now also 9U, 15U and 18U and an open 12U wall frame.
- A wall rack hangs on a drawn wall above the floor line, to scale beside floor racks: in the row,
  the single rack, 3D and every export. Racks of different heights now stand on one floor.
- New suggestions for gear that is too deep or too heavy for a wall cabinet, that is mounted behind one,
  and for a wall whose limit is not known.

### Areas

- **Racks are grouped by the room they are in.** Make and name an area with **+ Area**, or by dragging
  a rack to **New area**. Drag racks between areas by their names, and look at one area alone. An area is a
  room under Locations, so projects with places for their racks show their areas at once.
- **Cables between areas** are shown leaving one and arriving in the other, with the far rack and area. NexMap
  doesn't guess their length: it asks, or says that it is not known. Estimated lengths go when a rack moves to
  another area. Lengths you typed stay.
- In 3D, areas are rooms side by side.
- **Export handoff** has a section for each area with its racks, space, power, weight, note and cables to the
  others. Drawings, lists and labels can cover **one area**. The documentation has a part for each area.
- Five new examples with several racks and areas: a small company, an office on two floors, a shop, a
  school and a warehouse.

### Changed

- The names of racks in the row can be read at any zoom, and racks can be dragged by them.
- **Compare versions** lists a rack that moved to another place.
- Nothing in a project changes until you change it. The file format is the same, and older versions open
  the files.

### Fixed

- The weight under a rack no longer has a long row of decimals.

## [0.8.0] - 2026-12-24

### Racks and network diagrams are two equal designers

- **New asks what you want to design**: a network diagram, racks, or both. Racks start from an
  empty rack of the size you pick or a ready-made one. **Both** makes one project with a rack and
  with its network gear on a diagram.
- The launch screen has ready-made racks beside the ready-made networks, and **Design both**.
- A project that is only racks stays that way. No offers to put gear on a diagram, no network
  checks, commands, shortcuts or configurations until you press **Add a network diagram**. A
  project that is only a diagram has **Add racks** in the same place.
- A project opens in the designer you last used it in, otherwise in the one it is about. NexMap works
  that out from the contents. The file format is unchanged.
- The Rack Designer sets a rack's height, depth and place, which needed the Network Designer before,
  and has **Compare versions**. The documentation of a project without a diagram is about its racks.
- Projects with both sides behave as before, and everything that joins them is still there.

### Tabs and recovery

- **Different projects can be edited in different tabs.** Only the same project in a second tab is
  view-only, and that tab can start or open another one. It takes over with the latest autosave when
  the first tab lets the project go. A tab that still runs an older version is kept apart safely.
- **Every autosaved project is offered for recovery**, not only the newest, with what it holds and
  whether a file has it. **Start fresh** deletes nothing, and Discard asks once more.
  **More → Autosaved projects…** shows the list at any time.
- Two tabs that close at the same moment no longer overwrite each other's last change.
- After picking the Rack Designer on the launch screen, unsaved work from last time is offered too.
- Opening an older file of a project with unsaved work from another session always asks first, also
  after that work was left alone at launch.

### Added

- **Place** for racks and devices: put them in any site, building, floor or room. **Inside** moves a
  location into another one.
- **Join front and rear ports** of a patch panel, so that cable paths run through it.
- **Price (USD)** for a device, or several at once, for the bill of materials.
- Saved views can be renamed.

### Fixed

- **Exports leave out hidden layers**, with a choice to include them. They used to be drawn.
- **Names of zones can be read** on every zone colour, on the canvas and in every export, flat, in 3D
  and as a blueprint. Links no longer run through them.
- The ready-made 48-port 1U patch panel no longer gets a warning once its ports are joined, and the
  warning for panels that are too full names the right height.
- A line of the bill of materials showed a total although some of its devices had no price.
- A UPS on a network without racks no longer gets a note about rack gear.

## [0.7.1] - 2026-12-24

### Fixed

- **Ports whose plugs don't fit can't be joined any more.** Power with network, two outlets, a C13
  with a C20, RJ45 with a fibre socket or a QSFP port: dragging, moving a plug, filling a run, the
  connect window, patching from the topology and the ports named on a link all refuse them and say
  why. Ports that don't fit are dimmed while you hold a cable. A port NexMap can't tell apart fits
  everything.
- Projects and imports that hold such a cable open unchanged. The checks and the import's report
  point it out. SFP ports no longer give a "Media mismatch" beside RJ45 or fibre.
- After **Recover**, New and Open ask before they replace the recovered work.
- <kbd>Ctrl</kbd>+<kbd>E</kbd> in the Rack Designer opens the export of the racks.
- <kbd>?</kbd> and <kbd>Ctrl</kbd>+<kbd>E</kbd> on the launch screen no longer open a window later,
  inside the designer.
- Converting racks to sites again uses the site of that name instead of making a second one.
- The library's search finds devices by their full name too, such as "access point".
- The shortcuts window lists the tools, grouping, order and arrow keys, and the command palette
  shows Alt instead of a Mac symbol on Windows and Linux.
- Port fields in the Inspector and the export's file name follow the dark theme.

### Added

- **Read the guide**: the shortcuts window and About link to the user guide at
  [nexmap.xyz/docs/web](https://nexmap.xyz/docs/web/).

### Documentation

- The user guide is rewritten and covers the whole app: every device, command, setting, check,
  rule, import and export, with pictures in light and dark. A test keeps it complete.

## [0.7.0] - 2026-12-24

NexMap for the web has a new address, **[nexmap.xyz/app](https://nexmap.xyz/app/)**, and a new
home, [NetBlueprints/nexmap-web](https://github.com/NetBlueprints/nexmap-web). The website at
[nexmap.xyz](https://nexmap.xyz/) presents it together with the new
[desktop app](https://github.com/NetBlueprints/nexmap).

### Moved

- Your projects, version history and settings are still there: they stay in your browser and need
  no steps from you. Offline use carries over, and an installed NexMap opens the new address.
- The service worker looks after `/app/` only. The one that ran at `/` retires itself, so nobody is
  left with an old copy of the app.
- The build can be served from any folder (`NEXMAP_BASE`), and each version is published as a
  release with a checksum.

### Web and desktop projects are separate

- Files say which app made them (`madeWith`). A file from the desktop app is not opened, imported,
  compared or recovered here; NexMap says why and links to the desktop app. Files from earlier
  versions open as before, and the format's version is unchanged.
- Opening a damaged password-protected file from the launch screen says so. It used to do nothing.

### Since 0.6.2

Two big pushes land together: the **NexMap Deck** — a reimagined, command-first
entry experience with a dark-first design-system restyle — and the **living
canvas**, where the diagram itself now reads as a live, breathing network from
the cables down to the hardware, with a user control to dial the motion.

### Security

- **Password-protected files** (More, Protect with password). The saved `.nexmap` is encrypted on
  your computer with AES-256-GCM and a key stretched from your password (PBKDF2, 600,000 rounds).
  Saving keeps the protection. There is no recovery for a lost password.
- **Share a safe copy** (More menu). The same network with its identity removed: names, IP
  addresses, serials, owners, circuit IDs, notes and pictures. Subnets still match up, so a vendor
  can still help. As a NexMap file, a picture or a PDF.
- NexMap asks the browser to keep its autosaves and version history. Until now a browser was free
  to delete them when the disk ran low. Settings shows whether it agreed.
- A crafted project file could place a script in an exported SVG. Device types are now checked on
  open and escaped in every export.
- Cable, power-cord and power-strip CSVs no longer let a name run as a spreadsheet formula.
- A damaged file that fails to open leaves the open project and its file untouched. Before, the
  next Save could write the damaged content over it.
- Opening another copy of a project with unsaved work from last time asks about that work first.
- Files with absurd sizes or wrongly typed fields open with a repair notice instead of freezing.
- Exported documentation pages forbid scripts and network access.

### Fixed

- Select all, box select and lasso leave hidden layers alone, so a following Delete can't remove
  things you can't see.
- The command palette runs the highlighted command, always. Pressing Enter right after typing, or
  just as an autosave finished, could run a different one or nothing.
- Copies of a device keep everything about the hardware (power, depth, description, size) and no
  longer take the original's rack slot, serial number or asset tag.
- **Stress-test tells the truth about the internet.** Where an ISP, modem or internet gateway is
  drawn, only that counts as a way out. Failing the only ISP used to read "Holding".
- **Copies keep their cabling.** Duplicate and copy-paste bring the links between the copied devices,
  with ports and bends, give each copy the next free name, and leave IP addresses behind.
- Double-clicking a device's name renames it again.
- "Resolve" on a duplicate IP says when it needs a subnet first, instead of "no duplicates".
- Opening a second file fits it to the screen.
- NexText `A - B` draws no arrow.
- "Add router" in the command palette connects only to a device you selected, and says so.
- Right-clicking a selected link always opens the link menu.
- The HTML viewer opens with the whole diagram in view.
- Printed documentation no longer splits short words, skips empty columns and turns wide tables
  sideways. Its VLAN table counts the connections that carry each VLAN.
- Shortcut hints show Ctrl instead of ⌘ outside a Mac.

### Changed

- Build and test tools updated to current major versions (Vite 8, Vitest 5): no known vulnerabilities
  left in any dependency.
- Click a library device to add it. The double-click picker filters as you type, and a new text note
  takes your typing straight away.
- NexText places new devices with the internet or firewall on top and one row per hop.
- Links CSV reads and writes VLANs, mode, port-channel and circuit ID, and the import preview names
  columns it can't use.
- Rules match a device's type when it has no role: "every switch connects to at least 2 routers".
- On a phone the selection toolbar shows only what applies, Delete first.

### Added

- **From rack to network diagram in one click.** Open a project built in the rack designer in the
  network designer, and NexMap offers to add its gear: arranged from the edge down, and connected the
  way it is cabled, traced through patch panels, with port names. Power gear, panels and cable
  managers stay in the rack. Before, everything lay in one pile far off the canvas and threw off
  Fit to screen, the minimap and exports.
- **Edit many at once.** Select several devices or connections and set vendor, model, role, status,
  location, owner, VLANs, bandwidth or routing on all of them, in one undo step.
- **An install packet you can build from.** Rack PDFs give each rack face a page of its own, then the
  cable and power tables at a readable size, rack by rack, with headings on every page.
- **PDFs you can read.** A big design can print at a readable size over several sheets with an
  index, or as one page for each zone or site, listing which page every outgoing connection
  continues on. NexMap picks what suits the design. A4, Letter and A3, portrait or landscape.
- **Unplaced gear** in the rack library: gear you unmount, or that a deleted rack leaves behind,
  stays listed and can be placed, dragged back in or deleted.
- **Rename, cap or delete a rack** in the rack designer: select nothing and the inspector shows the
  rack. Deleting one keeps its gear, and one undo restores both.
- **Find** in the rack designer counts its matches ("1 of 3") and jumps with Enter and Shift+Enter,
  in the row and the single rack.
- The command palette has the rack toolbar's actions, such as Export handoff and Cable tool.
- **A line per VLAN.** Pick the VLANs a connection carries from your own list, tick "One line per
  VLAN", and a firewall-to-switch trunk becomes one colored, named line for each. Lines stay side
  by side and labels never overlap; every label sits on its line or points to it with a dot, so
  it still reads in black and white. VLAN colors can be set in the VLANs tab.
- **Connections drawn as cables**: a jacket with a highlight, plugs and slim arrowheads that stop
  at the device, clean crossings, rounded bends, a curved style, and traffic pulses with a tail.
- Labels find a clear spot by themselves, or go where you put them (Inspector, Label position).
  Right-click a connection to change its style, or give every connection the same look.
- **Color by VLAN, subnet, site, status or vendor.** Tints the network diagram, with a legend you
  can point at or click to pick out groups. Works in flat, 3D and blueprint views, can be included
  in exports, and never changes the project.
- **Path check on the canvas.** Pick both ends by clicking devices and see the route drawn with
  numbered hops.
- **Version history** (More menu or Alt/Option+H). Name versions, see what changed, compare,
  restore, or save one as a file. NexMap also keeps automatic versions while you edit and before
  big changes. Restoring keeps your current design first and can be undone. Versions stay in this
  browser, never in the file.
- **Device configs.** Starter configurations from the design for Cisco IOS/IOS-XE, Arista EOS,
  Junos, Aruba AOS-CX, MikroTik RouterOS and Linux netplan. Missing data is marked TODO, never
  invented. Copy one, or download all as a ZIP. Review before use.
- **Print labels** for cables (both ends), devices and patch-panel ports: Avery sheets, 9-24 mm
  tape or your own measured sheet, fold-around flags, optional plain-text QR codes, true-size PDF.
- **Paste switch output into an existing design.** Interface status, VLANs, addresses, MAC tables,
  inventory, version and running configuration (Cisco IOS, IOS-XE, NX-OS, Arista). NexMap matches
  the devices and shows what is new, changed or in conflict before anything is applied.
- **Import Visio drawings (`.vsdx`).** Choose pages, check what each shape becomes, and keep the
  layout, links, frames and notes.
- **Settings, reorganised and much larger.** System theme, accent color with guaranteed contrast,
  density, text size, grid style, snap, label size, what device cards show, default link style,
  minimap, zoom speed and direction, volume; export and import as a file. Opens with Ctrl/Cmd+comma.
- **Dedicated faceplates** for spine switches, GPU servers, blade chassis, NAS, tape libraries,
  console servers, PSU shelves, KVM drawers, fibre, brush and blank panels, and shelves, in 2D, 3D
  and exports. SFP, QSFP and 10G+ ports draw as cages; fibre panels show colored LC couplers.
- Ports have a Notes field in the inspector.
- Gear set to a known model gets that model's real port names (`ge-0/0/0` on a Juniper, `Ethernet1`
  on an Arista), so its generated config works. Names you typed are never changed.
- **Hands-on cabling.** Ports are magnetic: let go near one, or anywhere on a device,
  and the cable lands. Taken ports look taken before you drop, and refuse out loud. Pull
  a plug out of a taken port to move it, or drop it in open space to unplug. One pure
  rule set (`rack/portSnap.ts`) drives the single-rack, row and 3D views.
- **Cable tool (`C` in the rack designer).** Device to device at any zoom, by drag or two
  clicks; free ports are chosen in order. After each run, **Next pair** repeats it and
  **Fill N more** cables the rest of both devices as one undo.
- **Place gear in the row and 3D views.** Drag from the library, or click it and then a rack.
  A ghost shows the slot it will take, snapping to the nearest free one.
- **Move gear anywhere.** Drag the selected device to a new slot in 3D, or any device within or
  between racks in the row view. Its cables stay connected.
- **Collapsible side panels** in the rack designer, for more canvas on a laptop.
- **3D rack view.** Orbit the real racks: same faceplates, same ports, same cabling.
  three.js is lazy-loaded and frames are drawn only when something changes.
- **Sounds and effects**, on one switch (top bar, Settings, `Ctrl/Cmd+K`). Sounds are
  synthesised locally, so there are no audio files. Reduced motion still wins for motion.
- **Magnetic links on the network canvas**, with bigger connect handles and a cable that
  follows the pointer after the first click.
- **Real hardware, not icons.** All 35 device types are now modelled and ray-traced in
  Blender, with one angle for 2D and one for 3D (`scripts/device-renders`). Used on the
  canvas, in the palette and menus, on the start screen, and in every export.
- **Realistic 2D faceplates.** Keyed jacks with contacts, perforated vents, bladed fans, drive
  caddies, SFP cages, rack ears and cage-nut rails, from one kit (`rack/faceParts.ts`) shared by
  the canvas, exports and 3D. Model names fit, and cables end in real plugs.
- **Detailed 3D racks.** Recessed jacks with contacts, SFP cages, drive caddies, handles,
  square-hole rails, dressed cables, and link lights that follow the cabling.
- **Location hierarchy (schema v8).** A site → building → floor → room → row
  tree. Racks and devices point at a location, so every port has a
  fully-qualified address like `HQ/28/RK001/SW01/Gi1/0/13`. Paths are DERIVED on
  every read, never stored, so renaming a room can't leave a stale copy behind.
  Traversal is cycle-safe and depth-capped: a corrupt or hand-edited file
  degrades to a marked partial path instead of hanging the UI.
- **Locations navigator.** A tree in the left sidebar; clicking a row selects
  everything placed there. Adding a child defaults to the next rung down.
  Deleting a location that still holds anything is REFUSED with a count of what
  is inside — never cascaded, so a subtree can't be lost to one click.
- **Legacy site conversion.** One undoable step turns free-text `Rack.site`
  values into real site locations, deduping case-insensitively. Never clobbers a
  rack that already has a location, and never clears the original text.
- **Multi-hop cable tracing.** Patch-panel front/rear ports can be wired through
  to each other (`Interface.throughTo`), and a trace walks cable → pass-through →
  cable to the far end. It always reports WHY it stopped — terminated, un-patched,
  looped, ambiguous, or depth-capped — because a trace that looks complete when it
  isn't is worse than no trace. Only patch panels are treated as pass-through.
- **Port inspector scope.** A third inspector level below Rack and Device: name,
  media, speed, access VLAN, face, a jump to the coupled port, and the full
  physical path. Clicking any hop navigates to that port.
- **Bulk pass-through pairing.** Wires a whole patch panel's faces together in
  one undoable edit, mirroring front-only panels into new rear ports. Idempotent.
- **Cabling panel.** Compares the DESIGNED topology against the PATCHED cabling
  and reports the delta: documented-and-patched, designed-but-not-cabled, and
  cabled-but-undocumented, plus cables that are part of no complete circuit. Only
  links whose both endpoints are rack-mounted are in scope, so a diagram drawn
  without racks reports nothing rather than flagging every link.
- **Focus dimming.** Selecting anything demotes everything else in both
  designers. A link stays lit when either endpoint is selected, since those links
  are what make the selection meaningful.
- **Zoom-tiered rack canvas.** The row view now draws rack outlines when zoomed
  out, faceplates at mid zoom, and individual ports up close, with separate
  enter/exit thresholds per boundary so the drawing can't flicker while you rest
  at one. Port hit-testing is suppressed — not merely hidden — below the port
  tier, so a device drag at low zoom can never become a stray cable.
- **Inline port cabling in the row view.** Drag jack to jack across the whole row
  without drilling into a single rack.
- **Path check: can A reach B?** A new bottom-panel tab traces the way from
  one device to another, hop by hop, and says what would stop it: no cabled
  path, different subnets with no router between them, a missing or unassigned
  gateway, or a VLAN that changes with no router in between. It also counts
  independent paths, and "Show on canvas" selects the route. It's a design
  check on what you drew, not a simulation: NexMap has no routing tables or
  firewall rules, and says so.
- **Subnet calculator.** Work out a range's mask, first and last host and size;
  split a network into equal parts; or plan by size (VLSM): say how many
  devices each network needs and NexMap fits them largest-first around the
  subnets you already have. Results go into the IP plan in one undo step.
- **Import by pasting command output.** No scanner needed: paste what your
  switches and routers print for `show cdp neighbors`, `show lldp neighbors`
  (brief or detail) or an ARP table (Cisco, Linux, Windows, macOS) and NexMap
  builds the devices, ports and links. Several devices' output in one paste is
  joined into one topology; links known only from ARP are marked as inferred.
- **Compare with another version.** Open an older save or a colleague's copy
  and see what's different from the design on screen: devices, links, subnets,
  VLANs, racks, cables, notes and rules that were added, removed or changed,
  field by field. Click a change to jump to it; save the change log as
  Markdown or CSV. Nothing in the open design changes.
- **Network documentation in one click.** Export an as-built document as a
  self-contained HTML page (prints cleanly, works offline, diagram included) or
  as Markdown: summary, risks, inventory, IP plan with every address in use,
  VLANs, connections, per-device port maps, rack elevations, findings and
  declared rules. The ZIP package now includes both.
- **NexText edits your design instead of replacing it.** Apply now syncs the text
  with what you have: devices keep their position, rack slot, ports and cables,
  two devices with the same name stay separate, and notes, shapes and racks are
  never touched. Unchanged text says "No changes"; removing a line asks first
  and names what goes with it; locked devices are kept. Names with `#`, quotes
  or backslashes survive the round trip. (#85, #88)
- **Stress-test is its own mode.** While Flow is on, clicks always pull the
  device you clicked — at any zoom and in the isometric view — and nothing can
  be edited or deleted by accident. (#87)
- **Rack designer on narrow windows.** Below 900px the library, rack and
  inspector show one at a time behind a bottom tab bar, so every control is
  reachable down to phone width. (#89)
- **Passive rack gear isn't a network problem.** PDUs, cable managers, patch
  panels and blanks are no longer reported as disconnected devices; a device's
  "Network role" can be set by hand. (#91)
- **Auto-layout by site.** Lays out each Location as its own block. (#90)
- **Small, sharp PDFs.** A large diagram that used to export as a 182 MB PDF now
  comes out under 1 MB, with a warning when labels would print too small. (#86)
- **Safer files in and out.** A crafted file can no longer make an exported SVG
  or HTML page contact an outside address or run script; damaged files are
  refused cleanly, and any repair made while opening is shown. (#72, #78)
- **Fewer dead ends.** The start gallery gets out of the way once you build
  anything, a crashed panel offers "Try again" and "Save a copy" instead of a
  blank page, unreadable files and bad CSV VLAN ids say so, and the command
  palette works with screen readers. (#69, #70, #73, #74, #76, #83)
- **A new logo: the routed N.** The letter N drawn as one network cable through
  two nodes, with a signal on the link. It's the app icon, the favicon, the
  home-screen icon and the link preview, and in the app the cable draws itself
  in and the signal travels along it (still under reduced motion). The brand
  guide and every asset live in `docs/brand/`.
- **A user guide anyone can follow.** The README now explains NexMap in plain
  language with real screenshots, and `docs/guide/` walks through getting
  started, both designers, checking a design, import/export, saving and
  privacy, shortcuts, a glossary of networking terms and an FAQ.
- **Findings open the field to fix.** Click a validation finding, or Tab to it and
  press Enter. A bad subnet CIDR or gateway opens the IP Plan with that field
  focused and marked until it's fixed. A duplicate IP lists every device and port
  that holds it and takes you to the exact address field. (#45)
- **Stress-test: pick what "reachable" means.** Flow shows which destination its
  verdict is about ("any exit: ISP, R1") and lets you pick one ISP, gateway or
  device. Its line splits failed, newly unreachable and already-disconnected
  devices. (#46)
- **NexMap tells you when it's ready offline.** The first visit caches the whole
  app, both designers and every exporter included, and says "NexMap is ready to
  work offline" once it has. (#21)
- **Copied devices paste into a spreadsheet.** Copying devices on the canvas puts
  them on the system clipboard as an inventory CSV; pasting back onto the canvas
  still brings the full devices, links and all. (#52)

- **Gear that looks like gear.** Every canvas node is redrawn as a product render
  of the real hardware: anodized and brushed metal, glass screens, RJ45 jacks with
  link lights, drive caddies, rubber antennas, lit from one direction. Cloud
  objects get physical stand-ins in the same light (a frosted-glass VPC, a chrome
  padlock, a steel bucket). The family color survives as a bezel stripe, LED ring
  or badge, so diagrams stay color-coded. The 3D view uses the same finishes. The
  icons share their gradients per document, so a 1,000-node diagram carries one
  set of definitions, not a thousand.
- **Five new node types:** laptop, IP phone, mobile, modem and NAS, with art in
  every view (2D, 3D, blueprint), NexText words (`laptop`, `phone`, `mobile`,
  `modem`, `nas`) and library entries. A modem counts as the network edge for the
  failure lens when no ISP is drawn. The home templates use them in place of
  stand-ins: laptops are laptops, a NAS is a NAS, and the apartment's modem is a
  modem. A NAS offers the storage models in the catalog. Older builds draw them as
  a generic node.
- **Rack faceplates rebuilt from scratch.** Every unit sits between mounting ears
  with a captive screw per U. Switches have shielded RJ45s in banks of six, SFP+
  uplink cages, a console port and a mode button, and 10G+ ports draw as SFP
  cages. Servers have hot-swap SFF caddies, a power button and an intake grille.
  Storage has LFF carriers, and the UPS a backlit display and grille. Patch panels
  have keystones on a numbered write-on strip, with the model on the bottom rail;
  fibre panels have aqua LC duplex adapters. The rears show what the hot aisle
  does: PCIe slots and onboard I/O on servers, stacked controllers on arrays, a fan
  wall and I/O modules on blade chassis. The cabinet has square-hole EIA posts
  (three cage-nut holes per U), side panels, a vented top cap and levelling feet.
- **New rack units:** spine switch (32× 100G), GPU server (4U), 1U NAS, tape
  library, KVM console drawer, 48-port fibre enclosure and brush panel, plus real
  faceplates for blade chassis, PSU shelves, shelves and blanking panels.
- **The UPS behind each feed.** A rack UPS's Power tab says which feed it backs
  and takes its output rating in watts (nameplate W, not VA). The feed's load,
  normal and if the other feed fails, is checked against it. Smart suggestions
  warn when a UPS is over its rating or would overload on failover. The failure
  view, verdicts and each unit's fate count an overloaded UPS as taking its whole
  feed down, and the power-strips table and CSV list each UPS-backed feed. Three
  catalog UPSes carry their published output (Eaton 5PX 3000, CyberPower
  OR1500LCDRM1U and OR600ERM1U; sources in docs/CATALOG-UPS.md). The APC SRT 2200
  doesn't, since its watts depend on the voltage variant. A pasted "UPS
  3000VA/2700W" line sets the rating from the W figure. The enterprise templates'
  ups-b now backs feed B. A UPS without a rating, or on both feeds, isn't checked.
- **Each unit's fate on its Power tab.** In either rack view, a selected unit's Power
  tab says what happens to it when each feed fails: "stays up on PDU 2", or "loses
  power" and why (single-corded, no PDU or no free outlet on the other feed, or its
  strip trips). A PDU says it goes down with its feed, or holds or trips under the
  load shifted onto it ("trips: 2.40 kW on 2.08 kW").
- **Power strips in the install packet.** Under the power cords, a **Power strips**
  table lists every PDU with its rating, its load now and if the other feed fails
  (with the percent of its rating), and a status: over its rating, trips if the
  other feed fails, past 80% then, ok, or no rating. The two "If feed A/B fails"
  verdicts print under it. The same rows export as a "Power strips" CSV from the
  export drawer.
- **Fail a feed and see what goes dark.** Row view's Color menu has "If feed A
  fails" and "If feed B fails". Every unit that would lose power turns red: single-
  corded gear on the failed feed, dual-corded gear whose other cord has no PDU or no
  free outlet, and gear on a surviving strip that trips under the shifted load
  (orange). The failed feed's strips go grey and everything that stays up green, with
  a one-line verdict above the legend ("If feed A fails: 4 units lose power (1
  single-corded, 3 on a tripped strip) · PDU 2 trips"). A rack with no PDU drawn is
  judged by feed alone; a strip with no rating never trips. A unit with no live cord
  even with both feeds up is reported as having no power now, not as lost to the
  failure, and a dual-corded unit with one cord unplugged loads its other strip with
  its full draw.
- **PDU ratings and the failover check.** A PDU's Power tab takes its rating
  (amps × volts, and a Circuit choice: single-phase, or three-phase with line-to-line
  volts, rated √3 × A × V) and shows its load: normal, and what it carries if
  the other feed fails, when every dual-corded unit shifts its full draw onto it.
  Smart suggestions warn when a strip is over its rating, when it would trip if the
  other feed failed, and note when it would run past 80% then. A strip that trips on
  failover also becomes the rack's redundancy risk in the health score. A pasted
  parts-list line like "2x PDU 30A 208V" (or "… 3-phase") sets the rating; nothing is filled in by
  default, and a strip without a rating isn't checked. The inspector's A/B feed
  line now totals the selected unit's rack rather than every rack.
- **Power cords in the install packet.** The install packet (PDF or PNG, and the
  "Diagram + cable table" export) now has a **Power cords** table under the
  connections: rack, device, U, feed, PDU and outlet for every cord. Only racks with
  at least one PDU appear in it.
- **Power-cord plan.** NexMap now works out which PDU outlet each unit's power
  cord plugs into: one cord for single-corded gear, one on each feed for
  dual-corded gear. Each cord takes the free outlet on its feed nearest the unit's
  height, filling from the top of the rack down. Select a unit and its Power tab
  shows "Plugs into: Feed A pdu-a · C13-3"; select a PDU and it lists every outlet
  and what plugs into it, with free ones marked. The export drawer's cable schedule
  gains a **Power cords** CSV (rack, device, U, feed, PDU, outlet). A cord whose feed
  has no free outlet is listed as "no free outlet", never doubled up. The plan is
  worked out from the rack each time and isn't saved in the file.
- **PDUs know which power feed they're on.** A new PDU takes the feed its rack
  doesn't have yet, so the first is A and the second B. That holds whether you place
  it, paste it from a parts list, or get it from a template. The strip shows its feed
  letter, and the Power tab offers a PDU only Feed A or B (a strip can't be
  dual-corded). In racks that have at least one PDU, the panel now warns
  about two things. "No PDU on feed B" fires when gear needs a cord on a feed that
  no PDU in the rack is on. "Feed A is short of outlets" fires when a feed has more
  cords than outlets on its PDUs. Each warning has an **Add PDU** button that puts a
  PDU on that feed in a free rail channel. A dual-corded unit counts one cord on each
  feed; patch panels, blanking panels, cable managers and rack UPSes count none. A
  new **full-height PDU** (24 outlets) is in the library, and a parts-list line like
  "full height PDU" or "vertical PDU" mounts it. The two redundant enterprise
  templates now cord every unit into both feeds from full-height A and B PDUs, so
  they open with no power warnings. The 24U server-room template uses a full-height
  PDU too.
- **Two rail channels per rack face.** Each face of a rack now has a left and a
  right 0U channel, and two rail items only collide when they share a channel and
  their U ranges overlap. Two PDUs fit on the rear as an A feed and a B feed, and
  short strips can stack in one channel. When you place a rail item, the toolbar
  offers Auto (right channel, then left), L or R. A pasted parts list fills the rear
  right and left channels first, then the front ones, and only stacks once every
  channel is in use. The rack inspector shows a rail item's position as
  "U15–20 · rear rail · right channel". Rail items in older files keep their place
  in the right channel.
- **Vertical cable managers.** A new "Vertical cable manager (0U)" in the rack
  library runs the full height of the rail it's placed on. It also mounts from a
  pasted parts list ("vertical cable manager"), ahead of any PDUs. Cable routes now
  include the vertical run, e.g. "cm-01 (U22) → Vertical manager 1 (U1–42) →
  cm-02 (U35)". A cord that stays inside one horizontal manager doesn't use the
  vertical run, and a cross-rack cord goes up each rack's vertical manager. Gear
  beside a vertical manager counts as dressed, so it no longer gets "Dense gear
  without a cable manager". The schedule shows how many cords each vertical manager
  carries. It never warns that one is over capacity: that depends on the
  manager's width and depth, and vendors publish it only through sizing
  calculators. The rack inspector's Hardware tab gains an **Accessory** field, so
  any generic unit can be marked as a cable manager, or unmarked even when its name
  reads like one ("cm-01").
- **Real datasheet depths for the hardware catalog.** Every rack-mount model now
  carries the installed depth from its vendor's datasheet, with sources listed in
  `docs/CATALOG-DEPTHS.md`. Applying a model in the inspector, pasting a parts list
  or placing a rack template brings that depth along. Depth-fit can now catch a
  758 mm PowerEdge R750 pasted into a 400 mm wall cabinet the moment it lands,
  instead of only after someone types the depth in. The model picker shows each
  depth ("2U · 4p · 1100W · 28kg · 758mm deep"). A rack with a depth now says when
  some of its full-depth gear records none ("Depth not checked for 3 units"), so
  silence can't pass for "fits". When those units name a catalog model, **Fill
  depths** stamps their datasheet figures in one ⌘Z, and never overwrites a depth
  someone entered. Four short-depth models were added for shallow cabinets:
  - Synology RS422+
  - Supermicro SYS-5019D-FN8TP
  - Cisco Catalyst 9800-L
  - CyberPower OR600ERM1U
- **Blueprint view.** A third view style beside 2D and ISO: the sheet icon in the
  canvas toolbar, or "Blueprint view" in ⌘K. The diagram becomes a drafting sheet,
  with pale ink on blue paper, a fine drafting grid, line-drawn devices with corner
  registration ticks, and names lettered in mono caps. Zones become dashed
  outlines. Risky links keep their amber and red, because a drawing that hides a
  SPOF is worse than a plain one. Saved views remember it. In Export, "Blueprint
  sheet" adds a ruled border and a title block (project, date, scale NTS, node and
  link counts) in its own strip below the drawing.
- **An icon-system spec every skin is held to.** One 24-unit grid with a 2–22 live
  area, one pen per skin, three corner radii, one port size, and one silhouette per
  device type (`docs/ICON-SYSTEM.md`). A test measures the line, flat and
  blueprint art against it, so an icon that drifts fails CI. Writing it turned up a
  dozen line icons that disagreed with their flat versions; the UPS, for one, was a
  wide box in line art and a tower in flat. Those were redrawn to match.
- **Patch schedule from your topology.** Once gear is mounted, "Patch N from
  topology" in the cable schedule turns every link you drew between racked devices
  into a patch cable. It uses the ports a link names, or the first free ones.
  Labels run P-001, P-002 … and carry on after any you already have. Lengths are
  estimated from where the gear sits. It's one ⌘Z, and the banner says what it
  left alone: "Patched 16 links as P-001–P-016 — 1 link has an end outside a
  rack." A device with no free port is named, never double-patched, and links
  that already have a cable aren't patched twice.
- **Cable-management lanes.** Each cord is now routed through the horizontal cable
  manager nearest each end (same face, within 3U). The schedule shows the route
  ("via cm-02 (U35) → cm-01 (U40)"), and so do the CSV's new Route column and the
  exported cable table. Chips under the schedule show how full each manager is
  ("cm-01 U40 · 28/24"), at about 24 cords per U. Smart suggestions warn when a
  manager is over capacity, and when dense gear (12+ cords) has no manager near it.
  These are warnings, never blocks. Cable managers also draw as finger-duct bars
  now, not blanking panels. Managers in older designs are recognised by their stock
  names ("Cable manager 2", a template's "cm-01").
- **Paste a parts list into a rack.** "Parts list" in the rack designer's toolbar
  takes a quote, BOM or email, one item per line, and mounts it. Quantities like
  "2x", "× 2", "(2)", "qty 2" or a spreadsheet's Qty column work. A number that
  describes the item ("24 port switch", "MX204") is not read as a quantity. Named
  models (Cisco, Dell, HPE, APC …) get their real height, power, weight and ports
  from the catalog. Anything else is matched by what it is ("metered PDU",
  "1U cable manager", "core switch 10G"), and a "3U" on the line sets the height.
  Before anything changes, a preview shows where each unit lands, heaviest at the
  bottom: UPS, then compute, network, switches and patching, with rail PDUs on the
  rear channel. It fills around gear already in the rack and lists what won't fit
  and what it couldn't read; it never guesses. Mounting is one ⌘Z, and names
  follow a declared naming rule.
- **Rack depth-fit.** Racks and devices can record a depth in mm: "Depth (mm)" in a
  device's Power tab in the rack designer, and a Depth column in the Racks table.
  Cabinet presets come with a typical usable depth (42U enclosed ~900 mm, 24U
  ~550 mm, wall 12U ~400 mm, wall 6U ~300 mm); an open two-post rack has no depth
  limit. NexMap then **warns, never blocks**:
  - "Server-1 is 1000 mm deep; 42U fits 900 mm."
  - "PP-1 (500 mm) and PP-2 (450 mm) sit front and rear of the same U but need
    950 mm of 42U's 900 mm."

  These show in Validation, the rack's health score and Smart suggestions. Recorded
  depths also free up space: two short switches (say 450 + 400 mm in a 900 mm
  cabinet) can now share a U front and rear, which the designer used to refuse for
  any two full-depth units. Without depths recorded, nothing changes.
- **Edit a rack's power and weight caps.** The Racks table now has Power cap (W) and
  Weight cap (kg) columns, so the power and weight budget can actually be set up.
  Before, the caps existed but nothing in the app edited them. Blank clears a limit.
- **Carry your rules to the next design.** The Rules tab (and ⌘K) can save a
  design's rules as a small `.nexrules` file and load rules into another design,
  from a rules file or straight from any `.nexmap` design. Loading merges as one
  undo step: new rules are added, the same rule with another minimum takes the
  file's number, and nothing already declared is dropped. The banner says what
  happened: "Loaded 2 rules from “Site standard.nexrules”: 2 added — 1 not met."
  A file that isn't one, or a design with no rules, says so and changes nothing.
  Files are written with a download and read with the file picker; nothing leaves
  your machine.
- **⌘Z undoes rule changes too.** Declaring, retracting, tightening or locking in a
  rule is now an undo step, in the same history as your edits, so ⌘Z after "at
  least 3 firewalls" puts the rule back to 2. Since nothing on the canvas changes,
  the banner says which step it was: "Undid: Change At least 2 “firewall” to 3." /
  "Redid: …". A retracted rule comes back unchanged (same rule, same minimum).
  Opening another design clears these steps along with the rest of history.
- **Change a rule by saying it again.** With "At least 2 “firewall”" declared,
  typing "need at least 3 firewalls" in ⌘K offers "Change rule: At least 3
  “firewall” (was 2)" with its live preview ("1 short"). Choosing it changes the
  declared rule in place instead of adding a second one, and says "Tightened to …
  (was 2) — 1 short." Count and "connects to ≥N" rules also get small − / +
  buttons in the Rules tab (never below 1). Saying the same rule with the same
  number says it's already declared. Changing a rule's minimum is a rule change,
  so the edit guard doesn't later report it as "That edit broke …".
- **See your load-bearing devices on the canvas.** A device that a met rule can't
  lose (delete it and the rule breaks) gets a small accent column mark at its
  bottom-left, with a tooltip and screen-reader text ("holds up a declared rule").
  In a dual-firewall, dual-core design, the two firewalls and two cores are marked
  and the access switches aren't. Add a third firewall and those marks go, since no
  single firewall is load-bearing anymore. The mark sits in the opposite corner from
  the amber "breaks a rule" diamond, so a device can carry both.
- **Rule checks stay fast on big designs.** The single-point-of-failure scan now runs
  in one linear pass (articulation points against the egress set) instead of one
  failure simulation per device, with the same results; a randomized test checks it
  against the old method. "Held up by" answers most rules directly instead of
  re-checking everything per device. On 1,000 devices it takes about 55 ms, down
  from about 1.5 s. It's reused until a device's type, role or name, a link, or a
  rule changes, so dragging and re-addressing cost nothing. Above 1,000 devices the
  SPOF rule shows plain "met" instead of "held up by". The Inspector, the Rules tab
  and suggestions now refresh after each validation pass instead of on every drag
  frame and keystroke.
- **New devices follow your naming standard.** With "every firewall is named FW-#"
  declared, a firewall you add gets the next free standard name ("FW-4") instead of
  "Firewall 4". That covers dropping one on the canvas, quick-creating one from
  another device, "Add Firewall" in ⌘K, an added twin, Harden, Connect to internet
  (when ISPs have a standard) and Restore for count rules. A role standard covers
  twins of that role ("CORE-3"). Devices with no standard, or whose template
  Conductor can't fill in, keep the usual default name.
- **Naming rules: "every firewall is named FW-#".** A new rule kind for naming
  standards. In the template, `#` is a number and `*` is anything; the rest is
  literal and case-sensitive. Devices are picked by role or type, like count rules.
  You can say it in ⌘K ("every firewall is named FW-#", "name every switch SW-#",
  quotes for spaces: `"Core #"`) or pick "is named like" in the Rules tab. Offenders
  read "“Firewall 7” doesn't match “FW-#”". Restore renames them to the next free
  numbers in reading order (top to bottom, left to right): "Renamed 2 devices to
  fit “FW-#”: FW-2, FW-3." A template it can't fill in (a `*`, or more than one
  `#`) says so instead. Restore all names freshly added twins to the standard
  before the generic "every device is named" rule runs. Suggestions offer a
  template every device of a group already follows (FW-1, FW-2 → "FW-#"), but only
  in room left after the protective rules. Naming rules travel in rules files and
  appear in exports.
- **Quick fixes don't deepen a rule that's already broken.** A suggested cut now
  never removes an uplink a "connects to ≥N" rule is counting on. Before, when the
  guest's own link was locked, Conductor could suggest cutting an access switch's
  only core uplink, because dual-homing was "already broken". Apply all also
  leaves links on a locked layer alone, and that's now tested.
- **Apply every quick fix at once.** When more than one quick fix is on offer, the
  Rules tab shows "3 quick fixes for broken connectivity and isolation rules · Apply
  all", and ⌘K has "Apply all 3 rule fixes". Conductor plans them one at a time
  (cuts first, then uplinks), re-checking after each, so later fixes take earlier
  ones into account. It applies them as a single undo step and reports what it
  did: "Applied 3 fixes: cut Guest SW–C1; connected A1 to C2; connected A2 to C2.
  Every declared rule is met. ⌘Z undoes all of it." Links on a locked layer are
  left alone. When no fix exists, it says the broken rules need a choice Conductor
  won't make for you.
- **Fix broken rules from ⌘K and the Inspector too.** The same quick fixes as the
  Rules tab's why-list are now ⌘K commands ("Connect A2 to C2 · fixes Every
  “access” connects to ≥2 “core”", "Cut Guest SW–C1 · fixes No “guest” may reach
  “access”"). Selecting a device that breaks a rule shows its fix right under that
  rule in the Inspector. All three use one list and one action, so they always
  agree. Fixes are also planned together: suggested uplinks are chosen as if the
  suggested cuts were already made, so Conductor won't suggest wiring an access
  switch to the guest's core, which would let the guest back in after the cut.
- **See how a walled-off role gets through, and cut it from the why-list.** A
  broken "no guest may reach access" now names the route, not just the endpoint:
  "reaches “access” A1 via C1", in the Rules tab and in exports. The row offers
  "Cut Guest SW–C1": a link on that shortest path whose single cut separates them.
  It starts at the guest end, skips doubled links and cuts that leave another way
  round, and never offers a cut that would break another rule that holds now. The
  cut uses the same delete as the Delete key (locks, enforcement and the edit guard
  all apply), and ⌘Z puts the link back. Suggested uplinks for a connectivity rule
  are also now judged together, so two links that are each fine alone but break a
  rule together aren't both offered.
- **Fix a missing uplink from the why-list.** When "every access connects to ≥2
  core" is broken, each short switch in the why-list gets a "Connect to C2" button,
  one per missing uplink. It prefers the core with the fewest access switches
  already on it, and never suggests a link that would break another rule that
  holds now. For example, it won't suggest a core on the guest island when "no
  guest may reach access" is declared. Conductor only suggests; you click, and ⌘Z
  takes the link back. The delete preview also now counts only what Delete would
  really remove: locked devices and anything on a locked layer are left out, and it
  says so ("1 locked — Delete leaves it").
- **Preview what deleting a selection or a link would break.** Select several
  objects, or one link, and the Inspector's Rules group says what deleting them
  would do: "Deleting these breaks At least 1 “firewall” — 1 short — none of them
  alone holds it up; together they do." If the rule is enforced, it says the delete
  will be blocked. That "together" case is the one the single-device view can't
  show: a redundant pair where neither box alone is load-bearing. When nothing would
  break, it says so ("Deleting this link breaks no declared rule.").
- **You can see enforcement before you act, and it travels with your rules.**
  Selecting a device that holds up an enforced rule shows "Holds up At least 2
  “firewall” · enforced — deleting it would break the rule (1 short), so the delete
  will be blocked." On the canvas, its load-bearing mark gets a ring, and the
  tooltip and screen-reader text say a delete will be blocked. Saved rules files now
  record which rules are enforced, and loading rules (from a `.nexrules` file or a
  `.nexmap` design) enforces those here too, without un-enforcing anything you
  already enforce ("… 1 now enforced").
- **Enforce a rule, and Conductor holds the line.** Each declared rule in the Rules
  tab has a lock. While it's on, an edit that would break the rule is taken back
  as soon as it settles: "Blocked: that delete would break At least 2
  “firewall”, which is enforced. Stop enforcing it in the Rules tab to make this
  change." A field edit is judged when you leave the field, not keystroke by
  keystroke. The blocked edit is gone, not parked on the redo stack. Undo and redo
  are never blocked (they warn as before). Turning enforcement on or off is an undo
  step, a retracted rule stops being enforced, and the setting is saved with the
  design (older builds open the file and simply don't enforce).
- **VLAN rules see rack patch cables too.** A camera patched in the rack view into
  a VLAN 10 switch port now breaks "every camera is on VLAN 20", even with no link
  drawn on the canvas, and Restore retags that port. A port reached by both a link
  and a cable counts once. Every place rules are checked (Rules tab, Inspector, ⌘K
  preview, suggestions, CSV/HTML/PDF exports) now reads the same design, cables
  included, so they can't disagree.
- **VLAN rules check the switch port, not just the address.** A camera at
  10.20.0.10 patched into a VLAN 10 access port now breaks "every camera is on
  VLAN 20", with the reason "SW1 Gi0/3 is on VLAN 10". Conductor reads the far
  end's port VLAN, the device's own port VLAN, and a single VLAN typed on the
  link. Trunks and untagged ports are left alone. Restore retags the wrong ports to
  the rule's VLAN in the same undoable step as any re-addressing ("Retagged 1
  port to VLAN 20 (SW1 Gi0/3)."). Subnet rules still look only at the address.
- **Every edit is held to your rules, not just deletes.** Re-address a camera out
  of its VLAN, unplug an uplink, or undo a fix, and once the edit settles Conductor
  says what it broke: "That edit broke Every “camera” is on VLAN 20. ⌘Z puts it
  back." (after an undo: "⌘⇧Z puts it back"). It waits until you leave the field,
  so a half-typed IP doesn't set it off. The banner clears itself once the rule
  holds again. Declaring a rule that's already broken, or opening another design,
  isn't reported as an edit that broke it.
- **Rules can name a VLAN.** Say "every camera is on VLAN 20" in ⌘K, or pick
  "VLAN 20" as the target in the Rules tab. A device is on VLAN 20 when its
  management IP sits in any subnet tagged VLAN 20. The why reads "10.10.0.50 is in
  “Office” (VLAN 10), not VLAN 20". Restore re-addresses into the VLAN's subnet
  when it has exactly one; when it spans several, Conductor says so instead of
  guessing. "vlan20", "VLAN-20" and "VLAN 20" are the same rule. Suggestions offer
  a VLAN rule when a role is spread across several subnets that share one VLAN.
- **See which devices a rule depends on.** A met rule in the Rules tab now shows
  "held up by N" when some devices can't be lost without breaking it. Clicking it
  selects them on the canvas and lists what deleting each would leave ("FW1 · Delete
  it and the rule breaks (1 to fix)"). A rule with slack just says "met". It's the
  same check as the Inspector's "Holds up", run per device, so the two always agree.
- **See what a device means to your rules before you touch it.** Once the design
  declares rules, the Inspector gets a Rules group for the selected device. It lists
  the rules the device breaks (with the same reason as the Rules tab), and the rules
  it holds up: rules that are met now but would break without it ("Holds up At least
  2 “firewall” · delete it and the rule breaks (1 short)"). Deleting something that
  breaks a rule that held now says so: "That delete broke At least 2 “firewall”. ⌘Z
  puts it back." Both use the same evaluators as the Rules tab, so they can't
  disagree with it.
- **Conductor suggests rules from your design.** The Rules tab has a "Suggested
  from your design" list, and ⌘K has matching "Lock in rule: …" commands. They
  offer what the design already does, as rules to keep: "At least 2 “firewall”",
  "Every “access” connects to ≥2 “core”", "Every “camera” lives in “CCTV”", "No
  “guest” may reach “core”". Every suggestion is true right now (checked by the
  same evaluator the rules use), never already declared, and capped at eight, mixed
  across kinds so no one kind crowds out the rest. Uplinks are suggested pointing
  toward the edge (access → core, not core → access). One click declares it, so a
  later edit that breaks it gets flagged. Declaring or retracting a built-in rule
  now confirms in a toast, like authored rules do.
- **Count rules: "at least 2 firewalls".** Type it in ⌘K ("need at least 2 firewalls",
  "at least 3 core") or pick "exist (count)" in the Rules tab. A count matches a
  device's role or its type, so "firewalls" works with no roles set. When it's short,
  the rule says "1 short" (no device is to blame, so nothing is badged), and Restore
  adds copies of the best-connected one: same type and role, wired to the same
  neighbors, no IP. With nothing to copy yet, it says so instead of guessing.
  The CSV, HTML and PDF reports show the gap ("1 present, 1 short").
- **Redundant twins keep their role.** A twin of a "core" switch, from Add a
  redundant twin or Harden, is now a "core" too, so it counts toward your rules.
- **Shared designs carry their rules.** The standalone HTML export now has a Rules
  sidebar: the verdict ("1 of 4 rules met"), each rule marked ✓ or ✕, and every
  offender with its reason. Click a name and that device is ringed on the diagram;
  click again to clear it. The PDF export (and the PDF in the ZIP package) adds a
  rules page after the diagram. Both are checked against the whole design, and
  neither shows anything when no rules are declared.
- **Rule breakers are marked on the canvas.** A device that breaks a declared rule now
  carries a small amber diamond at its top-left corner. It appears and clears live as you
  edit: restore the camera placement rule and the cameras' marks disappear. It's
  deliberately unlike the red validation badge (different shape, mark, color and corner),
  so a device can carry both and each reads without relying on color. Hover says "Breaks a
  declared rule — see the Rules tab", and screen readers hear "…, breaks a declared rule".
  Works in both the flat and isometric views.
- **Export your rules as an audit trail: CSV · Rules.** A new export format writes every
  declared rule with its status. A met rule takes one row, and a broken one takes a row per
  offender, with the same reason the Rules panel shows: `Every “camera” lives in “CCTV”,
  placement, broken, Cam Lobby, 10.10.0.21 is in “Office”, not “CCTV”`. It's the
  evidence a design review or a regulated sign-off asks for, and it's produced entirely on
  your machine. Rules describe the whole design, so the report always checks the whole
  diagram (the dialog hides Scope for it), never a selection. A rule written by a newer
  NexMap is listed as "not checked", never as "met". Cells get the same spreadsheet-
  formula guard as the other CSVs. The **ZIP package** now includes `rules.csv` whenever
  the design declares rules.
- **Every broken rule says why, one line per offender.** Clicking a rule's "N to fix" still
  selects the offenders, and now also opens a short list under the rule. Each offender is
  named, with what about it breaks the rule: "Core SW: its failure cuts off 3 devices",
  "Cam Lobby: 10.10.0.21 is in “Office”, not “CCTV”", "Cam Dock: no management IP",
  "Guest Kiosk: reaches “internal” HR-DB", "acc-1: links to 1 of ≥2 “core”". Click one to
  focus it on the canvas. The reasons are recomputed from the same checks that flagged
  them, so they can't disagree with the count. Custom rules also join ⌘K's **Rules**
  group, so you can retract one by name ("retract guest") from the keyboard.
- **Declare a rule by saying it, in ⌘K.** Type the rule as a sentence and the palette
  offers it as the top result: "every camera lives in CCTV", "no guest may reach
  internal", "guests must not reach internal", "isolate guest from internal", "every
  access connects to at least 2 core". Enter declares it. The hint previews what it
  would do *before* you commit: "1 to fix", "met now", "already declared" (shown greyed
  out, so you can't add a duplicate), or "no “guests” devices yet" when no device carries
  that role (so a typo or a not-yet-used role doesn't read as "met"). It's a small,
  fixed grammar that runs locally (no model, no network) and either reads the sentence
  exactly or offers nothing. It never half-guesses a rule. Plurals resolve to a role
  the design already uses ("cameras" → "camera"), a subnet takes its real spelling
  ("cctv" → "CCTV"), and multi-word names go in "quotes".
- **Placement rules — "every camera lives in CCTV."** A third kind of custom rule pins a
  role to a subnet: "Every *camera* lives in *CCTV*", naming the subnet by its name or
  CIDR (with a datalist of the design's subnets). Conductor checks each device's
  management IP against the range live, and flags any that sit elsewhere or have no
  address yet. It's the addressing half of segmentation, next to isolation's wiring half.
  And it's the first custom rule Conductor can **restore**. Re-addressing into a named
  range is deterministic, so one click moves every offender to the next free host in that
  subnet, skipping the gateway and every address already in use, in one undoable step.
  "Restore all" runs placement before auto-address, so an unaddressed camera lands
  straight in CCTV instead of the first subnet. It refuses rather than guesses: when no
  subnet has that name, or two do, nothing moves and the rule says why. Only the
  management IP moves; ports keep their addresses. No schema bump is needed, because
  custom rules already round-trip unknown kinds.
- **Declarative invariants — the rules your design asserts about itself.** A new
  **Rules** tab turns Conductor from "fix what's wrong now" into "hold this design
  to what I declare." Where validation flags mistakes, an invariant is a *goal* you
  opt into — "No single point of failure," "Every device is addressed," "Every device
  is named," "Every subnet has a gateway" — and once declared, Conductor shows live,
  as you edit, whether the design still meets it. A declared rule reads **met** or
  shows how many objects break it, with one click to select them on the canvas. Add a
  redundant path and the no-SPOF rule goes green on its own; blank a name and the
  naming rule lights up. Each rule is a pure check composed from primitives NexMap
  already trusts (the failure-scan, addressing, gateway and naming logic), so a rule
  never claims more than the underlying check knows. And a violated rule isn't just
  flagged — it offers a one-click **Restore**: Conductor runs the fixer that owns the
  remedy (harden the single points of failure, auto-address the unaddressed devices,
  name the blank ones, adopt gateways), in one undoable step, then the rule re-checks
  and shows whatever it couldn't safely close. Declare "No single point of failure,"
  hit Restore, and watch Conductor twin the weak device and the rule go green. And the
  rules you declare now **travel with the design** (schema v6): they're written into the
  `.nexmap` file and the autosave draft, so reopening a project restores its rules and
  re-checks them against the diagram. The invariant list round-trips unknown ids too, so
  a rule from a newer build survives a trip through an older one. And when several
  declared rules are broken at once, a **Restore all** button brings the design into
  compliance in one move — Conductor runs the remedies in dependency order (harden the
  single points of failure first, then name and address the twins that creates, then
  adopt gateways), so a rule a fix momentarily breaks still gets mended in the same pass.
  And you can now **author your own rules** (schema v7): a "Custom rules" section lets you
  declare role-based connectivity — "Every *access* connects to ≥ *2* *core*" — straight
  from the design's own device roles, with a datalist of the roles already in use. Conductor
  checks it live as you wire things up (dual-home the access switch and it goes green), the
  rule is selectable to its offenders, and it travels with the `.nexmap` file like the
  built-ins. Rules come in two kinds: **connectivity** ("every access connects to ≥2 core")
  and **isolation** ("no *guest* may reach *internal*") — the segmentation check. Isolation
  is path-level: it flags any device that shares a connected fabric with a role it's supposed
  to be walled off from, so cutting the link that bridges them turns it green. That's the
  air-gap / separate-fabric test NexMap's local-first stance is built for; it checks wiring,
  not firewall or VLAN policy, so two roles meeting at a firewall still read as "can reach."
  These authored rules flag but don't auto-restore — Conductor won't invent (or cut) links.
  Rules are reachable by intent from ⌘K, too: a **Rules** group lets you declare or retract
  each built-in rule from the keyboard (the hint shows its live status — "not declared",
  "met", "2 to fix"), and when declared rules are broken, a "Restore N declared rules"
  command joins the Suggested section at the top.
- **⌘K search ranks what you typed first.** Searching used to return matches in list order,
  so a loose letter-by-letter match could beat an exact one — typing "restore" landed on
  "Add a redundant twin…" before "Restore 1 declared rule". Results are now ranked: label
  prefix, then word start, then anywhere in the label, then the hint, and loose
  in-order matches last.
- **Per-port IP addresses (schema v5).** Interfaces are now addressable, not just
  the device. Each port in the inspector has its own IP field with live validation
  and a one-click **Suggest** that pulls the next free host (preferring the device's
  management subnet). Every address check — duplicate, invalid, outside-every-subnet
  — now covers port IPs exactly as it does management IPs, so a clash between a port
  and a device, or between two ports, is caught. And a new Conductor move,
  **"Auto-address interfaces,"** fills every unaddressed port in one undoable step:
  each port inherits the subnet of its device's management IP and takes the next free
  host. It's honest about its limits — a device with no management IP, or whose
  management IP sits in no subnet, is skipped rather than guessed, and existing port
  IPs are never overwritten. The schema bump is backward-compatible: older files load
  and gain the field; v5 files are protected from older builds that would drop it.
  The existing Conductor fixers follow the ports all the way: **Resolve duplicate IP
  addresses** now re-homes a clashing *port* (keeping the management IP over a port
  when they collide), and **Draw subnets to cover orphan addresses** draws a range for
  a *port* outside every subnet — so the one-click Fix buttons the Validation panel
  shows on a port's issue actually resolve it, not just the device's.
- **Conductor — build by intent, from the one palette.** A faster, declarative
  way to design, all through ⌘K:
  - **Fix it from the Issues panel.** Every Conductor fix now has a one-click button
    right where the problem shows up: a flagged issue in the Validation panel —
    duplicate IP, orphan address, missing gateway, dangling link or interface ref,
    duplicate or blank name — carries a **Fix** button that runs the matching move
    and clears it, no palette hunting. Only issues with a safe, deterministic remedy
    get a button; judgment calls (invalid addresses, overlaps, rack collisions) stay
    for you to decide. This closes the loop the whole feature is built on: the
    diagram flags it, and you fix it without leaving the flag.
  - **Fix all safe issues, in one move.** When several issues have safe remedies,
    the Validation panel offers a single "Fix all safe issues" button (and a ⌘K
    command) that runs every automatic fix in dependency order — prune, clear refs,
    name, de-dupe names, de-dupe VLANs, re-address, cover, assign gateways — and reports a combined
    summary ("Conductor fixed: 1 unnamed device, 3 duplicate names, 1 duplicate IP,
    1 new subnet, 1 gateway"). It only does the moves that can't guess, so it stops
    exactly where judgment begins: a freshly drawn subnet with no router inside it is
    left without a gateway rather than handed an invented one.
  - **Summon at cursor, intent-aware.** Type a device name — "firewall", "switch",
    "router" — and it appears *where you're looking* (the viewport center, nudged
    clear of anything already there) and **auto-wires** so it joins the topology
    instead of floating: to the device you have selected when there's exactly one
    (summon again and it chains off the new node), otherwise to the nearest node
    within reach. Repeated summons auto-number — "Server", "Server 2", "Server 3" —
    so a tier reads like a design, not a stack of identical labels. One undo.
  - **Scaffold a whole topology.** "Insert: …" drops a complete, validation-clean
    network — redundant core (HA), DMZ perimeter, data-center rack, three-tier
    campus, a 3-tier app stack (load balancer → web → app → database, HA-meshed),
    and more — laid out and wired at the viewport, as one undoable step. Reuses the
    curated starter registry; management IPs are dropped on insert so a template
    never collides with the addresses already on your canvas.
  - **Weave a lasso into a fabric.** Select a scatter of devices and "Weave into a
    fabric" (⌘K, or the selection toolbar) connects them into one clean mesh — a
    euclidean minimum spanning tree, shortest total wire, no cycles — skipping any
    pair already linked, so re-weaving is idempotent. A pile of nodes becomes a
    connected topology in a click.
  - **Wire a lasso to its hub (star).** The other half of real topologies: select
    some clients plus the one switch/router/firewall they hang off, and "Wire
    selection to its hub" (⌘K, or the toolbar) stars every client to that hub. It
    refuses to guess — zero or several infrastructure nodes in the selection and it
    does nothing — and skips links that already exist, so it's idempotent too.
  - **Segment a lasso into a subnet.** The missing verb between drawing and
    addressing: select a group (a DMZ, a server tier) and "Segment selection into a
    subnet" (⌘K) carves it its own network — picks the next free private /24 that
    overlaps nothing on the canvas, creates a named subnet ("Segment", "Segment 2",
    …), and addresses the selection's unaddressed members into it from .1. A flat
    drawing becomes a segmented design one lasso at a time. Never re-homes a device
    that already has an IP; invents no empty subnet when nothing needs one. When the
    group holds a single router or firewall, it's adopted as the subnet's gateway
    (addressed .1) — so the new subnet is complete, not flagged for a missing one.
  - **Auto-address the topology.** "Auto-assign IP addresses" (⌘K) gives every
    addressable device without an IP the next free host from your subnets — and
    when you have none (the usual case right after inserting a template), it
    creates a default `10.0.0.0/24` and fills from there. One undoable step from a
    drawn shape to a specified network. Never overwrites an address, never
    collides, skips external/abstract nodes (ISP, cloud), and shares lib/ipam's
    allocation policy with the inspector's one-at-a-time "Suggest". When it has to
    create that default subnet and a single router/firewall is being addressed, that
    device becomes the subnet's gateway, so the result is a complete, clean design.
  - **Connect to the internet (uplink).** The last declarative step a diagram
    usually wants: "Connect to the internet" (⌘K) wires your edge device to an ISP.
    It finds the box that faces the world — a single firewall (the perimeter by
    definition, so it wins even when routers are present), else a single router —
    reuses the internet node you've already drawn or creates one above the edge, and
    links them, as one undoable step. Refuses to guess when the edge is ambiguous
    (two firewalls, or several routers with no firewall), is idempotent (an edge that
    already reaches an ISP is left alone), and never spawns a second internet cloud.
  - **Add a redundant twin (fix a single point of failure).** Where Conductor and the
    Flow lens meet: Flow *reveals* that losing one device isolates everything behind
    it; this *fixes* it. Select the single point of failure and "Add a redundant twin"
    (⌘K) clones it beside itself and wires the twin to the same neighbors, so traffic
    has a parallel path and failing the original cuts no one off — re-run Flow and the
    blast radius collapses to nothing. The twin lands *without* the original's IP (a
    duplicate address would be a real error), so it's ready for auto-address next. One
    undoable step. Refuses when the target is ambiguous (zero or several selected) or
    has no neighbors (a twin there is an island, not redundancy).
  - **Scan for single points of failure.** Flow lets you pull one device at a time;
    this pulls *every* device at once. "Scan for single points of failure" (⌘K) runs
    the same blast-radius engine across the whole topology and selects every device
    whose loss would isolate something else — worst first — with a one-line verdict
    ("2 single points of failure — worst: Core isolates 5"), or "No single points of
    failure — every device has a backup path" when the design is already resilient.
    Failure-finding goes from a manual hunt to an exhaustive answer; each weak device
    it selects is one "Add a redundant twin" away from fixed.
  - **Harden the design (the capstone).** The one-move version of the whole resilience
    loop: "Harden the design" (⌘K) scans for every single point of failure and adds a
    redundant twin to each *internal* one — wiring every twin to its original's
    neighbors — in a single undoable step, so one ⌘Z reverts the lot. Rescan afterward
    and you're at zero. It's honest about its limits: external nodes (an ISP, a cloud)
    are never silently duplicated — a second provider is a real decision with a
    contract behind it, so hardening leaves them and says so ("the internet/cloud
    uplink is still a single point of failure — add a second provider deliberately").
    Twins land unaddressed, ready for auto-address; "Nothing to harden" when the design
    is already resilient.
  - **Assign gateways to subnets.** Finishes the gateway story. Auto-address and
    segment already set a gateway on the subnets they create; this closes the same
    loop on subnets you drew by hand or imported. "Assign gateways to subnets" (⌘K)
    walks every gateway-less subnet and, when exactly one addressed router or firewall
    sits inside its CIDR, adopts that device's IP as the gateway — one undoable step
    that clears the honest "subnet has no gateway" warning truthfully. Never overwrites
    a gateway you set, and refuses the ambiguous case (zero or several in-range L3
    devices), leaving the warning so you decide.
  - **Resolve duplicate IP addresses.** The error a paste, a clone, or an import
    leaves behind — and the one auto-address never touches, since it only fills blanks.
    "Resolve duplicate IP addresses" (⌘K) finds every address shared by more than one
    device, keeps one, and re-addresses the rest to free hosts in the subnet that
    contains the clash — one undoable step that clears the duplicate-IP error. Same
    allocator as everything else (never collides, skips the gateway), and honest about
    its reach: a clash whose address falls in no defined subnet is left flagged rather
    than re-homed into a range Conductor would have to invent.
  - **Draw subnets to cover orphan addresses.** The other side of addressing: you
    have IPs that sit outside every subnet you've drawn (an import, a hand-typed
    address). "Draw subnets to cover orphan addresses" (⌘K) adds the natural /24 for
    each — one subnet per distinct /24, covering several addresses at once — clearing
    the "not within any defined subnet" warning. It's the one move that picks a prefix
    rather than reading one off your model, so it stays careful: the address itself
    fixes the network, only the /24 boundary is a convention, and it refuses to draw a
    /24 that would overlap a subnet you already have, leaving that address flagged
    instead. New subnets come gateway-less (run "Assign gateways" to adopt one).
  - **Resolve duplicate device names.** The sibling to the address fix. "Resolve
    duplicate device names" (⌘K) finds every name shared by more than one device,
    keeps the first, and numbers the rest ("Core" → "Core 2", "Core 3") — one
    undoable step that clears the duplicate-name warning. It matches the validator
    exactly, grouping and numbering case-insensitively, so it never clears one
    clash by minting another; blank names are left for the separate "no name" nudge.
  - **Resolve duplicate VLAN IDs.** The VLAN sibling, and the last error-severity
    gap in the catalog. Two VLANs on the same 802.1Q ID is a hard error — a paste or
    import will do it. "Resolve duplicate VLAN IDs" (⌘K, or the per-issue **Resolve**
    button) keeps the first and moves the rest to the next free valid ID (1–4094) in
    one undoable step, never reusing a number already live on the board. It fixes only
    the duplication: a group colliding on an out-of-range number (two VLANs at 0) still
    leaves one there — that's the separate invalid-range error, with no safe auto-guess.
- **A command palette that knows what you can do.** The ⌘K commands that need a
  selection — weave into a fabric, wire to a hub, segment into a subnet, add a
  redundant twin — no longer fire into a "nothing happened" flash when the selection
  isn't right. They stay listed (so you learn they exist) but show dimmed, with the
  reason in place of the shortcut ("select 2+", "select one device"), and light up
  the moment the selection qualifies. The keyboard highlight skips the dimmed rows, so
  arrow-and-Enter only ever lands on a command that will actually run.
- **The palette reads as a menu, not a wall.** With the command list past thirty
  entries, opening ⌘K now groups them under section headers — Build, Connect, Address,
  Resilience, Repair, Edit, View, File — so you can scan to the kind of thing you want
  instead of down one long list. Start typing and the sections fall away for a flat,
  ranked fuzzy match across everything, exactly as before. The keyboard walks the
  grouped order top-to-bottom, so arrow-and-Enter follows what you see.
- **Conductor suggests, right where you act.** Open ⌘K and the palette now leads with
  a **Suggested** section: the fixes that would actually change your design right now,
  each with a live count — "Resolve 3 duplicate IP addresses", "Draw 2 subnets to
  cover orphan addresses", and a "Fix all N safe issues" to do them in one move. A fix
  that has nothing to do stays quietly under Repair in its plain form — no counts, no
  false urgency. The suggestions are computed by dry-running the same planners the
  fixes use, so the number you see is exactly what the command will do; nothing is
  mutated to find out. It turns the palette from a list of everything into Conductor
  looking at your design and telling you what it would fix.
  - **Prune dangling links.** The other hard error — a link that points at a device
    that isn't there. You can't draw one (deleting a device takes its links with it);
    it only rides in on a hand-edited or externally generated `.nexmap`. "Prune
    dangling links" (⌘K) removes every link with a missing endpoint in one undoable
    step, clearing the error, and leaves the links that connect two real devices alone.
  - **Clear dangling interface references.** The last one NexMap flags. A link can
    carry a reference to a specific port that an import left pointing at an interface
    the device no longer has (you can't cause it in the editor — removing a port
    cascades its links clear). "Clear dangling interface references" (⌘K) drops just
    the stale pointer and keeps the link, clearing the warning. A link whose whole
    *device* is missing is left for "Prune dangling links" instead, so the two
    cleanups never fight over the same link.
  - **Name unnamed devices.** The small, friendly one. "Name unnamed devices" (⌘K)
    gives every blank device a sensible label from its type ("Switch", "Server"),
    numbered so the batch stays distinct ("Switch", "Switch 2") and never collides
    with a name already on the board — clearing the no-name warning without ever
    creating a duplicate-name one. Devices you've already named, however oddly, are
    left alone; naming is your call, and this only fills true blanks.
  - Along the way, Flow's blast-radius engine learned that a load balancer is an
    ingress, and that an egress-less redundant fabric (dual ToR, dual core) has
    *two* cores, not one — so failing one twin no longer reads as a total outage.
- **Stress-test your design (Flow lens).** A read-only "Flow" mode (toolbar TEST
  toggle, Esc to exit) turns the network canvas into a what-if instrument: click
  any device to pull it and watch the blast radius cascade red along the links to
  everything that loses its path to the network, while a one-line verdict reads
  "N devices isolated" or the green "Holding — 0 devices lost." And survivors
  **reroute**: the full backup path that now carries their traffic to the egress
  lights up cyan against the red death, with the verdict naming it ("rerouted
  over N backup links"). Click again to restore. Honest reachability over the
  drawn graph (not routing), reusing the SPOF/bridge health engine; pure, O(V+E),
  unit-tested. The first time the motion answers a question instead of
  decorating one.
- **The NexMap Deck — a reimagined, command-first entry experience.** The plain
  two-card chooser is now a cinematic hub: a real-time 3D "network constellation"
  rendered on a dependency-free canvas (DPR/visibility/reduced-motion aware), a
  bespoke animated brand mark, hand-built isometric illustrations for each
  designer, and a ⌘K-style quick-launch you can drive from the keyboard. The
  tested contract is unchanged (the `Choose a designer` dialog and the
  `Network Designer` / `Rack Designer` entry points still route exactly as before).
- **A bundled motion reel.** A rendered, seamless-looping 3D network reel ships
  as a local VP8 `.webm` (+ poster) — no CDN, no runtime network. Reachable from
  the Deck ("See NexMap in motion") and embedded in the About dialog; it never
  autoplays under reduced-motion.
- **Self-hosted type system.** Inter, Space Grotesk and JetBrains Mono ship as
  latin-subset variable `woff2` (SIL OFL), applied to hero/overlay surfaces,
  brand, and metrics chips. The dense editor chrome stays on the system stack so
  its tested geometry is byte-for-byte unchanged.
- **Living signal flow.** Every network link carries bright "packets" that
  march source→target, health-colored (cyan when healthy, amber/red on a
  critical bridge or conflict, accent when selected) and phase-offset per link
  so the field shimmers out of phase instead of in lockstep. The rack editor's
  patched cables carry matching light-packets. Compositor-cheap (animated
  `stroke-dashoffset`, no per-frame JS, no filters in the hot path).
- **Magnetic connect gesture.** Dragging a new link paints a glowing, gently
  bowed cable with flowing packets, a start dot, and a pulsing reticle that
  snaps onto valid targets; drop-target nodes breathe with an accent glow and
  selected nodes glow.
- **Living hardware.** Device icons, flat and isometric, now read as powered
  gear: status lights are real activity LEDs that pulse (health-hued, staggered
  out of phase, amber/red blinking faster and deeper), every device carries a
  faint device-family "powered" under-glow, and the displays on monitors, VMs
  and printer panels glow with a sweeping scanline.
- **Living motion control** (Settings → Living motion): `full` (the designed
  experience), `subtle` (gentle breathing only, no traveling packets or
  scanlines), or `off` (static diagram, ordinary UI transitions unaffected).
  Persists locally and applies via `<html data-motion>`; the Reduced motion /
  `prefers-reduced-motion` accessibility switch still overrides everything.

### Performance

Measured on production builds with the CPU slowed 4x: five full racks with 480 cables, and a
400-device network.

- Panning five racks: 33 -> 60 fps with a graphics card, 3 -> 60 without one. Views move as a
  finished picture on the GPU and re-sharpen when they settle; rack art no longer uses SVG blur.
- Network panning creates no per-device work, simple name cards are plain SVG, and off-screen
  devices load in larger, rarer steps.
- 3D lowers its resolution while moving if the machine can't keep up, and is sharp at rest.

### Changed

- Pinch-to-zoom is about 7x faster per finger movement (one pinch roughly doubles the size). A
  mouse wheel notch is unchanged. In 3D, zoom follows the pointer and a sideways swipe turns.
- Links are colored by risk only while the Health tab is open; conflicts still always show
  red. Exports follow the same default.
- Device names sit closer to their device; exports give them a halo so links don't cross them.
- The rack designer's four stacked bars are now one, giving the space to the canvas.
- Diagrams frame themselves on open and when switching between 2D and 3D.
- A new cable is no longer auto-selected: its edit bar covered the next ports. Use
  **Edit** on the strip, or click the cable. Cables are now editable in the row view too.
- Dependencies updated; jsPDF 2 → 4 clears a critical advisory in its bundled sanitizer.
- Exported cable schedules carry fully-qualified endpoint paths alongside the
  short `device:port` labels, so a printed patch list matches the on-screen trace.
  Generated title blocks include the rack's location.
- New validations: location cycles (error), orphaned and duplicate-sibling
  locations, odd containment order (info — real estate is messy, so it warns
  rather than blocks), stale placement references, and four malformed
  pass-through cases.
- **A new home screen: from the room to the map.** The page you see before a
  design is open is now a drafting sheet rather than a landing page. The two
  designers are the first thing on it, drawn as ports you plug into, with Open,
  templates and search (⌘K) beside them, all above the fold on a laptop and on a
  phone. Next to them is a small 3D model of a comms room that you can nudge
  with the pointer. Scrolling tells the product's story with that one model: it
  flattens into the network diagram (draw), a cable is pulled and everything
  that loses its way out is marked (test: click any cable, or use the buttons,
  to try another), and it settles into a drawing sheet with a title block
  (document). Below that, every starter template opens straight from the home
  screen, in the designer that suits it, and a rating plate states what NexMap
  does not do: no account, no cloud, no uploads.
  - Scrolling is smoothed with the bundled [Lenis](https://github.com/darkroomengineering/lenis)
    library (MIT, about 7 kB gzipped, loaded after first paint). The page still
    scrolls a real element, so the keyboard, scrollbar, touch and screen readers
    behave as usual.
  - The model is drawn on a canvas with NexMap's own projection code: no 3D
    library, no WebGL. It is a separate chunk that loads after the entry buttons
    work, stops when the tab is hidden or it scrolls away, and is precached for
    offline use like everything else.
  - With Reduced motion on (in Settings or in the system), or the Settings motion
    dial at Off, the page is static and scrolls natively; at Subtle the model
    still follows the scroll but nothing blinks or travels.
  - The artwork was drawn from scratch in VectorCraft by `scripts/home-art.py`:
    the hardware faceplates on the model, the drawing-sheet frame and the red-pen
    marks. Nothing is fetched at runtime.
  - The old launch screen's particle backdrop and gradient headline are gone.
    The tested contract is unchanged: the `Choose a designer` dialog, one
    `Network Designer` and one `Rack Designer` button, and `Open a .nexmap file`.
- **Switch designer keeps your project.** Moving between the Network and Rack
  designers opens the same project in the other view, with its unsaved changes,
  undo history, file and autosave. New is how you start a different project; the
  launch screen still offers either designer on its own. (#54)
- **New project is Alt/Option+N.** The help, toolbar and command menu advertised
  Ctrl/Cmd+N, which browsers reserve for a new window. The shortcut guide now also
  lists copy, cut and paste. (#56)
- **The launch screen loads faster.** It no longer downloads and runs both
  designers up front: on a throttled phone profile it appears in about 1.3 s instead
  of 2 s, and repeat visits open the remembered designer faster. Each designer
  loads in the background while you choose. (#44)
- **A package is the whole project, and says so.** The ZIP always bundles the
  entire design (editable file, CSVs, reports and renders, from one copy of the
  project), so "Selection only" no longer appears for it. (#22)
- **A cohesive, dark-first design system.** A greatly expanded token set
  (layered surfaces, brand gradients, elevation, glow, radii, spacing, motion
  curves, z-index) restyles the whole app — topbar, panels, status bar, command
  palette, first-run, dialogs, and the device library — in both light and dark,
  with GPU-friendly micro-interactions throughout. The local-first CSP + netguard
  guarantees are untouched.
- Refreshed brand assets: new app icon, Open Graph image, and theme color.

### Changed

- **Tidy up replaces Auto-layout.** Auto-layout threw your arrangement away and left zones, notes
  and bent cables behind. Tidy up keeps it: rows and columns that are almost straight become
  straight, almost-equal gaps become equal, and overlapping names move apart. Nothing changes
  order or leaves its zone. Select devices first to tidy only those. "Auto-layout by site" is gone.

### Fixed

- Rack: a nudge could move a device into another rack, and with several devices selected Delete,
  Unmount and the arrow keys acted on only one. Each is one undo for the whole selection now.
- Rack: Delete with a cable picked in the Cabling tab removed the device instead of the cable, and
  clicking a cable in the schedule deselected it.
- The cable schedule CSV names the rack and U at both ends, and the color in words, so racks with
  the same hostnames no longer give identical rows.
- Rack faces print the hostname first and the model under it, and an exported elevation names its rack.
- A pasted parts list no longer mounts patch cords as patch panels or a rail kit as a server, and
  reads "blanking panel, 4" and "Part No. … Qty: 2".
- A title block on a project never saved was dated 1970.
- Rack: watts and weight can't be negative, Escape closes the Export and Parts list panels, and a
  heading's button no longer squeezes the suggestion cards.
- The 3D network view pans and zooms as smoothly as the flat one: about ten times faster on a
  400-device design.
- Exports now print connection names, speeds and VLANs, and keep parallel connections apart.
  Before, the labels were missing and the lines lay on top of each other.
- Parallel connections that carry a VLAN each are no longer marked as a conflict. Only members of
  one port-channel have to agree.
- Visiting while a new version was being deployed could leave a browser with a broken copy for up
  to a year. The page now detects a bad start and repairs itself, and the server answers missing
  files with an error instead of the home page.
- **Fit to screen** keeps the diagram clear of the toolbar and minimap.
- A dark page no longer flashes light while loading.
- Opening a file from the welcome screen loaded it behind the welcome screen.
- A sideways two-finger swipe could trigger the browser's Back and leave the project.
- Escape during a cable drag could leave text selected, which killed every later drag.
- Placing a device took three undos, and one undo left an invisible orphan behind.
- Exported cable schedules printed every other row black on black.
- Rear views printed the device name underneath the fans.
- Palo Alto and Fortinet faceplates drew their jacks away from the clickable ports.
- Touch: a second finger landing on a link no longer blocks pinch and two-finger pan.
- `README.md` claimed first-class interfaces/ports were "not modeled yet" (they
  shipped in schema v2) and that the contributor guide, issue templates and
  security policy were "still missing" (all present). Both corrected.
- `src/model/types.ts` now states that per-field `(schema vN)` comments record
  the version a field was INTRODUCED in, not the current version — the newest
  annotations said v3 while v4 had already shipped, which nearly caused a
  colliding migration.
- **The home screen fits short windows.** On a wide but short window (around
  1280×560) or a phone held sideways, Network Designer and Rack Designer had
  slipped below the fold. They now stay in view without scrolling.
- **The home screen's model rests when nothing is moving.** With motion set to
  Subtle it used to redraw every frame; it now draws only while something is
  changing, so an idle home screen costs no battery.
- **Clicking a device on the home screen no longer cuts a cable hidden behind it.**
- **Lasso and drag stay smooth on big diagrams.** A long lasso stroke no longer
  re-scans the whole diagram on every pointer move, and the canvas no longer
  rebuilds its scene lists for hover, lasso and menu updates. (#79)
- **The stress-test lens answers faster.** Failure previews reuse one prepared
  graph instead of rebuilding it for every hover, and each device's preview is
  remembered until the design changes. Results are identical. (#80)
- **Tab stays inside quick launch.** The focus trap treated arrow-key-only items
  as Tab stops, so Tab could escape a dialog that had a list in it.
- **The Description toolbar is a proper toolbar.** One Tab stop, arrow keys move
  between buttons (without nudging the selected device), and the buttons are
  disabled with an explanation in a browser that cannot format text. (#84)
- **Rack hints no longer cut each other short**, and a pending "jump to this
  field" is cancelled when you move on. (#84)

- **PDF export's sanitizer library is patched.** DOMPurify moves to 3.5.1, closing two
  published advisories (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j). `npm audit` is clean.

- **Every canvas tool is reachable on a phone.** The floating canvas toolbar
  was wider than a phone screen and cut off at both ends, hiding Select and
  Lasso. It now fits the screen and scrolls sideways.
- **The Export dialog's options line up again.** The "Highlight risks" row was
  missing its label, which pushed it and the Filename row out of alignment.

**Files, drafts and tabs**

- **Save never lands in the wrong file.** New, Open or a template now starts with no
  file attached, so Save asks where to put it instead of overwriting the last
  project's file. A save marks only the exact version it wrote as saved, so an edit
  made while it was writing still shows as unsaved. (#17, #18)
- **Unsaved work asks before it's replaced.** New and Open (toolbar, ⌘O, the
  command menu, the start screen) offer Save, Discard or Cancel when there are
  unsaved changes. The file is checked first, so a bad file changes nothing. (#19)
- **Your last edit survives a reload.** An edit still waiting to autosave is saved
  when the tab is hidden, reloaded or closed; if the browser can't keep it, NexMap
  asks before you leave. (#53)
- **Recovery finds all your work.** A project with only racks, notes, shapes,
  images, an IP plan or rules is now offered after a reload, and the prompt says
  what it holds. A newer blank project no longer hides an older real one. (#20)
- **Open from the launch screen works**, with or without the browser's file picker,
  and lands in the right designer. (#23)
- **A second tab is really read-only.** While another tab is editing, this tab is
  view-only; when the other tab closes, this one takes over with its latest
  autosave. (#24)
- **Broken files are refused, clearly**, with the field at fault (e.g.
  `devices[1].id`), instead of crashing the editor or quietly dropping objects. (#26)
- **Blocked browser storage no longer blanks the app.** With site storage denied,
  NexMap still opens, edits and downloads files, and Settings says so. (#37)
- **The first offline launch works.** After one online visit, NexMap opens offline
  in both designers instead of answering "Offline". (#21)

**Editing**

- **Cut and paste moves, cables and all.** Cutting a cabled site and pasting it back
  returns the same devices with their links, ports, addresses and callouts, as one
  undo step. Copy and duplicate are unchanged. (#51)
- **⌘V pastes what you just copied, wherever you copied it.** A CSV or image copied
  in another app imports from the keyboard shortcut, even after copying devices on
  the canvas. (#52)
- **Presentation is read-only.** Pasting, undo and editing shortcuts no longer
  change the diagram while you present. (#35)
- **Long cables stay visible** when you zoom into the middle of a link whose two
  ends are off-screen. (#34)
- **Every toolbar action is reachable** at phone, tablet and desktop widths. Labels
  give way to icons when they don't fit, and on phones the actions get their own
  row. (#25)
- **Dialogs behave like dialogs.** Export, Import, Settings, Shortcuts, About,
  Outline, NexText and the recovery and unsaved-changes prompts take focus, keep
  Tab inside, close on Escape (the topmost one only), hand focus back, and keep
  editor shortcuts from changing the diagram behind them. (#36)

**Validation and Flow**

- **IPv6 addresses are checked for real**, and two spellings of the same address
  count as duplicates. (#30)
- **Gateways are checked, not just required**: malformed, off-subnet, network and
  broadcast gateways each get a finding naming the usable range. (#31)
- **Big IP plans check instantly.** A 1,000-subnet plan drops from about half a
  second to under 2 ms, with every overlap still reported. (#43)
- **Path redundancy no longer goes stale**, and a single path names the exact link
  whose loss separates the pair. (#42)

**Racks**

- **Patch from topology cables the ports you named**, and reports a named port
  that's already taken instead of quietly using another. (#29)
- **The rack health chip sees cable problems**: speed, media and VLAN mismatches
  lower the score of every rack the cable touches. (#38)
- **Every rack handoff file holds what its name says.** A focused rack's exports
  hold that rack and every cable touching it, with the far rack named; "All racks"
  is its own export. A failed render says why and offers Retry. (#39)

**Import and export**

- **Multi-page draw.io files import page by page**, so each page's links connect
  that page's devices. (#27)
- **Link imports never guess between devices with the same name.** (#28)
- **Inventory CSVs round-trip every device type**, and a management address keeps
  its prefix. (#32)
- **A broken row no longer sinks a JSON import**, and "Choose another file" retries
  in place. (#40)
- **What you preview is what's in the package**: the ZIP's SVG, PNG and PDF use
  the preview's projection, style, labels and highlighting. (#33)
- **Huge diagrams export instead of breaking**, staying inside the browser's canvas
  limits and stepping the scale down when needed. (#41)

**Project**

- **Dependencies with known advisories are updated** (DOMPurify, jsPDF, nanoid), CI
  now fails on high or critical advisories in what ships, and SECURITY.md says how
  upgrades are checked. (#55)
- **The file-format guide describes the current schema (v7)**, and new documents
  record the real app version. (#48)
- **CI keeps its browser reports**, and a production-build suite checks offline
  use. (#49)

**Earlier in this release**

- **Every deploy reaches returning visitors on their next load.** The offline
  service worker served the page from its cache first, so a returning visitor ran
  the previous release (or older) until a later visit. Worse, when that stale page
  asked for a bundle a newer deploy had removed, the host answered with the app's
  HTML page, and the worker cached it as the script or stylesheet: the app then
  loaded broken. The page now comes from the network first (the cached copy is the
  offline fallback), hashed bundles are cached once and served from the cache, HTML
  is never cached for anything but the page, and the cache is renamed so every
  visitor's bad entries are dropped. NexMap still runs fully offline.
- **Vendor-skinned switches lined up with their cable hit points.** A Cisco, Arista
  or Juniper faceplate drew its ports in a different layout from the one cables
  attach to, so a jack you clicked wasn't always the jack you saw. Skins are now
  themes over the one renderer, so drawn ports and hit points come from the same
  layout. Labels no longer run under the console ports on routers, load balancers
  and WLAN controllers, or over the status LCD on 1U servers.
- **Gear mounted on the rear faces you when you view the rear.** A full-depth unit
  mounted on the rear rails showed its own back panel from the rear aisle, so its
  cables landed on PSU art. It now shows its front there; its back still shows
  from the front aisle. A branded rail PDU (APC) draws as an outlet strip, not a
  squeezed UPS faceplate.

- Tables in a rack PNG export (connections, power cords, power strips) were dark
  text on the dark page: the title, every other row and the notes were unreadable.
  Each table now sits on its own white card.
- A 0U PDU in the rack library's gear thumbnail no longer draws negative-height
  outlets, which filled the console with SVG errors. A strip too short for all its
  outlets now draws as many as fit.
- A horizontal cable manager's finger ducts no longer cut through its name on the
  rack faceplate ("C ble mana er").
- **Four starter rack templates no longer build racks that can't physically
  exist.** Once the catalog knew real depths, depth-fit flagged its own templates:
  - The 6U home lab put a 753 mm server and a 584 mm UPS in a 300 mm wall cabinet.
  - The 12U home-media and office-IDF cabinets (400 mm) held 758 mm servers.
  - The 24U "server room" used a 550 mm half-height network cabinet.

  The wall cabinets now hold short-depth gear that fits them. The server room
  stands in a new **24U server cabinet** preset (915 mm usable, from APC's
  NetShelter SX 24U). Templates also mount each catalog model at its real height:
  the RS3621xs+ is 2U, not the 4U generic NAS. A test now builds every template
  and fails if any rack trips its own depth check.
- **Validation no longer reports legitimate rack sharing as overlaps.** The rack
  collision check ignored faces, half-bays and 0U rails, so a front and rear patch
  panel in one U, two half-width units side by side, or a PDU on the rail beside a
  switch read as "overlap in the rack" errors. It now uses the rack designer's own
  placement rule.

- **A PDU dropped into a rack is named "PDU", not "UPS 2".** The same went for the
  PSU shelf and console server, and a cable manager, blanking panel or shelf came
  out as "Node". These now get a name for what they are.

- **Declaring a rule is autosaved right away.** Autosave only watched for diagram
  edits, and declaring, retracting, adding or removing a rule doesn't edit the diagram.
  So a rule-only change wasn't written to the draft until you next touched the canvas.
  Close the tab before that, and the rule was gone on recovery. Autosave now also fires
  when the declared rules change.
- **The Rules panel's "N rules declared" count includes custom rules**, so it no longer
  reads "0 declared · 1 not met".
- **Redundant twins of an unnamed device get a real name.** Twinning a device with a
  blank name (via "Add a redundant twin", "Harden the design", or restoring the no-SPOF
  rule) produced a twin named "" or " 2". Twins of an unnamed device are now named from
  their type ("Switch 2").
- **E2E CI.** Pinned the Playwright E2E job to `ubuntu-24.04`. `ubuntu-latest`
  had rolled to 26.04, where Playwright can't install Chromium
  (`does not support chromium on ubuntu26.04-x64`), reddening every run.

## [0.6.2] - 2026-07-05

The pointer-native canvas release: both designers' input layers were rebuilt
from scratch on one shared gesture engine, then hardened by a seven-reviewer
audit. 33 commits; suite at 669 unit tests and 58 end-to-end specs.

### Added

- **One gesture engine for every canvas.** All pointer work on the network
  designer, the rack editor, and the multi-rack row view now runs on a single
  pure state machine (`src/input/`): identical 4px click-vs-drag feel at every
  zoom level, Escape always cancels cleanly, and interrupted gestures (OS
  popups, window switches, lost pointer capture) can never leave the canvas
  stuck. Proven by a 3000-sequence fuzz harness.
- **Touch and tablet support everywhere.** Two-finger pinch zooms at your
  fingers, two-finger drag pans, a second finger mid-drag safely cancels into
  a pinch — and lifting one finger from a pinch continues as a smooth
  one-finger pan. Works on all three canvases.
- **Quick-create.** Double-click empty canvas to place a device from a compact
  picker; drop a connection on empty space to create AND wire the new device
  in one motion (one undo entry). In the rack, double-click an empty bay to
  repeat the last-used preset.
- **Cross-rack drag in the row view.** Grab gear and drag it onto another
  cabinet with a live drop preview that tells the truth: green when the span
  fits at that U, amber naming the actual landing U when it doesn't.
- **Click-click cabling** in the rack editor: tap one jack, tap another —
  the low-dexterity alternative to drag-to-cable, gated on the same
  connect-mode preference as the flat canvas.
- **Quiet canvas.** A floating selection toolbar is now the primary quick-
  action path on both designers (align/distribute, z-order, group, nudge,
  unmount, cable editing at the cable itself); idle chrome gently fades to
  80% after you start working and wakes on hover, tap, or keypress.
- **Unified wheel contract.** Plain scroll pans, Ctrl/pinch zooms at the
  cursor — the same on every canvas, flippable in Settings. Returning rack
  users get a one-time toast (their wheel used to zoom).

### Changed

- Pan/zoom is now a pure CSS transform on every canvas: scenes (device art,
  rack shells, cables, minimap dots) are memoized and no longer re-render per
  frame — pinned by render-count perf tests on all three canvases.
- Rejected rack drops always flash the slot, name the reason, and pulse the
  nearest free U; screen-reader users hear the same announcements.
- Accessibility: real one-Tab-stop toolbar with roving focus, keyboard-
  reachable rack reorder buttons, focus returns to the canvas when menus
  close, cable color swatches announce names ("green"), readable contrast on
  drop-preview labels and quiet chrome.

### Fixed

- A stray release from a second pointer (touch + pen/mouse) could resolve an
  armed press as a phantom click and orphan the real gesture.
- An Escape-cancelled bend drag left a hidden no-op history entry that
  silently ate the next undo; quick-create-with-connection was two undo
  entries (one undo stranded an orphan device). Both are now exactly one.
- Keys no longer leak through the open quick-create picker to the canvas
  behind it (Delete could destroy the selection while picking).
- Rail-mounted gear (0U PDUs) was falsely rejected when moved into a full
  rack; double-clicking the rack zoom buttons could mount gear behind them;
  wheel-panning under an open picker shifted where the device landed.
- Cancelled drags no longer mark a freshly saved document as edited.


### Fixed

- **Rack canvas pan/zoom no longer steals clicks (v0.6.1).** Capturing the pointer on
  press retargeted the subsequent click to the canvas, so clicking a rack to drill in (or
  selecting gear) silently stopped working in the row view. The pointer is now captured
  only once an actual pan drag begins, so plain clicks reach the rack again. Caught by the
  multi-rack e2e.

### Added

- **Rack canvas navigation + A/B power (v0.6.0).**
  - **Pan + zoom** on the multi-rack canvas: wheel-zoom anchored to the cursor, drag-to-pan,
    fit-to-screen, and a zoom control cluster. The canvas no longer just scrolls — large
    fleets are navigable. (Crisp vector zoom via an SVG transform.)
  - **A/B power feeds.** Each device cords into feed A, B, or A+B (redundant PSUs); the
    fleet capacity strip shows per-feed load (`⚡ A x · B y kW`) and flags single-corded
    devices that have no power redundancy. Per-feed failover load is modeled too (what each
    feed must carry if the other dies).

- **Rack Designer Pro — power, planning, and at-a-glance ops (v0.5.0).** A big batch of
  rack-designer upgrades:
  - **Realistic power/weight budgets.** Every device now carries nominal watts + weight, so
    the per-rack and new **fleet capacity strip** (`N racks · used/total U · free % · kW · kg`)
    read real numbers instead of 0. UPS/PDU correctly count as power sources.
  - **Pre-made templates.** Quick-start from 7 designs grouped Home / Office / Enterprise
    (wall lab, media+NAS, office IDF, server room, enterprise core/compute/edge) — picker in
    the empty state and a **Templates** toolbar button; applying one appends a fully-built,
    named rack in a single undo.
  - **Named vendor catalog.** ~32 real models (Cisco, Arista, Juniper, Dell, HPE, Palo Alto,
    Fortinet, Synology, APC, …); the inspector's **Hardware model** picker auto-fills
    vendor/model/power/weight.
  - **Per-port VLAN tagging** with a VLAN-mismatch health check and a VLAN column in the
    cable schedule (CSV + on-canvas table).
  - **Auto cable length** estimated from rack geometry (vertical U + cross-rack travel +
    slack, rounded to a stocked length) — one-click fill for every cable without a length.
  - **Lifecycle + asset tracking.** Device status (planned / active / maintenance /
    decommissioned) with a status tint on the gear, plus serial / asset tag / owner /
    warranty fields.
  - **Occupancy heatmap** — a per-U used/free track on each rail.
  - **Color-by-attribute** — tint the whole fleet by status or owner, with a legend.
  - **Opposite-face ghosts** — a full-depth chassis (switch/server/firewall/UPS) now shows a
    muted back-of-chassis ghost on the opposite face and blocks the same U on both faces;
    shallow gear (patch/blank) can still share a U front-to-back.
  - **Rear-specific port art** — the rear of full-depth gear renders PSUs + fan grilles, not
    a mirror of the front jacks.
  - **Printable label sheet** export — a cut-out label per device (name, rack/U, model).

- **Rack Designer v3 — default side-by-side canvas + realistic gear.** The designer now
  opens straight into the multi-rack canvas: every rack shown next to the others with
  **both faces (front + rear) side by side**, a **Hide rear** toggle, and `+ Rack` dropping
  a new cabinet in place. Click a rack to drill into the detailed port editor; "← All racks"
  returns. Every device is redrawn realistically (Studio Realism): switches with real RJ45
  jacks, link/activity LEDs, and SFP+ cages; patch panels with numbered keystone ports;
  servers with drive bays, status LCD, and power button; PDUs with outlets; brushed-metal
  faceplates with a glossy sheen. One shared renderer (`rackDeviceArt.ts`) drives the live
  editor, the canvas, and the PNG/PDF export identically — gradients survive rasterization.

- **Rack Designer** — a separate designer screen, chosen at launch (Network vs
  Rack). Drag switches, servers, firewalls, patch panels, PDUs and more into a
  cabinet at any U; front/rear faces; full- and half-bay placement; 0U rail gear.
  Port-to-port cabling with color-coded, labeled connectors and an installer
  cable-schedule. Export the elevation to PNG/PDF and the schedule to CSV.
  Auto-numbered device names, inline rename, keyboard nudge/delete, and an
  invalid-drop rejection hint. Everything runs locally — no login, no server.
  `.nexmap` schema migrated v2 → v3 (additive, round-trip-safe).
- **Rack Designer v2 — multi-rack + cross-rack cabling + validation + table export.**
  A new **Row view** shows every rack side by side in one canvas; click a rack to
  focus and edit it, reorder cabinets, and move a device to another rack. Cables can
  now span racks. A **cabling-health** panel warns (never blocks) on physical loops
  (spanning-tree), single points of failure, bridge cables, speed/media mismatches,
  and cross-rack sanity — reusing the network designer's graph engine on the physical
  cable graph. A **connections table** is shown in-app and export now offers three
  modes (diagram, diagram + table, or table only) for PNG/PDF. Plus a per-rack
  **power/weight + U-utilization budget** with overload warnings, one-click **rack
  clone** (gear + intra-rack cabling), and **cross-rack device search**. All additive
  to schema v3 — no version bump, old files load unchanged.
- Flat 2D device-model icons (detailed, per-type) distinct from the 3D
  isometric models; the library palette and flat-mode export track the active
  projection.
- FossFLOW-style floating info card above nodes (name + sanitized rich-text
  description) with a dotted leader; on-canvas inline rename.
- 2D vs ISO visual differentiation: grounded shadows in iso (flat stays flat),
  an iso stage vignette, cable-on-floor connector shadows, and an animated tilt
  on projection toggle.
- Positioned vendor/model/role combobox; per-node icon-size and label-height
  controls.
- 18 grouped starter templates (Home & small office, Enterprise & data center).
- Group move carries a connector's waypoints when both endpoints move.
- Cloudflare Workers + Pages deployment config (`wrangler.toml`, `_headers`,
  deploy scripts); live at https://nexmap.xyz.
- Generated README/social visuals from the export pipeline
  (`npm run gen:readme-media`) including a 1200×630 Open Graph card.
- Continuous Integration (GitHub Actions): lint, test, build, and Cloudflare
  config validation on every PR and push to `main`.
- Project governance: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`,
  issue/PR templates.

### Fixed

- Info card no longer swallows connector clicks (foreignObject is click-through).
- Vendor/model/role dropdown now anchors correctly under its input.
