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

A device without ports can't take a cable. NexMap says so, and **Add ports…** opens its
[ports and parts](ports.md).

After each cable, a strip at the bottom offers:

| Button | What it does |
| --- | --- |
| **Next pair** | The same again, one port further on both sides |
| **Fill … more** | All remaining pairs at once: 24 ports of a panel to a switch in two clicks |
| **Edit** | Label, colour and length of the cable |
| **Undo** | Take it out again |

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-cables-dark.webp"><img src="images/rack-cables-light.webp" alt="Two patch panels cabled to two switches with blue and green cables, and a strip at the bottom with Next pair, Fill 42 more, Edit and Undo"></picture>

The strip also says what the cable is, such as *Cat 6A* or *DAC, SFP+*, and
[draws it that way](cable-kinds.md). If the two ports leave a
choice, **Other ways…** has the others.

Copper cables get another colour each time, and one bundle keeps one colour. Other kinds get
[a colour of their own](settings.md#cables). Change any of them as you like.

### From the front to the back

A cable can go from a port on the front of one device to a port on the back of another, such as the network card of a
server. In the row, with the backs shown, you see all of it. Where only one side is in view, and in the drawings you
export, it ends in a ring at the side of the rack: there it goes through. The other side shows the rest.

## Only ports that fit

A cable joins two ports whose plugs go together. While you hold a cable, the ports it doesn't
fit are dimmed. If you let go on one of them, NexMap doesn't make the cable and tells you why,
such as *PSU-A is a power inlet. It takes a power cord, not a network cable.*

| Port | Takes by itself | With something in between | Never |
| --- | --- | --- | --- |
| RJ45 | RJ45 | SFP ports, fibre ports | QSFP, MPO, power |
| SFP, SFP+, SFP28, SFP56 | Another SFP port, fibre | RJ45, QSFP | Power |
| QSFP and OSFP | Another QSFP port, fibre | SFP ports | RJ45, power |
| Fibre (LC, SC, ST, MPO) | Fibre of the same mode, also with another plug | RJ45, single-mode to multimode, MPO to LC | Single-mode MPO to multimode, power |
| Console (RJ45, USB, DB9) and USB | Each other, and RJ45 | – | Fibre, SFP |
| Coax (F, BNC, SMA, N) | The same kind | F to BNC, SMA to N | F to SMA or N |
| Stacking | Its own family, such as StackWise-480 | – | Another family |
| Telephone (RJ11) | RJ11, and RJ45 | – | Fibre, SFP |
| Power outlet | An inlet: C13 to C14, C16, C6 or C8, and C19 to C20, C14 or C16 | – | C13 to C20, other outlets, network ports |
| DC | DC | – | Mains |

A C20 inlet may draw 16 amps, and a C13 outlet and its cord are made for 10. That is why
NexMap never offers a cord between the two.

NexMap reads this from the port's **Media / kind**, which is the **Connector** in
[Ports and parts](ports.md). If that is empty, it goes by the name,
such as `C13-1`, `PSU-A` or `Gi1/0/1`, then by the speed and by the device: a port on a PDU or
UPS is an outlet. **A port it can't tell apart fits everything.** If it gets one wrong, set
**Media / kind**, as in [Follow one port](#follow-one-port).

The same goes for the list, **Fill … more**, moving a plug, patching from the topology, and
the ports you name [on a connection](links.md#say-which-port-is-used). Cables in a project you
already have, or in one you import, stay as they are, and the
[checks](findings.md#devices-and-connections) point them out.

## What goes in between

An SFP port is an empty cage: an RJ45 plug has nothing to go in until a module is there. When you
join two ports like that, a window opens beside them. It says why, and what people use, the
usual one first.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/join-window-dark.webp"><img src="images/join-window-light.webp" alt="The window What goes in between? next to a rack: a copper module for 1G marked as the usual one, a media converter, or another free port, with Connect as it is and Cancel below"></picture>

| The two ports | What NexMap offers |
| --- | --- |
| SFP and RJ45 | A **copper module**: 1G up to 100 m, or 10G up to 30 m, which runs hot. Or a **media converter**, for a long run |
| RJ45 and fibre (LC, SC, ST) | A **media converter** |
| SFP and SFP, QSFP and QSFP | A **direct-attach cable (DAC)**, usually up to 7 m, an **active optical cable (AOC)**, or a module at each end and **fibre** |
| SFP or QSFP and fibre | The **module** for that fibre |
| QSFP and SFP | A **breakout cable**, one to four, or an **adapter** |
| Single-mode and multimode, but not MPO | A **fibre mode converter**. A plain cord loses most of the light |
| MPO and LC | A **fan-out cord** |

If another port nearby fits as it is, that is offered too. Press one, and it is done: the module
is in its port, and a converter is mounted in the nearest free half U, as a small device with two
ports and a power supply. It is all one step to undo, and it is counted in the
[bill of materials](rack-lists.md#what-you-can-export).

- **Connect as it is** makes the cable all the same. It is marked, and the
  [checks](findings.md#cabling-in-racks) list it.
- **Don't ask again in this design** keeps your answer for that pair of ports. To take it back,
  press **Cables** above the racks and then **Ask again**.
- For many cables at once, such as **Fill … more**, NexMap asks once and says for how many.
- A breakout cable has four ends. Join the QSFP port to three more SFP ports, and NexMap uses
  the same cable without asking.
- SFP to SFP needs nothing but a choice of cable, so NexMap draws a DAC and offers **Other
  ways…**.

A design you already have doesn't change. Cables that lack something are listed in the **Cable
schedule** and under **Validation**, each with **Put right…**.

## Pick from a list

Press **+ Connect ports…** (or **Cable ports** at the top) to choose both ends from lists,
with a **Kind of cable**, a **Cable color**, a **Label** and a **Length in ft**. What goes in between
is asked in the same window. Ports in use and ports that don't fit the
first one are marked, and you can't choose them. **Use
suggestions** fills in a label and a length. This works entirely from the keyboard, and
between racks as well.

## Change or remove a cable

- **Click a cable**, or its line in the **Cable schedule** on the right. A small bar lets
  you change its colour, label, length and kind, or delete it.
- **Pull a plug** out and drop it on another port to move that end.
- Drop a plug in open space, or press <kbd>Delete</kbd>, to unplug the cable.

A port takes one cable. NexMap doesn't let you put in a second one, except on a
[breakout cable](#what-goes-in-between).

## Lengths

New cables get an estimate from where both ends sit, rounded up to a length you can buy: 1,
2, 3, 5, 7, 10, 15, 25, 35 or 50 feet. It includes some slack. **Auto-length** fills in the
cables that have none. Lengths are in feet, and you can overwrite any of them.

NexMap tells you when a run is longer than [its kind goes](cable-kinds.md#how-far-they-go).

Measure long runs yourself. NexMap knows the order of your racks, but not your room. A cable
between two [rooms](areas.md#cables-between-rooms) gets no estimate at all: NexMap asks you, or lists
it as **not known**.

## Cable what the diagram says

If you have drawn the network already, press **Patch … from topology**. NexMap makes a
cable for each connection between two devices in racks. It uses the
[ports you named](links.md#say-which-port-is-used), or free ones, labels the cables
`P-001`, `P-002` and so on, and estimates the lengths.

If some of them need [something in between](#what-goes-in-between), NexMap asks once for each
kind and says for how many cables.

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

Loops, ports with different speeds or VLANs, ports that don't fit each other or lack something in between, cables that are too long, cables between racks without a length, and more. They appear under **Smart
suggestions**, and [Every finding explained](findings.md#cabling-in-racks) says what to do.
