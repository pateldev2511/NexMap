# Checking your design

NexMap doesn't only draw your network: it reads it. There are five ways it helps you get
the design right. This page explains the first, and where to find the others.

| | Question it answers | Where |
| --- | --- | --- |
| **Validation** | Did I make a mistake? | The **Validation** tab, and this page |
| **[Health](failures.md#health-the-weak-points)** | What are the weak points? | The **Health** tab |
| **[Path check](failures.md#path-check-can-a-reach-b)** | Can this device reach that one? | The **Path check** tab |
| **[Stress test](failures.md#stress-test-what-breaks)** | What stops working if this fails? | **TEST** on the canvas toolbar |
| **[Rules](rules.md)** | Does the design keep our standards? | The **Rules** tab |

Racks have checks of their own: see [Power, space and health](power.md).

> [!NOTE]
> These are checks of what you drew. NexMap doesn't contact your devices and doesn't know
> their routing tables or firewall rules. A clean result means that the plan makes sense, not
> that the real network works.

## Validation runs by itself

NexMap checks the design a moment after every change. The status bar at the bottom right
says **No issues**, or how many there are. Open the **Validation** tab to read them, the
most serious first.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/validation-dark.webp"><img src="images/validation-light.webp" alt="The Validation tab with one error, two warnings and one note, and buttons that fix three of them"></picture>

| Mark | What it means |
| --- | --- |
| **ERROR** | Something is certainly wrong. Fix it |
| **WARN** | Probably a mistake, or a risk worth a look |
| **INFO** | Good to know, and often fine |

Checks never stop you from working. The only thing that can refuse a change is a
[rule you enforce](rules.md#enforce-a-rule).

## Go to the problem

**Click a finding** and NexMap takes you there:

- For a subnet or VLAN it opens the table and puts the cursor in the field. The field is red
  and says which values would work. The mark disappears when it is fixed.
- For an address it selects the device and opens the address field.
- For a device or connection it shows it on the canvas.

When several things are involved, such as two devices with the same address, each has its
own button under the finding.

Everything works from the keyboard as well: <kbd>Tab</kbd> to a finding and press
<kbd>Enter</kbd>.

## One-click fixes

Some findings have a button at the end of the line:

| Button | For | What it does |
| --- | --- | --- |
| **Resolve** | Two devices with one address | Gives all but one a free address from the same subnet |
| **Resolve** | Two devices with one name | Renames all but one |
| **Resolve** | A VLAN number defined twice | Gives the others the next free number |
| **Name it** | A device without a name | Names it after its type |
| **Add subnet** | An address outside every subnet | Adds a `/24` around it to the IP Plan |
| **Assign** | A subnet without a gateway | Uses the router or firewall inside the subnet |
| **Prune** | A connection to a missing device | Removes the connection |
| **Clear ref** | A connection that names a missing port | Clears the port |

A button fixes **every** finding of its kind, not only the one beside it. When there are
two or more findings with a fix, **Fix all safe issues** at the top does all of them.

NexMap calls this helper Conductor. It never guesses: if it can't tell what is right, such as
two routers that could both be the gateway, it leaves the choice to you and says so. Undo
takes any fix back, and a [version](versions.md) is kept before automatic fixes.

> [!TIP]
> **Resolve** for a duplicate address needs the subnet to be in your IP Plan. Otherwise
> NexMap can't know which addresses are free.

## Get to a clean design

1. Fix the **errors** first. They often cause other findings.
2. Fill in the [IP Plan](addresses.md#the-ip-plan). Many checks only start once NexMap
   knows your subnets.
3. Read the **warnings**. Some describe a risk you accept, such as a branch office with one
   firewall. You can't hide a finding, so note the reason in the device's **Notes**.
4. Look at **Health** and run a **stress test** on the devices you worry about.
5. Turn what must stay true into **rules**.

## Take the results with you

- **Documentation (HTML)** and **Documentation (Markdown)** have chapters with the findings,
  risks and rules. See [Export](export.md#the-documentation).
- The **ZIP package** has a `validation-report.txt`.
- **CSV · Rules** lists every rule and what breaks it.
