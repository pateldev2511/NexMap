# Getting started

This page takes you from nothing to a finished, checked network diagram in about ten
minutes. You don't need to know anything about networking: when a word might be new,
there is a link to the [glossary](glossary.md).

On a Mac, press <kbd>Cmd</kbd> wherever this guide says <kbd>Ctrl</kbd>, and
<kbd>Option</kbd> for <kbd>Alt</kbd>.

## 1. Open NexMap

Go to **[nexmap.xyz/app](https://nexmap.xyz/app/)** in a current version of Chrome, Edge,
Firefox or Safari. There is nothing to install and no account to create.

You see the launch screen with two choices:

<picture><source media="(prefers-color-scheme: dark)" srcset="images/launch-dark.webp"><img src="images/launch-light.webp" alt="The launch screen: the headline Draw it before you build it, two buttons for Network Designer and Rack Designer, and a 3D model of a network room beside them"></picture>

- **Network Designer**: draw how devices connect to each other. Start here.
- **Rack Designer**: plan which equipment goes where in a [rack](glossary.md#rack). You
  don't need a network diagram for it. See [The Rack Designer](racks.md).

Below them are **Open a .nexmap file**, **Start from a template**, **Design both** (racks and
a diagram in one project), **Search** and **See how it works**. Scroll down for a short tour and for ready-made designs.

> [!NOTE]
> Next time, NexMap skips this screen and opens the designer you used last. To
> start something of the other kind, press **New** in the top bar.

## 2. Pick a starting point

Choose **Network Designer**. A window called **New project** opens with **Network diagram**
chosen at the top, and shows the [examples](templates.md):

<picture><source media="(prefers-color-scheme: dark)" srcset="images/templates-dark.webp"><img src="images/templates-light.webp" alt="The New project window: a choice between Network diagram, Racks and Both, then Blank project and home examples such as Home Wi-Fi and Mesh Wi-Fi, and business examples below"></picture>

**Blank project** gives you an empty page. **Guided example** has one mistake in it, and shows you
how NexMap finds it and how you fix it. Starting from an example close to what you have
is quicker, and you can change everything in it. For this guide, pick **Home Wi-Fi**.

A moment later a [short tour](help.md#take-the-tour) begins: six small cards with something to try. Take it, or press
**Skip the tour**. It comes once, and **More → Take the tour** brings it back.

## 3. Look around

<picture><source media="(prefers-color-scheme: dark)" srcset="images/screen-map-dark.webp"><img src="images/screen-map-light.webp" alt="The Network Designer with seven areas numbered: top bar, library, canvas tools, canvas, Inspector, panels and status bar"></picture>

| | Area | What it is for |
| --- | --- | --- |
| **1** | Top bar | New, Open, Save, Import, Export, undo and more |
| **2** | Library | Every kind of device you can add |
| **3** | Canvas tools | Select, connect, add notes and zones, switch to 3D, stress-test |
| **4** | Canvas | Your diagram |
| **5** | Inspector | The details of whatever you have selected |
| **6** | Panels | Tables of devices, connections and addresses, plus the checks |
| **7** | Status bar | Whether your work is saved, and how many issues NexMap found |

[The screen, part by part](the-screen.md) explains every button.

## 4. Add a device

Find **Printer** in the library: type "printer" in **Search components**. Then **drag it
onto the canvas**, or click it to add it in the middle.

You can also **double-click an empty spot** on the canvas and pick a device from the small
menu that opens.

## 5. Connect it

Pick the **Connect** tool (or press <kbd>C</kbd>) and drag from the router to your new
printer. A line appears. That is a [link](glossary.md#link): a cable or a wireless
connection.

Press <kbd>V</kbd> to go back to the **Select** tool.

## 6. Give it a name and an address

Click the printer. The **Inspector** on the right shows its details:

- **Name**: something you will recognise, such as "Office printer".
- **Management IP**: its [IP address](glossary.md#ip-address). If you don't have one yet,
  leave it empty. Once you have written down your network's address range in the
  [IP Plan](addresses.md#the-ip-plan), the **Suggest** button picks a free address.

## 7. Let NexMap check your work

The status bar at the bottom right says **No issues** when all is well, or how many NexMap
found. Open the **Validation** tab to read them. Click one, and NexMap takes you to the
field to fix:

<picture><source media="(prefers-color-scheme: dark)" srcset="images/finding-fix-dark.webp"><img src="images/finding-fix-light.webp" alt="A finding opened in the IP Plan: the Gateway field is outlined in red, with a note that says the address is outside the subnet and which addresses would work"></picture>

Many findings have a button that fixes them for you.
[Checking your design](checks.md) explains how it works, and
[Every finding explained](findings.md) lists them all.

## 8. Save your work

NexMap keeps a copy **in this browser** about a second after every change. If you close
the tab, it offers to recover your work next time.

That copy exists only in this browser, on this computer. For anything you want to keep,
press **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>) to put a `.nexmap` file on your computer.
You can open that file with **Open** on any computer.

> [!WARNING]
> Clearing your browser's site data deletes the copy in the browser. A saved file is your
> backup. [Your projects live in your browser](your-browser.md) explains what that means.

## 9. Share it

Press **Export** (<kbd>Ctrl</kbd>+<kbd>E</kbd>) to make a picture, a PDF, a web page that
opens anywhere, or a complete package. See [Export](export.md).

## Where next?

- [Devices](devices.md) and [Connections](links.md): everything you can record.
- [Health, path check and stress test](failures.md): find out what breaks when
  something fails.
- [The Rack Designer](racks.md): plan the cabinet too.
- [Keyboard shortcuts](shortcuts.md): work faster.
