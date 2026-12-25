<p align="center">
  <a href="https://nexmap.xyz/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/nexmap-lockup-dark.svg">
      <img alt="NexMap" src="docs/brand/nexmap-lockup-light.svg" width="380">
    </picture>
  </a>
</p>

<h3 align="center">Draw your network. NexMap checks it while you draw.</h3>

<p align="center">
  A free network and server-rack designer that runs in your web browser.<br>
  No sign-up, no install, and your work never leaves your computer.
</p>

<p align="center">
  <a href="https://nexmap.xyz/app/"><b>▶ Open NexMap</b></a> ·
  <a href="https://nexmap.xyz/">Website</a> ·
  <a href="docs/guide/first-project.md">Getting started</a> ·
  <a href="docs/README.md">User guide</a> ·
  <a href="docs/guide/faq.md">FAQ</a>
</p>

<p align="center">
  <a href="https://nexmap.xyz/app/"><img alt="Live at nexmap.xyz/app" src="https://img.shields.io/badge/live-nexmap.xyz%2Fapp-2f6bff?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-0bb4d4?style=flat-square"></a>
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-7a5cff?style=flat-square">
  <img alt="No account needed" src="https://img.shields.io/badge/account-not%20needed-555555?style=flat-square">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/network-dark.webp">
    <img src="docs/guide/images/network-light.webp" alt="The NexMap Network Designer: a device library on the left, a branch-office network of routers, switches, computers and a printer in the middle, and the project panel on the right" width="100%">
  </picture>
</p>

## What is NexMap?

NexMap is like a drawing app made for networks. You drag in routers,
switches, Wi-Fi access points, computers and servers, connect them with
lines, and you have a clear picture of how everything is wired together.

What makes it different is that **NexMap understands what you draw**. As you
work, it quietly checks your design and points out real problems, such as two
devices sharing the same address, a network that has no way out to the
internet, or a single cable that would take everything down if it failed. You
don't need to know what to look for; NexMap tells you, and usually offers to
fix it.

It can also plan the **physical** side: which shelf of a server rack each box
goes in, which port each cable plugs into, and whether the power supply can
take the load.

