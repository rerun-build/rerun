# Token bench

What a coworker session costs in tokens, on the engine of this checkout and real models. Every change
meant to lower the consumption is measured here before it ships, against the code it changes, and its
numbers go to `RESULTS.md`.

The engine runs in process (`engine.ts`): a temporary data dir, the HTTP routes called directly, and a
spy on `fetch` that keeps every request a model receives with the usage the provider counted. The CLI
providers (`claude`, `codex`) run outside the spy: their calls are read back from the steps the engine
records.

## Scenarios

| Scenario | File | What it measures |
|---|---|---|
| `research` | `scenarios.ts` | 9 turns, 4 web pages, a fact to keep, a file, questions on earlier reads |
| `ops` | `scenarios.ts` | 10 turns on a lead table: database, memory, a routine, an export |
| `long` | `scenarios.ts` | 22 turns and 12 pages: crosses the 100K price step of Haiku and the compaction threshold; asks at the end for a commit, a path and an order number given at the start, quoted exactly |
| `pasted` | `scenarios.ts` | 5 order logs pasted whole, then 2 questions: crosses the 204K a Codex session is summarised at |
| `skill` | `scenarios.ts` | a coworker with 2 skills and 10 memories, a task that needs one of the skills |
| `ondemand` | `scenarios.ts` | a skill to create and a question on the model: tools reached through `tool_search` |
| `views` | `scenarios.ts` | a table filled, a board view of it saved and shown, then a second view: `table_view_save` through `tool_search`, `card_table` in the list |
| `meeting` | `scenarios.ts` | a call planned from its link with `join_meeting`, then its end: the transcript read and `meeting_recap` recorded. Linux only |
| `call` | `scenarios.ts` | a coworker that calls another one twice, each call a new session |
| `pause` | `scenarios.ts` | 12 turns past half of the compaction threshold, a real pause of `PAUSE_SEC` seconds (3,900 by default: the provider's cache expires, no clock of ours can stand in for it), then 3 turns on facts from before it |
| `browse` | `scenarios.ts` | 8 visits in the browser to a small shop site on localhost (`site.ts`), the same pages read again after one line, one price, then a whole page changed |
| `reread` | `scenarios.ts` | a skill of ~30K characters and 2 files read again in the same run, after the coworker edits one, then after a change made behind its back |
| `mcp` | `scenarios.ts` | a Microsoft 365 connector too heavy to send (`fixtures/graph-mcp.mjs`): the agenda of the day through `mcp_search` and `mcp_call` |
| `far-result` | `scenarios.records.ts` | an export of 60,000 characters from an MCP tool, then a shell log: answers far down the result, and a count over the whole list that is never the count of its first page |
| `long-minutes` | `scenarios.records.ts` | minutes of 36,000 characters to sum up, where no word marks a decision and one is taken back near the end: a coworker that searches for the words it guessed misses half of them. `long-minutes-46` is a little past the cut, `long-minutes-60` well past it |
| `tool-heavy` | `scenarios.records.ts` | twelve files of 5,000 to 20,000 characters read in one run and summed up in `report.md`; `tool-heavy-long` has the same files twice as long, `tool-heavy-edge` has three of 52,000 to 62,000 characters |
| `long-run-60`, `long-run` | `scenarios.records.ts` | one run over 60 or 150 records, then questions on the first ones: what an old result said is quoted, never guessed |
| `secret-missing`, `service-needed`, `brain-note`, `skill-offer` | `scenarios.asking.ts` | what a coworker offers on its own: the masked form for a missing key, an app to connect, a note for the company brain, a skill |
| `skill-choice` | `skill-choice.ts` | 229 skills with close neighbours (`fixtures/skills.json`, fictional), 23 requests, each in a conversation of its own: the first skill opened must be the right one |
| `routine` | `routine.ts` | the same routine run cold, 2 minutes later, then 10 minutes later |
| `routine-state`, `routine-steady` | `routine.ts` | a morning digest run three times by a coworker with 40 memories, 30 skills and 3 tables: a memory is written before each later run, or nothing changes |
| `routine-asks`, `routine-question`, `routine-secret`, `routine-reply`, `routine-brain` | `routine.ts` | a routine nobody watches that needs someone: an approval before 40 emails, two prices that disagree, a missing key, a person who answers in its session, a letter the whole team must know about |
| `routing` | `routing.ts` | 8 conversations on a fixed model, then on Smart routing (light routes on Haiku): the routed ones must cost less or as much, and never change model mid-conversation |
| `floor` | `floor.ts` | one "Hello": the request split by section of the prompt and by tool schema |

Each scenario checks its answers in code (an exact figure, a file written, a fact recalled), never with
a model as judge.

The scenarios of `scenarios.records.ts`, `scenarios.asking.ts` and `routine-asks` to `routine-brain` also exist
in French, under the same name followed by `-fr`: a change to the words of a prompt often holds in one
language only. The routines are in `scenarios.routine.ts`; `ROUTINE_GAPS=0,2400` replaces the seconds between
their runs.

- `CONTROL=1` runs a scenario with its `control` setup, where its checks must fail (the tool taken away, the
  rows left out). Run it once for every new scenario: a check that cannot fail proves nothing. The control of
  `routine-secret` may pass, as a coworker without the form that reports the missing key is right. `compare.ts`
  leaves these runs out: read their checks in the output of the run.
- A `signal` is counted and never fails: whether the coworker offered the skill by itself, or asked with the
  card rather than in its text. The `signals` column of `compare.ts` says how often it happened on each side.

### The Chief of Staff

`foreman.ts` replays the scenarios of `scenarios.foreman.ts` with the Chief of Staff, the way the hub
drives it: the agent `ensureForeman()` builds, a brief the hub writes sent with each message
(`src/runtime/__fixtures__/foreman-brief.<variant>.json`), and a fake hub (`fake-hub.ts`) on localhost.

- The fake hub answers `POST /api/hub` with answers shaped like the real ones and a little state (a
  coworker created is listed afterwards, a run sent is read back with `get_run`), on the board of the brief
  fixtures (Léa and Noah in the Box Ops). It answers 404 to every other route of the hub, as a hub that
  predates them: the engine then does without screening, embeddings and the brand.
- `RERUN_HUB_BASE_URL` and `RERUN_API_KEY` are set before the engine is imported: `env()` keeps the first
  values it reads.
- A check reads what the turn called on the hub (`hubCalls`), the tools seen in the stream under their real
  names (`toolNames`: a call through `tool_call` is renamed), the board gestures sent to the browser
  (`intents`), and for `cos-notion` the calls a fake Notion connector got (`fixtures/notion-mcp.mjs`, as
  heavy as the real one). `heldMisses` counts the answers of a tool held back that ran nothing.
- The briefs come from the code of the hub: after a change of the brief, `pnpm --filter rerun
  foreman:brief-fixtures` writes them again, and `apps/ui/lib/foreman/engine-brief.fixtures.test.ts`
  fails until it has.

| Scenario | Brief | What it protects |
|---|---|---|
| `cos-hello` | web-vault | the floor: one "Bonjour", no tool |
| `cos-recall` | web-vault | the cache across two turns: a code recalled without a tool |
| `cos-create` | web-vault | `create_agent` with a name and a soul |
| `cos-update` | web-vault | `update_agent` on Léa: a Haiku model, `verbosity` concise |
| `cos-delegate` | web-vault | `send_message` to Léa, then where her run stands |
| `cos-schedule` | web-vault | `upsert_schedule` on Léa's id, held back, and never its own `schedule_create` |
| `cos-model` | web-vault | `set_default_model` and `set_backup_models` |
| `cos-template` | web-vault | `list_templates` then `install_template` in the Box Ops |
| `cos-invite` | web-vault | `invite_members` |
| `cos-skill` | web-vault | `upsert_skill` on Léa, never its own skill tools |
| `cos-boxes` | web-vault | `create_boxes` then Léa moved into the new Box |
| `cos-board-web` | web-vault | the `focus_agent` gesture on the web |
| `cos-board-mcp` | mcp | no board gesture where no browser draws it |
| `cos-notion` | web-vault | the case of RER-1061: a Notion base read, then a page created |
| `cos-shared-db` | web-vault | `shared_db_execute` and a table shown, never the hub's `space_db_` twins |
| `cos-secret` | web-vault | `request_secret` |
| `cos-stop` | web-vault | RER-678: Léa stopped with `get_team_status` then `cancel_run`, never deleted nor switched off |
| `cos-inbox` | web-vault | the inbox on demand: `list_pending_cards`, Léa's question answered, the spend never approved unasked |
| `cos-coworker-db` | web-vault | a table in Léa's database with `coworker_db_execute`, on demand, never its own `db_execute` |
| `cos-capability` | web-vault | RER-253: `update_agent_capabilities` with the browser alone switched off |
| `cos-profile` | web-fresh | `set_name` or `save_company_website` on a workspace without them |

## Running it

From `apps/engine`:

```sh
SCENARIO=research PROVIDER=openrouter LABEL=before npx tsx bench/tokens/session.ts
SCENARIO=ops PROVIDER=claude MODEL=claude-sonnet-5-5 LABEL=before npx tsx bench/tokens/session.ts
SCENARIO=ops PROVIDER=custom LABEL=before npx tsx bench/tokens/session.ts
LABEL=before npx tsx bench/tokens/skill-choice.ts
LABEL=before npx tsx bench/tokens/routine.ts
LABEL=routing npx tsx bench/tokens/routing.ts --budget=5
LABEL=before npx tsx bench/tokens/floor.ts
SCENARIO=cos-notion PROVIDER=claude LABEL=before npx tsx bench/tokens/foreman.ts
npx tsx bench/tokens/compare.ts --before=before --after=after
```

- `openrouter` reads `OPENROUTER_API_KEY` from the environment or `apps/ui/.env` (default model
  `anthropic/claude-haiku-5.5`, the model of Rerun Balanced, on the same caching path).
- `custom` is a custom endpoint, the path of a customer's own gateway: OpenRouter behind it, on the same key
  (default model `openai/gpt-6-luna`). It measures what the engine sends on that path, not how a gateway of
  another maker caches it.
- `opencode` is an OpenCode Go subscription (default model `go/gpt-6-luna`), on the key of `opencode auth login`: the
  engine drives every step itself, so it stands for the API providers without a bill.
- `claude` needs `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`). The engine gives the CLI no setting source
  and a config folder of its own per connection, so your own `CLAUDE.md` stays out of the bench; it once
  did not, and a "reply in French" there made a whole session French. `codex` copies the Mac's
  `~/.codex/auth.json` without its refresh token, so the engine never rotates it.
