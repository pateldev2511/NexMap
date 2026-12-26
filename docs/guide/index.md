# NexMap for the web

NexMap is a free app for designing networks and server racks that runs in your web browser.
You draw devices and connect them, and NexMap understands what you drew: it checks
addresses, finds weak points and shows what would break. There is nothing to install and no
account.

**[Open NexMap](https://nexmap.xyz/app/)**

<picture><source media="(prefers-color-scheme: dark)" srcset="images/network-dark.webp"><img src="images/network-light.webp" alt="An office network in NexMap: the device library on the left, a firewall, switches, computers and a printer in the middle, and the Inspector on the right"></picture>

This guide describes version 0.14.1 of the web app. The
[desktop app](https://nexmap.xyz/) is a separate program with a guide of its own, and
[projects of one don't open in the other](limits.md#web-and-desktop-projects).

> [!WARNING]
> Your projects are kept in **your browser**, on this computer. Nobody else has a copy, and
> clearing the browser's data deletes them. Save a file of everything you want to keep.
> [Your projects live in your browser](your-browser.md) explains it.

## Begin here

1. [Draw your first network](first-project.md). It takes about ten minutes.
2. Read [Your projects live in your browser](your-browser.md), so that you never lose work.
3. Look things up in [The screen, part by part](the-screen.md) when you want to know what a
   button does.

> [!TIP]
> Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac) and type what you
> want to do. Almost every command can be found that way.

## Find what you need

| You want to | Read |
| --- | --- |
| Draw a network | [Devices](devices.md), [Connections](links.md), [Notes, zones and pictures](notes.md) |
| Begin with something ready-made | [Ready-made examples](templates.md), [NexText](nextext.md) |
| Make a drawing neat | [Select, move and arrange](arrange.md) |
| Show it in 3D, or coloured by VLAN | [Views and colours](views.md) |
| Plan addresses and VLANs | [Addresses, subnets and VLANs](addresses.md) |
| Know what is wrong with a design | [Checking your design](checks.md), [Every finding explained](findings.md) |
| Hold a design to a standard | [Rules](rules.md) |
| See what a failure would do | [Health, path check and stress test](failures.md) |
| Plan a rack, without drawing a network | [The Rack Designer](racks.md), [Rooms and wall racks](areas.md), [Cable a rack](cabling.md), [Power, space and health](power.md) |
| Go back to how it was | [Earlier versions](versions.md) |
| Bring something in | [Import](import.md) |
| Hand something over | [Export](export.md), [Hand over a rack](rack-lists.md), [Print labels](labels.md) |
| Put a logo on what you hand over | [Your organisation's logo](logo.md) |
| Keep a design private | [Privacy](privacy.md), [Share a safe copy](present.md#share-a-safe-copy), [Passwords](saving.md#protect-a-file-with-a-password) |
| Put something right | [Troubleshooting](troubleshooting.md), [Common questions](faq.md) |

## How this guide is written

Words in **bold** are on the screen just as they are written here. Keys look like
<kbd>Ctrl</kbd>+<kbd>S</kbd>. On a Mac, press <kbd>Cmd</kbd> wherever a page says
<kbd>Ctrl</kbd>. All names and addresses in the examples are invented.

The app writes some words the American way, such as **Color**. The guide uses British
spelling, except when it names something on the screen.

If something here is wrong or missing, please [tell us](help.md#ask-or-report).
