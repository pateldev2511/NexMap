# Every finding explained

This is the full list of what the **Validation** tab can tell you, with what to do. The
words in the first column are what you see in the app, with your own names and numbers in
place of the dots. For how the tab works, see
[Checking your design](checks.md).

## Addresses

| What NexMap says | Level | What to do |
| --- | --- | --- |
| IP … is assigned to … interfaces. | Error | Two devices or ports have the same address, so neither works reliably. Press **Resolve**, or change one yourself |
| "…" is not a valid IP address. | Error | Look for a typing mistake, such as a number above 255 |
| "…" is not a valid CIDR. | Error | The part after the slash is wrong. IPv4 goes up to `/32`, IPv6 up to `/128` |
| … is not within any defined subnet. | Warning | Add the subnet to the IP Plan (**Add subnet** does that), or correct the address |

## Subnets

| What NexMap says | Level | What to do |
| --- | --- | --- |
| "…" is not a valid subnet CIDR. | Error | Write the range like `192.0.2.0/24` |
| Subnets … and … overlap. | Warning | Both contain the same addresses, which confuses routing. Make one smaller or move it. The [calculator](addresses.md#the-subnet-calculator) helps |
| Subnet … has no gateway. | Warning | Devices can't reach other networks without one. Fill it in, or press **Assign**. For a network that is meant to be closed, this is fine |
| Gateway "…" on … is not an IPv4 address | Error | Correct the typing mistake. The finding says which addresses would work |
| Gateway … is outside … | Warning | The gateway must be inside its own subnet |
| Gateway … is the network address of …, or the broadcast address | Warning | The first and the last address of a range can't be used by a device. Pick one between them |
| "…" is an IPv6 prefix — the IP Plan checks IPv4 subnets only | Info | Nothing. The range is kept, but [not checked](addresses.md#ipv6) |

## VLANs

| What NexMap says | Level | What to do |
| --- | --- | --- |
| VLAN ID … is defined … times. | Error | Delete one of the rows, or press **Resolve** to renumber |
| VLAN ID … is outside the valid range (1–4094). | Error | Use a number from 1 to 4094 |
| Trunk link "…" carries no VLANs. | Warning | Say which VLANs the [connection carries](links.md#several-vlans-on-one-connection) |
| Access link "…" carries multiple VLANs. | Warning | An access connection has one VLAN. Remove the others, or change **Mode** to **Trunk** |

## Devices and connections

| What NexMap says | Level | What to do |
| --- | --- | --- |
| Device has no name. | Warning | Name it, or press **Name it** |
| … devices share the name "…". | Warning | Make the names different, so that lists and imports can tell them apart. **Resolve** does it |
| Link is missing its source device, or target device | Error | The file has a link to a device that isn't in it. Press **Prune** to remove the link |
| A link references an interface that no longer exists on … | Warning | Pick the port again, or press **Clear ref** |
| Interface … carries … links — a physical port usually has one. | Warning | Give each connection its own port |
| The link … to … joins ports that don't fit. … | Warning | The plugs don't go together, such as RJ45 and a power inlet. Choose other ports, or correct the port's **Media / kind**. [What fits what](cabling.md#only-ports-that-fit) |
| The cable … to … joins ports that don't fit. … | Warning | The same for a cable in a rack. Move its plug, or delete it |
| The link … to … needs something in between. … | Info | An SFP port and an RJ45 port, for example. Press **Put right…** and choose [what goes in between](cabling.md#what-goes-in-between) |
| The cable … to … needs something in between. … | Info | The same for a cable in a rack |
| The cable … to … is joined as it is. … | Info | Somebody chose **Connect as it is**. Press **Put right…** if you know better now |
| … has no logical connections. | Info | Connect it, or leave it if it stands alone on purpose. For gear that never has links, set **Belongs** to **Only in the rack** |
| … has no link on the network diagram and no cable in its rack. | Info | It is mounted and nothing is connected to it. Cable it, or draw its link |
| … is cabled in its rack but has no link on the network diagram. | Info | Draw the connection, so that the diagram matches the rack |
| … are cabled in their racks but not on the network diagram. | Info | Press **Put on the diagram**. They come with the links their cables make |
| … devices belong only in their racks (power, cable management, panels) and need no network links. | Info | Nothing. One line that explains why those are not listed |

A missing device or port only happens in files that were changed or made by another
program. The app cleans up after itself when you delete something.

## Racks and panels

| What NexMap says | Level | What to do |
| --- | --- | --- |
| … and … overlap in the rack (U… vs U…). | Error | Move one of them |
| … occupies U…–U…, outside rack capacity (…U). | Warning | It sticks out above the top. Move it down, or make the rack higher |
| … is … mm deep; … fits … mm. | Warning | It doesn't fit from front to back. Use a deeper rack, or check both depths |
| … (… mm) and … (… mm) sit front and rear of the same U but need … mm | Warning | Two shallow devices back to back need more depth than the rack has. Move one |
| … has … ports in …U. A 19" panel fits … keystones per row and two rows per U, so this needs …U | Warning | A real panel of that height can't have so many ports. Give it more height, or split it. The rear ports of a joined panel don't count |
| … is wired through to itself. | Error | See below |
| … is wired through to a port that no longer exists. | Error | See below |
| … is wired through to a port on another device | Error | See below |
| … claims a pass-through that is not wired back | Error | See below |

The last four are about the pairs of front and rear ports of a patch panel, stored in the
file. The app has no field to change them. If you see one in a file from elsewhere, delete
the panel and add a new one.

## Places

| What NexMap says | Level | What to do |
| --- | --- | --- |
| Location hierarchy contains a loop (…). Re-parent one of them to break it. | Error | Two places are inside each other. There is no button for this in the app. Comes only from a changed file. Undo or open an earlier version |
| … points at a parent location that no longer exists | Warning | It is shown at the top level instead. Harmless |
| More than one location here resolves to "…" | Warning | Two places side by side have the same name, so addresses are ambiguous. Rename one in **Locations** |
| … (…) sits inside … (…), which is an unusual order. | Info | Such as a building inside a room. Change the kind if it was a mistake |
| … references a location that no longer exists. | Warning | The rack or device has no place now. Set the rack's **Site** and [convert it again](places.md#say-where-something-stands) |

## Cabling in racks

These appear in the Rack Designer under **Smart suggestions**, as **Cabling health needs
review**. They are all warnings.

| What NexMap says | What to do |
| --- | --- |
| Cable … ↔ … closes a physical loop | A ring of switches. Without spanning tree it can bring the network down. Fine if you use spanning tree or stacking |
| … is a single point of failure — losing it splits the cabled network. | Everything behind it depends on it. Add a second path if it matters |
| The single cable between … and … is critical | Add a second cable, on another route if you can |
| Speed mismatch: … — the link negotiates down. | The two ports have different speeds. Check that they are right |
| Something is missing between … and …. | A module, a converter or another cord. Press **Put right…** in the **Cable schedule** and choose [what goes in between](cabling.md#what-goes-in-between) |
| Joined as it is: … and …. | The same, and somebody chose to leave it. It doesn't lower the health score |
| Check the ports … and …. | The plug goes in, but the two are not alike: one is a console, a telephone line, passive PoE or Fibre Channel |
| Check the length of the cable between … and …. | It is longer than its kind [goes at that speed](cable-kinds.md#how-far-they-go), or the kind isn't made for the speed |
| VLAN mismatch: … — the link won't pass that VLAN untagged. | The two ports are on different VLANs |
| Ports don't fit: … and …. | The plugs don't go together. Move the plug, or correct the port's **Media / kind**. NexMap refuses such a cable, so it comes from an import, an older project or a port you changed |
| … is cabled but not mounted in any rack. | Mount the device, or remove the cable |
| Cross-rack cable … ↔ … has no length set | Set a length, or press **Auto-length** |

## Weak points

The **Health** tab has four more:

| What NexMap says | Level | What to do |
| --- | --- | --- |
| … is a single point of failure — its loss splits the network. | Warning | Add a second device beside it: **Add a redundant twin** in the [command palette](command-palette.md) |
| Topology has … disconnected segments | Info | Parts of the design have no connection to each other. Connect them if that is a mistake |
| The links in port-channel … disagree on VLAN, or access/trunk mode | Warning | Cables that work as one bundle must have the same VLANs and mode. Make them the same |
| Some links are reachability-inferred (e.g. from a scan), not confirmed L2 adjacencies | Info | They come from an ARP table, not from a cable someone saw. Confirm them |
