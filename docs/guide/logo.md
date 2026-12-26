# Your organisation's logo

Put a logo on a project once, and it is on everything you hand over: pictures, PDFs, documents
and rack sheets. Every project has its own, so the work for each client carries the right one.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/logo-dark.webp"><img src="images/logo-light.webp" alt="The Logo window: the same logo on white and on a dark background, buttons to replace and remove it, a field for the organisation, and a tick for Use for new projects"></picture>

## Add a logo

1. Choose **More → Project logo…**. In the Network Designer you can also select nothing and press **Add a logo…** in the
   Inspector.
2. Drop a picture on one of the two fields, paste it, or press **Choose a file…**. PNG, JPEG, WebP and SVG work, up to
   10 MB.
3. Type the name of the **Organisation** if you like. It goes in the head of documents and in the title block of a
   blueprint.

You see at once how it looks. **Replace…** and **Remove** change your mind, and undo works for each step.

**One logo is enough.** The one **For light backgrounds** is used on paper and light screens, the one **For dark
backgrounds** on dark screens, blueprints and dark pictures. If you have only one, it is used everywhere. Where it would
hardly be seen, NexMap puts a quiet plate behind it. It never changes its colours or its shape.

Use a logo you have the right to use.

> [!TIP]
> An SVG is sharp at any size. If you have only a PNG, take one with a see-through background, at least 1,000 pixels wide.

## Where it appears

| Where | How |
| --- | --- |
| [PNG, JPG and SVG](export.md) | In a strip above the drawing. It never covers anything |
| Blueprint sheet | In the title block |
| PDF | Above the drawing, or at the top of every page if there are several |
| HTML viewer and documentation | At the top, the right one for the reader's light or dark screen |
| [ZIP package](export.md#the-zip-package) | On the pictures and the documentation in it |
| [Rack drawings and install packets](rack-lists.md) | At the top |
| [Labels](labels.md) | Only if you tick **Logo** |
| In the app | Beside the project's name (not on a phone, where the name needs the room), in [presentations](present.md#present-your-design) and among autosaved projects |

Lists (CSV) have no place for a picture. The Markdown documentation has the name of the organisation only.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/logo-export-dark.webp"><img src="images/logo-export-light.webp" alt="The Export window with a diagram that has the logo above it, and a ticked choice Show the project's logo"></picture>

To export without it, clear **Show the project's logo** in the export window. NexMap remembers that.

## Use it again

- **Use for new projects** gives this logo and name to every project you start from now on in this browser. Untick it to
  stop. Projects you have already don't change.
- **Use the logo of another project…** lists the autosaved projects in this browser that have one. **From a .nexmap file…**
  takes it from a file.

Each project has a copy of its own, so you can send its file to anybody.

## What happens to the picture

All of it happens on your computer. Nothing is uploaded.

1. NexMap looks at what the file really is, whatever its name says, and refuses what is damaged or far too large.
2. It draws the picture anew, away from the page you work on, and gives up if that takes too long.
3. It cuts off empty margins, makes it at most 2,048 pixels long, and keeps only the pixels.

So nothing else gets into your project: not where a photo was taken or with which camera, and no code from an SVG. The
picture in the project is a plain PNG or WebP of at most 512 KB.

A project somebody sends you is not trusted either. A picture in it that isn't what it says stays in the file and is not
shown.

## If something looks wrong

| You see | What it means |
| --- | --- |
| *This SVG has text in it* | NexMap has no fonts from outside. If the letters look wrong, open the SVG in your drawing program, turn the text into outlines (or paths), and choose it again |
| *An effect in this SVG … was left out*, or a pattern, or arrowheads | NexMap draws shapes, lines, colours, gradients, cut-outs and masks. Use a PNG if you miss the rest |
| *This picture is small* | It may look blurred in print. Use a larger one or an SVG |
| *This picture moves* | Its first picture is used |
| *This picture is damaged* | Save or download it again |
| *A logo in this project is damaged* | The file was changed outside NexMap. Choose the logo again |

## Privacy

- An export without device names leaves the logo and the organisation's name out, and says so. So does an export of racks
  whose [names are hidden](rack-lists.md#finish-the-drawing).
- A [safe copy](present.md#share-a-safe-copy) never has either of them.
- A project [with a password](saving.md#protect-a-file-with-a-password) shows no logo until you open it, and other projects
  can't take it from there.
