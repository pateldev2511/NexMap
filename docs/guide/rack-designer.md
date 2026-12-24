# The Rack Designer

A [rack](glossary.md#rack) is the tall metal cabinet that holds network
equipment: switches, servers, storage, power units. The Rack Designer lets you
plan exactly what goes where, how it's cabled, and whether the power and space
add up, before anyone lifts a screwdriver.

Open it from the launch screen (**Rack Designer**), or press **Switch
designer** in the Network Designer to see the *same project's* racks.

<p align="center">
  <img src="../assets/screens/rack.jpg" alt="The Rack Designer: a gear library on the left, a 42U rack full of realistic equipment in the middle, and suggestions and a cable schedule on the right" width="100%">
</p>

## Start with a rack

- **Pick a ready-made rack** from **Templates**: Home lab (6U), Home media +
  NAS (12U), Small office IDF (12U), Office server room (24U), and three
  42U enterprise racks (core, compute and edge).
- Or **+ Rack** to add an empty one, choosing its type: enclosed 42U,
  4-post 24U, server 24U, open 2-post 42U, wall-mount 12U or 6U, or 23-inch 42U.

Racks are measured in **U** ([rack units](glossary.md#u-rack-unit)); one U is
1.75 inches, the height of a thin switch.

## Two ways to look

- **Row view** shows all your racks side by side, like walking down a server
  room aisle. Drag equipment between racks, show the rear,
  and color everything by **status**, **owner**, or what happens **if power
  feed A or B fails**. A summary strip adds up space, power and weight.
- **Single rack** shows one rack up close. Flip between **Front** and **Rear**;
  equipment mounted at the back doesn't clash with equipment at the front.

**Find any device** searches every rack by name, model, owner, asset tag, serial or VLAN.
Press **Enter** for the next match and **Shift+Enter** for the one before.

<p align="center">
  <img src="../assets/screens/rack-row.jpg" alt="The row view with several racks side by side" width="90%">
</p>

## Add equipment

The **Library** on the left has 34 kinds of gear (switches, routers,
firewalls, servers, storage, power units, patch panels, cable managers and
more), each drawn like the real hardware.

- **Click** a piece of gear, then **click a free slot**, or **drag** it in.
  NexMap highlights the slots that fit and warns about clashes.
- Half-width gear can go **left** or **right**, and power strips mount on the
  side rails.
- **Parts list**: paste a quote or parts list as text and NexMap mounts the
  equipment for you, bottom-up, telling you about any lines it didn't recognise.

Gear you unmount, and gear left by a deleted rack, waits under **Unplaced gear** at the top of
the Library. Click or drag it back into any rack, or delete it.

Select nothing to rename the rack, set its power and weight caps, or delete it.

Select a device to edit its placement, hardware, power, cabling and asset
details on the right. Select several to edit them together, for example to
give them consecutive asset tags.

## Cable it

- **Drag from one port to another**, or click **+ Connect ports…** to pick
  them from a list with a color, label and length.
- **Patch from topology**: if you've drawn the network in the Network
  Designer, one click cables every connection between racked equipment, using
  the exact ports you named, labelling the cables and estimating their length.
  If a named port is already taken, NexMap tells you instead of guessing.
- **Auto-length** fills in missing cable lengths.

The **cable schedule** on the right lists every cable.

## Power that holds up on the day

Each device can be fed from power **feed A**, **feed B**, or both. NexMap adds
up the load on every power strip ([PDU](glossary.md#pdu)) and
[UPS](glossary.md#ups), and shows what happens **if one feed fails**: which
strips would trip, and which single-corded equipment would go dark. Smart
suggestions point out unbalanced feeds, missing power strips, too few outlets
and strips running past 80% of their rating.

## The health score

The colored score near the top (for example **75 / 100**) rates the rack on
**capacity**, **redundancy**, **cabling** and **inventory**. Hover over it to
see the biggest risk. **Smart suggestions** on the right list what to fix,
grouped by urgency, and **Fix all safe** applies the safe ones.

## Make it look finished

- **Annotate all** moves device names into a clean column beside the rack.
- **Title block** and **Legend** add a drawing frame and a color key.
- **Hide names** for a cleaner picture.

## Hand it over: Export handoff

**Export handoff** gathers everything an installer needs. Choose whether it
covers **this rack** or **all racks**:

| Export | What you get |
| --- | --- |
| **Install packet** (PDF or PNG) | The rack drawing plus tables of every cable, power cord and power-strip outlet |
| **Cable schedule** (CSV) | Every cable: rack, U and port at both ends, color, label, length |
| **Power cords** / **Power strips** (CSV) | Which device plugs into which outlet |
| **Bill of materials** (CSV) | A parts list for ordering |
| **Labels** (PDF or print) | Labels for cables, devices and patch panels, see below |
| **Rack elevation** (PDF or PNG) | The drawing on its own |

Each file is named after what it covers, and a rack export includes cables
that run to other racks, with the far rack named. If an export fails (for
example, a huge drawing the browser can't render), NexMap says why and offers
**Retry**.

### Printing labels

Open **Export handoff → Print labels…**, or type "labels" in the command
palette (`Ctrl`/`⌘` + `K`).

- **What to label:** every cable at both ends, devices, or patch-panel ports,
  for one rack, all racks, or the devices you have selected.
- **Label stock:** common Avery sheets (A4 and Letter), 9 to 24 mm label-printer
  tape, or **My own sheet**, where you type in its measurements.
- **Flag** folds a cable label round the cable so the text shows on both faces.
  Set the cable's thickness and NexMap leaves that strip blank.
- **Part-used sheet?** Click the first free label in the preview.
- Choose what each label shows. The optional **QR code** holds the full path as
  plain text, such as `HQ/28/RK001/SW01/Gi1/0/13`. It is not a web link.

Print at **100%**, not "fit to page". If the print lands slightly off, use
**Printer alignment** to shift it.

## From rack to network diagram

A rack and a network diagram are two views of one project. Gear you mount in a
rack isn't put on the diagram by itself. Open the project in the **Network
designer** and NexMap offers to **add the devices from your racks**: it arranges
them from the edge of the network down and connects them the way they are cabled,
following each cable through the patch panels. Power strips, UPS units, patch
panels and cable managers stay in the rack. What you have already drawn doesn't
move, and one undo takes it all back.
