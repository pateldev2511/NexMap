# Ready-made examples

NexMap comes with complete example designs. Each is an ordinary project: move, rename or
delete anything in it.

## Start a project from an example

1. On the launch screen, scroll down to **Start from one that is already drawn** (or press
   **Start from a template**), and click a network or a rack.
2. Or press **New**, and choose **Network diagram**, **Racks** or **Both** at the top of the
   window. Each has its own examples. **Both** takes a rack example and draws its network gear
   on a diagram as well.
3. Pick one. It opens as a new project with the example's name.

If you have work that is not saved to a file, NexMap asks first whether to save it.

**Blank project** starts with an empty canvas. So does closing the window with the cross
or <kbd>Esc</kbd>.

## Learn with a mistake

**Guided example**, beside **Blank project**, is a small office with one thing wrong. It opens with
what the check found, and a card beside it shows the way, as in [a tour](help.md#take-the-tour):

<picture><source media="(prefers-color-scheme: dark)" srcset="images/guided-dark.webp"><img src="images/guided-light.webp" alt="The guided example: a note over a small network explains that the gateway is in another network, and below it a card beside the finding says what is wrong and what to press"></picture>

1. Press the finding under **Validation**. It opens the field that is wrong.
2. Type the address the note gives. The finding goes, and NexMap says that it is fixed.

It works with the keyboard too: <kbd>Enter</kbd>, the address, done. Then it is a project like any
other. It is not among the examples that you can add to a project.

## Add an example to the project you have open

You can put an example inside a design you have already started:

1. Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) to open the
   [command palette](command-palette.md).
2. Type `insert` and pick, for example, **Insert: Small office**.

The devices and links land in the part of the canvas you are looking at, and nothing you
had changes. One undo takes them away again.

> [!TIP]
> This is a quick way to plan several sites: insert **Branch office** a few times, then
> join the pieces.

## Which one to choose

- **At home**, start with *Home Wi-Fi* or *Apartment / dorm*. If you have a server or a
  storage box, *Home lab* is closer.
- **For one office**, use *Small office* (one switch) or *Branch office* (a core switch
  with two access switches).
- **For several buildings or floors**, use *Three-tier campus*.
- **For several sites**, use *WAN hub & spoke*.
- **To see what a design without weak points looks like**, open *Redundant core (HA)* and
  look at the **Health** tab. Then compare it with *Branch office*.
- **For cloud**, use *Hybrid cloud* or *App tier (3-tier)*.

The addresses in the examples are only there to show how it looks. Replace them with your
own, or clear them and let
[NexMap assign new ones](addresses.md#give-every-device-an-address).

## Network examples

| Example | What is in it |
| --- | --- |
| **Home Wi-Fi** (home) | Internet → Wi-Fi router + AP serving laptop, phone, TV, printer. |
| **Mesh Wi-Fi** (home) | Gateway with three mesh nodes blanketing the house. |
| **Smart home / IoT** (home) | Router + switch tying together cameras, sensors, and a hub. |
| **Home office** (home) | Workstation, NAS, printer and a VoIP phone behind a router. |
| **Gaming & streaming** (home) | Wired PC, console and TV plus a media NAS for low-latency play. |
| **Advanced home lab** (home) | Firewall, managed switch, hypervisor with VMs/containers, NAS, UPS. |
| **Home lab** (home) | Router, switch, a NAS and a couple of VMs. |
| **Apartment / dorm** (home) | The simplest setup: modem, Wi-Fi router, a laptop and a phone. |
| **Small office** (business) | ISP → firewall → switch → a few endpoints. |
| **Branch office** (business) | Edge firewall, core + two access switches, AP, printer, endpoints. |
| **Three-tier campus** (business) | Core → distribution → access switches → per-floor endpoints. |
| **DMZ / perimeter** (business) | Edge firewall fronting a DMZ (web + proxy) and an internal LAN. |
| **Data center rack** (business) | Redundant top-of-rack switches feeding servers, SAN and UPS. |
| **WAN hub & spoke** (business) | HQ router linked to three branch routers over the WAN. |
| **Redundant core (HA)** (business) | Dual firewalls and dual core switches in a high-availability pair. |
| **Hybrid cloud** (business) | On-prem LAN to a cloud VPC over VPN, with managed DB and Kubernetes. |
| **Wireless campus** (business) | WLAN controller + PoE switch driving multiple access points. |
| **App tier (3-tier)** (business) | Load balancer → web → app → database, HA-meshed — the classic application stack. |

## Rack examples

These are ready-made racks for the [Rack Designer](racks.md). Find them on the launch screen,
in the **New project** window and on the start page of the Rack Designer, or under
**Templates** once you have a rack. Adding one never replaces a rack
you already have: it goes in the room you are looking at, or to the end of the row.

**Several racks and rooms** are whole sites: some racks here, a small one on a wall there, each in its
[room](areas.md), with cables in and between them. The last eight in the table are these. The names in
them are invented, so change them to yours.

The others are one cabinet each, without cables: see [Cable a rack](cabling.md). *Enterprise core* and
*Enterprise compute* come with two power strips and two UPS units, so you can see how [power that
survives a failure](power.md) is set up.

| Example | What is in it |
| --- | --- |
| **Home lab (6U)** | Shallow wall cabinet: patch, switch, router, short-depth server, UPS |
| **Home media + NAS (12U)** | Wall cabinet with firewall, Wi-Fi controller, NAS, media server |
| **Behind the door (4U bracket)** | A vertical bracket flat on the wall: NAS, router, switch and patch panel, cabled |
| **Small office IDF (12U)** | Wall IDF: dual access switches, firewall, Wi-Fi, PDU |
| **Office server room (24U)** | 24U: core switch, virtualization hosts, SAN, dual UPS |
| **Enterprise core (42U)** | Redundant core + distribution, routers, firewalls, LBs |
| **Enterprise compute (42U)** | Top-of-rack switching, blade chassis, hosts, dual SAN |
| **Enterprise edge (42U open)** | Open 2-post: border routers, firewalls, fiber, VPN/IDS |
| **Small company, two rooms** | A floor rack in the server room and a small one on the wall at reception |
| **Server room with three racks** | Three racks side by side in the server room, and a wall cabinet in the workshop |
| **Four floors, two cabinets on each** | A rack on the ground floor, and two wall cabinets in the cupboard of every floor above |
| **Two halls with rows of racks** | A hall with two rows, a second hall, and the room where the lines come in |
| **Office on two floors** | One wall cabinet on each floor, joined by two cables up the riser |
| **Shop with a back office** | The main cabinet on the back office wall, and a small one by the tills |
| **School with four rooms** | A comms room, and wall cabinets in the library, the science block and the sports hall |
| **Warehouse and its office** | An open frame on the office wall, and two small cabinets among the shelves |
