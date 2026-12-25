# Device configurations

NexMap can write a starter configuration for each switch, router, firewall and server, from
what your diagram says. It saves typing and typing mistakes. You review it, complete it and
load it yourself: NexMap never contacts a device.

## Make one

1. Select a device and press **Config…** in the Inspector. Or open **More → Device
   configs** and choose a device from the list.
2. Check the **syntax**, and change it if it is wrong.
3. Read **things to check or fill in** above the text.
4. Press **Copy** or **Download**. **Download all** makes a ZIP with one file for each
   device.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/device-configs-dark.webp"><img src="images/device-configs-light.webp" alt="The Device configs window: a list of devices on the left, and on the right a Cisco configuration with a hostname, VLANs and ports, and a note of what to fill in"></picture>

## Which syntax

| Syntax | File | Chosen for |
| --- | --- | --- |
| **Cisco IOS / IOS-XE** | `.cfg` | Cisco switches and routers |
| **Arista EOS** | `.cfg` | Arista |
| **Juniper Junos (set)** | `.conf` | Juniper, as `set` commands |
| **Aruba AOS-CX** | `.cfg` | Aruba and HPE switches of the CX family |
| **MikroTik RouterOS** | `.rsc` | MikroTik, also access points |
| **Linux netplan** | `.yaml` | Servers and virtual machines |

NexMap decides by the device's **Vendor** and **Model**. If there is no vendor, it guesses
Cisco IOS and says so. For a maker without a syntax here, such as Cisco Nexus, Cisco
firewalls or Windows servers, it says that there is none and only shows an example.
**Download all** skips those, unless you choose a syntax for them.

Device configs are offered for switches, routers, firewalls, wireless controllers, load
balancers, servers and virtual machines.

## What it writes

- The **hostname**, from the device's name.
- **VLANs**, with the names from your VLANs tab.
- **Ports**: a description of the other end, such as "to core-sw Gi1/0/1", access or trunk
  mode with its VLANs, and addresses.
- The **management address** and the **default gateway** of its subnet.

What the diagram leaves open becomes a `TODO` comment instead of a guess. The same list
is shown above the text. It never writes logins, passwords, SNMP settings, access rules,
routing protocols or anything else you didn't draw.

```text
! Cisco IOS / IOS-XE for Cisco Catalyst 9300-24T
! It holds only what the diagram records. TODO marks what is missing.
hostname core-sw
```

> [!WARNING]
> These are starting points, not finished configurations. Read every line before you use
> it, and try it on a device that isn't in service. Loading a configuration can cut your own
> connection to the device.

## Get better results

| Do this | Why |
| --- | --- |
| Set **Vendor** and **Model** | So that the syntax is right |
| [Name the ports](devices.md#ports) as the device does: `Gi1/0/1`, `ge-0/0/0`, `ether1`, `eth0` | Lines for a port with another name are written as comments, because the device wouldn't accept them |
| Say [which ports a link uses](links.md#say-which-port-is-used) | Descriptions and VLANs belong to a port |
| Set **Mode** and the VLANs on each connection | Otherwise access or trunk is a TODO |
| Fill in the [IP Plan](addresses.md#the-ip-plan) with gateways | It gives the subnet masks and the default gateway |

Because the text comes from the diagram, changing the diagram changes the configuration. Make
it again after each change instead of correcting the file.

## The other way round

To bring an existing configuration **into** the diagram, paste the output of
`show running-config`. See [Paste command output](import-output.md).
