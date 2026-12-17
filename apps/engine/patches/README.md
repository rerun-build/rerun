# Patches of the engine's CLI providers

The engine drives the Claude Code CLI and the Codex app-server through two AI SDK providers. Both are
patched with `pnpm patch`: the patch files live here and are listed in `pnpm.patchedDependencies` of the
root `package.json`.

A patch targets one exact version, so `apps/engine/package.json` declares each patched provider without a
caret (`"ai-sdk-provider-codex-cli": "1.3.1"`). A range would let an install pick a version the patch was
not written for, and the install would fail on it instead of the upgrade being a decision.

Every change in a patch carries a `// rerun patch:` comment in the patched file, so a patched line is easy to
find again in `node_modules/<package>/dist/`.

## `ai-sdk-provider-claude-code@3.5.3.patch`

Touches `dist/index.js` and `dist/index.cjs`, and the types `dist/index.d.ts`, `dist/index.d.cts`.

- **The person's turns and the model's turns go in blocks of their own.** The provider glued every
  consecutive text segment of the history into one block. The patch flushes the block whenever the
  segment switches side (a segment that starts with `Human: ` is the person, any other is the model).
  Why: the next turn then opens on the very blocks the previous turn sent, so the prompt cache of the
  Claude CLI reads them back instead of writing the whole history again (#1681).
  In the function that turns the prompt into the text blocks of the first message streamed to the CLI.
  Covered by `src/agents/claude-history-blocks.test.ts`.
- **`createCustomMcpServer` passes `alwaysLoad` on** to `createSdkMcpServer`, and its config type takes it.
  Why: the engine opens the CLI's tool search (`CLAUDE_TOOL_SEARCH`), so the servers of the coworker and
  of the Vault wait behind it instead of sending every schema on every call (RER-851); the bridge marks
  Rerun's own tools `alwaysLoad`, so they stay in every call. Covered by `src/agents/providers.test.ts`.
- **The usage of the turn goes out as it grows.** Each `message_start` of a model call (its input and
  cache) and each `message_delta` (its real output: the assistant message holds a placeholder) sends a
  `raw` part `{ rerunTurnUsage }`, the sum of the turn's calls in the shape of the `finish` usage; a
  sub-agent's calls are left out. Why: the usage only came with the CLI's `result`, so a turn stopped or
  failed before it counted nothing (RER-1087); the engine reads the part and drops it
  (`src/runtime/run/live-usage.ts`). Covered by `src/agents/claude-live-usage.test.ts`.

## `ai-sdk-provider-codex-cli@1.3.1.patch`

Touches `dist/index.js`, `dist/index.cjs` and the types `dist/index.d.ts`, `dist/index.d.cts`.

- **Reasoning effort `max` and `ultra`.** The `effort` enum of `appServerSettingsSchema`,
  `appServerProviderOptionsSchema` and `TurnStartParams` gains `max` and `ultra`. Why: the Codex
  app-server takes them on the models that offer them, and the engine sends them when a coworker picks
  Max or Ultra (`src/agents/reasoning.ts`, RER-427). Without it the provider refuses the setting.
- **Image generation is a tool call.** `mapTool` names an `imageGeneration` item `image_generation`.
  Why: the `image_gen` tool of a ChatGPT plan ends as that item; named, it reaches the stream as a tool
  call, and the engine turns its result into a file card (`src/agents/codex-images.ts`,
  `src/agents/codex-image-generation.test.ts`).
- **Unknown thread items are kept.** `threadItemSchema` becomes a union of the provider's discriminated
  union (plus an `imageGeneration` item) and a passthrough `{ type, id }` item. Why: an item type the
  union does not list failed the whole notification, so `item/started`, `item/completed` and even
  `turn/completed` were dropped and the run hung. Each Codex release may add item types; `mapTool`
  leaves the unknown ones alone.
- **Unknown error kinds are kept.** `codexErrorInfoSchema` also accepts a string and any object. Why: Codex
  adds error kinds with its releases (0.166 reports `model_not_found`); one the schema did not know failed
  the notification, the error and `turn/completed` were dropped and the run hung. The engine then reads
  that error (`src/runtime/provider-errors.test.ts`).
- **Usage counts the whole turn.** The `thread/tokenUsage/updated` handler reports the thread total less
  what the thread held before the turn, instead of `tokenUsage.last`. Why: a turn makes one model call
  per tool round and `last` is only the latest call, so the usage reported for a turn was
  too low. It falls back to `last` when the app-server sends no total. Covered by
  `src/agents/codex-app-server-live-usage.test.ts`.
- **The usage of the turn goes out as it grows.** Each usage update also sends a `raw` part
  `{ rerunTurnUsage }` with the usage of the turn so far, whatever `includeRawChunks` says. Why: a turn
  stopped or failed before its finish only sent an error, and what it spent was lost (RER-1087); the engine
  reads the part and drops it (`src/runtime/run/live-usage.ts`). Covered by
  `src/agents/codex-app-server-live-usage.test.ts`.
- **The app-server is closed through stdin, and `close()` waits for it.** Every place that kills the
  app-server (`close()`, the two teardown paths, the idle timeout) first ends its stdin, and `close()`
  resolves only once the process has exited. Why: a refused signal (`kill` failing with `EACCES`) left the
  app-server running with the writer lock of its thread; at the end of stdin it exits on its own, and the
  engine only resumes a thread once the previous app-server is gone (#253,
  `src/agents/codex-app-server-close.test.ts`).

## Regenerating a patch on a version change

The repository runs pnpm 8 (`packageManager` of the root `package.json`).

1. Open the new version for editing, clean:
   `pnpm patch ai-sdk-provider-codex-cli@<new version>`. pnpm prints a temporary folder with the
   package as published.
2. In that folder, re-apply every change listed above in `dist/index.js`, `dist/index.cjs` and, for Codex,
   the two `.d.ts` files. Each one may already be fixed upstream: read the new `dist/` first and drop the
   change that is no longer needed (and its line in this README). Keep the `// rerun patch:` comments.
3. `pnpm patch-commit <temporary folder>`. pnpm writes the patch file and adds the new key to
   `pnpm.patchedDependencies`. Move the file into `apps/engine/patches/` if pnpm wrote it elsewhere, point
   the entry of `pnpm.patchedDependencies` at it, and delete the entry and the file of the old version.
4. Set the exact new version, without a caret, in `apps/engine/package.json`, then `pnpm install` to
   refresh `pnpm-lock.yaml` (an unused patch fails the install).
5. Update the file name and the sections of this README, then run the tests named above:
   `pnpm --filter rerun-engine test -- src/agents src/runtime`.
