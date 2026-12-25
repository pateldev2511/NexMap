# Views and colours

One design can be shown in several ways. None of them changes the design itself.

## Flat, 3D and blueprint

| View | How to get there | Good for |
| --- | --- | --- |
| Flat | The normal view | Working |
| 3D | **3D** on the canvas toolbar | Presentations, and people who don't read diagrams |
| Blueprint | The button to the right of **3D** | A plain drawing in one colour, for paperwork |

<picture><source media="(prefers-color-scheme: dark)" srcset="images/isometric-dark.webp"><img src="images/isometric-light.webp" alt="A branch office network in the 3D view, with devices drawn as small models on a floor"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="images/blueprint-dark.webp"><img src="images/blueprint-light.webp" alt="The same network in the blueprint view: thin pale lines and symbols on blue paper"></picture>

You can go on editing in every view. Press the same button again to return to the flat
view. [Exports](export.md) start with the view you are using, and you can change it there.

In 3D, the minimap doesn't show the frame of what you see, and notes can't be resized.

## Colour the diagram

**Color by** on the canvas toolbar gives every device a tinted plate and a label by group.
Connections between devices of one group get a matching band, and a legend lists the
groups.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/color-by-vlan-dark.webp"><img src="images/color-by-vlan-light.webp" alt="A network coloured by VLAN: devices on tinted plates with VLAN labels, switches in several VLANs with striped outlines, and a legend with counts"></picture>

| Colour by | Where the group comes from |
| --- | --- |
| **VLAN** | The VLANs on the device's ports and connections, and the VLAN of its subnet |
| **Subnet** | The subnet its addresses are in |
| **Site** | The site in [Locations](places.md#locations), or the text in its **Location** field or its rack's **Site** |
| **Location** | The exact place, from the same sources |
| **Status** | Planned, active, maintenance or decommissioned |
| **Vendor** | The **Vendor** field |
| **Kind of cable** | The **Type** of a connection, else what its two ports take: copper, fibre, DAC and so on. Only connections are coloured |

In the legend:

- **Point at a group** to pick it out.
- **Click a group** to keep it bright and fade the rest. Click more to add them.
  **Show all** or <kbd>Esc</kbd> brings everything back.
- Click the title to colour by something else, and the cross to turn colours off.

A device in several groups, such as a switch that carries three VLANs, has a striped
outline and a label for each. Devices with nothing recorded stay grey and have a line of
their own at the end of the legend. That makes this a quick way to find gaps in your
documentation.

There are six colours, chosen so that people with a colour vision deficiency can tell them
apart. With more than six groups the colours repeat with dashed and then dotted lines, and
every group is always named in text as well.

**Color by** is off during a stress test. The Rack Designer has
[its own colours](racks.md#look-at-the-whole-row).

## Save a view

A view remembers the zoom, the position, whether you are in 3D, and which
[layers](places.md#layers) are visible, and whether gear that is only in the rack is hidden.

1. Zoom and move to what you want to show, and hide the layers you don't need.
2. Press **+** beside **Views** in the top bar and type a name.
3. Pick the view from the list whenever you want to return to it.

The buttons beside the list rename the view you are in (the letter **T**) and delete it (the
cross). Views are saved in the project file.

> [!TIP]
> Make a view for each part you want to explain in a meeting, and switch between them
> before you [present](present.md#present-your-design).

## Page borders

**More → Show pages** draws the borders of A4 landscape pages over the canvas and numbers
them. Use it to arrange a design so that it prints well. The borders are a guide only: a
[PDF](export.md#pdf-pages) plans its own pages, on A4, A3 or Letter.

## Light and dark

**More → Dark theme** changes the app, not your design. Exports look the same in both.
**System** in [Settings](settings.md#appearance) follows your computer.
