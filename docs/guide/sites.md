# Several sites

A head office, a recovery site and eight branches make a drawing that no screen can show at
a readable size. This page shows how to see such a network as a whole, work on one site at a
time, and put the drawing in order site by site.

A *site* here is whatever you say: a site, a building, a floor or a room.

## Say where devices stand

Everything on this page goes by the places in [Locations](places.md#locations):

1. Under **Locations**, at the bottom left, add a site for each place you have.
2. Select the devices that stand in one, and choose it as their **Place** in the Inspector.
   With several selected, one choice sets them all.

Gear in a rack is where its rack is. If you typed only a word in **Location**, or a rack's
**Site**, NexMap goes by that. Devices without a place, such as an internet provider, are
together under **No site**.

## The overview

Press **Sites overview** on the canvas toolbar, or type it in the
[command palette](command-palette.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="images/sites-dark.webp"><img src="images/sites-light.webp" alt="The overview of ten sites: the head office and the providers in the middle, branches on both sides, each a card with its devices, links and worst finding, and lines between them"></picture>

Each site is one card. It says how many devices are on the diagram and how many more are only
in racks, how many links go to others, and the worst thing the
[checks](checks.md) found there. A number on a line, such as `2×`, means that several links go
that way.

- **Show each** chooses what counts as a site.
- **Point at a card** to pick out what it is linked to.
- **Drag** to move, scroll or pinch to zoom. The arrow keys go from card to card.
- **Find a site or a device** takes a name, an address or a role. A card then says which
  device it found. <kbd>Enter</kbd> opens the first.
- **List** shows the same as a list. On a phone it starts that way.

The overview only looks. Nothing in your design changes, and <kbd>Esc</kbd> brings you back
to where you were.

## One site at a time

Click a card, or press <kbd>Enter</kbd> on it. The canvas then shows only that site, drawn
as you drew it, and you can edit as always. When you come back to a site later, it is where
you left it.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/site-dark.webp"><img src="images/site-light.webp" alt="The recovery site alone on the canvas. A bar over it has buttons for all sites, the site shown, its four links to others and showing everything"></picture>

The bar over the drawing has:

- **All sites**, back to the overview, and a list to go straight to another one.
- **Links to others**: each link that leaves the site. Click one to follow it to its other end.
- **Put 1 new device in …**, when you added something that has no place yet.
- **Show everything**, the whole design again.

In the command palette, type `go to` and the name of a site from anywhere.

## Tidy up by site

**Tidy up by site…** in the overview, or in the command palette, puts the devices of each site
together, sets the sites side by side, and leads the links between them round the others. Each
link gets a way of its own, so that two lines to one branch can be told apart.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/tidy-sites-dark.webp"><img src="images/tidy-sites-light.webp" alt="A design tidied by site: a frame with its name round each site, the head office and recovery site on top, branches in rows below, and links that run between the frames"></picture>

- **Keep together** says what counts: each site, building, floor or room.
- **Draw a frame with its name round each** adds a [zone](notes.md#zones) for every one. Tidying
  again keeps these frames up to date, or takes them away if you clear the tick.
- **Arrange the inside again too** also moves devices in sites that already stand together.
  Without it, those stay as you drew them, and only what is mixed up is sorted.

[Locked](arrange.md#lock) devices, and everything on a locked layer, stay exactly where they are.
The rest is built round them. Notes at a device go along with it. After a small change, tidying
again moves only what it must. It is one step to undo.

> [!NOTE]
> Beyond a few hundred sites the links between them may stay straight. NexMap says how many.

## Hand it over

A [PDF](export.md#pdf-pages) can have a page for each site, with an overview in front, and says on
each page where a link goes on.
