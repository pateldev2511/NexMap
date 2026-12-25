# Rules: what must always be true

A rule is a promise about your design: "every access switch connects to two core
switches", "guests never reach the servers". You declare it once, and NexMap checks it
after every change and tells you when it no longer holds.

Open the **Rules** tab at the bottom of the Network Designer.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rules-dark.webp"><img src="images/rules-light.webp" alt="The Rules tab: four rules declared and two not met, with the buttons 4 to fix, Restore and Restore all"></picture>

## Built-in rules

Tick one to declare it:

| Rule | What it means |
| --- | --- |
| **No single point of failure** | No single device, if it fails, cuts another device off from the network |
| **Every device is addressed** | Every device that can have an address has a management IP |
| **Every device is named** | No name is left blank |
| **Every subnet has a gateway** | Every row of the IP Plan has a gateway |

## Rules of your own

Under **Custom rules**, fill in the row and press **Add**. There are five kinds:

| Kind | Example | What NexMap checks |
| --- | --- | --- |
| **connects to ≥** | Every `Access` connects to ≥2 `Core` | Direct connections from each device of the first role to different devices of the second |
| **must not reach** | `Guest` must not reach `Server` | That there is **no path of connections at all** between them |
| **lives in subnet / VLAN** | Every `Camera` lives in `CCTV` | The management IP is in that subnet. For `VLAN 20`, also that it isn't plugged into a port on another VLAN |
| **exist (count)** | At least 2 `Firewall` | How many devices there are |
| **is named like** | Every `Firewall` is named `FW-#` | The name fits. `#` stands for a number and `*` for anything |

The words you use are **roles**: the **Role** field in the Inspector. A device without a
role goes by its type, so `switch` and `router` work before you have filled in any role.
Capital letters make no difference in roles, but they do in name patterns.

> [!NOTE]
> **must not reach** looks at cables, not at firewall rules. If guests and servers meet at
> the same firewall, NexMap reports the rule as broken, even though your firewall may keep
> them apart.

## Say it in words

Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and type a
sentence. If NexMap understands it as a rule, the first line offers to declare it and shows
whether it holds now. These all work:

```rules
every access connects to at least 2 core
no guest may reach server
guest must not reach server
isolate guest from server
every camera lives in CCTV
every camera is on VLAN 20
at least 2 firewalls
we need at least 2 core
every firewall is named FW-#
name every switch SW-#
```

Put quotes around names of more than one word: `every "access switch" connects to 2 "core
switch"`. If you type a rule you already have with another number, NexMap offers to change
it.

## Let NexMap suggest

**Suggested from your design** lists things that are true right now, such as "At least 2
“firewall”" or "Every “camera” lives in “CCTV”". Press **Lock in** to declare one. A later
change that quietly breaks it then shows up.

## Read the result

| What you see | What it means |
| --- | --- |
| **met** | The rule holds |
| **held up by 2** | It holds, but only just: these devices can't be lost. Click to see which, and what deleting each would do |
| **3 to fix** | Three devices break it. Click to select them and to read why each does |
| **1 short** | One more is needed |

Devices that break a rule also have a badge on the canvas. When you select a device, the
**Rules** part of the Inspector lists the rules it breaks and the rules that depend on it.
Look there before you delete something.

## Repair a broken rule

- **Restore** repairs the whole rule: it gives addresses, adds a twin, renames devices or
  moves them to the right subnet. **Restore all** does it for every rule that has a repair.
- For **connects to** and **must not reach**, open the list of devices. Each has its own
  button to draw or cut the connection. **Apply all** does them together.

Some repairs are left to you, because more than one answer is possible. NexMap says what
stopped it. **must not reach** and **connects to** never have a **Restore** button, and a
name pattern needs exactly one `#` and no `*`.

## Tighten or loosen

Rules with a number have **−** and **+** buttons. The number can be from 1 to 500. The
cross at the end removes a rule.

## Enforce a rule

Normally a rule only warns. Press the **lock** beside it to enforce it: NexMap then takes
back any change that would break it, and tells you which rule was in the way.

- Only new breaks are refused. If a rule is already broken, you can go on working and fix
  it step by step.
- To make a change that is refused, press the lock again to stop enforcing the rule.

## Name devices by a standard

A name rule such as "every firewall is named `FW-#`" does two things. It checks the names
you have, and it names new devices: the next firewall you add is called `FW-3` if `FW-1` and
`FW-2` exist. **Restore** renames existing devices, from top to bottom and left to right.

## Use rules in another project

- **Save rules as file** downloads your rules as a `.nexrules` file.
- **Load rules…** adds the rules from such a file, or from any other `.nexmap` project.
  Rules you already have are skipped.

This is how a team keeps one standard for every site.

## Rules in exports

Rules are saved in the project. [Exports](export.md) carry them as well: the documentation
has a chapter on them, a PDF lists them after the drawing, the web page shows them in a
panel, and **CSV · Rules** has one line for each device that breaks a rule, with the
reason. They are always checked on the whole design, even if you export only a part.
