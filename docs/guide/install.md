# Install it and use it offline

You don't have to install NexMap: it is a web page. But you can put it on your desktop or
home screen, and it works without an internet connection either way.

## What you need

- A **current version of Chrome, Edge, Firefox or Safari**, on Windows, macOS, Linux,
  Android or iOS.
- No account, no administrator rights and no other software.
- For the [3D view of racks](racks.md#look-around-in-3d), a browser with WebGL. It
  is on almost everywhere. Without it, everything else works.

| | Chrome, Edge | Firefox, Safari |
| --- | --- | --- |
| **Save** writes back to the same file | Yes | No, each save is a new download |
| **Open** remembers the file | Yes | No |
| Everything else | Yes | Yes |

A phone is fine for looking at a design and for small changes. For real work, use a screen
at least as wide as a small laptop.

## Use it offline

The first time you open [nexmap.xyz/app](https://nexmap.xyz/app/), NexMap copies all of
itself into your browser. When that is done it says **NexMap is ready to work offline.**

From then on you can open the same address without a connection. Both designers, every
import and every export work. Nothing waits to be sent later, because nothing is ever
sent.

> [!TIP]
> Before you go to a site without internet, open NexMap once while you are online and
> check that your project is there. Take a saved file with you as well.

## Install it as an app

Installing gives NexMap its own icon and window. It is the same app from the same
address.

| Browser | How |
| --- | --- |
| Chrome, Edge (computer) | Click the install icon at the right of the address bar, or look for *Install* or *Apps* in the browser's menu |
| Chrome (Android) | Menu → *Add to Home screen* or *Install app* |
| Safari (iPhone, iPad) | Share → *Add to Home Screen* |
| Safari (Mac) | File → *Add to Dock* |
| Firefox (computer) | Has no such option on most systems. Use a bookmark |

These are your browser's own menus, so the words may differ a little in your version.

> [!WARNING]
> On iPhone and iPad, and with Safari's *Add to Dock*, the installed app keeps its data
> apart from Safari. A project you started in Safari is not in the app. Save it to a file
> first, then open that file in the app. In Chrome and Edge the installed app and the
> browser share the same data.

## Updates

NexMap updates itself. When a new version is ready while you have it open, you see **A new
version of NexMap is available.** with a **Reload** button. Your work is autosaved first,
and after the reload NexMap offers to recover it. You can also dismiss the message and get
the new version the next time you open the app.

To see which version you have, look at the top of the launch screen.

The first time a newer version runs, a window tells you **What's new** and what was **Fixed**, also in the versions you
skipped. It comes once. To read it again, choose **More → What's new**. **All versions** has the notes of every version
there has been. They are part of the app, so they are there without a connection too.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/whats-new-dark.webp"><img src="images/whats-new-light.webp" alt="The window What's new after an update: the version that ran before, the tabs New and Fixed with their counts, and the notes of each version"></picture>

When there is a [tour](help.md#take-the-tour) of something new, **Show me** starts it, on a small sample and not in your own
projects.

If your browser doesn't let NexMap keep settings, the window doesn't come by itself.

## Remove it

1. **Save your projects to files.** Removing can delete what is stored in the browser.
2. Installed app: uninstall it like any other app, or from the menu at the top of its
   window.
3. To delete what NexMap stored, use **More → Settings → Clear all local data…**, or
   delete the data of `nexmap.xyz` in your browser's settings.

## The desktop app

There is also a NexMap for Windows, macOS and Linux that you download and install. It is a
separate program with its own files: a project from one does not open in the other. See
[File types and compatibility](limits.md#web-and-desktop-projects) and
[nexmap.xyz](https://nexmap.xyz/).

## Run your own copy

NexMap is open source, and your organisation can serve it from its own web server. It is a
folder of plain files and needs no database. Each
[release](https://github.com/NetBlueprints/nexmap-web/releases) has them ready made, and
the [developer guide](https://github.com/NetBlueprints/nexmap-web/blob/main/docs/DEVELOPING.md)
explains how to build and serve it.

Use `https`. Without it, browsers switch off offline use and password protection.
