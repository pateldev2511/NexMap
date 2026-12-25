# Save and open projects

How files work, what NexMap keeps by itself, and how to put a password on a project. If
you haven't read it yet, [Your projects live in your browser](your-browser.md) explains the
most important part. Where this page says <kbd>Ctrl</kbd>, use <kbd>Cmd</kbd> on a Mac.

## Save to a file

Press **Save** or <kbd>Ctrl</kbd>+<kbd>S</kbd>. You get a `.nexmap` file with everything in
the project.

- In **Chrome and Edge** you choose a name and a folder the first time. After that, Save
  writes to the same file without asking.
- In **Firefox and Safari** each Save downloads a new copy, because these browsers don't let
  a web page write to a file. Your downloads then hold several, such as `Office.nexmap` and
  `Office(1).nexmap`. The newest is the right one.

**Settings → Data & privacy** says which of the two your browser does.

The **orange dot** beside the project's name means that something isn't in the file yet.
The status bar at the bottom shows the file's name.

### Save under another name

There is no "Save as". To keep a second file, open **More → Version history**, press **Save
version**, select that version, and choose **Save a copy as file**. Your project goes on
saving to its own file.

## Open a file

Press **Open** or <kbd>Ctrl</kbd>+<kbd>O</kbd>, on the launch screen too. The project opens
in the designer you last used it in. The first time that is the one it is about: racks in the
Rack Designer, a network diagram in the Network Designer. NexMap checks the
file first. If it is damaged, or made by something else, it says so, and the project you
have open is not touched.

- **Older files** always open. NexMap upgrades them and tells you. If you still use an older
  copy of NexMap somewhere, keep the original file.
- **Files from a newer version** are refused, because an older version would lose what it
  doesn't know. Reload NexMap to update it.
- **Files from the desktop app** are refused as well. See
  [File types and compatibility](limits.md#web-and-desktop-projects).
- Sometimes NexMap has to **repair** something to open a file safely, such as an impossible
  rack height. It tells you what it changed.

To bring a file **into** the open project rather than replace it, see
[Join two projects](import.md#join-two-projects).

## Autosave and recovery

NexMap keeps a copy in your browser about a second after each change. The status bar shows
the time. When you open NexMap again, it asks **Recover your work?** and lists every project
it has a copy of, the newest first: what it holds, when it was saved, and whether a file has
the same.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/recover-dark.webp"><img src="images/recover-light.webp" alt="The question Recover your work, with two projects, what each holds, when it was saved and whether it is in a file, and the buttons Recover, Discard and Start fresh"></picture>

- **Recover** opens it, in the designer it is about.
- **Discard** deletes that copy, after asking once more. This can't be undone.
- **Start fresh** goes on without them. Nothing is deleted: you are asked again next time.
- **Open view-only** stands in place of **Recover** when another tab has the project open.

To see the list later, choose **More → Autosaved projects…**. The button that leaves it is
then called **Not now**.

You are asked even about projects you had saved to a file: NexMap can't know whether that file
is still there.

> [!WARNING]
> After **Recover**, the project is no longer tied to its file. The status bar says *Not
> saved to a file yet*. Press **Save** straight away and choose the file again.

If the status bar says **Autosave failed**, read the message. Usually the browser's storage
is full or blocked. Save to a file, and see
[Troubleshooting](troubleshooting.md#saving-and-opening).

## Start another project

**New** (<kbd>Alt</kbd>+<kbd>N</kbd>) asks what you want to design:

- **Network diagram**: an empty canvas or a [ready-made network](templates.md).
- **Racks**: an empty rack of the size you pick, or a ready-made one. There is no diagram to
  deal with.
- **Both**: one project with racks, and with the network gear in them on a diagram.

Nothing is final: you can add the other kind to a project at any time. Closing the window with
the cross or <kbd>Esc</kbd> keeps the project you have open.

If that project has changes that aren't in a file, NexMap asks once you have picked something:

- **Save**, then go on.
- **Discard changes** and go on. The file on your disk stays as it was.
- **Cancel** and stay.

Opening a file or an example asks the same.

## Two tabs

You can work on **different projects** in different tabs, side by side. Each has its own
autosave.

**One project** has one tab that can change it. If you open the same project in a second tab,
that tab is **view-only**: you can look around, compare, export and save a copy, but not change
anything. Otherwise the tabs could overwrite each other's autosave. A copy of the file counts
as the same project.

Close the project in the first tab, or that tab, and the second takes over by itself, with the
latest version. In a view-only tab you can also press **New** or **Open** and go on with
something else.

## Protect a file with a password

**More → Protect with password…** encrypts the file. Nobody can open it without the
password, wherever the file ends up.

1. Type a password of at least 8 characters, twice. **Suggest a strong one** makes one for
   you. **Show** lets you read it.
2. Write it down somewhere safe, such as a password manager.
3. Press **Protect**. NexMap saves the file at once.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/password-dark.webp"><img src="images/password-light.webp" alt="The window Protect with a password, with two password fields, a button Suggest a strong one, and a warning to keep the password safe"></picture>

While the project is open, you aren't asked again, and every save keeps the protection. The
status bar shows a lock and **Protected**. **Change password…** and **Remove password** are
in the same menu.

> [!WARNING]
> **A lost password can't be recovered**, by you, by the makers of NexMap or by anyone else.
> Without it, the file is lost.

What is **not** protected:

- the autosave and [versions](versions.md) in your own browser;
- pictures, PDFs, documents and lists you export;
- older copies of the file, from before you set the password.

The project inside a [ZIP package](export.md#the-zip-package) does keep the password. When
you recover a protected project from the autosave, NexMap asks you to choose a password
again before it saves.

For those who want to know: the file is encrypted with AES-256-GCM, with a key made from
your password by PBKDF2-SHA-256 with 600,000 rounds. It happens inside your browser.
Password protection needs `https`, so it is missing from a copy served without it.
