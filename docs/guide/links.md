# Connections

A connection (NexMap also calls it a link) joins two devices: a cable, a Wi-Fi connection
or a VPN. This page shows how to draw one, what you can record, and how to change its look.

## Draw a connection

Pick the **Connect** tool or press <kbd>C</kbd>. Then either:

- **drag** from one device to the other, or
- **click** the first device, then the second.

You don't have to hit the device exactly: the line snaps to the nearest one. You can also
start without the tool. Select a device, and drag from one of the four small circles around
it.

Let go over **empty canvas** and a menu asks what to connect to. Pick a kind of device, and
NexMap adds it there, already connected.

Press <kbd>Esc</kbd> to put a line down that you have started. If you prefer only dragging
or only clicking, change **Connect behavior** in
[Settings](settings.md#mouse-and-touchpad).

## Connect many at once

Select the devices first, then use the bar beside the selection or the
[command palette](command-palette.md):

| Command | What it does |
| --- | --- |
| **Wire to hub (star)** | Connects every selected device to the one switch, router, firewall, load balancer or wireless controller among them. With none or several of those selected, it can't tell which is the hub |
| **Weave into a fabric (auto-connect)** | Joins all selected devices with the fewest and shortest links |
| **Connect to the internet (uplink)** | Links your firewall, or your router if there is no firewall, to an ISP. Adds the ISP if there is none |
| **Add a redundant twin** | Copies the selected device and connects the copy to the same neighbours |

Each is one step to undo. If NexMap can't tell what you mean, it says so and changes
nothing.

## Move an end to another device

Select the connection and drag one of its ends onto another device. The rest of its details
stay. The port at that end is cleared, because the new device has ports of its own.

## What you can record about a connection

Click a connection to see it in the Inspector.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/link-dark.webp"><img src="images/link-light.webp" alt="The Inspector for a connection: the devices and ports at both ends, and under VLAN / Trunk a row of coloured VLAN buttons, the mode and the other fields"></picture>

| Part | Fields |
| --- | --- |
| **Link** | **Name**, **Type** (ethernet, fiber, wireless…) and **Bandwidth** (1G, 10G…) |
| **Connector** | The look of the line, [below](#change-the-look) |
| **Endpoints** | **Source** and **Target**, the devices at the two ends, and the port at each: **Source interface** and **Target interface** |
| **VLAN / Trunk** | The [VLANs](glossary.md#vlan) it carries, **Mode**, **Native VLAN**, **LACP / port-channel** and **Circuit ID** |

## Say which port is used

Under **Endpoints**, choose the port at each end. If it isn't listed, pick **+ Add
interface…** and it is added to the device. The port names appear beside the ends of the
line. You can hide them with **Show interface labels** in [Settings](settings.md#canvas).

Ports that [don't fit](cabling.md#only-ports-that-fit) the one at the other end, such as a
power inlet and an RJ45 port, are marked and can't be chosen.

If the two need [something in between](cabling.md#what-goes-in-between), such as an SFP port and an
RJ45 port, a note at the top of the Inspector says so. **Put right…** adds the module, or draws
the media converter between the two devices. **Type** is worked out from the ports where you
leave it empty, and [Color by](views.md#colour-the-diagram) **Kind of cable** colours the diagram by it.

A physical port normally has one connection. NexMap warns you if several use the same one.

## Several VLANs on one connection

1. Select the connection.
2. Under **VLAN / Trunk**, click the VLANs it carries. To add a new one, type its number
   and name, such as `40 Servers`, and press **Add**.
3. With two or more, NexMap sets **Mode** to **Trunk** if you had not chosen a mode.

Or type them in **VLANs as text**, such as `10,20,30`. Ranges such as `40-50` are accepted
there too. While a list has a range in it, the buttons are off, so that they can't damage
what you typed.

Tick **One line per VLAN** to draw each VLAN as its own coloured line with its name. With
more than eight, the last line stands for the rest. The colours are those in the
[VLANs tab](addresses.md#vlans), and exports show the same.

## Change the look

| Field | Choices |
| --- | --- |
| **Line** | Solid or dashed |
| **Arrows** | None, at the end, or at both ends |
| **Routing** | Straight, Orthogonal (elbow) or Curved |
| **Auto-route** | **Route around obstacles** bends the line around other devices |
| **Color** | Any colour. **Auto** follows the VLAN it carries |
| **Width** | 1 to 8 |
| **Label position** | Where along the line its name sits. **Auto** finds a place where it covers nothing |
| **Waypoints** | How many bends you added, with **Clear** |

To **bend a line yourself**, select it and drag one of the round handles in the middle of a
stretch. Drag a bend to move it, and double-click it to remove it.

**Right-click** a connection for a quick menu: one line or one line per VLAN, **Straight**,
**Right angles**, **Curved**, **Use this look for all connections** and **Delete**.

**Use this look for all connections** copies the line, arrows, routing and width to every
connection in the project, as one step. To set the look of lines you draw from now on, use
**New link style** and **New link arrow** in [Settings](settings.md#canvas).

## Where the colours come from

A line can change colour without you choosing one:

- A connection that carries **one VLAN** takes that VLAN's colour.
- While the **Health** tab is open, **amber** lines have no backup: if one fails, part of
  the network is cut off.
- During a [stress test](failures.md#stress-test-what-breaks), red lines are dead
  and highlighted ones are backups that took over.
- With [Color by](views.md#colour-the-diagram) on, the groups decide.

A colour you choose yourself wins, except during a stress test and with **Color by**.

## If something looks wrong

- **The line goes through a device.** Use **Route around obstacles**, or bend it.
- **I can't select the line.** Go back to the **Select** tool with <kbd>V</kbd>.
- **It is dashed, and I didn't choose that.** The link came from an ARP table: the two
  devices could talk, but nobody saw the cable. The checks mention it, too.
