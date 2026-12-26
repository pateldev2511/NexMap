# Print labels

Labels for cables, devices and patch panels, straight from the design. They go on ordinary
label sheets or on label-printer tape.

Open **Print labels** in one of these ways:

- **Export handoff → Print labels…** in the [Rack Designer](racks.md);
- <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac), then type `labels`.
  This works in both designers.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/labels-dark.webp"><img src="images/labels-light.webp" alt="The Print labels window: cable labels on an A4 sheet, with the choices on the left and a preview of one label and the whole page on the right"></picture>

## Choose what to print

1. **Cables**, **Devices** or **Patch panels**.
2. **Print**: all racks, one [room](areas.md), one rack, or the devices you selected.
3. **Label stock**: what is in your printer. See the [list](#label-stock).
4. **Show**: tick what each label should say.

| Labels for | What they can show |
| --- | --- |
| **Cables** | Cable label, This end, Far end, Color, Length, Kind of cable, Rack and U |
| **Devices** | Rack and U, Model, Asset tag |
| **Patch panels** | Goes to, Panel name, Rack and U. **Include ports with no cable** adds the empty ones |

If a label is too small for everything, the last things in the list are left out first.

**Logo** puts [the project's logo](logo.md) in front of the text, small. It is off until you tick it.

**QR code** adds a code that holds the full address as plain text, such as
`HQ/RK001/SW01/Gi1/0/13`. It is not a web link, and nothing is looked up when someone scans
it.

**Copies** prints each label up to 20 times. For cables, **Cable ends** chooses between
both ends and only the ends in this rack or room. A label for a cable to another room names the
far rack and its room.

## Flags around a cable

For cables, set **Shape** to **Flag**. The label folds around the cable and sticks to
itself, with the same text on both sides, so you can read it from either. Type the **Cable
thickness**, and NexMap leaves that strip blank. An ordinary network cable is about 6 mm.

## Label stock

Is yours not listed? Choose **My own sheet…** and measure it: how many labels **Across** and
**Down**, the **Label width** and **Label height**, the **Left margin** and **Top margin**,
and the **Gap across** and **Gap down**. NexMap tells you if the labels would run off the
page. For tape, **Length** can fit the text or be fixed.

NexMap remembers your choices in this browser.

| Stock | Size |
| --- | --- |
| **Avery L7651** (A4) | 38.1 × 21.2 mm, 65 a sheet |
| **Avery L7160** (A4) | 63.5 × 38.1 mm, 21 a sheet |
| **Avery L7159** (A4) | 63.5 × 33.9 mm, 24 a sheet |
| **Avery L4731** (A4) | 25.4 × 10 mm, 189 a sheet |
| **Avery 5160** (Letter) | 2⅝ × 1 in, 30 a sheet |
| **Avery 5163** (Letter) | 4 × 2 in, 10 a sheet |
| **Avery 5167** (Letter) | 1¾ × ½ in, 80 a sheet |
| **9 mm tape** | Label printer tape, any length |
| **12 mm tape** | Label printer tape, any length |
| **18 mm tape** | Label printer tape, any length |
| **24 mm tape** | Label printer tape, any length |

## Print

1. **Print…** opens your browser's print window. **Download PDF** saves a file instead.
2. Set the scale to **100%** or **Actual size**, never "Fit to page". Otherwise nothing
   lines up.
3. Print one page on plain paper first and hold it against the label sheet.

**A sheet you have used in part?** Click the first free label in the preview, or type its
number in **Start at label**. Below the preview, NexMap says which label is free after this
print.

**A little off?** Open **Printer alignment**, measure how far, and type it in **Move
right** and **Move down**. Use a negative number for left or up.

## Good to know

- A cable has a **Cable label** only if you gave it one.
  [Patch from topology](cabling.md#cable-what-the-diagram-says) numbers them for you.
- The site in front of an address comes from [Locations](places.md#locations).
- **Goes to** on a patch panel shows the cable plugged into that port.
