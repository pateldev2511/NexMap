# Hand over a rack

Everything an installer, a buyer or an auditor needs, from the drawing to the list of power
cords. Press **Export handoff** in the [Rack Designer](racks.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-export-dark.webp"><img src="images/rack-export-light.webp" alt="The Export handoff panel: a choice between this rack and all racks, and cards for the install packet, cable schedule, inventory audit, labels and rack elevation"></picture>

## Choose what it covers

- **This rack** or **All racks**, and **One room** if your racks are in [rooms](areas.md). Cables that
  lead to another rack are included, with the name of the rack and the room they go to.
- **Diagram content**: **Diagram**, **Diagram + cable table** or **Cable table only**.
- **Logo**, if the project has [one](logo.md): at the top of the PDF and PNG files, until you clear the tick.

Each file is named after what it covers, such as `all-racks-cables.csv`.

## What you can export

| Card | Buttons | What you get |
| --- | --- | --- |
| **Install packet** | **PDF**, **PNG** | The drawing, and tables of every cable, power cord and power strip. The PDF puts each face on a page of its own, and the tables at a size you can read on site. With rooms, each has a section: its drawing, its racks with their space, power and weight, its note, and the cables to other rooms |
| **Cable schedule** | **CSV** | Every cable: room, rack, U and port at both ends, colour, label, length, [kind](cable-kinds.md#tell-cables-apart) and the modules at its ends. The length of a cable between rooms that nobody has measured is `not known` |
| | **Power cords** | Which outlet each cord goes into, and which supply of a device that has them (CSV) |
| | **Power strips** | The rating and load of each strip and UPS, now and if the other feed fails (CSV) |
| | **Auto-length** | Not an export: fills in missing cable lengths first |
| **Inventory audit** | **BOM** | A bill of materials (CSV): how many of each model, with power and weight. Below the total: the modules, the power supplies and cards, and the cables by kind and length. Always for the whole project, whatever you chose above |
| **Labels** | **Print labels…** | See [Print labels](labels.md) |
| **Rack elevation** | **PDF**, **PNG** | The drawing on its own, as you see it |

The bill of materials has a price column. Type the price of a device in the **Asset** tab,
under **Price (USD)**, or give several the same price at once: select them and use **Price of
each (USD)**. The card says how far you are, such as *$4,200.00 for the 6 with a price*. A line
in the list has a total only when every device in it has a price.

> [!TIP]
> Before you export, look at the **Inventory** part of the
> [health score](power.md#the-health-score), and give everything a name, a model and an
> asset tag. The lists are only as good as what you typed.

In the drawings, each kind of cable has [its own look](cable-kinds.md#tell-cables-apart), and a key below
the racks explains the signs. They tell apart in black and white too.

## Finish the drawing

In **Single rack**, three buttons add things that also appear in the PDF and PNG:

- **Annotate all** puts a label beside the rack for every device on this face, in one neat
  column with lines to the devices. Devices that have a label already are skipped.
- **Title block** adds the project, the rack and the date.
- **Legend** adds a key for the colours of the cables.
- **Hide names** takes the names off the devices, so that they are only read from the
  column beside the rack. **Show names** brings them back. An export of racks without names leaves
  [the logo](logo.md) out too.

The labels are ordinary [notes](notes.md#text-notes): select one to change its
text or its line.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-callouts-dark.webp"><img src="images/rack-callouts-light.webp" alt="A rack with a tidy column of name labels beside it, each with a line to its device, and a title block below"></picture>

## As part of a larger document

- **Documentation (HTML)** and **Documentation (Markdown)** in the
  [Network Designer's export](export.md#the-documentation) have a chapter for each rack,
  with what is mounted at which U, under the room it is in.
- The [ZIP package](export.md#the-zip-package) holds the whole project, with its racks.

In the Rack Designer, <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>Cmd</kbd>+<kbd>E</kbd> on a Mac) opens
**Export handoff** too.

## If an export fails

A drawing of many tall racks can be too large for the browser. NexMap then says why and
offers **Retry**. Export one rack at a time, or choose the PDF, which splits the work into
pages.
