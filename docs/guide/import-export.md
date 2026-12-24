# Import and export

## Importing

Press **Import** in the top bar and choose a file, or drop one on the dialog. NexMap shows a **preview**
first: what will be added, and any rows it had to skip and why. Nothing changes
until you confirm, and the whole import can be undone in one step. If a file
can't be read, **Choose another file** lets you try again.

| You have… | NexMap brings in |
| --- | --- |
| **A spreadsheet (CSV)** of devices | Devices with name, type, vendor, model, role, location, address and notes. Match your columns to NexMap's in the preview. |
| **A CSV of connections** | Links between devices you already have, by name, with their ports, VLANs, mode, port-channel and circuit ID. If a name matches two devices, NexMap asks you to rename them rather than guess. |
| **A CSV of subnets or VLANs** | Your IP plan or VLAN list. NexMap recognises it from the column headings. |
| **A Visio drawing** (`.vsdx`) | Devices, connections, frames and notes, laid out like the drawing. Choose the pages. See below. |
| **A draw.io diagram** (uncompressed `.drawio`/`.xml`) | Devices and connections, page by page. |
| **A GraphML file** | Devices and connections. |
| **An Nmap scan** (XML) | Every host that was up, with its address and name. |
| **A NetBox export** (JSON) | Devices with their role, model, vendor, site and address. |
| **A topology JSON file** | Devices and links. |
| **Command output** (a `.txt` or `.log` file, or pasted) | Devices, ports, VLANs, addresses, serial numbers and links from what your switches and routers print, merged into the devices you already have. See below. |
| **A picture** (PNG, JPG, WebP, GIF or SVG) | A background image to draw over, such as a floor plan. |

For device and connection lists, the preview names any column it has no field for.

Files can be up to 20 MB.

> [!TIP]
> **Paste works too.** Copy rows from a spreadsheet, click the canvas and press
> <kbd>Ctrl</kbd>+<kbd>V</kbd>: they become devices or links. Paste an image
> to use it as a background.

### Paste what your switches tell you

NexMap can't scan your network: it runs in your browser and never contacts
anything. But your switches already know what is plugged into them. Log in to
one, run a few commands, and paste the output into **Import → Paste command
output**:

| To fill in… | Run |
| --- | --- |
| Neighbours and the links between them | `show cdp neighbors detail` or `show lldp neighbors detail` |
| Ports with their VLAN, speed and description | `show interfaces status` |
| VLAN names | `show vlan brief` |
| Port and VLAN interface addresses | `show ip interface brief` |
| Model and serial number | `show inventory` or `show version` |
| All of the configuration above in one go | `show running-config`, or just the `interface` and `vlan` parts |
| Which port a host is on | `show ip arp` together with `show mac address-table` |
| Addresses seen by a Linux, Mac or Windows computer | `arp -a` |

This works with Cisco IOS, IOS-XE and NX-OS, and with Arista. Passwords and
every setting NexMap has no place for are ignored.

Include the prompt line (such as `core-sw1#show interfaces status`) so NexMap
knows which device was speaking. You can paste several commands and several
devices at once; a link reported from both ends is drawn once.

