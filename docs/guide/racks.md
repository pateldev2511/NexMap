# The Rack Designer

A [rack](glossary.md#rack) is the metal cabinet that holds network equipment. The Rack
Designer shows what goes where, how it is cabled, and whether power and space add up,
before anyone lifts a screwdriver.

Open it from the launch screen, or with **New → Racks**. You don't need a network diagram: a
project can be racks and nothing else. If you have a diagram already, press **Add racks** in
the top bar. Both designers then work on the **same project**. Where this page says <kbd>Ctrl</kbd>, use <kbd>Cmd</kbd> on a
Mac.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-dark.webp"><img src="images/rack-light.webp" alt="The Rack Designer with one rack up close: the gear library on the left, a cabled 42U rack in the middle, and the settings of the rack, suggestions and the cable schedule on the right"></picture>

## Start with a rack

- **From an example**: pick one under **Templates**. See
  [Rack examples](templates.md#rack-examples).
- **From nothing**: choose a [rack type](rack-gear.md#rack-types) and press **+ New
  rack**, or pick a size under **New → Racks**. Later, **+ Rack** adds one more: choose **On the
  floor** or **On a wall**, a size, a name and a room. You can add several at once.
- **From one you have**: **Clone** copies the rack with its gear and cabling, without addresses, serial numbers and asset tags.

Select nothing, and the panel on the right shows the rack itself: its **Rack name**, whether it
is **On the floor** or **On a wall**, **How it is built**, its **Room**, **Height (U)**, **Depth
(mm)**, **Power cap (W)** and **Weight cap (kg)**, and **Delete rack**. A rack can't be made lower
than its highest gear.

Racks in several rooms, or on a wall? See [Rooms and wall racks](areas.md).

Racks are measured in **U** ([rack units](glossary.md#u-rack-unit)). One U is 1.75 inches,
the height of a thin switch. U1 is at the bottom.

## Three ways to look

| View | Good for |
| --- | --- |
| **Row view** | All racks side by side: moving gear between them, and seeing the totals |
| **Single rack** | One rack up close: exact placing, both faces, callouts |
| **3D** | Walking around: front, rear and depth |

You can place gear, move it and pull cables in all three.

### Look at the whole row

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-row-dark.webp"><img src="images/rack-row-light.webp" alt="The row view: two racks side by side with front and rear faces, and a strip above them with totals for space, power and weight"></picture>

- The strip at the top adds up the racks: free space, power against the caps, weight, and
  how the load is spread over [feed A and feed B](power.md).
- **Show rear** and **Hide rear** switch the back of every rack on and off.
- **Color** tints the gear: **Gear (realistic)** as it looks, by **Status** or **Owner**, or
  by what happens **If feed A fails** or **If feed B fails**.
- Racks stand on one floor line, and racks [on a wall](areas.md) hang above it.
- Drag a rack by its name to another place in the row, or use the arrows under it.
- Click a rack's name to open it in **Single rack**. <kbd>Ctrl</kbd>-click it to [pick several](areas.md#several-racks-at-once).
- Right-click a rack, or press the three dots beside its name, to move, copy or delete it.

### Look at one rack

Choose the rack from the list, and switch between **Front** and **Rear**. The number beside
each is how many things are mounted there. Shallow gear at the front and at the back can
share the same U.

### Look around in 3D

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-3d-dark.webp"><img src="images/rack-3d-light.webp" alt="A rack in 3D from the front left, with bundles of blue and orange patch cables running from patch panels to switches"></picture>

Drag to turn, scroll to zoom, and use **angle**, **front** and **rear** to jump to a side.
Pull a cable from any socket, or drag a selected device to another place. 3D needs a
browser with WebGL. If it is off, NexMap says so, and the other two views do the same work.

### Find something

Type in **Find any device…**. It searches every rack by name, type, vendor, model, role,
owner, asset tag, serial, status, address, notes, port and VLAN (`vlan20`).
<kbd>Enter</kbd> goes to the next match and <kbd>Shift</kbd>+<kbd>Enter</kbd> to the one
before.

## Mount gear

The library on the left has [34 kinds of gear](rack-gear.md#gear-in-the-library).

1. **Click** a piece of gear, then click a free place in a rack. Or **drag** it there.
2. NexMap highlights where it fits and shows clashes in red.
3. **Place at U…** at the top picks a free place for you. In the row and 3D views the button
   is called **Pick for me**.

In **Single rack**, double-click a free space to place the same gear once more.

- **Full**, **L**, **R** choose the whole width or one half for the gear you place. Two
  half-width devices share one U.
- **Power strips** and vertical cable managers go on the rails at the side, and take no U.
  For these the choice is **Auto**, **L** or **R**.

### Move, change and remove

Click a device to select it. Then:

- **Drag** it to another place or another rack, or press <kbd>↑</kbd> and <kbd>↓</kbd> to
  move it one U.
- **Unmount** takes it out of the rack but keeps it in the project. It waits under
  **Unplaced gear** at the top of the library, with its cables and details. Click or drag
  it back.
- **Delete** removes it from the project.

Deleting a **rack** keeps its gear, too: it goes to **Unplaced gear**.

### The details of a device

| Tab | What is there |
| --- | --- |
| **Placement** | Type, position and ports, moving up and down, **Unmount**, **Delete**, and which rack it is in |
| **Hardware** | **Apply known model…**, vendor, model, role, **Accessory**, **Airflow** and a **Photo** |
| **Power** | Watts, weight, depth, power feed and, for strips and UPS units, the rating. See [Power, space and health](power.md) |
| **Cabling** | Its cables, **+ Cable from this device…** and, for a patch panel, [**Join front and rear ports**](cabling.md#patch-panels) |
| **Asset** | Status, serial, asset tag, owner, warranty, **Price (USD)** and notes |

With a **Photo**, the device looks like your real one, also in exports. Use a PNG, JPEG or
WebP file of up to 512 KB.

### Change several at once

Select several with <kbd>Shift</kbd> and a click, or drag a box around them in **Single
rack**. You can then set their status, power feed, owner, warranty and price together, and give
them numbered **asset tags** that begin with a prefix of yours, such as `DC1-R01`.

## Mount a parts list

Have a quote or an order? Press **Parts list** and paste it, one item a line:

```parts
2x Cisco Catalyst 9300-48P
Dell PowerEdge R750
2 x 24-port patch panel
1U cable manager
APC Smart-UPS SRT 2200
metered PDU
```

NexMap shows what it understood and where each item will go, the heaviest at the bottom.
[Known models](rack-gear.md#known-hardware-models) get their real height and weight. Other
lines are matched by what they are. Lines it doesn't recognise are listed and skipped, as
are cables, licences and rail kits. Nothing happens until you press **Mount**, and one undo
takes it all back. One line can stand for up to 100 pieces.

## From rack to network diagram

Racks stay racks until you decide otherwise: NexMap doesn't ask for a diagram, and doesn't
check for one. When you want one, press **Add a network diagram** in the top bar. The Network
Designer opens and gives you the choice:

- **Add … devices to the diagram** brings in the network gear from your racks.
- **Choose which** lets you pick, one by one. It has the power strips and panels too: what you add
  is in the rack and on the diagram from then on.
- **Start with an empty diagram** leaves the drawing to you.

If you take your gear along, NexMap arranges it from
the edge of the network downwards and connects them the way they are cabled. Power strips,
UPS units without an address, patch panels and cable managers stay in the rack. For each device you
can [say otherwise](devices.md#network-rack-or-both). Both designers show the same device, so nothing is
in your lists twice.

What you had already drawn doesn't move, and one undo takes it back. Rack gear you add later
is offered in a small note above the diagram, and the command **Add rack gear to the diagram**
does the same at any time.

It works the other way round as well: select a device on the diagram and choose a rack
under **Rack placement**.

## What's next

- [Racks on a wall and in several rooms](areas.md)
- [Cable the rack](cabling.md)
- [Check power, space and health](power.md)
- [Hand it over](rack-lists.md): drawings, schedules and parts lists
- [Print labels](labels.md)
