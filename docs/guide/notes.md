# Notes, zones and pictures

Things you add to a diagram to explain it. They are part of the project and of its exports,
but the checks ignore them.

## Text notes

1. Press <kbd>T</kbd> or pick the **Text note** tool, and click where you want the note.
2. Type. Press <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line and <kbd>Enter</kbd> when
   you are done.
3. Double-click a note to change its text later.

Select a note to give it more in the Inspector: a **Heading**, a **Subheading**, the
**Body**, a **Font size** and a **Color**.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/note-dark.webp"><img src="images/note-light.webp" alt="A text note with a heading that points at a firewall with a dotted line, and the formatting bar beside it"></picture>

The bar beside a selected note formats the whole note:

| Button | What it does |
| --- | --- |
| **B**, **I**, **</>** | Bold, italic, code |
| **•**, **1.**, **{ }** | Bulleted list, numbered list, code block. Press again for ordinary text |
| Align buttons | Text to the left, in the centre or to the right |
| Colour and style | The colour of the pointer line, and whether it is dotted, dashed or solid |
| **⇢** | **Attach leader**: then click a device, and the note points at it |
| **⇠** | **Detach leader**: remove the pointer line |

A note that points at a device keeps pointing at it when either of them moves.

## Zones

A zone marks an area, such as "Server room", "Guest network" or "Second floor".

1. Press <kbd>R</kbd> or pick the **Zone / shape** tool.
2. Drag from one corner to the other. A single click makes a small zone you can resize.
3. In the Inspector, set its **Label**, its **Shape** (**Rectangle** or **Ellipse**), and
   the **Fill** and **Border** colours.

Zones lie behind the devices. Drag the small squares at the edge to resize one.

Zones are useful later on:

- A [PDF](export.md#pdf-pages) can print **a page for each zone**, and shows where
  connections continue on another page.
- **Tidy up** never moves a device out of its zone.

A zone doesn't change your network: it is a drawing. To say which devices belong together
in a way that NexMap can check, use [subnets, VLANs](addresses.md) and
[rules](rules.md).

## Pictures

A floor plan or a photo makes a good background to draw on.

- **Import** a PNG, JPG, WebP, GIF or SVG file, or copy a picture and paste it on the
  canvas with <kbd>Ctrl</kbd>+<kbd>V</kbd> (<kbd>Cmd</kbd>+<kbd>V</kbd> on a Mac).
- The picture lies underneath everything. Move and resize it like a zone.
- Select it and lower its **Opacity** in the Inspector, so that the diagram stands out.
- Right-click it and choose **Lock** when it is in place. Then you can't drag it by
  accident.

Pictures are kept inside the project file, so a large one makes the file large. A picture
may have up to 32 million pixels and 10,000 pixels a side, and is reduced to 4,000 pixels a
side when it is added. An SVG is cleaned first: scripts and links to other websites are
removed.

> [!TIP]
> Put the floor plan on [its own layer](places.md#layers). Then you can hide it
> with one click while you work.

## Descriptions on devices

For a line of text that belongs to one device, a note is not needed. Select the device and
fill in **Description** in the Inspector. It can be bold, italic, underlined, struck
through or a list, and shows under the device's name. **Show descriptions** in
[Settings](settings.md#canvas) hides them all.
