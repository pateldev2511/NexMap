# Health, path check and stress test

Three ways to ask what would happen: where the weak points are, whether two devices can
talk, and what stops working when something fails.

All three follow the connections, addresses and VLANs **you drew**. NexMap doesn't know
your routing tables or firewall rules, so treat the answers as a check of the plan.

## Health: the weak points

Open the **Health** tab. It shows a **Topology soundness** score from 0 to 100, and the
reasons for it.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/health-dark.webp"><img src="images/health-light.webp" alt="The Health tab with a score of 68, called No backup, four single points of failure with a button to add a backup, connections drawn in amber, and the result of a Path redundancy check"></picture>

The score starts at 100:

| For each | The score loses |
| --- | --- |
| Single point of failure: a device whose loss splits the network | 8 |
| Port-channel whose connections disagree about VLANs or mode | 5 |
| Design that falls into separate parts (once, however many parts) | 10 |

The words beside the number say what it means:

| It says | When |
| --- | --- |
| **Sound** | The score is 80 or more |
| **No backup** | It is lower, and up to 15 devices are connected. Most small networks hang on a box or two, and that is fine |
| **Fair**, **Fragile**, **Weak** | A larger network with a score from 60, from 40, or below |
| **Too early to say** | Most of the devices are not connected to anything yet |

A low score is not a fault, and never red. Faults are under **Validation**, and *No issues* at the bottom is about those.
The list is advice. Decide which risks you accept, and for the others press **Add a backup**: it puts a second device
beside the weak one, connected in the same way.

While the tab is open, connections without a backup are **amber** on the canvas.

### Remove a weak point

- **Add a redundant twin** in the [command palette](command-palette.md) copies the selected
  device and connects the copy to the same neighbours.
- **Harden the design** does that for every weak device. It leaves your internet provider
  alone: a second one is your decision.
- A twin has no address yet. Run **Auto-assign IP addresses** afterwards.

### Can these two survive a cut?

Under **Path redundancy**, pick a **From** and a **To** device and press **Check**:

- **No path between them.** They are not connected.
- **1 path — no redundancy**, with the names of the connections that would separate them.
- **2 edge-disjoint paths — redundant** (or more): no single cable can separate them.

The answer changes along as you edit.

## Path check: can A reach B?

Open the **Path check** tab, or press <kbd>Ctrl</kbd>+<kbd>K</kbd>
(<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and type `path`.

1. Choose **From** and **To**: type part of a name, address or role. Or press the target
   button beside the field and click the device on the canvas.
2. Two devices already selected? **Use selection** fills in both. **Swap** turns the
   question round, and **Try an example** picks two for you.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/path-check-dark.webp"><img src="images/path-check-light.webp" alt="Path check between a PC and a printer: the verdict Reachable, the hops in order with the notes below, and the route drawn on the canvas"></picture>

You get a verdict:

| Verdict | What it means |
| --- | --- |
| **Reachable** | There is a path, and the addresses and gateways fit together |
| **Likely** | There is a path, but something couldn't be checked or looks wrong. Read the notes |
| **Blocked** | They are connected, but nothing on the way can pass traffic between their subnets |
| **No path** | There is no connection between them |

Below it is the route, hop by hop. Click a hop to go to it, or **Select route** to select
all of it. Hops marked **routes** pass traffic between networks: routers, firewalls, VPN, NAT
and internet gateways, and a switch whose **Role** says `L3`, `Layer 3` or `multilayer`.
While the tab is open, the route is numbered on the canvas.

### What the notes mean

| Note | What to do |
| --- | --- |
| Both are in subnet … — no routing needed. | Nothing |
| Different subnets …; … can route between them. | Nothing |
| The shortest connection has no router, so traffic has to go via … | Nothing. This is how it works with a router on one side of a switch |
| … has no IP address, so NexMap can only check that they're connected | Add one, and more can be checked |
| …'s address … isn't inside any subnet in the design | Add the subnet to the IP Plan |
| … and … are in different subnets, and no router or firewall joins them. | Connect both sides to a router or firewall |
| Subnet … has no gateway set, so … has nowhere to send traffic for other subnets. | Fill in the gateway in the IP Plan |
| Gateway … for subnet … isn't assigned to any device. | Give the router that address, on the device or on a port |
| … can't reach its gateway … without going through another router first. | The gateway must be in the same part of the network |
| VLAN changes from … to … with no router in between. | Make the VLANs along the way the same |
| The only way between them goes through …, but both are in the same subnet. | Two sides of a router need two subnets. Check the addresses |
| … have the same address … — only one of them would get the traffic. | Give one of them another |
| Passes through firewall … so check its policy allows this. | NexMap doesn't know the firewall's rules. Look at them yourself |
| … link on this path was inferred from a scan, not confirmed | Check the real cable |
| There's only one path between … and … — a single link failure cuts them off. | Fine for a PC. For a server, consider a second path |
| … are only joined through …, which is power or rack gear, not network gear | Draw the real network connection |
| … are on separate, unconnected parts of the diagram. | Connect them |
| … has no connections at all. | Connect it |
| 1 device picked for this trace no longer exists. | It was deleted. Pick another |

## Stress test: what breaks?

Press **TEST** on the canvas toolbar. Then **click any device to fail it**.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/stress-test-dark.webp"><img src="images/stress-test-light.webp" alt="A stress test with the core switch failed: it is crossed out, seven devices below it are ringed in red, and the message says seven devices are isolated"></picture>

- Devices that lose their way out turn **red**.
- Backup connections that take over light up.
- The message at the bottom sums it up, for example *7 devices isolated — no path to the
  network*, or *Holding — nothing lost its path to the network*.
- **Click a device again** to bring it back. Fail several at once to try worse days.
  **reset** restores all.
- Point at a device to see what would happen before you click.

Nothing you do here changes the design, and you can't edit while it is on. Press
<kbd>Esc</kbd> or **EXIT** to leave.

### What counts as a way out

**reach to** decides what "connected" means:

- **any exit** is the normal choice. Where an ISP or modem is drawn, that is the way out: a
  firewall behind a failed ISP doesn't count. Without one, reaching any router, firewall,
  gateway or load balancer is enough, and if you drew none of those, the device with the most
  connections.
- **One device**, such as a server: the test then asks who can still reach it.

If the message says that some devices were *already disconnected*, they had no way out even
before you failed anything.

> [!TIP]
> Try it on the *Branch office* and *Redundant core (HA)* [examples](templates.md) and fail
> a core switch in each. That is the whole idea of redundancy in ten seconds.

## Which one should I use?

| Question | Use |
| --- | --- |
| Where are the weak spots of this network? | **Health** |
| What happens if this switch dies at night? | **TEST** |
| Why can't this PC open that server? | **Path check** |
| Do two devices have a backup between them? | **Path redundancy** in **Health** |
| Will this stay true when others change the design? | A [rule](rules.md) |
