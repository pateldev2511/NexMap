# Developing NexMap

NexMap is a single-page app: React 18 and TypeScript, built with Vite, with
no backend. Everything runs in the browser. Project data lives in IndexedDB
and in `.nexmap` files the user saves.

## Run it

Requires **Node 22+**.

```bash
npm install
npm run dev
```

Open the address Vite prints (usually http://localhost:5173). If the port is
busy, Vite picks the next free one.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type-check and build to `dist/` |
| `npm run build:app` | The same, for a site that serves the app at `/app/` |
| `npm run docs:tables` | Write the user guide's reference tables from the code |
| `npm run package:app` | `build:app`, then pack it into `release/` as a release does |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript project check |
| `npm run e2e` | Browser tests (Playwright) against the dev server |
| `npm run e2e:preview` | Browser tests against the **production build**, at `/` and at `/app/`: offline support, the service worker and the move from `/` to `/app/` |
| `npm run e2e:browsers` | The browser tests on a bundled copy in Firefox, WebKit and on two phones: see [below](#firefox-safari-and-phones) |
| `npm run e2e:install` | Install the Playwright browsers once |
| `npm run gen:readme-media` | Regenerate `docs/assets/nexmap-*.svg` and the flat ↔ 3D GIF from the export pipeline |
| `npm run docs:screenshots` | Regenerate the guide's screenshots from the running dev server |
| `python3 scripts/brand-export.py` | Regenerate the logo files, icons and link preview ([brand guide](brand/README.md#regenerating)) |
| `npm run deploy:check` | Build and validate the Cloudflare config without deploying |

> [!NOTE]
> The dev server turns off the Content-Security-Policy and the network
> tripwire so hot reload works, and it doesn't register the service worker.
> To see the real local-first enforcement and offline behaviour, use
> `npm run build && npm run preview`, and test with `npm run e2e:preview`.

## Before you open a pull request

CI runs these; all must pass:

```bash
npm run lint && npm test && npm run build && npm run e2e && npm run e2e:preview
```

Also run `npm audit --omit=dev`: CI fails on high or critical advisories in
what ships to users.

### Firefox, Safari and phones

```bash
npm run e2e:browsers -- --project=firefox            # or webkit, iphone, pixel
E2E_CORE=1 npm run e2e:browsers                      # the part that CI runs, in all four
E2E_BROWSER=webkit npm run e2e:preview               # the production build: offline use, updates
```

- Tests that need a mouse wheel, a hover or panels side by side are tagged `@desktop`, and the phones leave them out.
- Playwright has builds of WebKit for some systems only. Elsewhere, run the tests in its image, with the tag of the
  installed version: `docker run --rm --ipc=host -v "$PWD":/work -w /work mcr.microsoft.com/playwright:v1.60.0-noble
  npm run e2e:browsers -- --project=webkit`.
- Only Chromium makes real touches with several fingers. In the others `touchInput` (`e2e/support.ts`) sends the
  events of one, which tests NexMap in that engine and not the engine.

**WebKit in Playwright is not Safari.** It is the same engine for layout, scripts and storage, built for Linux. Check these
by hand on a Mac and an iPhone before you rely on them: pinching on a trackpad and on the glass, copy
and paste through the menu, the download and *Open in* dialogs, adding to the Home Screen or Dock, storage that Safari
clears after a week without a visit, the screen keyboard, fonts, and 3D on real graphics.

## Architecture

![NexMap architecture](assets/nexmap-architecture.svg)

```mermaid
flowchart LR
  UI["React UI\ncanvas, panels, dialogs"] --> Store["Zustand store\nsingle writer"]
  Store --> History["Command history\nundo / redo"]
  Store --> Model["Typed model\n.nexmap document"]
  Model --> Validate["Validation engine"]
  Model --> Render["SVG renderer\nflat · isometric · blueprint"]
  Import["Import parsers\nCSV / Visio / GraphML / draw.io / CLI output / JSON / Nmap / media"] --> Store
  Model --> Export["Export pipeline\nPNG / JPG / SVG / HTML / PDF / CSV / ZIP"]
  Store --> Persistence["Local persistence\nIndexedDB / File System Access / Web Locks"]
  Persistence --> Files["Local .nexmap files"]
```

- **One model, one writer.** Every change goes through the Zustand store
  (`src/store/projectStore.ts`) as a command, so undo/redo is exact and
  autosave sees every edit. Each change bumps a document revision; a save
  marks clean only the revision it wrote.
- **Rendering is SVG**, from the same model in three projections (flat,
  isometric, blueprint). Exports reuse the on-screen renderer, so what you see
  is what you export.
- **Validation is pure** (`src/model/validate.ts`): the model in, findings
  out. The editor and every exported report share it.
- **Persistence** (`src/persistence/`): IndexedDB drafts (debounced, flushed
  when the tab hides), File System Access save/open with a download fallback,
  and one Web Lock for each project (`locks.ts`), so tabs with different projects
  are independent and a second tab with the same project is view-only. Nothing
  writes a project's draft without its lock. Version history (`snapshots.ts`)
  has its own database, `nexmap-history`, so it can't hold up autosave; if the
  browser runs out of space, old automatic versions go before autosave fails.
- **Offline:** `public/sw.js` precaches every file of the build (the list is
  injected at build time by `swPrecachePlugin` in `vite.config.ts`). Pages load
  network-first, hashed assets cache-first. The worker looks after the folder it is
  served from and nothing else.
- **Every picture a person brings in goes through `src/pictures/`**, and nothing goes round it: see
  [below](#the-picture-pipeline).
- **Both designers and every dialog are lazy chunks**, prefetched once the
  launch screen paints; `scripts/measure-load.mjs` measures load time on a
  throttled phone profile.

### The picture pipeline

`takePicture(file)` in `src/pictures/pipeline.ts` is the only way in for project logos, and for every kind of
picture that comes after them. No other code may decode, redraw or store one. (Background pictures on the canvas and
photos on rack devices are older and have their own import.)

1. **Take in.** At most 10 MB. The format is told by the first bytes: PNG, JPEG, WebP or SVG.
2. **Check** the size in the header and that the file goes on to its end, before a pixel is decoded: at most 50
   megapixels and 16,384 pixels a side.
3. **Decode in a worker** (`picture.worker.ts`), one picture at a time. The page ends the worker after 10 seconds, or when
   nobody waits any more. In a browser without `OffscreenCanvas` the same code runs on the page and looks at the clock itself.
   An SVG is read as text into a plain tree (`svg/read.ts`) and drawn with the 2D canvas (`svg/paint.ts`). The browser is never given
   it as an SVG. What isn't drawn: filters, patterns and markers, which the user is told.
4. **Redraw**: margins off, at most 2048 pixels, PNG or lossless WebP, or lossy WebP where those are over 512 KB. Only pixels go on.
5. **Store once** (`stored.ts`): an entry of `assets` with the kind `picture`, named by the SHA-256 of its bytes; 20 MB in a project. It
   goes when its last use is changed away; undo holds on to it, and so does any other place in the document that names it.
6. **Distrust files** (`shown.ts`): an entry out of a project is checked the same way, hash included, before it is first shown, without
   the opening waiting for it. One that fails stays in the file.
7. **Show** small versions (32 to 512 pixels), made once and kept in memory with a limit. Exports use the full picture.

Decoding is the browser's own, which it updates itself; the rest is NexMap's code, so no library has to be watched.
`e2e/pictures.spec.ts` tries it as an attacker would.

### The tours

`src/tour/` shows people round: one card at a time beside the real thing. What a tour says is data in `steps.ts`: what a
step points at (a mark in the page such as `data-tour`), its words, what it waits for (`facts.ts`), and what **Show me**
does (`acts.ts`). Only `tour.ts` is part of the start of the app; the rest is a chunk that loads when a tour begins.

- A new tour is a list of steps, a sample in `sample.ts`, and marks on whatever has none. For **Show me** in What's new,
  add the version to `OF_VERSION` in `tour.ts`.
- Tours from the menu run on a sample: `openSample` in the store puts the open project aside with its undo history, and
  `closeSample` brings it back. Persistence leaves a sample alone.
- `steps.test.ts` fails when a step points at a mark that is gone, and `e2e/tour.spec.ts` goes through every step.
- A tour doesn't begin by itself in a browser that a program drives (`navigator.webdriver`), so it is in no other
  test's way. `asAPerson` in `e2e/support.ts` turns that off.

## Local-first guarantee

NexMap must never send project data anywhere. Two layers enforce it in
production: a strict Content-Security-Policy (`src/lib/csp.ts`, injected at
build time) and a runtime tripwire (`src/lib/netguard.ts`) that throws on any
request to another origin. See [CONTRIBUTING.md](../CONTRIBUTING.md#the-local-first-invariant-non-negotiable).

## Project layout

```text
src/
  model/        types, schema, migrations, validation, rules
  store/        the Zustand store and command history
  canvas/       SVG canvas, projections, gestures, toolbar, device art
  rack/         the Rack Designer: faceplates, power, cabling, exports
  tour/         the tours: steps as data, one card, samples
  sim/          the stress-test (blast radius) and uplink simulation
  io/           import parsers and export pipeline
  pictures/     the one way in for pictures: worker, checks, SVG drawing, storage
  persistence/  drafts, files, Web Locks, recovery
  input/        the keyboard router and pointer gesture machine
  lib/          IP/CIDR, CSV, geometry, layout, health, prefs
  ui/           shell, panels, inspector, dialogs, launch screen
e2e/            Playwright tests (dev server; other browsers use a bundled copy)
e2e-preview/    Playwright tests (production build)
scripts/        documentation media, screenshots, brand export, load measurement
docs/           user guide, file format, brand, catalog sources
deploy/         what a site with the app at /app/ needs at its root
public/         icons, manifest, service worker, link preview
```

## Deploying

NexMap builds to static files, so it hosts anywhere that serves them. Where it is served
from is one setting, read by `vite.config.ts`:

```bash
npm run build                     # for the root of a site: /
npm run build:app                 # for https://example.org/app/
NEXMAP_BASE=/tools/nexmap/ npm run build   # for any other folder
```

It reaches the page, the assets, the icons, the manifest, `theme-boot.js` and the service
worker. Names in IndexedDB and localStorage don't depend on it.

### nexmap.xyz

[nexmap.xyz](https://nexmap.xyz/) is a website with its own repository. It serves this app at
[nexmap.xyz/app/](https://nexmap.xyz/app/) from a release:

1. Set the version in `package.json` (`npm version --no-git-tag-version`) and give it a
   section in `CHANGELOG.md`. Check that the user guide covers everything in that section, put
   the version in `docs/guide/nav.json` and `docs/guide/index.md`, and take the pictures again
   (`npm run docs:tables`, `npm run docs:screenshots`; see
   [the user guide](../CONTRIBUTING.md#the-user-guide)). `npm test` checks the rest.
2. Push a tag with that version, such as `v0.7.0`. `.github/workflows/release.yml` checks it,
   builds for `/app/` and publishes a release with `nexmap-web-app.tar.gz` and `SHA256SUMS`.
3. The website takes that version by its checksum.

In the archive, `app/` is the build, and `deploy/` holds what belongs to the root of the site:

| File | Served as | For |
| --- | --- | --- |
| `deploy/root-sw.js` | `/sw.js` | Retires the service worker of the time when the app was at `/`. Must stay there for good |
| `deploy/root-boot.js` | `/root-boot.js`, loaded first in the home page | Sends installed apps that start at `/` on to `/app/`, and keeps offline use for people who had it |
| `deploy/app-headers` | rules in the site's `_headers` | Caching and security headers for `/app/` |

Both scripts explain themselves at the top. The site must also link to `/app/` with its last
slash, and send `/app` there.

Why it is done with care: people's projects are in this origin's IndexedDB, and their
browsers still have the old worker, which answers for the whole site.
`e2e-preview/move.spec.ts` follows such a person across the move, online and offline.

### A copy of your own

```bash
npm run deploy:check     # build + validate, no upload
npm run deploy:workers   # build + deploy to Cloudflare Workers
npm run deploy:pages     # build + deploy to Cloudflare Pages
```

Config is in `wrangler.toml` (assets only, no server code or storage). A missing file must
answer 404, not the page. Caching and security headers come from `public/_headers`.

## File format

`.nexmap` files are plain JSON. [FORMAT.md](FORMAT.md) documents the current
schema (v8), its history and the compatibility rules: older files migrate
forward, newer ones are refused rather than damaged.
