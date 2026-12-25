# Frequently asked questions

## The basics

### Is NexMap free?

Yes. It is free and open source under the
[MIT license](https://github.com/NetBlueprints/nexmap-web/blob/main/LICENSE), for private
and for commercial use. There is no paid version.

### Do I need an account?

No. There is nothing to sign up for. Open [nexmap.xyz/app](https://nexmap.xyz/app/) and
start.

### Do I have to know about networks?

No. Start from one of the [home examples](templates.md) and let the checks guide you. Every
finding says what is wrong, and most offer a fix. The [glossary](glossary.md) explains the
words.

### Which browsers does it work in?

Current versions of Chrome, Edge, Firefox and Safari. In Chrome and Edge, **Save** writes to
the same file each time. See [What you need](install.md#what-you-need).

### Can I use it on a phone or tablet?

Yes. Looking around and small changes work well. For drawing a large network, use a bigger
screen.

## My work

### Where is my work saved?

In your browser on this computer, and in the files you save. Not on a server.
[Your projects live in your browser](your-browser.md) explains what follows from that.

### Can the makers of NexMap see my network?

No. Nothing is sent anywhere. See [Privacy and network use](privacy.md).

### I closed the tab. Is my work gone?

Almost certainly not. Open NexMap again in the same browser, and it offers to recover it.

### Where is my list of projects?

There isn't one. Your files are the list: save each project as a `.nexmap` file in a folder
of your choice. What you didn't save is under **More → Autosaved projects…**, as long as the
browser keeps it.

### Can I plan a rack without drawing a network?

Yes. Choose **Rack Designer** on the launch screen, or **New → Racks**. Nothing about a network
diagram gets in the way, and you can [add one later](racks.md#from-rack-to-network-diagram).

### How do I use my project on another computer?

Save it to a file, bring the file across, and open it there. See
[Move to another computer](your-browser.md#move-to-another-computer-or-browser).

### Can several people work on it together?

Not at the same time. Pass the file around, and [compare](versions.md#compare-with-another-file)
the copies. See [Work together](present.md#work-together).

### I forgot the password of a file. Can you open it?

No one can. That is the point of the encryption. If you worked on the project in this
browser, its autosave and [versions](versions.md) are not encrypted, so look there.

### I used NexMap at nexmap.xyz before. Where is it now?

At [nexmap.xyz/app](https://nexmap.xyz/app/), with your projects, in the same browser as
before. See [The old address](your-browser.md#the-old-address).

## What it can do

### Does NexMap scan my network?

No. A web page can't do that, and NexMap never contacts your devices. But you can
[paste what your switches print](import-output.md), or
[import an Nmap scan](import.md#nmap).

### Is it a simulator?

No. It checks the design you drew: addresses, subnets, VLANs, connections and power. It
doesn't run routing protocols or firewall rules, and doesn't know how much traffic you have.

### Can I import my Visio or draw.io diagram?

Yes, both. See [Import](import.md#visio).

### Can it make the configuration for my switch?

It writes a [starter configuration](configurations.md) from the diagram, with a TODO for
everything the diagram doesn't say.

### Can I add my own device pictures?

In the Rack Designer you can give a device a [photo](racks.md#the-details-of-a-device).
On the network diagram the pictures are fixed. Use a **Node** with a clear name for unusual
things.

### Can I use feet and metres?

Cable lengths are in feet, and depth is in millimetres. The units can't be changed.

### In which languages is it available?

In English only. You can write names and notes in any language.

## The other NexMap

### Is there a desktop app?

Yes, for Windows, macOS and Linux, from [nexmap.xyz](https://nexmap.xyz/). It is a separate
program.

### Can I open desktop projects here, or the other way round?

No. The two have separate files. See
[Web and desktop projects](limits.md#web-and-desktop-projects).

### Which one should I use?

If you want to start right away, or use several computers without installing anything, use
the web app. If you prefer a program on your computer with a library of projects, look at the
desktop app. Decide before you start a big project, because you can't move it across.

### Can my company run its own copy?

Yes. See [Run your own copy](install.md#run-your-own-copy).
