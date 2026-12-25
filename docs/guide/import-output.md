# Paste command output

NexMap can't scan your network: it runs in your browser and never contacts anything. But
your switches already know what is plugged into them. Log in to one, run a few commands,
and paste what they print. NexMap fills in devices, ports, VLANs and links.

It understands **Cisco IOS, IOS-XE and NX-OS**, and **Arista**. It also reads a few commands
from computers.

## Which commands

| To fill in | Run |
| --- | --- |
| Neighbours, and the links to them | `show cdp neighbors detail` or `show lldp neighbors detail` |
| Ports with VLAN, speed, connector, module and description | `show interfaces status` |
| Names of VLANs | `show vlan brief` |
| Addresses of ports and VLANs | `show ip interface brief` |
| Model and serial number | `show inventory`, `show version` |
| Most of these in one go | `show running-config`, or only the `interface` and `vlan` parts |
| Which port a computer is on | `show ip arp` together with `show mac address-table` |
| Addresses a computer has seen | `arp -a`, or `ip neigh` on Linux |
| A computer's own LLDP neighbours | `lldpctl` |

These commands only read. They change nothing on the device.

## Step by step

1. Log in to the switch and run the commands. Copy the whole output, **with the line where
   you typed the command**, such as `core-sw1#show interfaces status`. That tells NexMap
   which device is speaking.
2. In NexMap, press **Import**, then **Paste command output**, and paste it. Below the box
   you see what it found, such as *Found: interface status, VLANs*.
3. Press **Preview**.
4. Check the review, tick what you want, and press **Import**.

You can paste several commands and several devices at once. A link that both ends report is
drawn once. Or save the text to a `.txt`, `.log` or `.cfg` file and choose that.

Try it with this:

```show
core-sw1#show interfaces status
Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1   Reception          connected    10         a-full  a-1000 10/100/1000BaseTX
Gi1/0/2   Camera door        connected    30         a-full  a-100  10/100/1000BaseTX
core-sw1#show vlan brief
VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
10   Staff                            active    Gi1/0/1
30   Cameras                          active    Gi1/0/2
```

## Check before anything changes

<picture><source media="(prefers-color-scheme: dark)" srcset="images/import-review-dark.webp"><img src="images/import-review-light.webp" alt="The review of pasted output: core-sw matched with a device in the design, with new ports and a VLAN ticked and two conflicts left unticked"></picture>

NexMap looks for each device in your design by name, ignoring capitals and the domain, then
by serial number or address. If it can't tell, or got it wrong, choose the right device from
the list. `Gi1/0/1` and `GigabitEthernet1/0/1` are the same port to it.

Then it lists what it would change:

| Group | What it means | Ticked? |
| --- | --- | --- |
| **New** | Fills in something that is blank, or adds a device, port, VLAN or link | Yes |
| **Changed** | Says the same thing better, such as `192.0.2.2` becoming `192.0.2.2/24`. You see the old and the new value | Yes |
| **Conflicts** | Your design says something else | No |

A conflict is only applied if you tick it, so nothing you typed is replaced behind your
back. The import is one step to undo.

Run it again a few months later: this is a good way to find out what has changed.

## What is left out

- **Passwords, keys and every setting NexMap has no field for** are not stored. You can
  still remove them before you paste, if that is your rule.
- **Ports without anything on them** are kept if the output lists them.
- **VLANs 1002 to 1005**, which Cisco switches always list, are ignored.

What you paste stays on your computer, like everything else in NexMap.

## About links from ARP tables

An ARP table says that a device has talked to an address. It doesn't show a cable. NexMap
draws such a link **dashed** and remembers that it was inferred, and
[Health](failures.md) and [Path check](failures.md#path-check-can-a-reach-b)
remind you of it. Computers found this way are named after their address and appear as
**Node**, because an address doesn't say what they are.

If you also paste the MAC address table, NexMap can often tell which port the computer is
on.

## If nothing is recognised

- Keep the heading line of the table. `show interfaces status` without its headings looks
  like any other text.
- Paste the text itself, not a screenshot.
- Lines that say `--More--` are fine. To avoid them, run `terminal length 0` first.
- Other makers print these tables differently. Use a [spreadsheet](import-tables.md)
  for those.
- More than about two million characters can't be pasted on the canvas. Use **Import**, or
  one device at a time.
