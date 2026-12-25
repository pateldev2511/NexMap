# Addresses, subnets and VLANs

Write down the address ranges you use, and NexMap can check every address, suggest free
ones and tell you how full each range is. The words are explained in the
[glossary](glossary.md).

## The IP Plan

Open the **IP Plan** tab at the bottom and press **Add subnet**.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/ip-plan-dark.webp"><img src="images/ip-plan-light.webp" alt="The IP Plan with three subnets, their names, gateways, VLANs and a bar that shows how full each one is"></picture>

| Column | What to write |
| --- | --- |
| **CIDR** | The address range, such as `192.0.2.0/24` |
| **Name** | Your own name for it, such as `Office` |
| **Gateway** | The address of the router inside this range |
| **VLAN** | The number of the VLAN it runs on, if any |
| **Usage** | Filled in by NexMap: how many addresses are taken, out of how many. Counts the gateway and the management IPs of your devices |
| **Zone** | Free text, such as `DMZ` |
| **Notes** | Free text |

Click a cell and type. A cell with a mistake is outlined in red. Point at it to read why.
The cross at the end of a row deletes the subnet. Devices keep their addresses.

> [!TIP]
> The number after the slash is the size of the range. `/24` has room for 254 devices,
> `/25` for 126, `/26` for 62 and `/27` for 30. The
> [calculator](#the-subnet-calculator) works out the rest.

## Give one device an address

Select the device. In the Inspector, type its **Management IP**, or press **Suggest**.
NexMap picks the lowest free address in your subnets. The button is grey until the IP Plan
has a subnet.

[Ports](devices.md#ports) have their own addresses. The button beside a port's address
suggests one from the same subnet as the device.

## Give every device an address

Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and choose one:

- **Auto-assign IP addresses** gives an address to every device that has none. Addresses
  you typed stay. If your IP Plan is empty, NexMap adds the subnet `10.0.0.0/24` first, and
  uses your router or firewall as its gateway if there is exactly one.
- **Segment selection into a subnet** makes a new private subnet for the devices you
  selected, and gives addresses to those that have none.
- **Auto-address interfaces** does the same for ports.
- **Assign gateways to subnets** fills in missing gateways. It uses the router or firewall
  whose address is inside the subnet, and leaves the subnet alone if there are several.

Devices that don't have an address of their own are left out: ISP, cloud, VPC, cloud
subnet, route table, security group, rack, patch panel and UPS.

Each command is one step to undo.

## Import a list of subnets

If you keep them in a spreadsheet, save it as CSV and [import it](import-tables.md),
or copy the rows and paste them on the canvas. NexMap recognises an IP plan by its `cidr`,
`subnet` or `prefix` column.

## VLANs

A [VLAN](glossary.md#vlan) splits one physical network into separate ones. Open the
**VLANs** tab and press **Add VLAN**.

| Column | What to write |
| --- | --- |
| **Color** | The colour of its lines on the diagram. Each VLAN gets one by itself, and you can pick another |
| **VLAN ID** | A number from 1 to 4094 |
| **Name** | Such as `Staff` or `Cameras` |
| **Zone**, **Notes** | Free text |

Then say where the VLAN is used:

- on a **connection**, by clicking it under
  [VLAN / Trunk](links.md#several-vlans-on-one-connection);
- on a **port**, in the port's **VLAN** field;
- on a **subnet**, in the **VLAN** column of the IP Plan.

To see the result, use [Color by VLAN](views.md#colour-the-diagram).

An **access** connection carries one VLAN to an ordinary device. A **trunk** carries
several, usually between two switches. The **Native VLAN** of a trunk is the one that
travels without a tag.

## The subnet calculator

Open it from the **IP Plan** tab, or with **More → Subnet calculator**. It has three parts.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/subnet-calculator-dark.webp"><img src="images/subnet-calculator-light.webp" alt="The subnet calculator on its Plan tab: three networks with the number of devices each needs, fitted into one range from big to small"></picture>

**Calculate**: type a range to see its network and broadcast address, subnet mask,
wildcard mask, first and last usable address, and how many devices fit. It also tells you
if the range overlaps one in your plan. **Add to IP plan** puts it there.

**Split**: cut one range into equal smaller ones. Choose the size under **Split into**, and
add those that are not in your plan yet, all at once. Up to 256 pieces at a time.

**Plan (VLSM)**: say what you need and let NexMap fit it.

1. Type the range you have under **Range to plan inside**.
2. Write one line for each network: its name, and how many devices it must hold.
3. NexMap places the biggest first, so that little is wasted, and lists what is left over.
   If something doesn't fit, it tells you.
4. Press **Add … subnets to IP plan**.

**Avoid subnets already in my IP plan** keeps new networks out of ranges you have used.

> [!TIP]
> Leave room to grow. If a network has 20 devices now, plan it for 40.

## IPv6

Devices and ports can have IPv6 addresses. NexMap checks that they are written correctly,
and knows that `2001:db8::1` and `2001:0db8:0:0:0:0:0:1` are the same address.

You can write an IPv6 range in the IP Plan too, but NexMap doesn't check it for overlaps or
gateways, shows no usage for it and doesn't suggest addresses from it. The calculator is
for IPv4 only.

## What is checked

NexMap looks for mistyped and duplicate addresses, addresses outside every subnet,
overlapping subnets, missing or impossible gateways, and VLAN numbers that are used twice
or out of range. [Every finding explained](findings.md#addresses) says what to do about
each.
