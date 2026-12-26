# Share and present

Ways to show your design to other people, and what each of them gives away.

## Which way to choose

| They should | Send | See |
| --- | --- | --- |
| Look at it | A PNG or PDF | [Export](export.md) |
| Look around and zoom, without NexMap | **HTML (viewer)** | [Export](export.md#formats) |
| Read all the details | **Documentation (HTML)** | [The documentation](export.md#the-documentation) |
| Edit it | The `.nexmap` file from **Save** | [Save and open](saving.md) |
| Help you, but not learn who you are | A **safe copy** | [Below](#share-a-safe-copy) |
| Install a rack | The **install packet** | [Hand over a rack](rack-lists.md) |
| See it on a screen now | **Presentation** | [Below](#present-your-design) |

NexMap has no share link, because your design isn't on a server. You send a file, by any
way you like, and you decide who gets it.

> [!WARNING]
> A `.nexmap` file, the documentation and the lists hold everything you typed: names,
> addresses, serial numbers and notes. Anyone who has the file can read it. Use
> [a password](saving.md#protect-a-file-with-a-password) for the project file, and a safe
> copy for outsiders.

## Share a safe copy

You need help from a vendor or a forum, but your network is nobody's business. **More →
Share a safe copy…** makes a copy with the identity taken out.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/safe-copy-dark.webp"><img src="images/safe-copy-light.webp" alt="The Share a safe copy window: a table with names and addresses before and after, and lists of what is replaced, left out and kept"></picture>

| | What |
| --- | --- |
| **Replaced** | Device, rack, place, zone and layer names, and every IP address |
| **Left out** | Serial numbers, asset tags, owners, circuit IDs, VLAN and subnet names, cable labels, descriptions, [the logo and the organisation's name](logo.md), notes, pictures and rules |
| **Kept** | The layout, the cabling, port names such as `Gi0/1`, VLAN numbers and speeds |

Addresses that shared a subnet still do, and a duplicate is still a duplicate. So the
problem you are asking about is still there to be found.

1. Look at the table: it shows a few devices as they are, and as they will be.
2. Tick **Also hide makers and models** if you like. They help someone help you, but also
   tell a stranger which weaknesses to try.
3. Choose **NexMap file**, **Picture** or **PDF**, and press **Save the copy**.

Your own project doesn't change. Each safe copy gets new random addresses, so two copies
can't be compared.

Someone who already knows your network may recognise its shape. And a port that you named
after a person or a room may give something away: look at the copy before you send it.

## Present your design

**More → Presentation** shows the diagram full screen without panels. Nothing can be
changed by accident.

- Scroll and zoom as usual. <kbd>Ctrl</kbd>+<kbd>0</kbd> (<kbd>Cmd</kbd>+<kbd>0</kbd> on a
  Mac) fits everything on the screen.
- The project's [logo](logo.md) is in the corner, if it has one.
- Leave with <kbd>Esc</kbd> or **Exit presentation**.

Before you begin:

- Switch to [3D](views.md#flat-3d-and-blueprint), or turn on
  [Color by](views.md#colour-the-diagram).
- Choose a [saved view](views.md#save-a-view) for the part you want to show.
- Make names larger with **Device label size** in [Settings](settings.md#canvas). It
  only changes your screen.
- Use your browser's own full-screen mode (<kbd>F11</kbd> on most computers) to hide its
  bars.

The [stress test](failures.md#stress-test-what-breaks) is not part of the
presentation, but it is worth showing: click a switch, and everyone sees why the second one
costs money.

## Work together

NexMap can't be used by several people at once on one project. This works well instead:

1. Keep the `.nexmap` file in a shared folder.
2. One person at a time has it open to edit. Agree on who.
3. When a copy comes back, [compare it](versions.md#compare-with-another-file) with yours to
   see what changed.
4. Keep [rules](rules.md#use-rules-in-another-project) in a file of their own that everyone
   loads.
