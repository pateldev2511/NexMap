# Glossary

The words used in NexMap and in this guide, in plain English.

### Access point

A box that provides Wi-Fi. It joins phones and laptops to the wired network. Often
shortened to **AP**.

### Access port

A port or connection that carries one [VLAN](#vlan), to an ordinary device such as a PC. The
opposite of a [trunk](#trunk).

### Bandwidth

How much data a connection can carry, such as 1 Gbps (one gigabit per second). NexMap
writes `1G`.

### CIDR

The short way to write an address range: `192.0.2.0/24`. The number after the slash says how
large the range is. The higher the number, the smaller the range.

### Conductor

NexMap's name for its helper that fixes findings and keeps your [rules](rules.md).

### Feed A and feed B

The two separate power supplies of a good rack. Devices with two power cords use both. See
[Power, space and health](power.md).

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

### Link

A connection between two devices: a cable, fibre or wireless. In NexMap, a line.

### MAC address

A number built into every network port by its maker, such as `00:00:5e:00:53:01`. Switches
use it to find devices.

### Management IP

The address you use to reach and set up a device.

### Modem

The box that connects your home or office to your ISP's line.

### NAS

Network-attached storage: a box of disks that shares files on the network.

### Patch panel

A row of sockets where the cables of a building end. Short cables lead from there to the
switches.

### PDU

Power distribution unit: a power strip made for racks.

### PoE

Power over Ethernet: a switch supplies power through the network cable, for access points,
phones and cameras.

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

### Single point of failure

One device or link whose failure cuts part of the network off. The **Health** tab lists them.
Sometimes shortened to **SPOF**.

### Spanning tree (STP)

What switches use to stop traffic from going round and round when they are connected in a
ring.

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
