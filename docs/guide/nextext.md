# NexText: type a network

NexText turns lines of text into a diagram, and your diagram into lines of text. It is the
fastest way to start if you like to type, and handy for changing many names at once.

Press **NexText** in the top bar.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/nextext-dark.webp"><img src="images/nextext-light.webp" alt="The NexText window with the network as lines of text, two new lines at the end, and at the bottom the words 1 updated, 2 added"></picture>

## Your first lines

One thing on each line:

```nextext
# a small office
isp Internet
router R1 vendor=Cisco ip=192.0.2.1
switch SW1 role=Core
pc "Front desk" location="Ground floor"

Internet - R1
R1 - SW1 vlan=10 bandwidth=1G
SW1 -> "Front desk"

subnet 192.0.2.0/24 name=Office gateway=192.0.2.1 vlan=10
vlan 10 name=Users
```

Press **Apply**, or <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>Cmd</kbd>+<kbd>Enter</kbd> on a
Mac). New devices are placed for you, with the internet at the top and each step below it
in a row of its own.

## The text is your diagram

If the project has something in it already, the window opens with **its** text. Change a
line, and Apply changes the diagram to match:

- A **changed** line updates that device or link. Its place, rack slot and ports stay.
- A **new** line adds something.
- A **deleted** line removes it. NexMap first tells you what goes with it, such as its
  ports or its place in a rack, and asks.

The line at the bottom always says what Apply would do: *2 updated · 1 added · 1 removed*,
or *No changes*. Apply is one step to undo, and a [version](versions.md) is kept before it.

> [!WARNING]
> Don't delete the old lines to "add" something. The text is the whole design: what isn't
> in it is removed.

Text can't express everything. Colours, notes, zones, racks and ports are not in it, and
are left as they are. [Locked](arrange.md#lock) things are kept even if you delete their
line.

## Devices

```text
<kind> <name> [field=value …]
```

The first word is the kind, such as `router`, `sw` or `ap`. All of them are in the table of
[every device](devices.md#every-device). Capitals make no difference in it.

The next word is the name. Links use it, so each must be different. If two devices have the
same name, NexText writes the second as `web~2 name=web`.

| Field | Fills in |
| --- | --- |
| `ip` (also `mgmt`) | Management IP |
| `vendor`, `model`, `role`, `notes` | The field of that name |
| `location` (also `loc`) | Location |
| `name` | The shown name, if it differs from the word that links use |
| `fill` | A colour, kept in the file |

**To rename a device**, keep its first word and add `name="New name"`. If you change the
first word itself, NexText sees a removed device and a new one.

## Links

```text
<name> - <name> [field=value …]
```

| Between the names | Arrow |
| --- | --- |
| `-` or `--` | None given |
| `->` | At the second device |
| `<->` | At both |

| Field | Fills in |
| --- | --- |
| `vlan` | VLANs, such as `vlan=10` or `vlan=10,20` |
| `bandwidth` (also `bw`) | Bandwidth |
| `mode` | `trunk`. Anything else means `access` |
| `native` | Native VLAN |
| `type` | Ethernet, fiber… |
| `lacp` | Port-channel |
| `circuit` | Circuit ID |
| `name` | Name of the link |

If you use a name that you didn't describe, NexText adds it as a **Node** and warns you.
That is often a typing mistake.

## Subnets and VLANs

```text
subnet <range> [name= gateway= vlan= zone=]
vlan <number> [name= color= zone=]
```

`gw` is short for `gateway`.

## Spaces, quotes and comments

- Put **quotes** around anything with a space: `pc "Front desk"`, `notes="call first"`.
- Inside quotes, write `\"` for a quote, `\\` for a backslash and `\n` for a new line.
- `#` starts a comment, at the beginning of a line or after a space. If a value has a `#`
  in it, put it in quotes: `notes="rack #2"`.
- The order of the lines doesn't matter.
- Comments are for you while you type. They are not kept in the project.

## When a line is wrong

Mistakes are listed below the text with their line. **Errors** must be fixed before you can
apply. **Warnings** don't stop you.

| Message | What to do |
| --- | --- |
| Unknown device type "…" | Look the word up in [the table](devices.md#every-device). Quotes around the first word also cause this |
| Device needs a name | Write `router R1`, not only `router` |
| "…" was used in a link but never declared | Add a line for it, or correct the name |
| "…" is already declared on line … | Two devices have the same first word. Change one |
| `Link must be "<name> - <name> [key=value...]"` | There are spaces around the dash, and a name with a space needs quotes |
| Unterminated string | A closing quote is missing |
| Ignored "…" — expected key=value. | A word is left over. Did you forget quotes around a value? |
| "…" is not a valid CIDR. | Write the range like `192.0.2.0/24` |
| vlan needs a numeric ID | Write `vlan 10`, then `name=Users` |

## What it is good for

- Copy the text into a ticket or a wiki, and paste it back later.
- Rename a row of devices with your editor's search and replace: add `name=` to each.
- Write down a network during a phone call, and tidy it up afterwards.
