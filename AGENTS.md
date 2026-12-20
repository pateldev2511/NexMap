# Working on NexMap (people and coding agents)

NexMap is a local-first browser app. The one rule that outranks every other:
**no login, no cloud, no hidden upload.** Never add a request to another
origin, analytics, remote fonts or scripts. `src/lib/netguard.ts` and the
Content-Security-Policy enforce this in production.

## Where things are

- [`docs/DEVELOPING.md`](docs/DEVELOPING.md): scripts, architecture, layout.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): what a pull request needs.
- [`docs/FORMAT.md`](docs/FORMAT.md): the `.nexmap` file format.
- [`TODOS.md`](TODOS.md): the roadmap.

## Conventions

- Logic lives in pure modules (`src/model`, `src/sim`, `src/lib`, `src/io`,
  `src/rack/*.ts`) with a test file beside each. Components stay thin.
- Every edit to a design goes through a command in `src/store/commands.ts`,
  so it can be undone. Group related changes into one transaction.
- New fields on the file format are optional and additive. Anything else
  needs a schema version bump and a migration in `src/model/migrate.ts`.
- Text from a file is untrusted. Clamp lengths, escape on output, and never
  render it as HTML without `sanitizeHtml`.
- Checks warn; they don't block. Only a rule the user declared and enforced
  may refuse an edit.
- Say only what the model knows. NexMap has no routing tables or firewall
  rules, so results are worded as design checks, not simulations.
- Don't reformat files you aren't changing.

## Before you push

```bash
npm run lint && npm test && npm run build && npm run e2e && npm run e2e:preview
```

`npm run build` type-checks more strictly than an editor does
(`noUncheckedIndexedAccess`), so run it rather than trusting `tsc --noEmit`.
