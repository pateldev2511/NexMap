# Contributing to NexMap

Thanks for your interest. NexMap is a **local-first** network diagram designer:
no login, no backend, and **no byte of project data ever leaves the user's
machine**. This repository is the web app; the desktop app is a separate program at
[NetBlueprints/nexmap](https://github.com/NetBlueprints/nexmap). The guarantee
shapes how we accept changes — please read the invariant below before opening a PR.

## The local-first invariant (non-negotiable)

NexMap must never make a network request for application or project data.

- The app is enforced at runtime by a network tripwire (`src/lib/netguard.ts`)
  that throws on any non-same-origin `fetch` / `XMLHttpRequest` / `WebSocket` /
  `EventSource` / `sendBeacon` in production, and declared by a strict
  Content-Security-Policy (`src/lib/csp.ts`).
- Do **not** add analytics, telemetry, remote fonts/scripts/images, crash
  reporters, "cloud sync", or any call to an external origin. Such a PR will be
  declined (and would trip the guard at runtime anyway).
- Imports come from files the user picks; exports are local downloads. Keep it
  that way.

## Development

Requires Node 22+. [`docs/DEVELOPING.md`](docs/DEVELOPING.md) has every
script, the architecture and the project layout.

```bash
npm install
npm run dev         # Vite dev server, http://localhost:5173
```

The dev server intentionally disables the CSP meta, the netguard and the
service worker so Vite HMR works. To exercise the real local-first enforcement
and offline support, run a production build (`npm run build && npm run preview`)
and `npm run e2e:preview`.

## Before you open a PR

Run the same gates CI runs — all must pass:

```bash
npm run lint && npm test && npm run build && npm run e2e && npm run e2e:preview
```

- Add or update tests for any logic change (we prefer too many tests to too few).
- Something about files, clipboard, pointers, touch or storage? Browsers differ there: run
  [the tests in Firefox and WebKit](docs/DEVELOPING.md#firefox-safari-and-phones) too. CI does.
- Keep the diff focused; one logical change per PR.
- Match the existing code style — Prettier + ESLint are configured
  (`npm run format` applies Prettier).
- **Whatever is live is documented.** Update [the user guide](#the-user-guide) in the same
  pull request as the feature.
- Update `CHANGELOG.md` under `## [Unreleased]` for user-facing changes. People read it in the app after an update
  (**What's new**), so write for them, and put what was wrong and is right now under `### Fixed`: it gets a tab of its own.

## Project layout

See [`docs/DEVELOPING.md`](docs/DEVELOPING.md#project-layout). In short:
`model/` (types, schema, validation), `store/` (Zustand + command history),
`canvas/` (SVG rendering, projections), `rack/` (Rack Designer), `io/`
(import/export), `persistence/` (IndexedDB / File System Access / Web Locks),
`ui/`, `lib/`.

## The user guide

[`docs/guide/`](docs/guide/index.md) covers everything the app can do, and the website
publishes it. A change to what people see, press, import, export or read in a message
includes the change to the guide.

- `src/docs/guide.test.tsx` runs with `npm test`. It takes the commands, menus, settings,
  formats, checks, rules and so on from the app, and fails when the guide doesn't mention one
  by its shown name. The message says which page to edit. If you add a new list to the app,
  add it to that test.
- The large tables are made from the code. After changing devices, rack gear, models,
  templates, spreadsheet columns, label stock or shortcuts, run `npm run docs:tables`.
- With `npm run dev` running, `npm run docs:screenshots` takes the pictures again, in light
  and dark. Look at each one, and commit those that changed.
- A new page needs an entry in `docs/guide/nav.json`.
- Write plain English with British spelling, in short sentences, for someone who has never
  seen the app. Check every statement in the running app. Use invented names.
- Markdown only: no HTML except `<picture>` for light and dark pictures, and `<kbd>`.

## Commit messages

Conventional-ish prefixes are appreciated: `feat:`, `fix:`, `docs:`, `chore:`,
`test:`, `refactor:`. Keep the subject under ~72 chars.

## Reporting bugs / proposing features

Use the issue templates under `.github/ISSUE_TEMPLATE`. For security, see
[`SECURITY.md`](SECURITY.md) — do not open a public issue for vulnerabilities.
