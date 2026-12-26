# Select, move and arrange

How to pick things, move them, line them up and keep them in place. On a Mac, use
<kbd>Cmd</kbd> for <kbd>Ctrl</kbd>.

## Select

| To select | Do this |
| --- | --- |
| One thing | Click it with the **Select** tool (<kbd>V</kbd>) |
| Several | Hold <kbd>Shift</kbd> and click each one. Click again to take one out |
| An area | Drag over empty canvas |
| An odd shape | Use the **Lasso select** tool (<kbd>Q</kbd>) and draw around them |
| Everything | <kbd>Ctrl</kbd>+<kbd>A</kbd> |
| From a table | Click a row in the **Inventory** or **Links** tab |
| Nothing | Click empty canvas, or press <kbd>Esc</kbd> |

While something is selected, the rest of the diagram fades so that you see it well. Things
on a hidden [layer](places.md#layers) are never selected.

## Move

Drag what you selected. Guides show when it lines up with its neighbours, and it snaps to
the grid. Hold <kbd>Alt</kbd> while you drag to move freely, or switch **Snap to grid** off
in [Settings](settings.md#canvas).

The arrow keys move the selection by one pixel. With <kbd>Shift</kbd> they move it by one
grid step.

## The bar beside a selection

<picture><source media="(prefers-color-scheme: dark)" srcset="images/selection-dark.webp"><img src="images/selection-light.webp" alt="Three devices selected, with the bar of align, distribute, group and connect buttons beside them"></picture>

From left to right:

| Buttons | What they do |
| --- | --- |
| **Align left**, **Align horizontal centers**, **Align right** | Put two or more things in one column |
| **Align top**, **Align vertical centers**, **Align bottom** | Put them in one row |
| **Distribute horizontally**, **Distribute vertically** | Make the gaps between three or more equal |
| **Group**, **Ungroup** | [Keep things together](#group) |
| **Weave into a fabric**, **Wire to hub (star)** | [Connect them](links.md#connect-many-at-once) |
| **Bring forward**, **Send backward** | Change what lies on top |
| **Delete selection** | Delete |

Buttons that make no sense for the current selection are grey. For a
[text note](notes.md#text-notes) the bar shows text formatting instead.

## Tidy up

**Tidy up** on the canvas toolbar (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>) finishes
an arrangement you have already made. Devices that are almost in a row are put exactly in
it, gaps that are almost equal become equal, and names that overlap are moved apart.

It never rearranges your diagram: what was left of something stays left of it. With two or
more devices selected, only those move. NexMap tells you how many it straightened, and one
undo puts them back.

To keep the devices of each site together, use [**Tidy up by site…**](sites.md#tidy-up-by-site).

## Group

Select two or more things and press <kbd>Ctrl</kbd>+<kbd>G</kbd>. From then on, clicking
one selects all of them, and they move together. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>
takes the group apart.

## Lock

Right-click something and choose **Lock**. It can still be selected and edited, but not
moved or deleted. **Unlock** is in the same place. To lock everything in one part of the
design, [lock its layer](places.md#layers).

## Copy and paste

- <kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>X</kbd> and
  <kbd>Ctrl</kbd>+<kbd>V</kbd> copy, cut and paste. <kbd>Ctrl</kbd>+<kbd>D</kbd> makes a
  copy in one step.
- Links between copied devices are copied with them.
- Cut and paste moves things: they keep their names and addresses.
- Paste also takes spreadsheet rows, command output and pictures from other programs. See
  [Import](import.md#paste-straight-onto-the-canvas).

To take part of a design **to another project**, copy it, open the other project in the
same tab, and paste. The copies arrive without their IP addresses.

You can also paste devices in **another tab**. There they arrive as a list, with their names, kinds and addresses, but
without their connections and ports.

## What lies on top

Right-click and choose **Bring to front** or **Send to back**, or move one step at a time
with <kbd>Ctrl</kbd>+<kbd>]</kbd> and <kbd>Ctrl</kbd>+<kbd>[</kbd>. Things on a higher
[layer](places.md#layers) are always above those on a lower one.

## Change several things at once

Select several devices or connections, and the Inspector shows the fields they share:

- **Devices**: vendor, model, role, status, location, place, where they belong and owner.
- **Connections** (also the ones between the selected devices): the VLANs they carry, one
  line or one line per VLAN, bandwidth, type and routing.

A field that says **They differ** has different values now. It stays that way until you
type or pick something. Each change is one step to undo.

## The right-click menu

Right-click a device, note or zone for **Copy**, **Cut**, **Duplicate**, **Paste**, **Bring
to front**, **Send to back**, **Group**, **Ungroup**, **Lock** and **Delete**. On empty
canvas you get **Paste** and **Select all**. Connections have
[a menu of their own](links.md#change-the-look).

## Undo

<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>
redoes. The history covers both designers, and lasts until you close or reload the page or
open another project. For older states, use [Version history](versions.md).

If you press <kbd>Esc</kbd> or <kbd>Ctrl</kbd>+<kbd>Z</kbd> while you are still dragging,
only the drag is cancelled.
