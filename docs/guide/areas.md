# Wall racks and areas

Many companies have one rack in the server room and a small one somewhere else: on the wall at
reception, or in a cupboard on every floor. This page shows how to draw and document that.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-areas-dark.webp"><img src="images/rack-areas-light.webp" alt="The row view with two areas: a floor rack in the server room and a small wall rack at reception, both over the same floor line, with yellow cables leaving each area"></picture>

To look at one first, start from **Small company, two rooms** or another example under
**Several racks and areas**. See [Rack examples](templates.md#rack-examples).

## On the floor or on a wall

- **A new rack**: press **+ Rack** and choose **On the floor** or **On a wall**. The sizes below
  it are the usual ones for your choice: on a wall 6U, 9U, 12U, 15U and 18U, and an open wall
  frame.
- **A rack you have**: select nothing and choose **On the floor** or **On a wall** on the right.
  **How it is built** says whether it is a cabinet or an open frame. Its gear and cables stay. A
  deep floor cabinet gets the depth that is usual on a wall.

A rack on a wall hangs above the floor line, next to the racks that stand on it, at the same
scale. NexMap draws it where such a rack usually hangs, with its top about two metres up. The
height is not recorded. If it matters, write it in the note of the area. When every rack is on
a wall, a wavy line shows that a piece of empty wall is left out.

The back of a cabinet that is fixed to a wall can't be reached, so it is drawn only when
something is mounted there.

### What NexMap checks

| Suggestion | What it means |
| --- | --- |
| **Gear deeper than the wall cabinet** | The door won't close. Check the **Depth (mm)** of the rack and of the gear |
| **Gear too heavy for the wall cabinet** | It weighs more than the **Weight cap (kg)** of the rack |
| **What the wall can hold is not known** | There is no weight cap yet. The maker of the cabinet and the wall set it |
| **Gear behind a wall cabinet** | Nobody can get at it there. Move it to the front |

## Areas

An area is a room or a corner with racks in it. Each has its name, what it holds, and its own
wall and floor in the row.

### Make an area

- Press **+ Area**, type a name such as `Reception` and tick the racks that are there.
- Or drag a rack by its name to **New area**, which appears at the edge while you drag.
- Or choose **New area…** under **Area** when you add a rack, and in the details of one.

A name is enough. An area is also a [place](places.md#locations): a **room** in the list of
locations. If you have written down your buildings and floors, **Inside** puts the new area in one.

### Put racks in it

Drag a rack by its name into another area. The line shows where it will stand. <kbd>Esc</kbd>
puts it back. Without a mouse, choose the **Area** in the details of the rack.

Racks without an area stand at the end, under **No area yet**. If you use no areas at all, the
row looks as it always did.

### Look at one area

The magnifying glass beside an area's name shows it alone, and so does the list **All areas** at
the top. The totals, the 3D view and the exports then cover only that area. The same button, or
**Show all areas** in the [command palette](command-palette.md), brings the others back.

### Name, note and order

Select nothing, and open **Areas** on the right. There you can change the name of each area, move it
along the row, and write a note: where the key is, when the room is open, how to find it. The
note is printed with the area. The bin removes an area. Its racks stay, without one.

## Cables between areas

A cable to another area leaves its room at the top. A sign says how many there are and where they
go, such as *2 to Main rack, Server room*. Press it to go there. In **Single rack** an arrow
at the side of the rack marks these cables, and the signs are above it.

NexMap doesn't draw what is between the rooms, and doesn't guess how long the cable is: nobody
can tell from the drawing. It asks for the length when you make the cable. If you don't know it
yet, leave it empty. The lists then say **not known**, and a suggestion reminds you.

If you move a rack to another area, estimated lengths of cables that now run between areas are
removed. Lengths you typed stay.

## In 3D

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-areas-3d-dark.webp"><img src="images/rack-areas-3d-light.webp" alt="Two rooms side by side in 3D, each with its name on the wall: a floor cabinet in the server room, and a small cabinet on the wall at reception"></picture>

Each area is a room of its own, side by side, with its name on the wall. Wall racks hang on that
wall. Look from the **rear** to see the backs of the racks: the walls are open from behind.

## Hand it over

[**Export handoff**](rack-lists.md) has a section for each area: the drawing of the room, its
racks with their space, power and weight, your note, and the cables to other areas.

To give somebody only what they need, choose **One area**. Drawings, cable lists, power lists and
the parts list then cover that area. [**Print labels**](labels.md) can do the same.
