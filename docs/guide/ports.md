# Ports and parts of a device

Compose the front and the back of any device as it really is: a server with two power
supplies, network ports and iDRAC on the back, or a switch with SFP ports and stacking. Then
cable the sockets that are there, and see what still runs when a power supply fails.

You don't have to. A device with nothing but its ports works as it always did.

## Open the editor

Select a device and press **Ports and parts…**:

- in the [Rack Designer](racks.md), on the **Hardware** tab,
- in the [Network Designer](the-screen.md), under **Interfaces** in the Inspector.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/ports-editor-dark.webp"><img src="images/ports-editor-light.webp" alt="The window Ports and parts of a server: its back with a management port, USB, two network ports, a card in slot 1, two empty slots and two power supplies, and below it the list of parts and the ports of the picked card"></picture>

At the top is the device as you would see it, **Front** or **Back**. A green dot marks a port
in use. On the left are its parts, and on the right the one you picked. Every change goes
straight into your design, and **Undo** in the window takes back one at a time.

## Start from a ready-made layout

Press **Layouts** and pick one. The list starts with those for this kind of device: servers
with 1, 2 or 4 power supplies, access switches with or without stacking ports, a spine, a
firewall, a UPS and more. For some [known models](#every-ready-made-layout) the ports are
those in the maker's data sheet. **Show all** lists every layout.

- Ports that are **in use keep their cables**, addresses and VLANs. NexMap matches them by
  name, then by connector. Those that find no place stay in a block of their own.
- **Also give it to …** gives the layout to the other devices of the same model or type.
  In the Rack Designer you can also select several devices and press **Ports and parts for
  all…**.
- **Keep layout** saves what you composed, under a name, in this design. It is then listed
  first, for any device.

New gear can come with its ports: open **With ports on both sides** at the end of the
[library](#every-ready-made-layout).

## Add parts

Choose under **Add a part…**. A part goes in and out as one thing, with its ports.

| Part | What it brings |
| --- | --- |
| **Power supply** | An inlet, C14 or C20 or 48 V DC, how many watts it gives, and its feed |
| **Network card**, **Fibre Channel adapter (HBA)** | Two or four ports: RJ45, SFP+, SFP28, QSFP28 or Fibre Channel |
| **Management port** | One RJ45 port: iDRAC, iLO, XCC, IPMI or plain |
| **Console port**, **Serial port**, **USB ports** | The sockets for setting a device up |
| **Stacking ports**, **Uplink module** | Two stacking ports, or four SFP+ or two QSFP28 ports |
| **Line card** | 48 RJ45 or 36 QSFP28 ports, for a chassis |
| **Fan tray** | No ports |
| **Empty slot for a card**, **Empty bay for a power supply** | A blank, until a part goes in |

**Take out** removes a card or a supply and leaves its bay with a blank over it. The next one
you add goes there.

For anything else, open **Add a group of ports…**: how many, which connector, the speed, and
how they are named. `Gi1/0/{n}` makes `Gi1/0/1`, `Gi1/0/2` and so on, from the first number
you give.

## Move and change

- **Drag a part** to its place on the drawing. **Auto place** lets NexMap place it again.
- **Drag a port** onto another place in its group, or into another group.
- On a touch screen, tap a part first. Then drag it.
- With the keyboard, use **Earlier** and **Later** for a part, the arrows in a port's row,
  or type how far it is **From the left** and **From the top** once it has a place of its own.
- **Side** moves a part with its ports to the other side.
- **Ports**, **Connector**, **Speed** and **Rows** change a whole group. **Renumber…** names
  its ports again, **Duplicate** makes another one with the next numbers, and **Delete**
  removes it.
- Each port has a row of its own for its name, connector, speed and the
  [module](glossary.md#module) in it.

If an edit would remove a port that is in use, NexMap says which, and asks. **Keep
everything** changes nothing.

> [!NOTE]
> The **Connector** decides [what a cable fits](cabling.md#only-ports-that-fit). Choose one
> from the list, or type your own words. A connector NexMap doesn't know fits everything.

## Power supplies

Set how many there are, from 0 to 8, under **How many**. Each supply has its own **Feed**, A or
B, and one power cord. **Backed up** says how many the device can lose:

| Choice | The device runs as long as |
| --- | --- |
| **By their feeds** | Half of them have power if they are on both feeds, else all but one |
| **None** | All of them have power |
| **N+1** | No more than one is without power |
| **N+N** | Half of them have power |

The **Power** tab of the device then shows, for each supply, what it carries and what happens
without it. See [Power, space and health](power.md#supply-by-supply).

## Where you see it

The front and the back are drawn in the row, in the single rack, in 3D and in the drawings you
[hand over](rack-lists.md). A port on the back is cabled like any other: in **Single rack**, press
**Rear**. A photo of your own still covers the drawing, and the ports stay where they are.

## Every ready-made layout

They are in the window under **Layouts**, and in the library of the Rack Designer under **With ports
on both sides**. For the models, the ports are those in the document that is named. Slots for cards
and modules that you choose when you buy are left empty.

| Layout | Height | Ports | Power supplies | What it is |
| --- | --- | --- | --- | --- |
| **Server, 1U, 1 supply** | 1U | 6 | 1 | Ports, management and supplies on the back |
| **Server, 1U, 2 supplies** | 1U | 6 | 2 | Ports, management and supplies on the back |
| **Server, 2U, 2 supplies** | 2U | 8 | 2 | Ports, management and supplies on the back |
| **Server, 2U, 4 supplies** | 2U | 8 | 4 | Ports, management and supplies on the back |
| **Tower server** | 5U | 7 | 1 | One supply, ports on the back |
| **Blade chassis with network modules** | 6U | 10 | 4 | Two network modules, two management ports, four supplies |
| **Access switch, 24 × RJ45 + 4 × SFP+** | 1U | 30 | 1 | Console and management in front, one supply |
| **Access switch, 48 × RJ45 + 4 × SFP+** | 1U | 54 | 2 | Console in front, two supplies |
| **Access switch, 48 × RJ45 + 4 × SFP+, with stacking ports** | 1U | 56 | 2 | Two stacking ports and two supplies on the back |
| **Leaf switch, 48 × SFP28 + 6 × QSFP28** | 1U | 56 | 2 | All ports for modules, two supplies |
| **Spine switch, 32 × QSFP28** | 1U | 34 | 2 | All ports for modules, two supplies |
| **Router, 2 × SFP + 4 × RJ45** | 1U | 9 | 1 | Console and management in front, one supply |
| **Firewall, 8 × RJ45 + 2 × SFP+** | 1U | 13 | 2 | Console and management in front, two supplies |
| **ISP box: fibre in, RJ45 out** | 1U | 2 | 1 | A fixed single-mode port and a jack |
| **Cable modem: coax in, RJ45 out** | 1U | 2 | 1 | A coax F port and a jack |
| **Media converter, RJ45 to LC** | 1U | 2 | 1 | Two ports and a supply of its own |
| **NAS, 2U, 2 supplies** | 2U | 6 | 2 | Four network ports and a slot for a card |
| **Storage with 2 controllers, Fibre Channel** | 2U | 10 | 2 | Two controllers with four FC ports each |
| **UPS, 2U, 8 × C13 + 2 × C19** | 2U | 13 | – | Outlets, C20 inlet and network port on the back |
| **PDU, 1U, 8 × C13** | 1U | 9 | – | Outlets in front, C14 inlet on the back |
| **Patch panel, 24 × RJ45** | 1U | 24 | – | One row of jacks |
| **Dell PowerEdge R650** | 1U | 6 | 2 | From the Dell installation manual |
| **HPE ProLiant DL360 Gen11** | 1U | 4 | 2 | From the HPE QuickSpecs |
| **Cisco Catalyst 9300-48P** | 1U | 52 | 2 | From the Cisco data sheet; the network module is an option |
| **Cisco Catalyst 9300-24T** | 1U | 28 | 2 | From the Cisco data sheet; the network module is an option |
| **Cisco Nexus 9336C-FX2** | 1U | 40 | 2 | From the Cisco data sheet |
| **Arista 7050SX3-48YC8** | 1U | 59 | 2 | From the Arista data sheet |
| **Juniper EX4300-48T** | 1U | 54 | 2 | From the Juniper data sheet; the uplink module is an option |
| **Ubiquiti USW-Pro-48** | 1U | 52 | 1 | From the Ubiquiti data sheet |
| **Fortinet FortiGate 100F** | 1U | 30 | 2 | From the Fortinet data sheet |
| **APC Smart-UPS SRT 2200 (230 V)** | 2U | 11 | – | From the APC data sheet of the SRT2200RMXLI |
