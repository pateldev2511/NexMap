# Settings

Open **More → Settings**, or press <kbd>Ctrl</kbd>+<kbd>,</kbd>
(<kbd>Cmd</kbd>+<kbd>,</kbd> on a Mac). Changes apply right away.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/settings-dark.webp"><img src="images/settings-light.webp" alt="The Settings window: sections on the left, and the canvas section with a preview and choices for the grid, labels and links"></picture>

Settings belong to **this browser**, not to your project. They never change a design, its
exports, or what other people see. Type in **Search settings** to find one. **Reset to
defaults** beside a section's title puts that section back.

## Appearance

| Setting | Choices | What it does |
| --- | --- | --- |
| **Theme** | **Light**, Dark, System | The colours of the app. **System** follows your computer, and changes with it |
| **Accent color** | **Blue**, Indigo, Violet, Pink, Orange, Green, Teal, Graphite, or your own | The colour of buttons and highlights. NexMap adjusts it where needed, so that text stays readable |
| **Density** | **Comfortable**, Compact | Compact fits more in the panels |
| **Interface text size** | Small, **Normal**, Large, Larger | Panels, menus and windows |

The normal choice is in bold.

## Canvas

A small preview shows what you change.

| Setting | Choices | What it does |
| --- | --- | --- |
| **Background grid** | **Dots**, Lines, None | The pattern behind the diagram |
| **Grid strength** | 25% to 200%, **100%** | How visible it is |
| **Snap to grid** | **On**, off | Whether things jump to the grid when you move them. When it is off, they still line up with their neighbours. Hold <kbd>Alt</kbd> to move freely |
| **Device label size** | Small, **Normal**, Large, Larger | The names on the canvas |
| **Show descriptions** | **On**, off | The description under a device's name |
| **Show management IPs** | On, **off** | The address under a device's name |
| **Show interface labels** | **On**, off | Port names at the ends of connections |
| **New link style** | **Straight**, Right angles, Curved | How lines you draw from now on run |
| **New link arrow** | None, **At the end**, Both ends | Their arrows |
| **Minimap** | **On**, off | The small overview at the bottom right. Always hidden on small screens |

The two link settings only affect new lines. To change those you have, use
[Use this look for all connections](links.md#change-the-look).

## Cables

The colour that new cables in a rack get, by what they are. Cables you have keep theirs. Tick **By
turns** to give each new one the next colour of the palette.

| Setting | Normal choice |
| --- | --- |
| **Copper** | By turns |
| **OM3 and OM4 fibre** | Aqua |
| **OM5 fibre** | Lime |
| **OS2 fibre** | Yellow |
| **DAC**, **Breakout** | Dark and light slate |
| **AOC** | Orange |
| **Stacking** | Violet |
| **Power cord** | Black, with the feed on its plug |
| **Console** | Light blue |
| **Coax** | Brown |
| **USB**, **Telephone** | Greys |

The colours of fibre are those of the cabling standard TIA-598.

## Mouse and touchpad

In the app this section is called **Mouse & touchpad**.

| Setting | Choices | What it does |
| --- | --- | --- |
| **Connect behavior** | **Click or drag**, Drag only, Click only | How you draw links and cables |
| **Scroll wheel** | **Pans the canvas**, Zooms | What scrolling does. Pinching and <kbd>Ctrl</kbd> with scrolling always zoom |
| **Zoom speed** | 25% to 200%, **100%** | For scrolling, and for pinching on a touchpad |
| **Reverse zoom direction** | On, **off** | Scroll down to zoom in. Pinching is not affected |

**Connect behavior** is also at the bottom of the shortcuts window in the Network Designer.

## Sound and motion

In the app this section is called **Sound & motion**.

| Setting | Choices | What it does |
| --- | --- | --- |
| **Sounds and effects** | **On**, off | Clicks, snaps and animations while you work. The speaker button in the top bar does the same |
| **Volume** | 0 to 100, **100** | How loud |
| **Reduced motion** | On, **off** | Keeps animations to a minimum everywhere |
| **Living motion** | **Full: flowing links, LEDs**, Subtle: no flow, Off: static diagram | How much the diagram moves by itself |

If your computer is set to show less motion, NexMap follows that by itself.

> [!TIP]
> On a slow computer, set **Living motion** to **Off: static diagram**.

## Data and privacy

In the app this section is called **Data & privacy**.

**Settings file**: **Export** saves your settings as `nexmap-settings.json`. **Import…**
loads such a file, for example in another browser. Your designs are not in it. A file that
isn't a settings file is refused, and settings that NexMap doesn't know are skipped.

**This browser** says what you can expect here:

| Line | What it means |
| --- | --- |
| Save writes back to your file, or Save downloads a new file each time | See [Save to a file](saving.md#save-to-a-file) |
| Autosave and recovery are on, or Autosave is off, so save often | Whether the browser lets NexMap store anything |
| Settings are remembered, or Settings last for this session only | The same, for settings |
| The browser will keep your autosaves, or The browser may delete autosaves if the disk fills up | **Ask it to keep them** asks the browser again |
| Storage used | How much space NexMap takes |

**Clear local data**: **Clear all local data…** deletes every autosave, version and setting
in this browser. It asks first, and it can't be undone. Files you saved stay.

## What is not here

Things that belong to one design are in the design itself: its name, layers, views, rules,
VLAN colours and rack limits. The choices in **Print labels** are remembered there.
