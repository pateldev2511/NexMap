# Kinds of cable

Power cords, fibre, stacking cables and network cables look different in a real rack, and they
do here. This page shows how to tell them apart, how to look at one kind alone, and how far
each kind goes.

## Tell cables apart

NexMap works out what each cable is from its two ends, and draws it that way:

<picture><source media="(prefers-color-scheme: dark)" srcset="images/cable-kinds-dark.webp"><img src="images/cable-kinds-light.webp" alt="The back of a rack: thick black power cords marked A and B from two power strips, two wide purple stacking cables and three copper cables, with the list of kinds above"></picture>

| Kind | How it looks | Sign |
| --- | --- | --- |
| **Copper** (Cat 5e, Cat 6, Cat 6A, Cat 8) | Round, with an RJ45 plug | C |
| **Fibre** (OM3, OM4, OM5, OS2) | Thin and double, with two small plugs | F |
| **DAC** | Round, with metal ends | D |
| **AOC** | Thin, with metal ends | A |
| **Breakout** | A bundle, with metal ends | 4 |
| **Stacking** | Wide and flat | S |
| **Power cord** | Thick, with a moulded plug and its feed on it | A or B |
| **Console** | Flat and light, with a dashed edge | > |
| **Coax**, **USB**, **Telephone** | Dotted, thin, or finely striped, with plugs of their own | X, U, T |
| **Not known** | Plain. Neither end says what it is | – |

The kind never depends on colour alone, so it works in black and white. Point at a cable to read
its kind, length, ends and modules.

## Show, dim or hide a kind

The row above the racks lists the kinds in view. Press one to dim it, again to hide it, and
again to show it. **Colour by kind** gives every cable the colour of its kind while you look,
without changing the design. In the **Cable schedule**, **Kind** lists one kind alone.

Hiding a kind changes only what you see now. Drawings you hand over have every cable, and a key
below the racks explains the signs.

## Set the kind yourself

If NexMap has it wrong, click the cable and choose under **Kind of cable**. **By its ends** goes back
to what is worked out. A multimode cable counts as OM4 until you say otherwise.

You can also choose it when you [pick two ports from a list](cabling.md#pick-from-a-list). What you
choose goes into the [cable schedule](rack-lists.md#what-you-can-export) and, if you want, on the
[labels](labels.md). The colours that new cables get are in
[Settings](settings.md#cables).

## How far they go

NexMap compares the length of a cable with its kind and the speed of its two ports. A run that is
too long is listed under **Smart suggestions**, with what to use instead.

| Cable | Goes up to |
| --- | --- |
| Cat 5e, Cat 6, Cat 6A | 100 m. At 10G, Cat 6 goes 55 m and Cat 5e isn't made for it |
| Cat 8 | 30 m at 25G and 40G |
| OM3, OM4 and OM5 fibre | At 10G 300 m and 400 m; at 25G and 100G 70 m and 100 m |
| OS2 fibre | 10 km |
| DAC and breakout | Usually 7 m at 10G, 5 m at 25G and 100G |
| AOC | Usually 100 m |
| USB, console | Usually 5 m and 15 m |
| 10G copper module | 30 m |

The figures come from standards: IEEE 802.3 for Ethernet and TIA-568 for copper. **Usually** means
what is sold or a rule of thumb, so go by the data sheet of your cable. A module can have a shorter limit of its own. A cable without a length,
or between ports without a speed, is not judged by its speed.