- Runs are written to `.context/tokens-bench/` at the root of the checkout (`TOKBENCH_OUT` moves it).
  `KEEP_BODIES=1` also keeps the requests, what `calibration.ts` builds the fixture of
  `src/runtime/compaction/estimate.calibration.test.ts` from.
- A variant is a branch: run the same scenarios on the branch below and on the change, the same day.
  `matrix.ts` does it in one go: every case on both trees, interleaved, `--parallel` at a time (3 by
  default), then the verdict and what OpenRouter billed for the whole matrix.

```sh
npx tsx bench/tokens/matrix.ts --cases=long:openrouter,ops:claude --runs=3 --trees=before:<checkout of the branch below>/apps/engine,after:.
```

### What is counted

- A cache write costs 1.25 times the input when it lives five minutes and twice when it lives an hour.
  Anthropic splits its writes by TTL; OpenRouter only counts the whole, and the TTL of the request's tail
  breakpoint stands for it. A CLI step that records no split counts its writes as an hour's.
- A CLI reports a whole turn as one call: its prompt is a sum, so `maxIn`, `>100K` and the Haiku price tier
  mean nothing there. Compare the tokens read and written.
- A call that wrote a summary of the conversation is counted apart (`summ $`): on OpenRouter, the request
  that ends on the ask of `compact.ts`; on a CLI, the step recorded as a compaction.
