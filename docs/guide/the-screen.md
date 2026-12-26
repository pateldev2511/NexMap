# The screen, part by part

This page explains every part of the Network Designer. The
[Rack Designer](racks.md) has a page of its own. If you are new, begin with
[Getting started](first-project.md). Where it says <kbd>Ctrl</kbd>, use <kbd>Cmd</kbd>
on a Mac.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/screen-map-dark.webp"><img src="images/screen-map-light.webp" alt="The Network Designer with seven areas numbered: 1 top bar, 2 library, 3 canvas tools, 4 canvas, 5 Inspector, 6 panels, 7 status bar"></picture>

## 1 · The top bar

From left to right:

| Button | What it does |
| --- | --- |
| **Project name** | Click it and type to rename the project. An orange dot beside it means there are changes that are not in a file yet |
| **Library**, **Inspector** | Show or hide the side panels |
| **New** | [Start another project](saving.md#start-another-project): a network diagram, racks or both (<kbd>Alt</kbd>+<kbd>N</kbd>) |
| **Open** | Open a `.nexmap` file (<kbd>Ctrl</kbd>+<kbd>O</kbd>) |
| **Save** | Save to a file (<kbd>Ctrl</kbd>+<kbd>S</kbd>) |
| **NexText** | [Type a network as text](nextext.md) |
| **Import** | [Bring in a file or command output](import.md) |
| **Export** | [Make a picture, document or list](export.md) (<kbd>Ctrl</kbd>+<kbd>E</kbd>) |
| **Views** | [Saved views](views.md#save-a-view): choose one, add one (**+**), or rename or delete the current one |
| **Undo**, **Redo** | Step back and forward |
| **Add racks** or **Add a network diagram** | Shown while the project has only one of the two (*Switch designer: Add racks* to a screen reader). Click it to add the other |
| **Switch designer** | When the project has both: shows the designer you are in. Click it to open the same project in the other one |
| **Sounds and effects** | Turn clicks and animations on or off |
| **Command** | The [command palette](command-palette.md) (<kbd>Ctrl</kbd>+<kbd>K</kbd>) |
| **More** | Everything else, below |

When the window is narrow, the buttons become icons. Point at one to see its name. On a
phone they move to a second row that scrolls sideways.

### The More menu

| Entry | What it does |
| --- | --- |
| **Show pages** | Draw A4 page borders on the canvas, as a guide for printing |
| **Presentation** | [Show the diagram full screen](present.md#present-your-design) |
| **Topology outline** | [The whole design as a list](accessibility.md#the-topology-outline) |
| **Subnet calculator** | [Work out address ranges](addresses.md#the-subnet-calculator) |
| **Compare versions** | [See what changed since another file](versions.md#compare-with-another-file) |
| **Device configs** | [Starter configurations](configurations.md) |
| **Project logo…** | [The logo of the organisation](logo.md) the project is for |
| **Share a safe copy…** | [A copy without names and addresses](present.md#share-a-safe-copy) |
| **Protect with password…** | [Encrypt the saved file](saving.md#protect-a-file-with-a-password). Becomes **Change password…** and **Remove password** once there is one |
| **Version history** | [Earlier versions](versions.md) |
| **Autosaved projects…** | [Work this browser kept](saving.md#autosave-and-recovery) from other projects |
| **Add racks**, **Add a network diagram**, **Open in Rack designer**, **Open in Network designer** | The same as the button in the top bar |
| **Dark theme** / **Light theme** | Change the colours of the app |
| **Settings** | [Every option](settings.md) |
| **Keyboard shortcuts** | The list of keys, with a link to this guide |
| **Take the tour** | [A few cards that show you round](help.md#take-the-tour) |
| **What's new** | [What this version and those before it brought](install.md#updates) |
| **About & privacy** | What NexMap stores and where, with links to this guide, the website and the source code |

## 2 · The library

Every [device](devices.md) you can add, in groups. Click a group's name to open or close
it, or type in **Search components**. Click a device to add it to the middle of the view,
or drag it to where you want it.

Below the devices are **Locations** and **Layers**: see
[Layers and places](places.md).

## 3 · The canvas tools

| Tool | Key | What it does |
| --- | --- | --- |
| **Select** | <kbd>V</kbd> | Click to select, drag to move. Drag over empty canvas to select an area |
| **Lasso select** | <kbd>Q</kbd> | Draw a loop around what you want to select |
| **Pan** | <kbd>H</kbd> | Drag to move around |
| **Connect** | <kbd>C</kbd> or <kbd>L</kbd> | Drag from one device to another |
| **Text note** | <kbd>T</kbd> | Click to place a [note](notes.md) |
| **Zone / shape** | <kbd>R</kbd> | Drag a rectangle around an area |
| **3D** | | See the diagram [in 3D](views.md#flat-3d-and-blueprint), and back |
| **Blueprint view** | | Show it as a technical drawing |
| **Tidy up** | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | [Straighten rows, columns and gaps](arrange.md#tidy-up) |
| **Sites overview** | | [One card for each site](sites.md), with the links between them |
| **Color by** | | [Colour by VLAN, subnet, site and more](views.md#colour-the-diagram) |
| **TEST** | | [Stress-test](failures.md#stress-test-what-breaks) the design |
| **Undo**, **Redo** | <kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Step back and forward |
| **Help** | <kbd>?</kbd> | The keyboard shortcuts |

## 4 · The canvas

- **Move around**: scroll, drag with two fingers, hold <kbd>Space</kbd> and drag, or drag
  with the right or middle mouse button.
- **Zoom**: pinch, or hold <kbd>Ctrl</kbd> and scroll. From 10% to 400%.
- **The zoom bar**, bottom left: zoom out, the current zoom, zoom in, **Fit to screen**
  (<kbd>Ctrl</kbd>+<kbd>0</kbd>) and **Zoom to selection** (<kbd>2</kbd>).
- **Find a device**: <kbd>Ctrl</kbd>+<kbd>F</kbd>, then type part of its name, address,
  role, vendor, model or type.
- **The minimap**, bottom right: click it to jump there. It is hidden on small screens, and
  you can [switch it off](settings.md#canvas).
- **Right-click** a device, a connection or the empty canvas for a menu.

If you would rather scroll to zoom, change **Scroll wheel** in
[Settings](settings.md#mouse-and-touchpad).

When something is selected, a small bar of buttons appears beside it. See
[Select, move and arrange](arrange.md).

## 5 · The Inspector

Shows whatever is selected, and lets you change it:

- **One device**: [its details](devices.md#what-you-can-record-about-a-device).
- **One connection**: [its type, look, ports and VLANs](links.md#what-you-can-record-about-a-connection).
- **A note, zone or picture**: [text, colours and shape](notes.md).
- **Several things**: [the fields they share](arrange.md#change-several-things-at-once).
- **One port**: [its settings and where its cable goes](cabling.md#follow-one-port).
- **Nothing**: the project's name.

## 6 · The panels

Tabs along the bottom, with a count on each. Click a tab to open it, and click it again to
close it.

| Tab | What is in it |
| --- | --- |
| **Inventory** | Every device: name, type, vendor, model, role, location, IP and notes. Click a row to go to the device |
| **Links** | Every connection with its ports, type and bandwidth. Click a row to go to it |
| **IP Plan** | Your [address ranges](addresses.md#the-ip-plan) |
| **VLANs** | Your [VLANs](addresses.md#vlans) and their colours |
| **Racks** | Your racks: height, depth, power and weight limits, site, and what is in them |
| **Cabling** | Whether the [cabling in your racks matches the diagram](cabling.md#does-the-cabling-match-the-diagram) |
| **Validation** | [What NexMap found](checks.md), worst first |
| **Health** | [Weak points and redundancy](failures.md) |
| **Rules** | [What must always be true](rules.md) in your design |
| **Path check** | [Can this device reach that one?](failures.md#path-check-can-a-reach-b) |

You edit **IP Plan**, **VLANs** and **Racks** right in the table: click a cell and type.
The button below the table adds a row, and the cross at the end of a row deletes it.

## 7 · The status bar

- **A lock and Protected**, when the file has a password.
- **The file's name**, or *Not saved to a file yet*.
- **Autosave**: *Saving…*, *Autosaved* with the time, *Read-only* in a
  [second tab](saving.md#two-tabs), or *Autosave failed*.
- **Issues**: *No issues*, or how many the **Validation** tab holds.

## On a phone or tablet

Tap to select, drag a device to move it, drag with two fingers to move around and pinch to
zoom. The bar beside a selection shows only the buttons that apply.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/phone-dark.webp"><img src="images/phone-light.webp" alt="NexMap on a phone: the project's name at the top, the top bar's buttons on a second row, and a home network on the canvas"></picture>
