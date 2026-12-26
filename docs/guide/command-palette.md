# The command palette

The quickest way to do almost anything: press <kbd>Ctrl</kbd>+<kbd>K</kbd>
(<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac), or **Command** in the top bar, and type a few
letters of what you want.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/palette-dark.webp"><img src="images/palette-light.webp" alt="The command palette with the word address typed, listing commands that assign addresses"></picture>

- <kbd>↑</kbd> and <kbd>↓</kbd> move, <kbd>Enter</kbd> runs, <kbd>Esc</kbd> closes.
- With nothing typed, the commands are listed in groups. **Suggested** comes first when
  NexMap sees something it can fix, with the number of changes it would make.
- Grey commands need something first, such as a selection. The text beside them says what.
- Every command that changes the design is one step to undo.

On the launch screen the same keys open a smaller list: the two designers, opening a file
and the examples of networks and racks.

## Build and connect

| Command | What it does |
| --- | --- |
| **Add Router**, **Add Switch**… | Adds a common device. With one device selected, the new one is connected to it |
| **Insert: Home Wi-Fi**… | Adds an [example](templates.md) to the design |
| **NexText (describe in text)…** | [Type a network](nextext.md) |
| **Add rack gear to the diagram** | [Brings in devices from your racks](racks.md#from-rack-to-network-diagram) |
| **Choose rack gear for the diagram…** | [The same, for the gear you pick](racks.md#from-rack-to-network-diagram), power and panels too |
| **Weave selection into a fabric (auto-connect)** | [Joins the selected devices](links.md#connect-many-at-once) |
| **Wire selection to its hub (star)** | Connects them all to one switch or router |
| **Connect to the internet (uplink)** | Links your firewall or router to an ISP |

## Address

| Command | What it does |
| --- | --- |
| **Auto-assign IP addresses** | [Gives every device without an address one](addresses.md#give-every-device-an-address) |
| **Segment selection into a subnet** | Makes a new subnet for the selected devices |
| **Auto-address interfaces** | Gives each port an address from its device's subnet |
| **Subnet calculator (split, VLSM)…** | [Works out ranges](addresses.md#the-subnet-calculator) |

## Resilience

| Command | What it does |
| --- | --- |
| **Add a redundant twin (fix a single point of failure)** | Copies the selected device, with the same neighbours |
| **Scan for single points of failure** | Selects every device whose loss would cut others off |
| **Harden the design (twin every single point of failure)** | Adds a twin for each of them |
| **Check a path: can A reach B?** | Opens [Path check](failures.md#path-check-can-a-reach-b) |

## Repair

These fix [findings](findings.md) in one go. When one has something to do, it moves up to
**Suggested** and its name shows how many changes it would make.

| Command | What it does |
| --- | --- |
| **Assign gateways to subnets** | Uses a router or firewall inside each subnet as its gateway |
| **Resolve duplicate IP addresses** | Gives new addresses to devices that share one |
| **Draw subnets to cover orphan addresses** | Adds a `/24` for addresses outside every subnet |
| **Resolve duplicate device names** | Renames devices that share a name |
| **Resolve duplicate VLAN IDs** | Renumbers VLANs that share a number |
| **Name unnamed devices** | Names them after their type |
| **Prune dangling links** | Removes links to a device that doesn't exist |
| **Clear dangling interface references** | Clears ports that no longer exist from links |
| **Fix all safe issues** | Runs all of these |

## Rules

| Command | What it does |
| --- | --- |
| **Declare rule: …** or **Retract rule: …** | Turns a [rule](rules.md) on or off |
| **Lock in rule: …** | Declares something that is already true in your design |
| **Restore … declared rules** | Repairs every broken rule that has an automatic fix |
| **Connect … to …**, **Cut …** | The single fix for one device that breaks a rule. **Apply all … rule fixes** does them all |
| **Save rules as file…**, **Load rules from a file…** | Carry rules between projects |

You can also **type a rule as a sentence**, such as `every camera lives in CCTV`, and
NexMap offers to declare it. See
[Say it in words](rules.md#say-it-in-words).

## Edit, view and file

| Command | What it does |
| --- | --- |
| **Select all**, **Deselect**, **Undo**, **Redo** | As their names say |
| **Tidy up** | [Straightens the layout](arrange.md#tidy-up) |
| **Sites overview**, **Go to …**, **Show the whole design** | [All sites, or one of them by name](sites.md) |
| **Tidy up by site…** | [Keeps each site together](sites.md#tidy-up-by-site) |
| **Hide gear that is only in the rack**, **Show gear that is only in the rack** | [On the diagram only](places.md#gear-that-is-only-in-the-rack) |
| **Toggle 2D / isometric view**, **Blueprint view** | [Change the view](views.md) |
| **Color by VLAN**, **Color by Subnet**, **Color by Site**, **Color by Location**, **Color by Status**, **Color by Vendor**, **Color by Kind of cable** | [Colour the diagram](views.md#colour-the-diagram). **Turn colors off** ends it |
| **Route selected link(s) around obstacles** | Bends the selected links around devices |
| **Presentation mode**, **Topology outline (accessible list)** | [Present](present.md#present-your-design), or read the design as a list |
| **Open in Rack designer**, **Open in Network designer**, **Add racks**, **Add a network diagram** | Change designer, or add the other kind to the project |
| **Toggle theme**, **Settings**, **Turn sounds and effects off** | Change the app |
| **Keyboard shortcuts**, **About & privacy** | Help |
| **Take the tour**, **Tour of ports, parts and cables** | [Be shown round, on a sample](help.md#take-the-tour) |
| **What's new** | [What this version and those before it brought](install.md#updates) |
| **New project…**, **Open .nexmap…**, **Save**, **Autosaved projects…** | [Files](saving.md) |
| **Import…**, **Export…** | [Import](import.md) and [export](export.md) |
| **Project logo…** | [The logo on exports and beside the name](logo.md) |
| **Share a safe copy…** | [Without names and addresses](present.md#share-a-safe-copy) |
| **Protect with a password…** | [Encrypt the file](saving.md#protect-a-file-with-a-password). Later: **Change the project password…** |
| **Version history…**, **Compare with another version…** | [Versions](versions.md) |
| **Print labels…** | [Labels](labels.md) for cables, devices and panels |
| **Device configs (Cisco, Arista, Junos, Aruba, MikroTik, netplan)…** | [Starter configurations](configurations.md) |

## In the Rack Designer

| Command | What it does |
| --- | --- |
| **Add a rack**, **Clone this rack**, **Insert a rack template…** | [Start a rack](racks.md#start-with-a-rack) |
| **New room for racks…**, **All rooms: racks, space, power and weight**, **Show all rooms** | [Racks in several rooms](areas.md) |
| **Rename this room**, **Duplicate this room**, **Merge this room into another…**, **Delete this room…** | [Change a room](areas.md#change-a-room): the one you picked, or the one in view |
| **Move racks to a room…**, **Copy racks**, **Paste racks into this room** | [The racks you picked](areas.md#several-racks-at-once), or the one in view |
| **Paste a parts list into the rack…** | [Mounts gear from a list](racks.md#mount-a-parts-list) |
| **Connect ports…**, **Cable tool** | [Cable it](cabling.md) |
| **Find a device in the racks** | Goes to the search box |
| **Ports and parts of the selected device…** | [Compose its front and back](ports.md) |
| **Put cables right that need something in between…** | Asks once for each kind of pair. [What goes in between](cabling.md#what-goes-in-between) |
| **Colour cables by their kind, or by their own colour** | [Tell cables apart](cable-kinds.md#tell-cables-apart) |
| **Rack row view**, **Single rack view**, **3D rack view**, **Show the other face of the rack (front / rear)** | Change the view |
| **Show or hide device names on the rack**, **Annotate all devices in the rack**, **Add a title block to the rack**, **Add a cable legend to the rack** | [Finish the drawing](rack-lists.md#finish-the-drawing) |
| **Export handoff (install packet, cable schedule, BOM, rack elevation)…** | [Hand it over](rack-lists.md) |

The file, view and help commands above are there too. Commands about the network, such as rules
and device configurations, only appear when the project has a diagram.

In a [view-only tab](saving.md#two-tabs) the palette offers only what doesn't change the
project, and **New project…** and **Open .nexmap…**.
