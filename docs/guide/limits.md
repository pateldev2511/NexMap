# File types, compatibility and limits

What NexMap reads and writes, which files work where, and how large things can be.

## NexMap's own files

| File | What it is | Made by |
| --- | --- | --- |
| `.nexmap` | A whole project: diagram, racks, cables, addresses, rules, notes and pictures | **Save** |
| `.nexrules` | Only your [rules](rules.md#use-rules-in-another-project) | **Save rules as file** |
| `nexmap-settings.json` | Your [settings](settings.md#data-and-privacy) | **Settings → Export** |

All of them are plain text in a format called JSON, except a project with a password, which
is encrypted. The
[format is documented](https://github.com/NetBlueprints/nexmap-web/blob/main/docs/FORMAT.md)
for people who write their own tools. **Open** also accepts a project whose name ends in
`.json`.

## Older and newer versions

- NexMap opens files from **every older version** and upgrades them. After you save, older
  versions can't open the file any more. NexMap tells you when it upgrades one.
- A file from a **newer version** is refused, with the reason. Reload NexMap to get the
  newest version. In your own copy, ask whoever runs it to update.

## Web and desktop projects

There are two NexMaps: this **web app** and a **desktop app** for Windows, macOS and Linux.
They look alike, but they are separate programs with separate files.

- A project from the desktop app **can't be opened, imported or compared** here, and the
  other way round. Both files may end in `.nexmap`.
- When you try, NexMap says that the file was made with the desktop app. Nothing happens to
  the file, or to the project you have open.
- To move the contents, export lists from one and
  [import](import-tables.md) them in the other. Positions, racks and rules don't come
  along.

Choose one of the two for a project and stay with it.

## Other formats

| Format | Read | Written |
| --- | --- | --- |
| CSV | Devices, links, subnets, VLANs | Inventory, links, rules, cable schedule, power cords, power strips, bill of materials, changes |
| Visio `.vsdx`, `.vsdm`, `.vstx` | Yes | No |
| draw.io, GraphML | Yes | No |
| Nmap XML, NetBox JSON | Yes | No |
| JSON with devices and links | Yes | No |
| Command output | Yes | No, but [starter configurations](configurations.md) |
| PNG, JPG, SVG | As a background or a [logo](logo.md) | Yes |
| WebP | As a background or a [logo](logo.md) | No |
| GIF | As a background | No |
| PDF, HTML, Markdown, ZIP | No | Yes |
| Excel `.xlsx`, Visio `.vsd` | No. Save as CSV or `.vsdx` first | No |

## Limits

These keep the app responsive, and stop a damaged file from freezing it.

| What | Limit |
| --- | --- |
| File to import or compare | 20 MB |
| Background picture | 10,000 pixels a side and 32 million in all |
| Photo of a device in a rack | 512 KB |
| [Logo](logo.md) you choose | 10 MB, 50 million pixels and 16,384 a side. Kept with at most 2,048 a side and 512 KB |
| All logos and pictures of that kind in a project | 20 MB |
| Pasted command output on the canvas | 2,000,000 characters |
| Visio | 200 pages, 10,000 shapes a page, 5,000 devices |
| Height of a rack | 1 to 1,000 U |
| VLAN numbers | 1 to 4094 |
| Number in a rule | 1 to 500 |
| Pieces in one line of a parts list | 100 |
| Pieces when you split a range | 256 |
| Password | At least 8 characters |
| Automatic versions | 50 for each project |
| Named versions | 100 for each project |
| Name of a version | 80 characters |
| Zoom | 10% to 400% |
| VLAN lines on one connection | 8 |
| Sheets in a PDF | 80 |
| Text that counts as readable in a PDF | 6 points or more |

There is no fixed limit for devices in a project. Designs with hundreds of devices are
comfortable on an ordinary computer. With thousands, turn off **Living motion** and work
with [layers](places.md#layers).

How much your browser stores depends on the browser and your disk. **Settings → Data &
privacy** shows what is used.

## Sizes and units

| Unit | Used for |
| --- | --- |
| Pixels | Positions on the canvas |
| U (1.75 inches) | Heights in a rack |
| Millimetres | Depth, labels |
| Kilograms, watts | Weight and power |
| Feet | Lengths of cables |

The units can't be changed.
