# Export

Make something you can send, print or hand over. Press **Export** or
<kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>Cmd</kbd>+<kbd>E</kbd> on a Mac), pick a format at the
top, and check the preview: the file looks the same.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/export-dark.webp"><img src="images/export-light.webp" alt="The Export window: a row of formats, a preview of the diagram, and choices for scope, scale, background, labels, projection, color, style and risks"></picture>

For racks, use **Export handoff** in the [Rack Designer](rack-lists.md) instead.

## Formats

| Format | Good for |
| --- | --- |
| **PNG** | A picture for a document, a chat or a slide. Can have a transparent background |
| **JPG** | The same, as a smaller file, always with a background |
| **SVG** | A drawing that stays sharp at any size, for print and for designers |
| **HTML (viewer)** | One web page that anyone can open, move around in and zoom. No NexMap needed, and it works offline |
| **Documentation (HTML)** | [The as-built document](#the-documentation), to read, print or send |
| **Documentation (Markdown)** | The same as text, for a wiki or a repository. Without the picture |
| **PDF** | Printing, on [one page or many](#pdf-pages) |
| **ZIP package** | [Everything in one file](#the-zip-package) |
| **CSV · Inventory** | A spreadsheet of your devices |
| **CSV · Links** | A spreadsheet of your connections, with ports and VLANs |
| **CSV · Rules** | Your [rules](rules.md), whether each holds, and what breaks it |

To let someone **edit** the design, send the `.nexmap` file that **Save** makes. To send it
to an outsider, [make a safe copy](present.md#share-a-safe-copy) first.

## Options

You only see the options that apply to the format.

| Option | What it does |
| --- | --- |
| **Scope** | **Entire diagram**, or **Selection only**: select something before you open the window |
| **Scale / DPI** | From 0.5× to 4×. Higher is sharper and makes a larger file. 2× is good for documents, 3× or 4× for print |
| **Hidden layers** | Shown when a [hidden layer](places.md#layers) has something on it. It is left out, unless you tick **Include what is on them**. The same for every format: see [below](#hidden-layers) |
| **Rack-only gear** | Shown when gear that [belongs only in a rack](devices.md#network-rack-or-both) is on the diagram. It is included, also when the canvas hides it, until you clear the tick |
| **Background** | **Transparent**, or a colour |
| **Quality** | JPG only: smaller file or better picture |
| **Labels** | **Include device names**, or leave them out. Without them, [the logo](logo.md) stays out too |
| **Projection** | **Flat (2D)**, **Isometric**, or **Blueprint sheet** with a title block |
| **Color by** | Colour the diagram by VLAN, subnet, site, location, status or vendor, with a legend. Starts with what the canvas shows |
| **Style** | **Modern (cards, shadows, dot grid)**, or plain |
| **Risks** | **Highlight risks (SPOF / conflicts)** marks single points of failure |
| **Pages**, **Paper**, **Small text** | PDF only, see [below](#pdf-pages) |
| **Logo** | Shown when the project has [a logo](logo.md). **Show the project's logo** puts it in its place, until you clear the tick |
| **Filename** | The project's name, if you leave it empty |


Names of zones are lettered in whichever colour can be read on the zone, whatever colour that is.

## Hidden layers

An export shows what you see. What is on a hidden layer stays out of the pictures, the documentation, the lists
and the ZIP package, until you tick **Include what is on them**. The window says how many
items that is, and so does the message when the export is ready.

In the documentation and the reports, nothing hidden has its name in a list, a finding, a rule or at the far end
of a cable. They still tell the truth about the design:

- The **Summary** says what was left out: *Left out: 2 devices and 1 connection on hidden
  layers.*
- **What is taken is counted.** Addresses, space in a rack, power and weight include hidden devices, and
  the text says so. Nobody plans with an address that isn't free.
- **Health and rules are judged on the whole design.** A weak point or a broken rule on a hidden layer
  is counted, without its name.

Two things to know:

- **`project.nexmap` in the ZIP package always has everything.** Anyone who opens it can show the
  hidden layers. To give away less, [make a safe copy](present.md#share-a-safe-copy), or delete
  what is on the layer in a copy first.
- Gear that is only in a rack and was never put on the diagram is not on a layer. It is always in
  the documentation.

## PDF pages

A large design on one sheet has names too small to read. NexMap works out how large they
would print, and suggests the best of these under **Pages**:

- **Everything on one page.** If the names would be tiny, it says how many points.
- **Readable size**, over several sheets with an index. The first page shows which sheet is
  where, and the sheets overlap a little so that every device is whole on one of them.
- **A page for each site**, building, floor, room, [zone](notes.md#zones) or
  [saved view](views.md#save-a-view), with an overview in front. NexMap offers those your design
  has.

**Paper** can be A4, Letter or A3, and **Landscape**, **Portrait** or **Turned to fit**, which turns
each page the way its drawing is largest. If you have [rules](rules.md), they follow after the
drawing.

### A page for each site

<picture><source media="(prefers-color-scheme: dark)" srcset="images/handoff-dark.webp"><img src="images/handoff-light.webp" alt="The Export window with a PDF of ten sites: a sheet with the head office as it will print, and beside it the list of pages, each with a tick, its number of devices and the size of its text"></picture>

- **The overview** has a card for each page, with its number of devices, the worst finding and the
  page it is on.
- **Every device is on exactly one page.** Devices without a site have one of their own. A device
  that several views show is on the page of the first. Gear that is only in racks is listed at the
  end.
- **Each page** has its title, what the pictures and colours on it mean, and a list of the links
  that leave it, with the page each goes on on. A blue sign such as `p. 7` at a device says the
  same. On a screen, click it to go there.

The window shows each page before you make it, and how large its text prints. Under 6 points is
too small to read: NexMap warns you and says what helps. Clear the tick at a page to leave it out.
**The whole diagram** is offered too, for those who want the large picture.

**Small text** lets NexMap arrange a page anew where its text would be too small. That is on paper
only: your drawing stays as it is, and zones are left out on such a page.

## The documentation

A project with racks and no diagram gets a *Rack documentation*, without a score for the network.

**Documentation (HTML)** and **Documentation (Markdown)** write the document that is
usually forgotten. It has these chapters, as far as your design has something for them:

| Chapter | What is in it |
| --- | --- |
| **Summary** | Counts and the most important results |
| **Health and risks** | Weak points, with what depends on them |
| **Device inventory** | Every device with its details |
| **IP plan** | Subnets, who has which address, and addresses **Outside any subnet** |
| **VLANs** | Each VLAN and where it is used |
| **Connections** | Every link |
| **Port map** | What is on each port of each device |
| **Racks** | What is mounted where. With [rooms](areas.md), a part for each, with its cables to the others |
| **Validation findings** | What NexMap found |
| **Declared rules** | Your rules and whether they hold |
| **Document notes** | How to read the document |

The HTML version has the diagram in it, opens in any browser and prints cleanly. Print it to
PDF if you need one file for a client.

> [!TIP]
> Fill in roles, serial numbers and notes before you make it. Export it again after a
> change: it takes a second, and it is never out of date.

## The ZIP package

One file with the whole project, for an archive or a handover:

| File | What it is |
| --- | --- |
| `project.nexmap` | The project, to open in NexMap. Keeps its password if it has one |
| `diagram.svg`, `diagram.png`, `diagram.pdf` | The picture as previewed |
| `inventory.csv`, `links.csv` | Devices and connections |
| `validation-report.txt` | Every finding |
| `documentation.html`, `documentation.md` | The document above |
| `rules.csv` | Your rules, if you have any |

Everything except `project.nexmap` can be read by anyone, also when the project has a
password. [Hidden layers](#hidden-layers) are left out of everything except `project.nexmap`.

## If something goes wrong

- **"Export failed" or "scaled down".** Browsers can't draw pictures of any size. NexMap
  reduces a very large one and tells you. Lower the scale, export a selection, or use SVG,
  which has no limit.
- **Export is grey.** There is nothing to export: the canvas is empty, or **Selection only**
  is chosen without a selection.
- **The file doesn't appear.** Look in your browser's downloads. Some browsers ask first
  whether a page may download several files.
- **A spreadsheet shows a quote mark before a value.** Values that begin with `=`, `+`, `-`
  or `@` get one, so that a spreadsheet program can't run them as a formula.
