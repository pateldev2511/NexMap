# Saving, privacy and offline

## Where your work lives

NexMap keeps your work in two places, both on your own computer:

1. **Autosave in your browser.** About a second after every change, NexMap
   saves a draft in your browser's storage. If the tab closes, the computer
   restarts or the browser crashes, the next time you open NexMap it asks
   **Recover your work?**, showing what the draft holds and when it was saved.
2. **Files you save.** **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>) writes a
   `.nexmap` file wherever you choose. **Open** (<kbd>Ctrl</kbd>+<kbd>O</kbd>)
   reads one back, on this computer or any other.

> [!IMPORTANT]
> Browser storage is convenient but not permanent: clearing your browsing data,
> or using a private window, removes it. **Save a file** for anything you want
> to keep. NexMap asks the browser not to clear its data by itself when the disk
> fills up; **More → Settings → Data & privacy** shows whether it agreed.

### How Save behaves

- In **Chrome and Edge**, Save writes back to the same file each time, like a
  normal app.
- In **Firefox and Safari**, which don't allow that, each Save downloads a
  fresh copy of the file.

**More → Settings** shows which your browser supports.

### Unsaved changes are never thrown away silently

A dot next to the project name means there are changes not yet saved to a
file. If you start a **New** project or **Open** another while there are
unsaved changes, NexMap asks: **Save**, **Discard changes** or **Cancel**.

### Older files

NexMap always opens files from older versions and upgrades them; it tells you
when it does. A file from a *newer* version is refused rather than damaged.
A broken file is refused with an explanation, and your current project is
left untouched.

## Version history

**More → Version history** (<kbd>Alt</kbd>+<kbd>H</kbd>, <kbd>Option</kbd>+<kbd>H</kbd>
on a Mac) lists earlier versions of the open project, with a preview and what
changed since the version before.

- **Save version** keeps the design as it is now, under a name you choose.
- NexMap also keeps **automatic versions**: when you open a project, about every
  ten minutes while you edit, and just before an import, a NexText change, a
  template, automatic fixes or a restore. Older ones thin out over time, up to
  50 per project. Give one a name to keep it.
- **Restore** brings a version back into the open project. The design you had is
  kept in the history first, and Undo takes the restore back. Your `.nexmap`
  file doesn't change until you save.
- **Compare with current** lists the differences, and **Save a copy as file**
  writes that version to a new `.nexmap` file.

Versions live only in this browser on this device. They aren't in your
`.nexmap` file, and clearing your browsing data removes them, so save a file for
anything important.

## Comparing two versions

Kept an older save, or got a copy back from a colleague? Open the **More** menu
(or the command palette) and choose **Compare versions**, then pick the other
file. NexMap lists what was added, removed and changed, field by field, against
the design you have open. Click a change to jump to it, or save the list as a
change log. The comparison only reads: neither design is altered, and the other
file never leaves your computer.

Devices that were only moved on the canvas are counted but not listed.

## Privacy

- **No account and no login.**
- **Nothing is uploaded.** NexMap has no server that stores projects. It
  even blocks itself from sending data to any other website.
- **No tracking or analytics** in the app.

If your browser blocks site storage entirely, NexMap still works: you can
open, edit and save files. Settings just won't be remembered between visits,
and NexMap tells you so.

## Password-protected files

**More → Protect with password…** encrypts the project file. Without the password
nobody can open it, not even NexMap, so keep it somewhere safe: **a lost password
cannot be recovered**. You won't be asked again while the project is open, and
every Save keeps the protection. The same menu changes or removes the password.

What it covers is the `.nexmap` file (also the one inside a ZIP package).
Pictures, PDFs and documents you export are readable by anyone, and so are the
autosaves and version history inside your own browser. Older copies of the file
stay as they were.

NexMap uses the encryption built into your browser: AES-256-GCM, with a key made
from your password by PBKDF2-SHA-256 (600,000 rounds).

## Sharing a safe copy

Need help from a vendor or a forum? **More → Share a safe copy…** makes a copy
with the identity taken out: device, rack, place and zone names are replaced,
every IP address is swapped for a random one, and serial numbers, asset tags,
owners, circuit IDs, VLAN names, notes and pictures are left out.

Addresses that shared a subnet still do, so the problem you're asking about is
still there to find. The layout, cabling, port names, VLAN numbers and speeds
stay. You choose whether makers and models do too. Someone who already knows your
network may still recognise its shape.

## Working offline

After your **first visit**, NexMap copies itself into your browser so it can
run without an internet connection. When that's done, it shows **"NexMap is
ready to work offline."** From then on it opens and works fully offline,
in both designers and with every export.

When a new version comes out, you'll see **"A new version of NexMap is
available"** with a **Reload** button.

NexMap used to be at nexmap.xyz itself and is now at
[nexmap.xyz/app](https://nexmap.xyz/app/). Your projects and settings are still
there: they belong to your browser and the site, and both are the same. If you
installed NexMap as an app and it doesn't start without a connection any more,
open it once while you are online. If that doesn't help, **save your projects to
files first**, then remove it and install it again from the new address: on some
systems, removing an app also deletes what it stored.

## Two tabs at once

If the same project is open in two tabs, only the first can edit it. The
second becomes **view-only** (you can look, copy and export, but not change
anything) so the two can't overwrite each other. Close the first tab and the
second takes over with the latest version.

## Starting fresh

**More → Settings → Clear all local data…** removes everything NexMap has
stored in this browser: drafts, version history and settings. Files you saved are not affected.
