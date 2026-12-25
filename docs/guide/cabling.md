# Cable a rack

Plan every patch cable: which port it leaves, which port it reaches, its colour and its
length. This is separate from the lines on the network diagram. A line says that two
devices are connected, and a rack cable says how.

## Pull a cable

In any view, **drag from one port to another**. You don't need to hit the port exactly:

- Let go over a device, and its first free port that fits is used.
- Let go near a port, and that port is used.
- <kbd>Esc</kbd> drops the cable you are holding.

Too small to hit a port? Press **Cable** (or <kbd>C</kbd>). Then click one device and then
another, at any zoom, and NexMap picks free ports for you. Press **Done** or <kbd>C</kbd>
again to stop.

After each cable, a strip at the bottom offers:

| Button | What it does |
| --- | --- |
| **Next pair** | The same again, one port further on both sides |
| **Fill … more** | All remaining pairs at once: 24 ports of a panel to a switch in two clicks |
| **Edit** | Label, colour and length of the cable |
| **Undo** | Take it out again |

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-cables-dark.webp"><img src="images/rack-cables-light.webp" alt="Two patch panels cabled to two switches with blue and green cables, and a strip at the bottom with Next pair, Fill 42 more, Edit and Undo"></picture>

Each new cable gets another colour, and one bundle keeps one colour. Colours are free: use
them for what you like.

## Only ports that fit

A cable joins two ports whose plugs go together. While you hold a cable, the ports it doesn't
fit are dimmed. If you let go on one of them, NexMap doesn't make the cable and tells you why,
such as *PSU-A is a power inlet. It takes a power cord, not a network cable.*

| Port | Fits | Doesn't fit |
| --- | --- | --- |
| Power outlet (C13, C19) | A power inlet of its size: C13 with C14, C19 with C20 | Network ports, other outlets |
| Power inlet (C14, C20, `PSU-A`) | A power outlet of its size | Network ports, other inlets |
| RJ45 | RJ45, SFP | Fibre sockets, QSFP |
| Fibre socket (LC, SC, ST, MPO) | Fibre sockets, SFP, QSFP | RJ45 |
| SFP, SFP+, SFP28 | Any network port: the module makes it fit | Power |
| QSFP and larger | QSFP, SFP, fibre sockets | RJ45, power |

NexMap reads this from the port's **Media / kind**. If that is empty, it goes by the name,
such as `C13-1`, `PSU-A` or `Gi1/0/1`, then by the speed and by the device: a port on a PDU or
UPS is an outlet. **A port it can't tell apart fits everything.** If it gets one wrong, set
**Media / kind**, as in [Follow one port](#follow-one-port).

The same goes for the list, **Fill … more**, moving a plug, patching from the topology, and
the ports you name [on a connection](links.md#say-which-port-is-used). Cables in a project you
already have, or in one you import, stay as they are, and the
[checks](findings.md#devices-and-connections) point them out.

## Pick from a list

Press **+ Connect ports…** (or **Cable ports** at the top) to choose both ends from lists,
with a **Cable color**, a **Label** and a **Length in ft**. Ports in use and ports that don't fit the
first one are marked, and you can't choose them. **Use
suggestions** fills in a label and a length. This works entirely from the keyboard, and
between racks as well.

## Change or remove a cable

- **Click a cable**, or its line in the **Cable schedule** on the right. A small bar lets
  you change its colour, label and length, or delete it.
- **Pull a plug** out and drop it on another port to move that end.
- Drop a plug in open space, or press <kbd>Delete</kbd>, to unplug the cable.

A port takes one cable. NexMap doesn't let you put in a second one.

## Lengths

New cables get an estimate from where both ends sit, rounded up to a length you can buy: 1,
2, 3, 5, 7, 10, 15, 25, 35 or 50 feet. It includes some slack. **Auto-length** fills in the
cables that have none. Lengths are in feet, and you can overwrite any of them.

Measure long runs yourself. NexMap knows the order of your racks, but not your room. A cable
between two [areas](areas.md#cables-between-areas) gets no estimate at all: NexMap asks you, or lists
it as **not known**.

## Cable what the diagram says

If you have drawn the network already, press **Patch … from topology**. NexMap makes a
cable for each connection between two devices in racks. It uses the
[ports you named](links.md#say-which-port-is-used), or free ones, labels the cables
`P-001`, `P-002` and so on, and estimates the lengths.

If a port is taken or doesn't fit, or a device has none left, NexMap says so and leaves that connection
alone. One undo takes everything back.

## Patch panels

A panel passes a cable on: what goes in at the front comes out at the back. Tell NexMap so with
**Join front and rear ports**. It is in the **Cabling** tab of the panel in the Rack Designer,
and under **Interfaces** in the Network Designer's Inspector. Each front port gets a rear one,
with an *r* after its number: `12` and `12r`.

Then cable both sides. A plug you drop on a socket that is taken at the front goes to its back,
and **+ Connect ports…** lists the rear ports by name. NexMap follows the path through the
panel, so a switch, a panel and a server count as cabled from end to end.

Until the ports are joined, a cable into a panel ends there.

## Cable managers

NexMap works out which cable manager each cable runs through. A horizontal one serves gear
on the same face up to 3U away, and a 1U manager holds about 24 cables. The schedule shows
the route of each cable (*via …*) and how full each manager is. If one is over its limit,
or a device with 12 or more cables has none nearby, you get a suggestion.

## Follow one port

In the Network Designer, select a device and press the first button in a port's row under
**Interfaces**. The Inspector shows that port with its settings: **Name**, **Media / kind**
(such as RJ45 or LC), **Speed**, **Access VLAN**, **Notes** and **Face**.

**Physical path** below lists every port the cable passes, with full addresses such as
`HQ/RK001/SW01/Gi1/0/13` if the rack has [a site](places.md#locations). Click a
step to go there. The last line says how it ends, for example *Path ends here — nothing
patched onward*, or that the cabling loops back on itself.

## Does the cabling match the diagram?

The **Cabling** tab at the bottom of the Network Designer compares the two:

| Count | What it means |
| --- | --- |
| **documented and patched** | A line on the diagram with a cable behind it |
| **designed, not cabled** | A line without a cable. The list says whether there is no cable yet, or whether the cabling doesn't join the two |
| **cabled, not documented** | A cable without a line on the diagram. Click one to go to it |
| **power feeds** | Data ports and power outlets that are cabled together. Not a mistake: power isn't drawn on a network diagram |
| **going nowhere** | Cables that don't lead from one device to another, such as into a patch panel |
| **out of scope** | Lines to devices that aren't in a rack. There is nothing to compare |

The Rack Designer lists the same differences under **Smart suggestions**.

## What NexMap checks

Loops, ports with different speeds, plugs or VLANs, ports that don't fit each other, cables between racks without a length, and more. They appear under **Smart
suggestions**, and [Every finding explained](findings.md#cabling-in-racks) says what to do.
