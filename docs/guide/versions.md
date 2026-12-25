# Earlier versions

Made a mistake an hour ago, or want to see what changed since last month? NexMap keeps
earlier versions of your project, and can compare any two.

## Version history

Open **More → Version history**, or press <kbd>Alt</kbd>+<kbd>H</kbd>
(<kbd>Option</kbd>+<kbd>H</kbd> on a Mac).

<picture><source media="(prefers-color-scheme: dark)" srcset="images/history-dark.webp"><img src="images/history-light.webp" alt="Version history: a list of versions from today on the left, one selected, with its preview and the changes since the version before on the right"></picture>

The list shows the versions of the project you have open, the newest first. Select one to
see a preview and what changed since the version before it. **All** and **Named** switch
between everything and the ones you gave a name.

### When a version is kept

NexMap keeps one by itself:

| In the list | When |
| --- | --- |
| **When opened** | You opened or recovered the project |
| **While editing** | About every ten minutes while you make changes |
| **Before an import** | You imported something |
| **Before applying NexText** | You applied [text](nextext.md) |
| **Before adding a template** | You added an [example](templates.md) |
| **Before automatic fixes** | You used [a fix](checks.md#one-click-fixes) |
| **Before a restore** | You restored another version |

**To keep one yourself**, type a name at the top, such as "Agreed with the client", and
press **Save version**. NexMap doesn't store the same design twice.

Automatic versions thin out as they get older: all of the last day, then one an hour for a
week, then one a day, up to 50 for each project. **Name it** keeps a version until you
delete it. You can have 100 named versions in a project.

### Bring one back

1. Select the version.
2. Press **Restore**.

The design you had is kept in the history first, and Undo takes the restore back as well.
Your `.nexmap` file doesn't change until you save.

### Other things to do with a version

- **Compare with current** lists every difference with the open design.
- **Save a copy as file** writes that version to a new `.nexmap` file.
- **Delete** removes it.

> [!WARNING]
> Versions are kept **only in this browser**. They aren't in your `.nexmap` file, and
> clearing your browser's data deletes them. If the browser runs out of space, NexMap drops
> old automatic versions so that autosave can go on. For anything important, save a file.

## Compare with another file

Do you have an older file, or a colleague's copy? NexMap lists what is different.

1. Open the design you want to look at.
2. Choose **More → Compare versions**.
3. Drop the other `.nexmap` file on the window, or press **Choose a file**.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/compare-dark.webp"><img src="images/compare-light.webp" alt="The comparison with an older file: added, removed and changed devices and links, with the old and new value of each field"></picture>

Everything is listed as **added**, **removed** or **changed**, with the old and the new
value of each field. The other file counts as the older one.

- Filter by kind, or type part of a name or field.
- Click a line to go to that device or connection.
- **Save change log (Markdown)** and **Save as CSV** give you the list for a ticket or a
  report.

Devices that only moved on the canvas are counted but not listed. Comparing changes
nothing: both designs stay as they are, and the other file is only read on your computer.
A file with a password asks for it. Files can be up to 20 MB.

> [!TIP]
> **Working with others?** NexMap can't merge two people's changes. Agree who has the file,
> and when a copy comes back, compare it before you go on with it.

## Undo or versions?

**Undo** is for the last few minutes. It ends when you close or reload the page, or open
another project. **Versions** go back days or weeks, and survive closing the browser.
**Files** are the only copies that leave this browser. Use all three.
