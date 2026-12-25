# Import

Bring in what you already have: a spreadsheet, a drawing, a scan, or what your switches
print. Press **Import** in the Network Designer and choose a file, or drop one on the
window.

NexMap always shows a **preview** first: what it will add, and what it left out and why.
Nothing changes until you press **Import**. One undo takes the whole import back, and a
[version](versions.md) is kept before it.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/import-paste-dark.webp"><img src="images/import-paste-light.webp" alt="The Import window with command output pasted in: it says it found interface status, VLANs and inventory"></picture>

## What you can bring in

| You have | File | You get |
| --- | --- | --- |
| A spreadsheet of devices, connections, subnets or VLANs | `.csv` | See [Import a spreadsheet](import-tables.md) |
| Output from a switch or router | `.txt`, `.log`, `.cfg`, or pasted | See [Paste command output](import-output.md) |
| A Visio drawing | `.vsdx` (also `.vsdm`, `.vstx`) | [Devices, connections, zones and notes](#visio) |
| A draw.io diagram | `.drawio`, `.xml` | [Devices and connections](#drawio) |
| A GraphML file | `.graphml` | [Devices and connections](#graphml) |
| An Nmap scan | `.xml` | [One device for each host](#nmap) |
| A NetBox export | `.json` | [Devices with their details](#netbox) |
| A list from your own script | `.json` | [Devices and links](#your-own-json) |
| A floor plan or picture | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg` | [A background to draw on](notes.md#pictures) |

A file can be up to 20 MB. What you import is **added** to the open project. Only command
output is matched with devices you already have. Everything else arrives as new devices, so
import a list once.

A `.nexmap` project is not imported. [Open it](saving.md#open-a-file) instead.

## Paste straight onto the canvas

Click the canvas and press <kbd>Ctrl</kbd>+<kbd>V</kbd> (<kbd>Cmd</kbd>+<kbd>V</kbd> on a
Mac):

- **Rows copied from a spreadsheet** become devices, links, subnets or VLANs. The first row
  must have the headings.
- **Command output** becomes devices and links. If it mentions devices you already have, the
  Import window opens so that you can check first.
- **A picture** becomes a background.

## Visio

Choose a `.vsdx` file. NexMap shows a small map of every page.

1. Tick the **pages** you want.
2. Check **What the shapes are**. Shapes from Visio's network stencils are recognised by
   name. For each stencil you can choose another kind of device, or **Leave out**.
3. Decide whether to **Bring in frames and text as zones and notes**.

How shapes are read:

- Anything that a connector is attached to becomes a device, even a plain box.
- A line that isn't attached but touches a shape is joined to it. NexMap says how many
  there were, so check them. Connectors with a loose end are left out.
- Shape data such as IP address, manufacturer, model, serial number, asset tag and location
  is kept.
- A frame around devices becomes a zone. Other text becomes a note.

Not read: pictures, colours and formatting, macros. Up to 200 pages, 10,000 shapes a page
and 5,000 devices in one go. An old `.vsd` file must be opened in Visio and saved as
`.vsdx` first.

## draw.io

NexMap reads **uncompressed** files. If yours isn't, it tells you. In draw.io, save the
file as XML without the "Compressed" option.

Each box becomes a device and each line that is attached at both ends a connection. The
text decides the kind: "Core switch" becomes a switch. All pages are read, and lines are
matched within their page. The layout of the drawing is **not** kept: use
[Tidy up](arrange.md#tidy-up), or arrange it yourself.

## GraphML

Files from yEd and other graph programs. Nodes become devices with their label as the name,
and edges become connections. Colours, sizes and positions are not read.

```xml
<graphml>
  <key id="d0" for="node" attr.name="label"/>
  <graph edgedefault="undirected">
    <node id="n0"><data key="d0">edge-router</data></node>
    <node id="n1"><data key="d0">core-switch</data></node>
    <edge source="n0" target="n1"/>
  </graph>
</graphml>
```

## Nmap

Save a scan as XML with `nmap -oX scan.xml 192.0.2.0/24`, on a network you are allowed to
scan. Every host that was up becomes a device with its name and address, and Nmap's guess
of the operating system goes into the notes. A scan doesn't say how things are connected, so
there are no links.

```xml
<nmaprun>
  <host>
    <status state="up"/>
    <address addr="192.0.2.10" addrtype="ipv4"/>
    <hostnames><hostname name="fileserver"/></hostnames>
  </host>
</nmaprun>
```

## NetBox

Use the JSON that NetBox's API gives for a list of devices (`/api/dcim/devices/`). NexMap
reads the name, role, model, manufacturer, site and primary address of each. If a device lists its
`interfaces`, `power_ports` or `console_ports`, those become its ports, with the connector from their `type`,
such as `10gbase-x-sfpp` or `iec-60320-c14`. Cables and racks are not read.

```json
{
  "results": [
    {
      "name": "core-sw1",
      "role": { "name": "Core switch" },
      "device_type": { "model": "EX4300-48T", "manufacturer": { "name": "Juniper" } },
      "site": { "name": "Head office" },
      "primary_ip": { "address": "192.0.2.2/24" }
    }
  ]
}
```

## Your own JSON

The simplest way to bring in data from a script. `type` is any
[word for a device](devices.md#every-device). Links use the names. A device can list its ports:
`"interfaces": [{ "name": "Te1/1", "kind": "SFP+", "speed": "10G" }]`.

```json
{
  "devices": [
    { "name": "edge-fw", "type": "firewall", "ip": "192.0.2.1", "vendor": "Fortinet" },
    { "name": "core-sw", "type": "switch", "ip": "192.0.2.2", "notes": "Ground floor" }
  ],
  "links": [{ "source": "edge-fw", "target": "core-sw" }]
}
```

Devices can have `name`, `type`, `ip`, `vendor` and `notes`. If a link names a device that
isn't in the file, it is left out and counted in the preview.

## Join two projects

There is no command to merge two projects, but you can copy between them:

1. Open the project you want to take from, press <kbd>Ctrl</kbd>+<kbd>A</kbd> and
   <kbd>Ctrl</kbd>+<kbd>C</kbd>.
2. Open the other project **in the same tab**.
3. Click the canvas and press <kbd>Ctrl</kbd>+<kbd>V</kbd>.

Devices, their links, notes and zones come across. IP addresses are left out, because
addresses must be unique. Racks, subnets, VLANs and rules don't come along. You can copy
rules with [a rules file](rules.md#use-rules-in-another-project), and subnets and VLANs as
[lines of NexText](nextext.md#subnets-and-vlans).

## If it doesn't work

- **The window says it is not valid.** Open the file in a text editor and check that it is
  what you expect. A web page saved by accident is a common cause.
- **Many rows are skipped.** The preview gives the row and the reason. Usually a name is
  missing, or a link names a device that isn't in the project yet.
- **Everything became a Node.** NexMap didn't recognise the kinds. Select them all and
  change the **Type** of each, or correct the file and import it again.
- **Choose another file** lets you try again without closing the window.
