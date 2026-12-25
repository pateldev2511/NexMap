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

Press **Open** or <kbd>Ctrl</kbd>+<kbd>O</kbd>, on the launch screen too. NexMap checks the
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
the time. When you open NexMap again, it asks **Recover your work?** and says what the copy
holds and when it was saved.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/recover-dark.webp"><img src="images/recover-light.webp" alt="The question Recover your work, with the name of the project, what it holds and when it was saved, and the buttons Recover and Discard and start fresh"></picture>

- **Recover** opens it.
- **Discard & start fresh** deletes that copy. This can't be undone.

You are asked even if you had saved to a file: NexMap can't know whether that file is still
there.

> [!WARNING]
> After **Recover**, the project is no longer tied to its file. The status bar says *Not
> saved to a file yet*. Press **Save** straight away and choose the file again.

If the status bar says **Autosave failed**, read the message. Usually the browser's storage
is full or blocked. Save to a file, and see
[Troubleshooting](troubleshooting.md#saving-and-opening).

## Start another project

**New** (<kbd>Alt</kbd>+<kbd>N</kbd>) starts an empty project. If there are changes that
aren't in a file, NexMap asks first:

- **Save**, then go on.
- **Discard changes** and go on. The file on your disk stays as it was.
- **Cancel** and stay.

Opening a file or an example asks the same.

## Two tabs

Only one tab can edit at a time. If you open NexMap in a second tab, that tab is
**view-only**: you can look around, compare, export and save a copy, but not change
anything. This holds even if you wanted to open a different project there. Otherwise the
tabs could overwrite each other's autosave.

Close the first tab, and the second takes over by itself, with the latest version of the
project.

To look at two projects side by side, use a second browser, or a private window.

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
