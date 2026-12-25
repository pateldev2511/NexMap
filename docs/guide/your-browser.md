# Your projects live in your browser

NexMap is a web page, but it has no server that keeps your work and no account to sign in
to. The app at **[nexmap.xyz/app](https://nexmap.xyz/app/)** runs inside your browser, and
your projects stay there too. This page explains what that means in practice, and how to
make sure you never lose anything.

## The short version

- Your work is kept in **this browser, on this computer, at this address**. No one else can
  see it, and no other browser can either.
- **Save a file** for anything you want to keep: <kbd>Ctrl</kbd>+<kbd>S</kbd>
  (<kbd>Cmd</kbd>+<kbd>S</kbd> on a Mac). The `.nexmap` file is your backup, and the way
  to move to another computer.
- NexMap has **no list of projects**. One project is open at a time, and your files are
  your library.

## What is kept, and where

| What | Where it is | What removes it |
| --- | --- | --- |
| Autosave of the project you work on | In the browser | Clearing site data, or **Clear all local data…** |
| [Version history](versions.md) | In the browser | The same |
| [Settings](settings.md) | In the browser | The same |
| Files you save or export | Where you put them | Only you |

Browsers keep this data apart for every website address. NexMap can read what it stored
at `nexmap.xyz` and nothing else, and other websites can't read what NexMap stored.

## What this means

**In another browser** you start empty. A project you drew in Chrome is not there in
Firefox, even on the same computer. The same goes for another profile in the same
browser.

**On another computer or phone** you start empty too. Nothing is copied between devices.
Save a file and open it there.

**In a private window** NexMap works, but everything it stored is gone when you close the
window. Save a file before you close it.

**If you clear your browsing data**, the autosave and all versions go with it, if you
include "cookies and site data" (each browser words this differently). Clean-up programs
and "delete everything when I close the browser" settings do the same.

**If the disk is nearly full**, a browser may remove stored data by itself. NexMap asks
your browser not to. **More → Settings → Data & privacy** shows the answer: *The browser
will keep your autosaves*, or *The browser may delete autosaves if the disk fills up* with
a button to ask again.

**In Safari**, data of websites you have not used for a while can be removed by the
browser. Keep files of everything if you use Safari.

**If someone else uses your computer account**, they can open the same browser and see
your autosaved work. A [password](saving.md#protect-a-file-with-a-password) protects the
saved file, not the copy in the browser.

## One project at a time

NexMap keeps an autosave for each project, but when you open the app it offers only the
**most recent** one. It is meant for picking up where you left off, not as a place to
collect projects.

So before you start another project, save the one you have. If you have already moved on
and didn't save, there is a way back while the browser still has it: reload the page, and
at **Recover your work?** choose **Discard & start fresh** for the newer project. Reload
again, and the one before it is offered. Discarding can't be undone, so save the newer
project first.

## Back up your projects

1. Press **Save**. In Chrome and Edge you choose a folder. In Firefox and Safari the file
   goes to your downloads.
2. Keep the file where your other documents are, so your usual backup covers it.
3. Save again after changes. The orange dot beside the project's name means that something
   is not in the file yet.
4. For an important moment, such as before an installation, use **More → Version
   history → Save a copy as file**, or export a [ZIP package](export.md#the-zip-package).

A `.nexmap` file holds the whole project: diagram, racks, cables, addresses, rules, notes
and pictures. It does not hold the version history or your settings. Settings have
[their own file](settings.md#data-and-privacy).

## Move to another computer or browser

1. On the old one, press **Save** and find the `.nexmap` file.
2. Bring it across: a USB stick, a shared folder or an email to yourself.
3. On the new one, go to [nexmap.xyz/app](https://nexmap.xyz/app/) and press **Open a
   .nexmap file**.
4. If you changed settings, use **Settings → Settings file → Export** on the old one and
   **Import…** on the new one.

## The old address

Until December 2026 the app was at **nexmap.xyz** itself. That page is now a website about
NexMap, and the app is at **nexmap.xyz/app**.

Both belong to the same site, so your browser hands the new address everything it kept for
the old one. Open [nexmap.xyz/app](https://nexmap.xyz/app/) in **the same browser as
before**, and your last project, versions and settings are there. You don't have to do
anything.

- **Bookmarks**: change yours to `https://nexmap.xyz/app/`.
- **Installed as an app**: it should go on working. If it doesn't start without a
  connection, open it once while you are online. If that doesn't help, save your projects
  to files first, and only then
  [remove it and install it again](install.md#remove-it): on some systems
  removing the app also deletes what it stored.
- **A copy at any other address**, such as one your company runs, has its own separate
  storage. Move projects between the two with files.

## Start afresh

**More → Settings → Clear all local data…** deletes every autosave, every version and all
settings from this browser, after asking you. It can't be undone. Files you saved stay
where they are.
