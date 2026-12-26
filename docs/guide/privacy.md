# Privacy and network use

A map of a network is sensitive. NexMap is built so that nobody but you ever has it.

## In short

- **No account, no login.**
- **Nothing is uploaded.** There is no server that stores projects, no cloud and no share
  link.
- **No tracking, no statistics, no advertising, no cookies** in the app.
- Your work is stored in **your own browser**, and in files you save.

## What NexMap loads

The app loads **its own files** from the address where you opened it: the page, its code,
pictures and fonts. It does that the first time, and to look for a new version later. Once
they are stored in your browser, it [works offline](install.md#use-it-offline).

It loads nothing from other companies: no remote fonts, maps, scripts or pictures.

Like any website, the server that delivers these files can see that someone at your internet
address asked for them. It never sees what you draw.

## How this is enforced

You don't have to take it on trust. Two separate things in the app stop it from sending
anything, even if a mistake crept in:

1. **A content policy** in the page tells your browser to refuse connections to any address
   but the app's own.
2. **A guard inside the app** blocks every attempt to reach another address, and stops with
   an error.

Imported files can't get around this either. Pictures and links from outside are removed
from SVG files and projects before they are shown.

To check for yourself, open your browser's developer tools, choose **Network**, and work in
NexMap for a while. Or disconnect from the internet: everything goes on working. The
[source code](https://github.com/NetBlueprints/nexmap-web) is public.

## Links that leave the app

Some links open another website in a new tab, and only when you click them: **Read the
guide**, the NexMap website, and the source code. Your project isn't sent along, and the
other site isn't told which page you came from.

## What is stored in your browser

| What | Why |
| --- | --- |
| Projects you worked on | So that a closed tab doesn't cost you work |
| [Earlier versions](versions.md) | To go back |
| [Settings](settings.md), and which designer and panels you used last | So that you don't have to set them again |
| [The logo for new projects](logo.md#use-it-again), if you chose one | So that they start with it |
| The app itself | To work offline |

It stays on this device. Anyone who can use your browser can open it, so lock your computer.
On a shared computer, use a private window and save to a file, or press **Clear all local
data…** in [Settings](settings.md#data-and-privacy) when you are done.
[Your projects live in your browser](your-browser.md) has the details.

## Before you send a file

A `.nexmap` file, a document or a list holds what you typed, including addresses, names and
notes. Think about who will have it.

- For outsiders, use [a safe copy](present.md#share-a-safe-copy). It replaces names and
  addresses.
- To protect the project file, [set a password](saving.md#protect-a-file-with-a-password).
- Command output may contain passwords. NexMap doesn't keep them, but the text file you
  copied from still has them.

## Files from other people

Treat a project file like any other file from outside. NexMap doesn't run anything that is in
it: text is shown as text, pictures must be inside the file, and scripts are removed. A file
that is damaged or built to cause trouble is refused or repaired.

If you find a way around any of this, please report it privately, as described in the
[security policy](https://github.com/NetBlueprints/nexmap-web/blob/main/SECURITY.md).

## The website and the guide

This page is about the app at [nexmap.xyz/app](https://nexmap.xyz/app/). The website, the
documentation and GitHub are separate, and your projects are never on them.
