# Rack types, gear and models

What you can put in the [Rack Designer](racks.md), with sizes and power. The
numbers for gear are typical values that you can change on each device. Those for known
models come from the makers' data sheets where they publish them.

## Rack types

Choose one when you add a rack: it stands on the floor, or [hangs on a wall](areas.md#on-the-floor-or-on-a-wall).

The depth is the space between the front rail and the rear. You can change it, and the
height, in the details of the rack. NexMap
[warns you](findings.md#racks-and-panels) when something is too deep. An open rack with two
posts has no depth limit.

| Type | Meant for |
| --- | --- |
| **42U · 19" 4-post enclosed** | Full-height data-center cabinet · ~900 mm usable |
| **24U · 19" 4-post** | Half-height IDF cabinet · ~550 mm usable |
| **24U · 19" 4-post server** | Half-height server cabinet · ~915 mm usable |
| **42U · 19" open 2-post** | Open relay rack (telco / patching) |
| **42U · 23" 4-post** | Wide (carrier / 23") cabinet · ~900 mm usable |
| **6U · 19" wall-mount** | Home lab / branch · ~300 mm usable |
| **9U · 19" wall-mount** | One floor of a small office · ~400 mm usable |
| **12U · 19" wall-mount** | Small office / closet · ~400 mm usable |
| **15U · 19" wall-mount** | A floor with cameras and Wi-Fi · ~500 mm usable |
| **18U · 19" wall-mount** | About the most that goes on a wall · ~550 mm usable |
| **12U · 19" open wall frame** | Bare frame, for a room that is locked · ~450 mm usable |
| **1U · 19" vertical bracket** | Gear upright, ports up · 4 cm off the wall |
| **2U · 19" vertical bracket** | Gear upright, ports up · 9 cm off the wall |
| **3U · 19" vertical bracket** | Gear upright, ports up · 13 cm off the wall |
| **4U · 19" vertical bracket** | Gear upright, ports up · 18 cm off the wall |
| **5U · 19" vertical bracket** | Gear upright, ports up · 22 cm off the wall |
| **6U · 19" vertical bracket** | Gear upright, ports up · 27 cm off the wall |

## Gear in the library

Ports are created for you and named the usual way: `Gi1/0/1` on switches and routers,
`Te1/1` on a core switch, `nic0` on servers, `eth0` on firewalls, and numbers on patch
panels.

**0U rail** gear hangs at the side of the rack and takes no space from other gear. A power
strip and a UPS supply power, so they have no consumption of their own.

> [!NOTE]
> The library's 48-port patch panel is 1U high, with two rows of 24 sockets, as many are sold.
> If yours is 2U, set its **Height (U)** to 2 in the Network Designer's Inspector.

| Gear | Group | Height | Ports | Power | Weight |
| --- | --- | --- | --- | --- | --- |
| **48-port switch** | Switches | 1U | 48 | 120 W | 5 kg |
| **24-port switch** | Switches | 1U | 24 | 60 W | 4 kg |
| **16-port switch** | Switches | 1U | 16 | 30 W | 3 kg |
| **8-port switch** | Switches | 1U | 8 | 15 W | 2 kg |
| **4-port switch** | Switches | 1U | 4 | 10 W | 1.5 kg |
| **Core switch (10G)** | Switches | 2U | 24 | 350 W | 9 kg |
| **Spine switch (32× 100G)** | Switches | 1U | 32 | 350 W | 9 kg |
| **Router** | Network | 1U | 8 | 80 W | 4 kg |
| **Firewall** | Network | 1U | 6 | 60 W | 4 kg |
| **Load balancer** | Network | 1U | 4 | 100 W | 5 kg |
| **WLAN controller** | Network | 1U | 4 | 60 W | 4 kg |
| **Console server** | Network | 1U | 16 | 25 W | 3 kg |
| **Server (2U)** | Compute | 2U | 2 | 400 W | 18 kg |
| **Server (1U)** | Compute | 1U | 2 | 250 W | 12 kg |
| **Blade chassis (6U)** | Compute | 6U | – | 2500 W | 90 kg |
| **GPU server (4U)** | Compute | 4U | 4 | 2000 W | 45 kg |
| **Storage / NAS (4U)** | Compute | 4U | 2 | 300 W | 30 kg |
| **NAS (1U, 4-bay)** | Compute | 1U | 2 | 80 W | 8 kg |
| **Tape library (2U)** | Compute | 2U | 1 | 80 W | 20 kg |
| **PC / Host** | Compute | 1U | 1 | 200 W | 8 kg |
| **UPS (2U)** | Power & cable | 2U | – | – | 25 kg |
| **PSU shelf** | Power & cable | 2U | – | – | 15 kg |
| **PDU (0U rail)** | Power & cable | 0U rail | 8 | – | 3 kg |
| **PDU, full height (0U)** | Power & cable | 0U rail, full height | 24 | – | 6 kg |
| **Cable manager** | Power & cable | 1U | – | – | 1 kg |
| **Vertical cable manager (0U)** | Power & cable | 0U rail, full height | – | – | – |
| **Patch panel (24)** | Other | 1U | 24 | – | 1.5 kg |
| **Patch panel (48)** | Other | 1U | 48 | – | 2.5 kg |
| **Fiber patch (24)** | Other | 1U | 24 | – | 1.5 kg |
| **Fiber enclosure (48 LC)** | Other | 1U | 48 | – | 2 kg |
| **KVM console drawer** | Other | 1U | 1 | 30 W | 15 kg |
| **Blanking panel** | Other | 1U | – | – | 0.3 kg |
| **Brush panel** | Other | 1U | – | – | 0.4 kg |
| **Shelf (2U)** | Other | 2U | – | – | 3 kg |

The last group, **With ports on both sides**, has gear that comes with its front and its back:
[Every ready-made layout](ports.md#every-ready-made-layout) lists it. Click the group to open it.

## Known hardware models

Pick one under **Hardware model** (**Apply known model…** in the Rack Designer) to fill in
the vendor, model, power, weight and depth. In the Rack Designer the device then also looks
like that model. It doesn't change the height or place of a device that is already mounted.

The list for a device only shows models of its kind, so a switch offers switches. If your
model isn't here, type the vendor and model yourself and fill in the numbers from the data
sheet.

A dash means that the maker publishes no figure, or that it doesn't apply. For a UPS the
power column shows what it can deliver. Where the figures come from is listed in
[Catalog depths](https://github.com/NetBlueprints/nexmap-web/blob/main/docs/CATALOG-DEPTHS.md)
and [Catalog UPS ratings](https://github.com/NetBlueprints/nexmap-web/blob/main/docs/CATALOG-UPS.md).

| Model | Height | Ports | Power | Weight | Depth |
| --- | --- | --- | --- | --- | --- |
| Cisco Catalyst 9300-24T | 1U | 24 | 350 W | 5 kg | 449 mm |
| Cisco Catalyst 9300-48P | 1U | 48 | 715 W | 6.6 kg | 449 mm |
| Cisco Nexus 9336C-FX2 | 1U | 36 | 650 W | 9 kg | 622 mm |
| Arista 7050SX3-48YC8 | 1U | 48 | 250 W | 7 kg | 468 mm |
| Juniper EX4300-48T | 1U | 48 | 350 W | 5.5 kg | 445 mm |
| Ubiquiti USW-Pro-48 | 1U | 48 | 60 W | 5 kg | 285 mm |
| HPE Aruba 6300M 48G | 1U | 48 | 500 W | 6 kg | 385 mm |
| Netgear GS724T | 1U | 24 | 30 W | 3 kg | 169 mm |
| Cisco ISR 4331 | 1U | 3 | 100 W | 6 kg | 438 mm |
| Cisco ASR 1001-X | 1U | 6 | 250 W | 12 kg | 462 mm |
| Juniper MX204 | 1U | 8 | 400 W | 9 kg | 519 mm |
| MikroTik CCR2004-16G | 1U | 16 | 60 W | 3 kg | 210 mm |
| Palo Alto PA-3220 | 1U | 8 | 150 W | 9 kg | 522 mm |
| Fortinet FortiGate 100F | 1U | 22 | 40 W | 4 kg | 254 mm |
| Cisco Firepower 1140 | 1U | 12 | 100 W | 6 kg | 269 mm |
| Netgate 6100 (pfSense) | 1U | 6 | 35 W | 3 kg | 254 mm |
| F5 BIG-IP i2800 | 1U | 8 | 300 W | 11 kg | 572 mm |
| Cisco Catalyst 9800-40 | 1U | 4 | 250 W | 8 kg | 495 mm |
| Cisco Catalyst 9800-L | 1U | 6 | 87 W | 1.8 kg | 230 mm |
| Dell PowerEdge R650 | 1U | 4 | 700 W | 18 kg | 758 mm |
| Dell PowerEdge R750 | 2U | 4 | 1100 W | 28 kg | 758 mm |
| HPE ProLiant DL360 Gen11 | 1U | 4 | 800 W | 18 kg | 753 mm |
| HPE ProLiant DL380 Gen11 | 2U | 4 | 1200 W | 28 kg | 727 mm |
| Supermicro SYS-1029U | 1U | 2 | 750 W | 18 kg | 724 mm |
| Lenovo ThinkSystem SR650 | 2U | 4 | 1100 W | 27 kg | 764 mm |
| Supermicro SYS-5019D-FN8TP | 1U | 8 | – | 3.6 kg | 249 mm |
| Synology RS3621xs+ | 2U | 4 | 350 W | 16 kg | 724 mm |
| Dell PowerVault ME5024 | 2U | 4 | 580 W | 30 kg | 548 mm |
| NetApp FAS2750 | 2U | 8 | 450 W | 24 kg | 483 mm |
| Synology RS422+ | 1U | 2 | 38 W | 4.4 kg | 328 mm |
| APC Smart-UPS SRT 2200 | 2U | – | – | 23 kg | 584 mm |
| Eaton 5PX 3000 | 2U | – | 2700 W output | 28 kg | 648 mm |
| CyberPower OR1500LCDRM1U | 1U | – | 900 W output | 13 kg | 389 mm |
| CyberPower OR600ERM1U | 1U | – | 360 W output | 7.8 kg | 235 mm |
| Panduit 24-port Cat6 patch | 1U | 24 | – | 1.5 kg | 30 mm |
| Panduit 48-port Cat6 patch | 1U | 48 | – | 2.5 kg | – |