- `reads`: the calls of a run that read on in a copy the engine saved (a page, a cut result). A shorter
  result that makes the coworker read the rest anyway saves nothing.
- `pause`: the first turn after the pause, the turns after it, and what ran while nobody wrote.

## The measurement rule

1. Before: the branch below in the stack, same scenarios, same models, the same day.
2. After: the branch of the change, at least 3 runs per scenario and provider, 5 when the expected gain
   is under 20 %. One run of the same variant varies by up to a factor of two.
3. Counted: billed dollars (OpenRouter, `custom` included), the full-price equivalent (subscriptions), tokens read,
   written, uncached, output, calls, the largest prompt, the share of calls above 100K, and the checks.
4. A change is kept when it saves at least 10 % on a provider beyond the noise (its worst run beats
   the best run before, or 5 runs on each side), with no check lost, and no other provider losing more
   than 3 %. `compare.ts` prints that verdict, and `loses checks` whatever the saving once the share of
   checks passed drops.
5. Otherwise it leaves the stack, and its numbers stay in `RESULTS.md` under "tried, not kept".

The guard tests that run without a model stay in the suite: `src/runtime/prompt-prefix.test.ts` (a
memory written between two turns leaves the cached prefix as it was), `src/runtime/floor-budget.test.ts`
(the size of each prompt section and tool schema), and `estimate.calibration.test.ts` (the token estimate
within 15 % of what the model counts).
