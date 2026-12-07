# @rerun/contracts

The types, zod schemas and small pure helpers that more than one side of Rerun has to agree on: an
agent and its capabilities, a chat message and its cards, a run, a schedule, a trigger, a template,
the plans and prices (`src/billing.ts`), the API the mobile app calls, and generic helpers such as
`sleep`, the message of an error or the name of a tool part. One file per domain under `src/`, all re-exported by `src/index.ts`.

## The mobile API

`src/mobile-api.ts` lists every call the mobile app makes to the hub, from every build still allowed
to run: its method, its path, its body, its query, what it answers and the failures the app tells
apart (`HubEndpoint`, `src/hub-endpoint.ts`). A build keeps the schemas it was compiled with for as
long as it is installed, so an entry is a promise to every build in the stores: add to it, never
change what an entry accepts or answers in a way a shipped build cannot read.

## Who imports it

`apps/engine`, `apps/ui`, `apps/mobile`, `apps/desktop-app` and `packages/ui`. A change here is a
change to every one of them: rename or drop an export only with all its callers in the same pull
request.

## Build

It is the only package that ships compiled: the others import `dist/`, not `src/`.

```bash
pnpm build:contracts                       # from the root, once after install and after every change
pnpm --filter @rerun/contracts dev         # tsc --watch while you work on it
pnpm --filter @rerun/contracts clean       # drop dist/
```

The Docker image of the hub, the EAS builds (`eas-build-post-install`), `pnpm typecheck`, `pnpm dev:ui`,
`pnpm dev:engine` and `pnpm dev:desktop` build it themselves.

## Entries

`@rerun/contracts` exports everything. Two subpaths hold what not every side should load:

- `@rerun/contracts/browser`: code that reads `document` or `window` (consent, session hint, ad pixels,
  the shared cookies).
- `@rerun/contracts/display`: what the web app and the mobile app show the same way (tool labels, the
  copy of a failed run, the scroll cue, the team's empty state).

A new subpath is a file of `src/` re-exporting its modules, plus its line in `exports` of `package.json`.

## Tests

The package has no test runner of its own: its `*.test.ts` (prices, credits, white label tiers, paid
data quotes) run with the hub's suite, `pnpm --filter rerun exec vitest run ../../packages/contracts/src`.
`src/dist.test.ts` fails when `dist/` no longer exports what `src/` does: run `pnpm build:contracts`.

## Rules

- No dependency on a runtime: no Node, React, Next or Supabase import, only `zod`. The same file runs in
  the engine, the browser, the phone and Electron.
- Relative imports end in `.js` (`from './board.js'`): the package is ESM compiled by `tsc`.
- Before writing a generic helper anywhere in the monorepo, look for it here first, and move a helper
  here once a second package needs it (root `CLAUDE.md`, "Shared helpers").
- Work started and never awaited goes through `bestEffort(promise, label, context)` (`src/best-effort.ts`),
  never a bare `.catch(() => {})`: its failure lands in the engine's log, or in the hub's log and
  PostHog (`apps/ui/instrumentation.ts`). An awaited one whose failure changes nothing reports it with
  `.catch(err => reportBestEffortFailure(err, label))`.