**Review before anything changes.** NexMap finds each device in your design by
name (upper and lower case and the domain don't matter), then by serial number
or address. If it can't tell, or gets it wrong, choose the right device from the
list. `Gi1/0/1` and `GigabitEthernet1/0/1` are the same port. Then it shows:

- **New**: blanks it can fill, and devices, ports, VLANs and links to add.
- **Changed**: the same thing with more detail, such as `10.0.0.2` becoming
  `10.0.0.2/24`. You see the old value and the new one.
- **Conflicts**: your design says something else. These start unticked, so
  nothing you typed is replaced unless you say so.

Tick what you want and press **Import**. It is one step to undo.

Links learned from an ARP table are marked **inferred**: they show that two
devices could talk, not how they're cabled.

### Bring in a Visio drawing

Choose a `.vsdx` file. NexMap shows a small map of every page: tick the ones you
want. Then check **What the shapes are**: shapes from Visio's network stencils
are recognised by name, and you can change what any of them becomes or leave it
out.

- Anything a connector is attached to becomes a device, even a plain box.
- A line that isn't attached but touches a device is joined to it, and NexMap
  tells you how many there were.
- Shape data such as IP address, manufacturer and serial number is kept.
- A frame around devices becomes a zone, and other text becomes a note.

Pictures, formatting and macros are not read. For an older `.vsd` file, open it
in Visio and save it as `.vsdx` first.

## Exporting

Press **Export** (<kbd>Ctrl</kbd>+<kbd>E</kbd>). Pick a format at the top;
the preview shows exactly what you'll get.

<p align="center">
  <img src="../assets/screens/export.jpg" alt="The Export dialog with format buttons, a preview of the diagram, and options for scope, scale, background, labels, projection, style and risk highlighting" width="90%">
</p>

| Format | Good for |
| --- | --- |
| **PNG** / **JPG** | A picture for a document, chat or slide |
| **SVG** | A sharp, scalable drawing for designers and print |
| **HTML (viewer)** | A single web page anyone can open and pan or zoom, no NexMap needed |
| **Documentation (HTML)** | An as-built document with the diagram, inventory, IP plan, port maps, racks, risks and findings. Opens anywhere, works offline, prints cleanly |
| **Documentation (Markdown)** | The same document as text, for a wiki or a repository |
| **PDF** | Printing or sending a document. A big design can spread over readable sheets with an index, or get a page for each zone or site; your declared rules follow |
| **ZIP package** | A complete handoff (see below) |
| **CSV · Inventory** / **CSV · Links** | Device and connection lists for a spreadsheet |
| **CSV · Rules** | Your declared rules, whether each one holds, and what breaks it |

**Options:**

- **Scope**: the whole diagram or just what you've selected.
- **Scale**: how sharp a picture is (higher is sharper and bigger).
- **Background**: transparent or a color.
- **Labels**: include device names or not.
- **Projection**: flat, 3D isometric, or a blueprint sheet with a title block.
- **Color by**: draw the diagram colored by VLAN, subnet, site, location,
  status or vendor, with a legend. Starts on whatever the canvas is showing.
- **Style**: plain, or modern with cards and shadows.
- **Highlight risks**: tint single points of failure and conflicts.
- **Filename**: defaults to your project name.

Very large diagrams are scaled down automatically to stay within what the
browser can draw, and NexMap tells you when it does.

### The ZIP package

Everything about the project in one file, always the whole project:

- `project.nexmap`: the editable project, to open in NexMap
- `diagram.svg`, `diagram.png`, `diagram.pdf`: the picture, exactly as previewed
- `inventory.csv` and `links.csv`: device and connection lists
- `validation-report.txt`: every issue NexMap found
- `documentation.html` and `documentation.md`: the as-built document
- `rules.csv`: your declared rules, if you have any

For racks, use **Export handoff** in the [Rack Designer](rack-designer.md#hand-it-over-export-handoff).

## Device configs

NexMap can write a starter configuration for each switch, router, firewall and
server. Select a device and press **Config…** in the inspector, or open
**More → Device configs**.

It fills in the hostname, VLANs, port descriptions ("to core-sw Gi1/0/1"),
access and trunk settings, addresses and the default gateway, as far as the
diagram records them. Anything missing becomes a `TODO` comment, and the same
list shows above the preview.

- **Syntax**: Cisco IOS / IOS-XE, Arista EOS, Juniper Junos (`set` commands),
  Aruba AOS-CX, MikroTik RouterOS or Linux netplan. NexMap picks one from the
  vendor and model; change it if that's wrong.
- **Copy**, **Download**, or **Download all** as a ZIP. The ZIP skips devices
  whose vendor has no matching syntax, unless you pick one for them.
- **Port names** must be the platform's own (`Gi1/0/1`, `ge-0/0/0`, `ether1`).
  Lines for any other port are commented out until you rename it.

> [!IMPORTANT]
> These are starting points, not finished configurations. Review every line
> before you use it. NexMap never writes logins, SNMP settings or access rules.
