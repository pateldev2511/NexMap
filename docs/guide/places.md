# Layers and places

Two ways to divide a large design: layers for the drawing, and locations for the real
world. Both are at the bottom of the panel on the left.

## Layers

A layer is like a sheet of tracing paper. Put the wired network on one, Wi-Fi on another
and the floor plan on a third, and hide what you don't need.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/layers-dark.webp"><img src="images/layers-light.webp" alt="The Layers list with three layers, each with an eye, a lock, a name and arrows"></picture>

- **+** adds a layer. Click its name to rename it.
- **Click a layer** to make it the active one. New devices, links, notes and pictures go to
  the active layer.
- **The eye** hides or shows a layer. What is hidden is still part of the design, and the
  checks still look at it.
- **The lock** stops anything on the layer from being moved or deleted.
- **The arrows** change the order. A layer higher in the list lies on top.
- **The cross** deletes a layer. What was on it moves to another layer, and nothing is lost.
  A project always has at least one layer.

Things stay on the layer they were made on. Choose the layer first, then draw.

A [saved view](views.md#save-a-view) remembers which layers are visible, so you
can switch between, say, "Wired only" and "Everything" with one click.

> [!NOTE]
> An [export](export.md#hidden-layers) leaves out hidden layers, as the canvas does: pictures,
> documentation and lists alike. Tick **Include what is on them** in the Export window to have
> them in it. The project file always has every layer.

### Gear that is only in the rack

If power strips, panels or shelves lie on your diagram, a line under the layers says how many:
**Only in the rack**. Its eye hides them. That is a view only: nothing is deleted, a
[saved view](views.md#save-a-view) remembers it, and an [export](export.md#options) still has them
unless you say otherwise there. To take one off the diagram for good, use
[**Take off the diagram**](devices.md#network-rack-or-both).

## Locations

Locations record where racks and devices stand: the site, the building, the floor, the room.
A port in a rack that has a
location gets a full address, such as `HQ/RK001/SW01/Gi1/0/13`. NexMap shows that address
for ports, in [cable paths](cabling.md#follow-one-port) and on
[labels](labels.md).

The list is at the bottom left in the Network Designer. In the Rack Designer it is under
**Locations** on the right, when no gear is selected.

### Say where something stands

- **A rack**: select nothing in the [Rack Designer](racks.md#start-with-a-rack) and choose its
  **Room**. Racks in one room stand together in the row: see [Rooms and wall
  racks](areas.md#rooms).
- **A device**: choose its **Place** in the Inspector, under **Location & Notes**. The field is
  there once the project has a location. A device in a rack stands where its rack does, unless
  you say otherwise. With several selected, one choice sets the place of all.

### Give many racks a site at once

1. Open the **Racks** tab at the bottom and type the site in the **Site** column, such as
   `Head office`. Use the same spelling for racks in the same place.
2. In **Locations**, press **Convert 2 racks → 1 site** (with your own numbers).

<picture><source media="(prefers-color-scheme: dark)" srcset="images/locations-dark.webp"><img src="images/locations-light.webp" alt="The Locations list with the site HQ, which holds two racks"></picture>

NexMap makes a site for each different name and puts the racks in it. It is one step to
undo, and what you typed in **Site** stays.

Click a site to select everything that stands there. The button beside **Locations** opens the
[sites overview](sites.md).

If you type the same site name for another rack later, convert again. The rack joins the site
that is already there.

### The list itself

- **+** adds a site, and the **+** in a row adds a place inside that one. The kinds are
  **site**, **building**, **floor**, **room** and **row**.
- Change a kind with the list at the start of its row, and a name by typing.
- **Inside**, below the list, moves the place you picked, with all that is in it, into another
  one, or to the top.
- `2R 5D` in a row means that two racks and five devices are there.
- **The cross** deletes a place that is empty. If something is still in it, NexMap says
  what.

## Which one do I need?

| You want to | Use |
| --- | --- |
| Hide or lock part of the drawing | A layer |
| Mark an area on the drawing | A [zone](notes.md#zones) |
| Group racks by room, with cables between them | A [room](areas.md) in the Rack Designer |
| Record the room of a device | Its **Place** |
| Note where something is in your own words | The device's **Location** field |
| Get full port addresses for cables and labels | A site in **Locations** |
| See the design by site | The [sites overview](sites.md), or [Color by](views.md#colour-the-diagram) Site |
