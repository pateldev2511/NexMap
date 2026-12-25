# Rooms and wall racks

Three racks in the server room, a small one on the wall at reception, two in the cupboard of every
floor: this page shows how to draw and document racks where they really stand. A room holds as many
racks as you like.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-areas-dark.webp"><img src="images/rack-areas-light.webp" alt="The row view with two rooms: three racks side by side in the server room and a small wall rack in the workshop, all over the same floor line, with yellow cables leaving each room"></picture>

To look at one first, start from **Server room with three racks** or another example under
**Several racks and rooms**. See [Rack examples](templates.md#rack-examples).

## On the floor or on a wall

- **A new rack**: press **+ Rack** and choose **On the floor** or **On a wall**. The sizes below
  it are the usual ones for your choice: on a wall 6U, 9U, 12U, 15U and 18U, an open wall
  frame, and a [vertical bracket](#vertical-brackets) of 1U, 2U, 3U, 4U, 5U or 6U.
- **A rack you have**: select nothing and choose **On the floor** or **On a wall** on the right.
  **How it is built** says whether it is a cabinet, an open frame or a vertical bracket. Its gear
  and cables stay. A deep floor cabinet gets the depth that is usual on a wall.

A rack on a wall hangs above the floor line, next to the racks that stand on it, at the same
scale. NexMap draws it where such a rack usually hangs, with its top about two metres up. The
height is not recorded. If it matters, write it in the note of the room. When every rack is on
a wall, a wavy line shows that a piece of empty wall is left out.

The back of a cabinet that is fixed to a wall can't be reached, so it is drawn only when
something is mounted there.

### Vertical brackets

A vertical bracket holds gear upright and flat against the wall, where a cabinet would be in the
way: in a corridor, a shop or at home. Usually the ports point up, and the gear hangs down behind
them. **Ports face** turns it: see [below](#the-way-the-ports-face).

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-bracket-dark.webp"><img src="images/rack-bracket-light.webp" alt="A 4U bracket on a wall in two views, one over the other: on top the faces of four units from above, with the wall as a hatched bar, U1 beside it and cables between the ports; below it the same gear from the front, hanging down between two steel arms, each with its name and depth"></picture>

A picture from the front would show no ports. So NexMap draws a bracket twice, one over the other, as
building drawings do:

- **On top, from above**: the faces of the gear, with their ports. The hatched bar is the wall.
  **U1 is at the wall**, and the units count outwards into the room. Place, move, swap and cable
  gear here, as in any rack. <kbd>↑</kbd> moves it towards the wall, <kbd>↓</kbd> away from it.
- **Below, from the front**: the same gear, hanging down the wall as far as it is deep. What hangs in front
  covers what is behind it. A dashed edge means that the depth is not known: NexMap then draws it as long
  as the bracket, and a panel 10 cm long. An orange edge means that it is longer than the bracket.

Both are at the same scale as the racks beside it. So the top part shows how far the bracket stands off the wall,
4.4 cm for each unit, and the lower part how far down it reaches. The row, the single rack,
exports and prints all show it this way. **Rear** shows the backs, which point down. In **3D** it hangs as it does in
the room, and **Angle** and **Front** look down on the ports.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-bracket-3d-dark.webp"><img src="images/rack-bracket-3d-light.webp" alt="The same bracket in 3D, hanging on a wall and seen from above at an angle: the ports and cables on top, the gear hanging down behind them"></picture>

- **Units (U)** goes up to 6. **Length (mm)** is how far the bracket reaches down the wall. 500 mm is only a
  start: enter what the maker says.
- **From a taller rack**: gear above U6 moves to a free unit below, and NexMap says what it moved. If something has no
  room, nothing changes, and you read what to take out first.

To try one, start from **Behind the door (4U bracket)**.

### The way the ports face

Under **Ports face**, choose **Up**, **Down**, **Left** or **Right**, as you stand in front of the
wall. The top part is then seen from there: *From below*, *From the left* or *From the right*. The
part under it shows the gear as it hangs, with a blue arrow for the way its ports face. To the left
or right, the gear lies on its side and takes its 48 cm up the wall. Gear that is longer than the
drawing ends with a wavy line.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-bracket-left-dark.webp"><img src="images/rack-bracket-left-light.webp" alt="A bracket with its ports to the left: on top the faces as seen from the left, below it the gear on its side between two arms, with an arrow that points to the left"></picture>

The units, cables and lists stay the same. In **3D** ports that face down are hard to see: cable
those in the flat view. Older versions of NexMap show such a bracket with its ports up, and keep the
choice.

### What NexMap checks

| Suggestion | What it means |
| --- | --- |
| **Gear deeper than the wall cabinet** | The door won't close. Check the **Depth (mm)** of the rack and of the gear |
| **Gear too heavy for the wall cabinet** | It weighs more than the **Weight cap (kg)** of the rack |
| **What the wall can hold is not known** | There is no weight cap yet. The maker of the cabinet and the wall set it |
| **Gear behind a wall cabinet** | Nobody can get at it there. Move it to the front |
| **Gear longer than the bracket** | It reaches further along the wall than the **Length (mm)** of the bracket. Hold its far end too, or choose a longer bracket |
| **Gear too heavy for the wall bracket** | It weighs more than the **Weight cap (kg)** of the bracket |
| **Gear a bracket has no place for** | A bracket has rails on its front only: nothing goes at its rear, or in the side like a power strip |

NexMap doesn't say anything about fans that blow at the floor, or ports that are hard to reach.

## Rooms

<picture><source media="(prefers-color-scheme: dark)" srcset="images/room-menu-dark.webp"><img src="images/room-menu-light.webp" alt="The menu of a room open beside its name, with the details of the room and the list of all rooms on the right"></picture>

A room is a place with racks in it. It has a name and shows what it holds, on its own wall and floor
in the row. A corner of a room or a whole floor can be a room here too: make one for whatever you
want to see and hand over as one piece.

### Make a room

- Press **+ Room**, type a name such as `Reception` and tick the racks that are there.
- Or drag a rack by its name to **New room**, which appears at the top while you drag.
- Or choose **New room…** under **Room** when you add a rack, and in the details of one.
- Or pick racks and press **Make a room of these…**. The new room stands beside the one they were in.
- Or choose **Duplicate** in the menu of a room. The copy has the same rows, racks, gear and cables
  inside it. That is a quick way to draw twelve floors that are alike.

A name is enough. If you like, say what the room is **Inside**: a building, a floor, or a **New
building…**. A room is also a [place](places.md#locations), so the list of locations and the
[colours by site](views.md#colour-the-diagram) agree with it.

### Put racks in it

- **Add racks**: press the plus beside the name of the room. **+ Rack** does the same for the room
  you are looking at. **How many** adds several at once and counts on from the name: `Rack 01`,
  `Rack 02`, `Rack 03`. **What is in it** takes a ready-made rack instead of an empty one.
- **Drop gear** from the library on an empty room. NexMap asks which rack it should go in, and adds
  both.
- **Drag** a rack by its name. The line shows where it will stand. At the edge the row moves along.
  <kbd>Esc</kbd> puts it back.
- **Choose** the **Room** in the details of the rack, or **Move this rack to a room…** in its menu.
- **Copy** in the menu of a rack, then **Paste** in the menu of a room. <kbd>Ctrl</kbd>+<kbd>C</kbd>
  and <kbd>Ctrl</kbd>+<kbd>V</kbd> do the same. A copy has no addresses, serial numbers or asset
  tags, as those belong to one box.

Racks without a room stand at the end, under **No room yet**. If you use no rooms at all, the row
looks as it always did.

### Several racks at once

- Hold <kbd>Ctrl</kbd> and click the names of the racks, or <kbd>Shift</kbd> to take all from one to
  another.
- Or hold <kbd>Shift</kbd> and draw a box round them, starting where there is no rack.
- With a finger, choose **Pick it, to do more at once** in the menu of a rack, then tap the others.

The bar at the bottom moves them to a room, makes a room of them, copies or deletes them. Drag one,
and the others come along. <kbd>Esc</kbd> lets go of them.

### Rows

If a room has **rows** in [Locations](places.md#locations), its racks stand row by row, with the name
of the row under them. To put a rack in a row, drag it between racks of that row, or choose the row
as its **Room**.

### Change a room

Right-click a room, or press the three dots beside its name. The menu has everything you can do with
it:

| To | Do this |
| --- | --- |
| Rename it | Double-click its name, or press <kbd>F2</kbd> |
| See its details | Click its name. There you change its name, what it is inside, its colour and its **Note**: where the key is, when it is open, how to find it |
| Look at it alone | **Look at it alone**, the magnifying glass, or the list **All rooms** at the top. The totals, the 3D view and the exports then cover only that room. **Show all rooms** goes back |
| Move it along the row | **Move left** and **Move right**. With many rooms also **Move to the start** and **Move to the end** |
| Make two rooms one | **Merge into…**. All of the first goes to the second, with its note |
| Delete it | **Delete room…** |

If there is something in a room, NexMap asks before it deletes it. You can keep the racks without a
room, move them to another room, or delete them with their gear and cables. The window says how
many there are. Its rows go with the room. Other things there, such as devices of the network diagram
or a room inside it, are named, and move to the place the room was in.

Every change is one step for <kbd>Ctrl</kbd>+<kbd>Z</kbd>. On a Mac, use <kbd>Cmd</kbd> wherever this
page says <kbd>Ctrl</kbd>.

### Rooms without racks

An empty room stays where it is, in the row and in the file, until you delete it. Press **+ Add a
rack** in it to fill it. Drawings and lists that you export leave empty rooms out.

A room that you made in the list of locations shows in the row too. There are two exceptions: a room
in which only devices of the network diagram stand, and a room that is divided into other rooms. Such
a room comes into the row when you put a rack in it, and then it stays.

### All rooms in one list

Select nothing, and open **Rooms** on the right, or choose **List of rooms…** in the list at the top.
Each room is there with its racks, space, power, weight, cables to other rooms and note, and with its
plus and its menu. Click one to go to it. With more than eight rooms there is a field to find
one by its name, building, note or racks.

## Cables between rooms

A cable to another room leaves its room at the top. A sign says how many there are and where they
go, such as *2 to Main rack, Server room*. Press it to go there. In **Single rack** an arrow
at the side of the rack marks these cables, and the signs are above it.

NexMap doesn't draw what is between the rooms, and doesn't guess how long the cable is: nobody
can tell from the drawing. It asks for the length when you make the cable. If you don't know it
yet, leave it empty. The lists then say **not known**, and a suggestion reminds you.

If you move a rack to another room, estimated lengths of cables that now run between rooms are
removed. Lengths you typed stay.

## In 3D

<picture><source media="(prefers-color-scheme: dark)" srcset="images/rack-areas-3d-dark.webp"><img src="images/rack-areas-3d-light.webp" alt="Two rooms side by side in 3D, each with its name on the wall: three cabinets in the server room, and a small cabinet on the wall of the workshop"></picture>

The rooms are side by side, each with its name on the wall and a stripe in its colour. Wall racks hang
on that wall. Look from the **rear** to see the backs of the racks: the walls are open from behind.

## Hand it over

[**Export handoff**](rack-lists.md) has a section for each room: its drawing, its
racks with their space, power and weight, your note, and the cables to other rooms.

To give somebody only what they need, choose **One room**. Drawings, cable lists, power lists and
the parts list then cover that room. [**Print labels**](labels.md) can do the same.
