# Troubleshooting

Find what you see, and what to do about it. If nothing here helps, see
[Get help and report a problem](help.md). Where it says <kbd>Ctrl</kbd>, use <kbd>Cmd</kbd>
on a Mac.

> [!TIP]
> Before you try anything drastic, press **Save** and keep the file. Never clear your
> browser's data to "fix" NexMap: that deletes your autosave and versions.

## My work is gone

**I closed the tab or the browser crashed.** Open [nexmap.xyz/app](https://nexmap.xyz/app/)
in the same browser. If you see the launch screen, choose a designer. NexMap then asks
**Recover your work?**

**It offers another project than I expected.** Every autosaved project is in the list, the
newest first: scroll down. **More → Autosaved projects…** shows it again.

**It is empty.** Check these:

- Is it the same browser, the same profile and the same computer as before?
- Was it a private window? Its data is gone when it closes.
- Did you or a clean-up program delete browsing data? Then the copy in the browser is gone.
  Look for a saved `.nexmap` file in your downloads and documents.
- Is the address the same? A copy of NexMap at another address has its own storage.

**I deleted something by mistake.** Press <kbd>Ctrl</kbd>+<kbd>Z</kbd>. If you have closed
the page since, open [Version history](versions.md).

**I discarded it.** That autosave is deleted for good. Look for a file. If
you know the project's file, open it, and check **Version history**: versions are kept for
each project.

## Saving and opening

| What you see | What to do |
| --- | --- |
| **Autosave failed** in the status bar | Read the message. If the storage is full, delete old versions or free up disk space. Until then, save to a file often |
| **This browser is blocking site storage** | Your browser or an extension forbids it. Allow site data for `nexmap.xyz`, or save to a file each time |
| Save makes a new file every time | Firefox and Safari can't do it another way. Use Chrome or Edge, or clean up now and then |
| Save asks for a place again | The project was [recovered](saving.md#autosave-and-recovery), so it is no longer tied to its file. Pick the same file |
| **This project is open in another tab** | The same project is open elsewhere in this browser. Close it there, also in another window. Another project can be opened here meanwhile |
| **The other tab is closed, but its latest autosave could not be read** | The tab stays view-only so that nothing is overwritten. Reload the page |
| **This project has unsaved work from last time** | The file you opened differs from the autosave. **Recover** that and save it, or **Discard** it, then open the file again |
| **This file was made with the NexMap desktop app** | [Web and desktop projects](limits.md#web-and-desktop-projects) are separate |
| **This file uses schema …, but this app supports up to …** | It is from a newer version. Reload the page |
| **File is not valid JSON** or **This file is damaged** | It isn't a NexMap project, or it was cut off while copying. Get it again from where it came |
| **That password doesn't open this file** | Check capitals and the keyboard layout. There is no way around a lost password |
| **Protect with password…** is missing | The page isn't loaded over `https`. This happens with copies on a company server |

## The screen

**Buttons have no text.** The window is narrow. Point at a button to read its name, or hide
the **Library** or **Inspector**.

**I can't find a device in the library.** Try its short or its full name, such as
**AP** or *access point*. A computer is **PC**, anything else **Node**. The groups open when you
click them.

**A port can't be chosen, or a cable is refused.** The plugs don't fit each other. The message
says why. If NexMap has the port wrong, set its **Media / kind**:
[Only ports that fit](cabling.md#only-ports-that-fit).

**The diagram has disappeared.** Press <kbd>Ctrl</kbd>+<kbd>0</kbd> to fit it on the screen.
If it is still empty, look in **Layers** for a hidden one.

**I can't move or delete something.** It is [locked](arrange.md#lock), or its
[layer](places.md#layers) is.

**I can't edit at all.** One of these is on: the [stress test](failures.md) (press
<kbd>Esc</kbd>), the presentation (press <kbd>Esc</kbd>), or a view-only tab (close the
project in the other one).

**My change jumps back.** A rule is [enforced](rules.md#enforce-a-rule). The message says
which.

**Scrolling moves instead of zooming.** Hold <kbd>Ctrl</kbd>, or change **Scroll wheel** in
[Settings](settings.md#mouse-and-touchpad).

**Shortcuts do nothing.** Click the canvas first. While you are typing in a field, keys go
there.

**A panel says "This panel hit an error".** Press **Try again**. If the whole page shows an
error, press **Save a copy (.nexmap)** first, then **Reload**. Please
[report it](help.md).

## It is slow

1. Set **Living motion** to **Off: static diagram** in
   [Settings](settings.md#sound-and-motion).
2. Go back to the flat view: 3D costs more.
3. Hide layers you don't need.
4. Make background pictures smaller before you import them.
5. Close the **Health** and **Path check** tabs when you don't use them.

3D racks use your graphics card. If the browser has no access to it, 3D is slow or not
there. **Row view** and **Single rack** show the same.

## Checks I don't understand

**Everything is red.** Start with the first error, since one mistake can cause several
findings. [Every finding explained](findings.md) has them all.

**Suggest is grey.** Add your address range to the [IP Plan](addresses.md#the-ip-plan)
first.

**A finding is wrong.** NexMap only knows what is in the design. Is the subnet right? Is the
connection drawn? If the finding is still wrong, [report it](help.md).

**A device behind the firewall counts as "reachable".** NexMap follows cables, not firewall
rules.

**The Cabling tab says a cable goes nowhere.** It probably ends in a
[patch panel](cabling.md#patch-panels).

## Import and export

See [If it doesn't work](import.md#if-it-doesnt-work) for imports,
[If nothing is recognised](import-output.md#if-nothing-is-recognised) for command
output, and [If something goes wrong](export.md#if-something-goes-wrong) for exports.

**Labels print in the wrong place.** Print at 100%, and see
[Print labels](labels.md#print).

## Offline and updates

**It doesn't open without a connection.** You need to have opened it once online in this
browser, until it said **NexMap is ready to work offline.** Private windows start afresh
each time.

**I still see the old version.** Close every NexMap tab and window, and open it again while
you are online.

**The installed app opens the website, or nothing.** The app
[moved](your-browser.md#the-old-address). Open it once while online. If that doesn't help,
save your projects, remove it and install it from
[nexmap.xyz/app](https://nexmap.xyz/app/).
