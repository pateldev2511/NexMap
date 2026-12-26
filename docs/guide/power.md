# Power, space and health

Will the breaker hold? What goes dark if one power feed fails? Is there room for two more
servers? The Rack Designer adds it up while you build.

## Power, step by step

Good racks have two separate supplies, called **feed A** and **feed B**. Important devices
have two power cords, one for each.

1. **Mount two power strips** from the library (**PDU**), usually at the rear. Select each
   one, and on its **Power** tab choose **Feed A** or **Feed B** under **On feed**.
2. Fill in the strip's **Rating**: amps × volts, and **Single-phase** or **Three-phase**.
   Without a rating, NexMap can't say whether it is too much.
3. **For every device**, check **Watts** and choose its **Power feed**: **Feed A
   (single)**, **Feed B (single)** or **A + B (redundant)**.
4. If a **UPS** feeds a strip, choose its feed and fill in **Output (W)**. This is watts,
   not VA: look for both on the data sheet.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-power-tab-dark.webp"><img src="images/rack-power-tab-light.webp" alt="The Power tab of a power strip: its feed, its rating in amps and volts, and the load now and if the other feed fails"></picture>

For each strip and UPS the **Power** tab then shows the load now, and the load if the other
feed fails. A device with two cords takes half its power from each side, and all of it from
the one that is left.

NexMap also decides **which outlet** each cord goes into: the nearest free one on the right
feed. You see it on the **Power** tab of a device (*Plugs into*) and of a strip
(*Outlets*), and the [power cord list](rack-lists.md#what-you-can-export) has them all
for the installer.

## Supply by supply

A device can have [power supplies of its own](ports.md#power-supplies), from none to eight. Then
each has a cord, a feed and a line under *If a supply fails* on the **Power** tab:

- how much it carries now, and how much it can give,
- whether the device stays up without it, or goes dark, and why.

A device with four supplies that needs three goes dark when a feed with two of them fails, even
though it is on both feeds. NexMap counts that in every place on this page. Devices without
supplies work as before: **A + B (redundant)** means two cords, and one is enough.

If you change **Power feed** for the whole device, its supplies follow: all on one feed, or A and B
by turns.

## If a feed fails

In **Row view**, set **Color** to **If feed A fails** or **If feed B fails**:

| Colour | What happens to the device |
| --- | --- |
| Green | Stays on |
| Red | Goes dark |
| Orange | A strip or UPS that is overloaded, so it trips or gives out |
| Grey | A strip or UPS without power |

A sentence above the racks sums it up. For one device, the **Power** tab has the same under
*If a feed fails*.

> [!WARNING]
> Two cords are not enough. If each strip runs at 60%, the one that is left would have to
> carry 120%. This is the mistake this view is for.

## Weight and depth

- **Weight**: set the rack's **Weight cap (kg)**, and each device's **Weight (kg)**.
- **Depth**: the **Racks** tab of the Network Designer has the rack's **Depth (mm)**, and
  each device has its own on the **Power** tab. NexMap warns when a device is too deep, or
  when one at the front and one at the back don't fit together.
- **Space**: free U are counted over both faces. Gear on the side rails takes none.

A [known model](rack-gear.md#known-hardware-models) fills in power, weight and depth for
you. **Fill depths** in the suggestions does it for all devices whose model NexMap
recognises.

## Airflow

On the **Hardware** tab, **Airflow** says which way a device blows: **Front → rear
(standard)**, **Rear → front (reversed)** or **Side / passive**. NexMap warns when some
blow against the rest, because they would suck in warm air.

## The health score

The number above a rack in **Single rack** rates it from 0 to 100, with the biggest risk beside it. Press it for the
suggestions that help. It is the average of three parts that count the same:

| Part | Full marks when |
| --- | --- |
| **Capacity** | No cap is exceeded, everything fits in depth, and the rack is not more than 90% full |
| **Redundancy** | Devices are on both power feeds, feeds A and B are balanced, and no strip or UPS gives out when the other feed fails |
| **Cabling** | There are no [cabling findings](findings.md#cabling-in-racks), and every cable has a length |

From 80 it is green, from 50 amber, and below that red. Over the power or weight cap,
capacity counts as zero. Devices without an asset tag, or with neither vendor nor model, are mentioned when you point at
the number. They take nothing away.

In the row, **On one feed** counts the devices that go dark when their power feed fails. In a home or a small office that
is usual.

## Smart suggestions

The list on the right says what to improve, in the groups **Critical**, **Planning**,
**Inventory** and **Cabling**. Each has a button that takes you there or does it for you.

| Suggestion | What to do |
| --- | --- |
| **Capacity limit exceeded** | The rack is over its power or weight cap. Move something out |
| **Gear deeper than the rack**, **Front and rear gear too deep together** | Move it, or check the depths |
| **Gear deeper than the wall cabinet**, **Gear too heavy for the wall cabinet**, **What the wall can hold is not known**, **Gear behind a wall cabinet**, **Gear longer than the bracket**, **Gear too heavy for the wall bracket**, **Gear a bracket has no place for** | See [racks on a wall](areas.md#what-nexmap-checks) |
| **Depth not checked** for some units | **Fill depths**, or type the depth |
| **A/B power imbalance** | **Balance now** moves devices with one cord to the other feed |
| **devices on one power feed** | They go dark with their feed. Give them a second supply on the other feed, if they can have one |
| **No PDU on feed …** | Devices need a feed that no strip in the rack is on. **Add PDU** mounts one |
| **Feed … is short of outlets** | More cords than outlets. **Add PDU** |
| **… is over its rating** | Too much on this strip or UPS now |
| **… trips if feed … fails**, **… overloads if feed … fails** | Too much for one side alone |
| **… runs past 80% if feed … fails** | Within the rating, but electrical rules often allow only 80% for a load that stays on |
| **Cable manager over capacity** | Add another, or a higher one |
| **Dense gear without a cable manager** | Put one near it |
| **Cable length suggestions** | **Auto-length** |
| **… between rooms without a length** | [Measure the way they take](areas.md#cables-between-rooms). **Type a length** selects the first |
| **Cables need something in between** | **Put right…** asks once for each kind of pair, such as an SFP port and an RJ45 port, and adds [what goes in between](cabling.md#what-goes-in-between) |
| **Cabling health needs review** | Read [the finding](findings.md#cabling-in-racks) |
| **… fight the airflow** | See [Airflow](#airflow) |
| **Missing asset tag**, **Hardware model not set** | Fill them in for the selected device |
| **Best free U**, **…U free in …** | A place that fits, and the space left |
| **A designed link has no cabling**, **A patched circuit is undocumented**, **A cable goes nowhere** | [The cabling and the diagram differ](cabling.md#does-the-cabling-match-the-diagram) |
| **Rack plan looks healthy** | Nothing to do |

**Fix all safe** fills in the missing cable lengths that can be estimated. The buttons **Fix power** and **Add
asset tags** at the top lead to the next thing of their kind.
