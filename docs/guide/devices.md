# Devices

A device is anything on your network: a router, a printer, a cloud service. NexMap has 35
kinds. This page shows how to add and edit them, and lists them all.

## Add a device

There are four ways:

- **Drag** it from the library to its place on the canvas.
- **Click** it in the library. It lands in the middle of the view.
- **Double-click an empty spot** on the canvas. A small menu opens: type a few letters and
  press <kbd>Enter</kbd>.
- Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and type
  `add switch`. If exactly one device is selected, the new one is placed beside it and
  connected to it.

> [!TIP]
> **Search components** in the library also knows other words, such as "tablet", "wifi" or "cctv". It finds a device by its short name and its full one:
> **AP** or *access point*, **LB** or *load balancer*. A desktop computer is called **PC**, and
> a device of no special kind **Node**.

New devices are named after their kind. If you have a
[naming rule](rules.md#name-devices-by-a-standard) such as `FW-#`, a new firewall gets the
next free number.

## Rename, copy and delete

- **Rename**: double-click the name on the canvas, type, and press <kbd>Enter</kbd>.
  <kbd>Esc</kbd> keeps the old name.
- **Duplicate**: <kbd>Ctrl</kbd>+<kbd>D</kbd>. **Copy** and **paste** work too. If you copy
  several devices, the links between them come along.
- Copies get the next free name (`SW-1` becomes `SW-2`) and **no IP addresses**, because an
  address belongs to one device. NexMap tells you when it left addresses out.
- **Delete**: <kbd>Delete</kbd>. The links and rack cables of the device go with it. Undo
  brings everything back.

A [locked](arrange.md#lock) device is not deleted.

## What you can record about a device

Select a device to see its details in the Inspector. You don't have to fill in anything:
everything except the name and the type is optional.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/device-dark.webp"><img src="images/device-light.webp" alt="The Inspector for a switch: identity, appearance and network fields, and below them its ports with speed, VLAN and address"></picture>

| Part | Fields |
| --- | --- |
| **Identity** | **Name**, **Type**, **Hardware model**, **Vendor**, **Model**, **Role** |
| **Appearance** | **Icon size** (50% to 250%) and **Label height**, how far the name floats above the picture |
| **Network** | **Management IP** with **Suggest**, and **Config…** for a [starter configuration](configurations.md) |
| **Interfaces** | The device's [ports](#ports) |
| **Rack placement** | **Rack**, **Position (U)**, **Height (U)** and **Power feed** |
| **Lifecycle & asset** | **Status** (Active, Planned, Maintenance, Decommissioned), **Serial**, **Asset tag**, **Owner**, **Warranty expiry**, **Price (USD)** (for the [bill of materials](rack-lists.md)) |
| **Location & Notes** | **Location** (your own words), **Place** (from [Locations](places.md#locations)), **Belongs**, **Description**, **Notes** |
| **Rules** | Which of your [rules](rules.md) this device breaks or holds up. Shown once you have rules |

A few of them need a word:

- **Hardware model** is a list of [real models](rack-gear.md#known-hardware-models). Pick
  one to fill in vendor, model, power, weight and depth.
- **Role** is what the device is *for*: Core, Access, Edge, or a word of your own. Rules
  work with roles.
- **Management IP** is the address you reach the device at. Write `192.0.2.10` or
  `192.0.2.10/24`. A mistake turns the field red with an explanation.
- **Belongs** says where the device has its place: see
  [Network, rack or both](#network-rack-or-both).
- **Description** is formatted text that shows on the canvas under the name. **Notes** are
  only shown in the Inspector, the Inventory tab and documents.

## Ports

Add ports when you want to record which socket a cable uses.

1. Select the device and press **Add interface** in the Inspector.
2. Type the port's name as the device writes it, such as `Gi1/0/1` or `eth0`.
3. Fill in the speed, VLAN and address if you know them. The small button beside the
   address suggests a free one from the device's subnet.

To compose the whole device, with its front, its back, cards and power supplies, press
**Ports and parts…** below the ports. See [Ports and parts of a device](ports.md).

The first button in a port's row opens the port on its own, with its **Media / kind**,
**Notes**, **Face** (front or rear) and [the path of its cable](cabling.md#follow-one-port).

Choose which port a link uses in [the link's own details](links.md#say-which-port-is-used).
Deleting a port keeps the link: only the port is cleared from it.

> [!TIP]
> To fill in the ports of many switches at once, paste what
> `show interfaces status` prints. See [Paste command output](import-output.md).

## Network, rack or both

A rack holds things that never join the network: power strips, cable managers, blank panels. A
switch is in the rack and on the network. **Belongs** says which it is:

| Choice | What it means |
| --- | --- |
| **On the network** | It should have links on the diagram |
| **Only in the rack** | It needs no links, and the checks don't ask for any |
| **Both: network and rack** | It is one device, mounted in a rack and drawn on the diagram |
| **Worked out** | NexMap decides, and says in brackets what. This is where every device starts |

Worked out as only in the rack: patch panels, cable managers, blank and brush panels, shelves, and
power strips and UPS units without an address. Give a UPS a **Management IP**, and it counts as
on the network too.

Change it in the Inspector, for one device or for all you selected, or in the Rack Designer under
**placement**. **Put on the diagram** adds gear that is only in its rack so far. **Take off
the diagram** is there for rack gear without links. Either way it stays the same device, in the
same place in its rack.

## Every device

The third column has the words you can type in [NexText](nextext.md). Spreadsheets
understand the name in the first column and most of these words too.

| Device | What it stands for | Words in NexText |
| --- | --- | --- |
| **Router** (Common) | Joins networks and sends traffic between them | `router`, `r`, `rtr` |
| **Switch** (Common) | Connects the devices of one network | `switch`, `sw` |
| **Firewall** (Common) | Decides what may pass between networks | `firewall`, `fw` |
| **AP** (Common) | Wi-Fi access point | `ap`, `access-point`, `accesspoint`, `wifi` |
| **Server** (Common) | A physical server | `server`, `srv` |
| **Cloud** (Common) | Someone else’s network or a cloud service, drawn as one thing | `cloud` |
| **PC** (Common) | A desktop computer, or any other user device | `pc`, `host`, `endpoint`, `end-user`, `user`, `client` |
| **Node** (Common) | Anything that fits none of the others | `node`, `generic`, `device` |
| **WLC** (Network) | Manages a group of access points | `wlc`, `wireless-controller` |
| **LB** (Network) | Load balancer: shares traffic between servers | `lb`, `load-balancer`, `loadbalancer` |
| **Modem** (Network) | The box that ends your provider’s line | `modem`, `ont`, `cpe` |
| **ISP** (Network) | Your internet provider: the way out of your network | `isp`, `wan`, `internet` |
| **VM** (Compute & Storage) | A virtual machine | `vm` |
| **Container** (Compute & Storage) | A container or a container host | `container`, `docker` |
| **Storage** (Compute & Storage) | A storage array or SAN | `storage`, `san` |
| **NAS** (Compute & Storage) | Shared disks on the network | `nas` |
| **Laptop** (Endpoints) | A laptop | `laptop`, `notebook` |
| **Mobile** (Endpoints) | A phone or tablet | `mobile`, `smartphone`, `tablet` |
| **IP Phone** (Endpoints) | A desk phone that uses the network | `phone`, `ip-phone`, `voip` |
| **Printer** (Endpoints) | A network printer | `printer` |
| **IoT** (Endpoints) | A sensor, thermostat, smart plug or similar | `iot` |
| **Camera** (Endpoints) | A network camera | `camera`, `cam` |
| **Rack** (Physical) | A rack drawn as one box on the diagram. To plan its inside, use the Rack Designer | `rack` |
| **Patch Panel** (Physical) | A panel where cables end | `patch-panel`, `patchpanel`, `patch` |
| **UPS** (Physical) | A battery that covers power cuts | `ups` |
| **VPC / VNet** (Cloud) | A private network in a cloud | `vpc`, `vnet` |
| **Cloud Subnet** (Cloud) | One subnet inside that cloud network | `cloud-subnet` |
| **Internet GW** (Cloud) | The cloud network’s way to the internet | `igw`, `internet-gateway` |
| **NAT GW** (Cloud) | Lets private cloud machines reach out, but not be reached | `nat`, `nat-gateway` |
| **Route Table** (Cloud) | The routes of a cloud network | `route-table`, `routetable` |
| **Security Group** (Cloud) | A set of cloud firewall rules | `sg`, `security-group` |
| **VPN GW** (Cloud) | The end of a VPN tunnel | `vpn`, `vpn-gateway` |
| **Kubernetes** (Cloud) | A Kubernetes cluster | `k8s`, `kubernetes`, `kube` |
| **Managed DB** (Cloud) | A database run by a cloud provider | `db`, `managed-db`, `database` |
| **Object Storage** (Cloud) | Cloud file storage, such as a bucket | `s3`, `object-storage`, `bucket` |
