# Accessibility

NexMap is a drawing program, but you can do a great deal without a mouse, and read a design
without seeing it. This page collects what helps. Where it says <kbd>Ctrl</kbd>, use
<kbd>Cmd</kbd> on a Mac.

## Use it with the keyboard

- <kbd>Tab</kbd> moves through the buttons, and on the canvas from device to device.
  <kbd>Enter</kbd> or <kbd>Space</kbd> selects the device you are on.
- <kbd>Ctrl</kbd>+<kbd>K</kbd> opens the [command palette](command-palette.md), which can do
  almost everything by name.
- <kbd>Ctrl</kbd>+<kbd>F</kbd> finds a device.
- Arrow keys move the selection.
- To add a device, <kbd>Tab</kbd> to it in the library and press <kbd>Enter</kbd>.
- [Tours](help.md#take-the-tour) work without a mouse: <kbd>Alt</kbd>+<kbd>Enter</kbd> goes on, **Show me** does what a
  step asks for, and <kbd>Esc</kbd> ends the tour. Each step is read out.

To **connect two devices** without dragging, set **Connect behavior** to **Click only** in
[Settings](settings.md#mouse-and-touchpad), or write the connection as a line of
[NexText](nextext.md), such as `R1 - SW1`. Whole networks can be written that way.

In the Rack Designer, **+ Connect ports…** cables from lists, and <kbd>↑</kbd> and
<kbd>↓</kbd> move a selected device. A rack changes its room with the list **Room** in its
details. <kbd>Shift</kbd>+<kbd>Enter</kbd> on the name of a rack picks it, to move or delete several.
**Rooms** on the right lists every room with its racks, power, weight and cables. The three
dots beside a room or a rack open its menu, and <kbd>↑</kbd> and <kbd>↓</kbd> move through it.

All keys are in [Keyboard shortcuts](shortcuts.md).

## The topology outline

**More → Topology outline** shows the whole design as a list: every device on each layer,
with its kind, address and what it is connected to. Type in **Filter devices…** to narrow it
down. Choose a device to go to it on the canvas.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/outline-dark.webp"><img src="images/outline-light.webp" alt="The topology outline: devices as a list, each with its kind, address and the names of the devices it is connected to"></picture>

It is made for screen readers, and useful for anyone who wants to read a large design
quickly. The **Inventory** and **Links** tabs are ordinary tables with the same information.

## With a screen reader

- Buttons, fields and windows have names, and windows keep the keyboard inside until you
  close them.
- Changes that you would otherwise only see are announced: how many issues there are, what a
  command did, and the result of a [stress test](failures.md#stress-test-what-breaks).
- Each device on the canvas is read with its name, kind and address.
- Findings are buttons. Pressing one moves you to the field to correct.

The 3D view of racks is a picture. **Row view** and **Single rack** hold the same
information, and the exports have it as tables.

## Easier to see

| If | Then |
| --- | --- |
| Text in the app is small | Raise **Interface text size** |
| Names on the diagram are small | Raise **Device label size** |
| The app is too bright | Switch to the dark theme |
| The grid distracts you | Lower **Grid strength**, or set **Background grid** to None |
| You want stronger colours | Choose another **Accent color**. NexMap keeps the text readable with any of them |

These are all in [Settings](settings.md). Your browser's own zoom works as well.

**Colours are never the only sign.** Findings say ERROR, WARN or INFO.
[Color by](views.md#colour-the-diagram) writes the group on each device and uses
six colours that stay apart with the common colour vision deficiencies, then dashed and
dotted lines. VLAN lines have their names on them.

## Less movement

NexMap follows your computer's "reduce motion" setting. You can also switch on **Reduced
motion**, or only calm the diagram with **Living motion**. **Sounds and effects** turns off
the clicks. See [Settings](settings.md#sound-and-motion).

## On a touch screen

Tap to select and drag to move. Two fingers move the canvas and pinch to zoom. Buttons are
in reach at the top, and the bar beside a selection only shows what applies.

## Tell us what is missing

If something can't be done with your keyboard, screen reader or settings, please
[report it](help.md). Say which browser and assistive technology you use.