> [!NOTE]
> This is the **web app**. There is also a **desktop app**:
> [NetBlueprints/nexmap](https://github.com/NetBlueprints/nexmap). They are separate
> programs, and project files of one don't open in the other.

## Who is it for?

- **Anyone setting up a home or small-office network** who wants to see it
  clearly and get it right the first time.
- **IT staff and network engineers** documenting real infrastructure, from a
  branch office to a data center.
- **Students and teachers** learning how networks fit together.
- **Consultants and installers** who need a clean diagram, an installation
  sheet and a parts list to hand over.

## Try it in three steps

1. **Open [nexmap.xyz/app](https://nexmap.xyz/app/)** in any modern browser and choose
   **Network Designer**.
2. **Pick a starting point**: a blank page, or one of 18 ready-made examples such as
   *Home Wi-Fi*, *Small office* or *Three-tier campus*.
3. **Drag, connect and fix.** Drag devices from the library on the left,
   connect them, and watch the **Validation** tab at the bottom tell you what
   needs attention.

That's it: no account, nothing to install. NexMap saves your work in your
browser as you go, and you can save a copy to your computer at any time.

➡️ The **[Getting started guide](docs/guide/first-project.md)** walks
through your first diagram with pictures.

## A quick tour

### It checks your work as you draw

Mistakes show up in the **Validation** tab as you make them. Click one and
NexMap takes you straight to the field that needs fixing, explains what's
wrong, and suggests the right value. Many problems can be fixed in one click.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/finding-fix-dark.webp">
    <img src="docs/guide/images/finding-fix-light.webp" alt="A validation finding opened in the IP Plan: the gateway field is outlined in red with a note saying the address is outside the subnet and which addresses would work" width="90%">
  </picture>
</p>

### Stress-test it: what if something breaks?

Turn on **Stress-test** and click any device to "unplug" it. NexMap shows
instantly what loses its connection, and what keeps working through a
backup path. Click it again to plug it back in.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/stress-test-dark.webp">
    <img src="docs/guide/images/stress-test-light.webp" alt="Stress-test mode: the core switch is failed and seven devices below it turn red, with a message saying seven devices are isolated" width="80%">
  </picture>
</p>

### See it flat or in 3D

Switch between a clean flat diagram and a 3D (isometric) view with one
click: same design, two ways to present it.

<p align="center">
  <img src="docs/assets/nexmap-demo.gif" alt="The same network switching between the flat view and the 3D view" width="80%">
</p>

### See your VLANs, subnets and sites

**Color by** tints the diagram by VLAN, subnet, site, status or vendor. Click a
color in the legend to pick out one group. The colors can go into your exports.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/color-by-vlan-dark.webp">
    <img src="docs/guide/images/color-by-vlan-light.webp" alt="A network colored by VLAN: devices sit on tinted plates with VLAN labels, switches that carry several VLANs have striped outlines, and a legend counts the devices in each" width="80%">
  </picture>
</p>

### Plan the server rack too

The **Rack Designer** shows real-looking equipment in real racks. Mount gear
at any height, plug cables port to port, check that power and space add up,
and export an installation packet for whoever does the work. Racks can stand on the
floor or hang on a wall, and be in [several rooms](docs/guide/areas.md).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/rack-dark.webp">
    <img src="docs/guide/images/rack-light.webp" alt="The Rack Designer: a 42U rack filled with cabled switches, firewalls, servers, storage and UPS units drawn like the real hardware, with the gear library beside it" width="100%">
  </picture>
</p>

Then walk around it. In **3D** you can turn the rack, move gear between slots
and pull cables from port to port, front and back.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/guide/images/rack-3d-dark.webp">
    <img src="docs/guide/images/rack-3d-light.webp" alt="The same rack in 3D, seen from the front left, with bundles of blue and orange patch cables running from the patch panels to the switches" width="70%">
  </picture>
</p>

### Bring your data in, take results out

- **Import** spreadsheets (CSV), diagrams from Visio, draw.io and GraphML, network
  scans (Nmap) and NetBox exports. Or paste what your switches print for
  `show cdp neighbors`, `show interfaces status` or `show inventory`, and NexMap
  draws the links and fills in the devices you already have.
- **Export** a picture (PNG, JPG, SVG), a PDF with a page for each site, an interactive web page, device
  and cable lists (CSV), or a complete ZIP handoff package.
- **Document it in one click**: an as-built document with the diagram,
  inventory, IP plan, port maps and risks, as a printable page or Markdown.
- **Starter device configs** from the design, for Cisco IOS, Arista, Junos,
  Aruba AOS-CX, MikroTik and Linux netplan, with a TODO for anything missing.
- **Print labels** for cables, devices and patch panels, on Avery sheets or label
  tape, with optional QR codes.
- **Go back in time**: NexMap keeps versions of your design as you work. Name
  one, compare any of them, or restore it.

### Test it before you build it

Ask **"can this PC reach that server?"** and NexMap walks the path hop by hop,
checking subnets, gateways and VLANs along the way, and tells you in plain
words what would stop it. Plan your addresses with the built-in **subnet
calculator**, which fits networks of different sizes into one range for you.

## Your data stays yours

NexMap is built to be private by design:

- **No account, no login, no tracking.**
- **Nothing is uploaded.** Your designs are saved in your browser and in files
  on your own computer. The app even blocks itself from sending data anywhere.
- **Works offline.** After your first visit, NexMap opens and works without an
  internet connection.
- **Free and open source** under the [MIT license](LICENSE).

> [!TIP]
> Browser storage can be wiped if you clear your browsing data. For anything
> you care about, use **Save** to keep a `.nexmap` file on your computer.

## Learn more

| | |
| --- | --- |
| 🚀 [Getting started](docs/guide/first-project.md) | Your first diagram, step by step |
| 🌐 [Your projects live in your browser](docs/guide/your-browser.md) | Where your work is kept, and how to keep it safe |
| 🗺️ [The Network Designer](docs/guide/the-screen.md) | Every part of the screen, explained |
| ✅ [Checking your design](docs/guide/checks.md) | Validation, health, rules and stress-testing |
| 🗄️ [The Rack Designer](docs/guide/racks.md) | Racks, gear, cables and power |
| 🔁 [Import](docs/guide/import.md) and [export](docs/guide/export.md) | Every file type NexMap reads and writes |
| 💾 [Save and open projects](docs/guide/saving.md) | Files, autosave, passwords and two tabs |
| ⌨️ [Keyboard shortcuts](docs/guide/shortcuts.md) | Work faster |
| 📖 [Glossary](docs/guide/glossary.md) | Networking words in plain English |
| ❓ [FAQ](docs/guide/faq.md) | Quick answers |
| 📚 [All pages](docs/README.md) | The whole guide, also at [nexmap.xyz/docs/web](https://nexmap.xyz/docs/web/) |

## For developers

NexMap is a React + TypeScript app with no backend. To run it locally:

```bash
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).
**[DEVELOPING.md](docs/DEVELOPING.md)** covers the architecture, tests,
deployment and project layout, and **[CONTRIBUTING.md](CONTRIBUTING.md)** explains how to
send a change. The file format is documented in
[`docs/FORMAT.md`](docs/FORMAT.md).

## Project status

NexMap is under active development and hasn't reached version 1.0 yet. It's
already usable for real work, but expect some rough edges, and the file format
may still change (older files are always upgraded when opened).

I can't test every browser and system myself, so reports are welcome, also ones
that only say what works. Found a problem or have an idea?
[Open an issue](https://github.com/NetBlueprints/nexmap-web/issues), and please name your browser and system.
See [SECURITY.md](SECURITY.md) to report a security problem privately.

## License

[MIT](LICENSE) © 2026 Dev
