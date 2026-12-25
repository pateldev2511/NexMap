# Glossary

The words used in NexMap and in this guide, in plain English.

### Access point

A box that provides Wi-Fi. It joins phones and laptops to the wired network. Often
shortened to **AP**.

### Access port

A port or connection that carries one [VLAN](#vlan), to an ordinary device such as a PC. The
opposite of a [trunk](#trunk).

### AOC

Active optical cable: thin fibre with a plug fixed at each end, for SFP or QSFP ports.
Longer than a [DAC](#dac), and changed as one piece.

### Bandwidth

How much data a connection can carry, such as 1 Gbps (one gigabit per second). NexMap
writes `1G`.

### Breakout cable

A cable with one [QSFP](#sfp-and-qsfp) plug and four SFP plugs, so that one fast port serves
four slower ones.

### C13, C14, C19 and C20

Power connectors. C13 is the socket on a power strip and C14 the inlet of most devices, for
up to 10 amps. C19 and C20 are the larger pair, for up to 16.

### Cat 5e, Cat 6, Cat 6A

Kinds of copper network cable. The higher the number, the faster and further it goes.

### CIDR

The short way to write an address range: `192.0.2.0/24`. The number after the slash says how
large the range is. The higher the number, the smaller the range.

### Conductor

NexMap's name for its helper that fixes findings and keeps your [rules](rules.md).

### Console port

A socket for setting up a device with a cable. No network goes through it, even when it
looks like an RJ45 port.

### DAC

Direct-attach cable: a short copper cable with a plug fixed at each end, for SFP or QSFP
ports.

### Feed A and feed B

The two separate power supplies of a good rack. Devices with two power cords use both. See
[Power, space and health](power.md).

### Fibre Channel

A network for storage, with its own switches. Its ports look like SFP ports and don't speak
Ethernet.

### Firewall

A device that decides what may pass between networks, for example between the internet and
your office.

### Gateway

The address that devices send traffic to when it is meant for *another* network. Usually the
router. Each [subnet](#subnet) needs one inside its own range.

### Hop

One step along a path, from one device to the next.

### Interface (port)

One connection point of a device, such as a numbered socket on a switch. A [link](#link) can
say which port it uses at each end.

### IP address

A device's address on the network, such as `192.0.2.20`. Two devices on one network must
never share one. IPv4 addresses look like that. The newer IPv6 ones look like
`2001:db8::1`.

### ISP

Internet service provider: the company that connects you to the internet. In a diagram, it is
the way out.

### LACP (port-channel)

Several cables between two devices that work as one, for more speed and as a backup.

### LC, SC and MPO

Plugs of fibre cables. LC is the small one, SC the square one, and MPO holds many fibres in
one plug.

### Link

A connection between two devices: a cable, fibre or wireless. In NexMap, a line.

### MAC address

A number built into every network port by its maker, such as `00:00:5e:00:53:01`. Switches
use it to find devices.

### Management IP

The address you use to reach and set up a device.

### Management port

A port only for looking after a device, such as iDRAC, iLO or XCC on a server.

### Media converter

A small box that turns copper into fibre. It has two ports and needs power.

### Modem

The box that connects your home or office to your ISP's line.

### Module

What goes into an SFP or QSFP port to give it a socket: RJ45 for copper, or LC for fibre.
Also called a transceiver.

### N+1 and N+N

How many [power supplies](#power-supply) a device can lose. N+1: one. N+N: half of them.

### NAS

Network-attached storage: a box of disks that shares files on the network.

### OM3, OM4 and OS2

Kinds of fibre. OM3 and OM4 are [multimode](#single-mode-and-multimode) and OS2 is single-
mode.

### Patch panel

A row of sockets where the cables of a building end. Short cables lead from there to the
switches.

### PDU

Power distribution unit: a power strip made for racks.

### PoE

Power over Ethernet: a switch supplies power through the network cable, for access points,
phones and cameras.

### Power supply

The part of a device that takes in mains power. Good servers have two, on [feed A and feed
B](#feed-a-and-feed-b). Often shortened to **PSU**.

### Rack

A standard metal frame, 19 inches wide, that holds network and server equipment. Its height is
measured in [U](#u-rack-unit).

### Redundancy

A backup that takes over: a second link or device, so that one failure doesn't stop the
network.

### Role

What a device is *for* in your design, such as "core", "access" or "camera". You choose the
word. [Rules](rules.md) use it.

### Room

A place with [racks](#rack) in it, such as the server room or reception. A corner of a room or a whole
floor can be one too. See [Rooms and wall racks](areas.md).

### Router

A device that joins different networks and passes traffic between them, for example between
your home and the internet.

### SFP and QSFP

Ports that are empty until a [module](#module) or a cable with its own ends goes in. SFP
goes up to 1G, SFP+ to 10G, SFP28 to 25G. QSFP is wider and four times as fast.

### Single point of failure

One device or link whose failure cuts part of the network off. The **Health** tab lists them.
Sometimes shortened to **SPOF**.

### Single-mode and multimode

The two kinds of fibre. Multimode is for up to a few hundred metres, and single-mode for
kilometres. They don't join without a converter.

### Spanning tree (STP)

What switches use to stop traffic from going round and round when they are connected in a
ring.

### Stacking

Joining several switches so that they work as one, often over ports and cables made only for
that.

### Subnet

A range of [IP addresses](#ip-address) that belong together. Devices in one subnet talk to
each other directly. To reach another they go through the [gateway](#gateway).

### Switch

A device with many ports that connects the devices of one network.

### Topology

The shape of a network: which devices there are and how they are connected.

### Trunk

A connection that carries several [VLANs](#vlan) at once, usually between two switches.

### U (rack unit)

The unit of height in a rack: 1U is 1.75 inches (4.45 cm). A 42U rack has room for 42 of
them.

### UPS

Uninterruptible power supply: a battery that keeps equipment running when the power fails, at
least until it can shut down properly.

### VLAN

A virtual network. It splits one physical network into separate ones, such as guests apart
from staff, without extra cables. Each has a number from 1 to 4094.

### VLSM

Splitting a range into subnets of different sizes, each as large as it needs to be. The
[subnet calculator](addresses.md#the-subnet-calculator) does it for you.

### VPC

A private network inside a cloud provider. Some call it a VNet.

### Zone

In NexMap, a coloured area on the canvas. In the IP Plan, a free word for the kind of
network, such as "DMZ".
