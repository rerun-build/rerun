# Token bench results

One line per step of the stack that lowered what a coworker session costs (06/12/2026), each measured
against the step below it, the same day, with `compare.ts`. Cost: billed dollars on OpenRouter, the
full-price equivalent on a subscription (`claude`, `codex`). `(n)` is the number of runs. Verdict as
in README.md: keep = at least 10 % beyond the noise with no check lost.

## From the base to the last step

Last step: the top of the stack (p9, the reply language), measured on 07/12/2026. Sonnet ran with an empty
`CLAUDE_CONFIG_DIR` (see README.md).

| Scenario | Provider | Base | Last step | Change |
|---|---|---|---|---|
| long (21 turns) | Haiku 5.5, OpenRouter | 2.861 $ (3) | 0.100 $ (1) | -97 % |
| long (21 turns) | Sonnet 5.5, Claude CLI | 1.831 $ (2) | 1.174 $ (1) | -36 % |
| research | Haiku 5.5, OpenRouter | 0.216 $ (4) | 0.043 $ (2) | -80 % |
| research | GPT-6 Luna, OpenRouter | 0.050 $ (3) | 0.029 $ (3) | -42 % |
| research | Sonnet 5.5, Claude CLI | 0.910 $ (3) | 0.715 $ (2) | -21 % |
| ops | Haiku 5.5, OpenRouter | 0.037 $ (3) | 0.027 $ (2) | -27 % |
| ops | GPT-6 Luna, OpenRouter | 0.028 $ (9) | 0.016 $ (12) | -42 % |
| ops | Sonnet 5.5, Claude CLI | 0.611 $ (6) | 0.278 $ (3) | -55 % |
| ops | gpt-5.6-terra, Codex | 0.287 $ (3) | 0.244 $ (3) | -15 % |
| routine x3 | Haiku 5.5, OpenRouter | 0.035 $ (1) | 0.025 $ (1) | -28 % |
| call | Haiku 5.5, OpenRouter | 0.0092 $ (3) | 0.0086 $ (3) | -7 % |

The long scenario on Haiku grew to 262K tokens without a summary and spent 34 % of its calls past the
100K price step; it now stays under 87K with no call past it, and answers every check. Codex and the
routine come from the step below the top (p8 with the Codex thread step, which changes nothing on these
paths): the top was not run on them.

## Step by step

Steps: p0 bench, p1 real tokens, p2 run summary kept, p3 price step, p4 five-minute tail cache,
p5 workspace state in the turn, p6 Claude CLI blocks, p7 lighter floor, p8 tool results, p9 reply language.

| step | scenario | provider | before $ (n) | after $ (n) | change | checks before → after | verdict |
|---|---|---|---|---|---|---|---|
| p0 → p1 | long | openrouter:claude-haiku-5.5 | 2.8608 (3) | 1.1717 (5) | -59.0 % | 15/15 → 25/25 | keep |
| p1 → p2 | long | openrouter:claude-haiku-5.5 | 1.1717 (5) | 0.9830 (5) | -16.1 % | 25/25 → 25/25 | keep |
| p2 → p3 | long | openrouter:claude-haiku-5.5 | 0.9830 (5) | 0.2398 (3) | -75.6 % | 25/25 → 15/15 | keep |
| p3 → p4 | routine | claude:claude-sonnet-5-5 | 0.6416 (2) | 0.6372 (2) | -0.7 % | 0/0 → 0/0 | not proven |
| p3 → p4 | routine | openrouter:claude-haiku-5.5 | 0.0354 (3) | 0.0270 (3) | -23.8 % | 0/0 → 0/0 | keep |
| p4 → p5 | ops | claude:claude-sonnet-5-5 | 0.6244 (2) | 0.5133 (2) | -17.8 % | 6/6 → 6/6 | keep |
| p4 → p5 | ops | codex:gpt-5.6-terra | 0.2991 (3) | 0.2647 (3) | -11.5 % | 7/9 → 9/9 | keep |
| p4 → p5 | ops | openrouter:claude-haiku-5.5 | 0.0367 (3) | 0.0310 (3) | -15.4 % | 9/9 → 9/9 | keep |
| p4 → p5 | ops | openrouter:gpt-6-luna | 0.0290 (2) | 0.0179 (2) | -38.3 % | 4/6 → 6/6 | keep |
| p4 → p5 | research | claude:claude-sonnet-5-5 | 0.9555 (2) | 0.9388 (2) | -1.7 % | 10/10 → 10/10 | not proven |
| p4 → p5 | research | openrouter:gpt-6-luna | 0.0464 (3) | 0.0261 (3) | -43.7 % | 15/15 → 15/15 | keep |
| p4 → p5 | research | openrouter:claude-haiku-5.5 | 0.0579 (3) | 0.0532 (3) | -8.2 % | 15/15 → 15/15 | not proven |
| p4 → p5 | skill | openrouter:claude-haiku-5.5 | 0.0231 (3) | 0.0185 (3) | -19.9 % | 6/6 → 6/6 | keep |
| p5 → p6 | ops | claude:claude-sonnet-5-5 | 0.5133 (2) | 0.3074 (4) | -40.1 % | 6/6 → 12/12 | keep |
| p5 → p6 | ops | codex:gpt-5.6-terra | 0.2647 (3) | 0.2353 (3) | -11.1 % | 9/9 → 9/9 | keep |
| p5 → p6 | ops | openrouter:claude-haiku-5.5 | 0.0310 (3) | 0.0307 (3) | -1.1 % | 9/9 → 9/9 | not proven |
| p5 → p6 | ops | openrouter:gpt-6-luna | 0.0179 (2) | 0.0205 (2) | 14.8 % | 6/6 → 6/6 | loses |
| p5 → p6 | research | claude:claude-sonnet-5-5 | 0.9388 (2) | 0.8461 (2) | -9.9 % | 10/10 → 10/10 | not proven |
| p6 → p7 | call | claude:claude-sonnet-5-5 | 0.0873 (2) | 0.0781 (2) | -10.6 % | 4/4 → 4/4 | keep |
| p6 → p7 | call | openrouter:claude-haiku-5.5 | 0.0095 (3) | 0.0097 (3) | 2.6 % | 6/6 → 6/6 | not proven |
| p6 → p7 | floor | openrouter:claude-haiku-5.5 | 0.0073 (1) | 0.0063 (1) | -13.7 % | 0/0 → 0/0 | keep |
| p6 → p7 | ondemand | openrouter:claude-haiku-5.5 | 0.0096 (3) | 0.0096 (3) | 0.6 % | 6/6 → 6/6 | not proven |
| p6 → p7 | ondemand | openrouter:gpt-6-luna | 0.0035 (2) | 0.0036 (2) | 3.6 % | 4/4 → 4/4 | loses |
| p6 → p7 | ops | claude:claude-sonnet-5-5 | 0.3074 (4) | 0.3038 (4) | -1.2 % | 12/12 → 12/12 | not proven |
| p6 → p7 | ops | codex:gpt-5.6-terra | 0.2353 (3) | 0.2411 (3) | 2.5 % | 9/9 → 7/9 | not proven |
| p6 → p7 | ops | openrouter:claude-haiku-5.5 | 0.0307 (3) | 0.0279 (3) | -8.9 % | 9/9 → 9/9 | not proven |
| p6 → p7 | ops | openrouter:gpt-6-luna | 0.0205 (2) | 0.0159 (2) | -22.8 % | 6/6 → 6/6 | keep |
| p6 → p7 | routine | openrouter:claude-haiku-5.5 | 0.0285 (3) | 0.0262 (3) | -8.2 % | 0/0 → 0/0 | not proven |
| p7 → p8 | long | openrouter:claude-haiku-5.5 | 0.1368 (2) | 0.1015 (2) | -25.8 % | 10/10 → 10/10 | keep |
| p7 → p8 | research | openrouter:gpt-6-luna | 0.0249 (2) | 0.0238 (2) | -4.4 % | 10/10 → 10/10 | not proven |
| p7 → p8 | research | openrouter:claude-haiku-5.5 | 0.0538 (3) | 0.0366 (3) | -31.8 % | 15/15 → 15/15 | keep |
| p8 → p9 | ops | openrouter:claude-haiku-5.5 | 0.0290 (2) | 0.0268 (2) | -7.6 % | 6/6 → 6/6 | quality step |
| p8 → p9 | research | openrouter:claude-haiku-5.5 | 0.0382 (2) | 0.0432 (2) | 13.1 % | 10/10 → 10/10 | quality step |
| p8 → p9 | research | openrouter:gpt-6-luna | 0.0308 (4) | 0.0291 (3) | -5.5 % | 20/20 → 15/15 | quality step |
| p8 → p9 | ops | claude:claude-sonnet-5-5 | 0.2961 (1) | 0.2786 (3) | -5.9 % | 3/3 → 9/9 | quality step |

Notes on the lines marked "loses" or "not proven":

- p4 → p5, routine (cold, then 2 minutes later) on Haiku: +9 % (0.0218 $ against 0.0200 $, n=3) when the
  state rode in the turn of every routine run, each its own session. A run nobody waits on now keeps
  it in the system prompt, read back from the cache by the next run: 0.0212 $ (0.0200 to 0.0223, n=3),
  within the noise. On Sonnet through the CLI it was -2.4 % (n=2).
- p5 → p6, ops on Luna (+14.8 %, n=2): p6 changes only the Claude CLI path; Luna never runs it. Noise.
- p6 → p7, ondemand on Luna (+3.6 %, n=2): 0.0001 $ on a run of 0.0035 $. Codex ops: the two checks
  lost are the run where Codex skipped marking leads 2 and 4, a failure the base shows too.
- p7 also cuts the floor of every new session: 94,600 → 79,300 characters of prompt and schemas
  (`floor-budget.test.ts`), 6,300 of them the paid data rules, which only go where paid data is offered.
- p9 fixes the language of the answers, not their cost. With the state of the workspace after the
  user's words (p5 to p8), the last thing a model read before answering was that state: its time zone
  (Europe/Paris) and the Breton places of the soul. GPT-6 Luna answered the English research scenario in
  French on 11 of 36 turns (3 runs of 4); with the state before the words, 0 of 27 (0 of 3). On the ops
  scenario Luna switches to French now and then before the stack too (1 run of 9 at the base, 3 of 12 at
  p9): a habit of that model on that scenario, not of the stack. Sonnet and Haiku: no French turn. The
  Haiku research line (+13 %) is the spread of two runs on each side.

## MCP tools on demand (RER-867, 09/12/2026)

`mcp_search` used to return the input schema of every tool a search by words found. It now returns the
name and the first line of their descriptions, and a schema only for the tools asked for by their exact
name. Scenario `mcp`: the agenda of the day on a Microsoft 365 connector as heavy as the real ones
(`fixtures/graph-mcp.mjs`, 46 tools), measured on the step below and on the change, the same day.

| scenario | provider | before $ (n) | after $ (n) | change | checks before → after | verdict |
|---|---|---|---|---|---|---|
| mcp | openrouter:claude-haiku-5.5 | 0.0104 (3) | 0.0078 (3) | -25.1 % | 3/3 → 3/3 | keep |
| mcp | openrouter:gpt-6.2-sol | 0.0669 (3) | 0.0568 (3) | -15.1 % | 3/3 → 3/3 | keep |

- The result of a search by words went from about 25,000 characters to 1,672. Every run then asked for
  the one tool it ran by its exact name (2,733 characters with its schema) and called it right the first time.
- The largest prompt fell from 44.7K to 32.8K tokens on Haiku and from 23.6K to 19.0K on GPT-6.2 Sol,
  even though GPT-6.2 Sol now makes one more call (the search by name). The scenario is a single question; a
  run that goes on for many steps after its search carries the old 25,000 characters on every one of
  them, and saves more.

## A summary starts a new Codex thread (RER-954, 10/12/2026)

A Codex session resumed its thread after a summary: the thread replayed its whole history and never read
the summary. A customer's coworker paid five summaries in production while its context kept climbing to
446K, read 3 to 10 times per message. The summary now drops the thread, and the turn starts a new one from
the summary and the last messages. Scenario `pasted`: five parts of an order log pasted whole (40K tokens
each), then two questions, on the Codex subscription (`gpt-5.6-terra`), before and after, the same day.

| turn | before: context | after: context |
|---|---|---|
| 4, the last part pasted | 221.0K | 221.0K |
| 5, summary then question | 223.6K | 22.8K |
| 6, question | 223.6K | 22.9K |

| scenario | provider | before $ (n) | after $ (n) | change | tokens read | checks before → after | verdict |
|---|---|---|---|---|---|---|---|
| pasted | codex:gpt-5.6-terra | 0.6647 (1) | 0.6106 (1) | -8.1 % | 1.56M → 0.96M (-39 %) | 2/2 → 2/2 | kept, see below |

- Kept on one run each side, against the measurement rule: the effect is not a spread but a switch. Each
  turn after the summary reads 23K instead of 224K (-90 %), on every turn that follows, so the saving
  grows with the length of the conversation; this scenario stops two turns after the summary.
- The dollar figure moves less than the tokens: it counts a cached read at a tenth, and the new thread
  reads its prompt once without the cache (uncached 412K before, 431K after).
- `longer` never reached the 204K Codex is summarised at (its pages go back as pointers), which is why
  this step was left out of the stack of 07/12.

## The Chief of Staff (RER-1061, 12/12/2026)

A Chief of Staff on a Claude subscription read 62K tokens for a "Bonjour" and 451K for a task in Notion: every
call carried 109 tools (108K characters of schemas) and a 48K-character prompt. Measured with `foreman.ts` on
the 17 scenarios of `scenarios.foreman.ts`, from the base (`cos-base`) to the last step of the stack (the
groups on demand), the same day: Sonnet 5.5 on the Claude CLI 5 runs a side, Haiku 5.5 on OpenRouter 3. Input
tokens of the whole conversation, every model call added, cache reads included.

| scenario | provider | before tokens (n) | after tokens (n) | change | calls b→a | tools b→a | checks b→a | held misses |
|---|---|---|---|---|---|---|---|---|
| cos-board-mcp | claude | 115,532 (5) | 85,543 (5) | -26.0 % beyond noise | 1.0 → 1.0 | 1.8 → 1.0 | 5/10 → 10/10 | 0 |
| cos-board-mcp | openrouter | 115,003 (3) | 85,234 (3) | -25.9 % beyond noise | 2.0 → 2.0 | 2.0 → 1.0 | 3/6 → 6/6 | 0 |
| cos-board-web | claude | 116,230 (5) | 91,372 (5) | -21.4 % beyond noise | 1.0 → 1.0 | 1.2 → 1.0 | 5/5 → 5/5 | 0 |
| cos-board-web | openrouter | 115,769 (3) | 91,158 (3) | -21.3 % beyond noise | 2.0 → 2.0 | 2.0 → 1.7 | 3/3 → 3/3 | 0 |
| cos-boxes | claude | 256,593 (5) | 240,304 (5) | -6.3 %  | 1.0 → 1.0 | 3.6 → 4.2 | 10/10 → 10/10 | 0 |
| cos-boxes | openrouter | 212,704 (3) | 266,735 (3) | +25.4 %  | 3.7 → 5.7 | 3.3 → 4.7 | 6/6 → 6/6 | 1 |
| cos-create | claude | 225,437 (5) | 178,265 (5) | -20.9 %  | 1.0 → 1.0 | 3.2 → 3.2 | 5/5 → 5/5 | 0 |
| cos-create | openrouter | 547,257 (3) | 767,661 (3) | +40.3 %  | 9.0 → 15.3 | 13.7 → 19.7 | 3/3 → 3/3 | 0 |
| cos-delegate | claude | 222,793 (5) | 156,801 (5) | -29.6 %  | 1.0 → 1.0 | 3.8 → 3.4 | 10/10 → 10/10 | 0 |
| cos-delegate | openrouter | 175,468 (3) | 138,586 (3) | -21.0 % beyond noise | 3.7 → 3.7 | 3.0 → 3.0 | 6/6 → 6/6 | 0 |
| cos-hello | claude | 58,030 (5) | 45,611 (5) | -21.4 % beyond noise | 1.0 → 1.0 | 0.0 → 0.0 | 10/10 → 10/10 | 0 |
| cos-hello | openrouter | 58,118 (3) | 45,812 (3) | -21.2 % beyond noise | 1.3 → 1.3 | 0.0 → 0.0 | 6/6 → 6/6 | 0 |
| cos-invite | claude | 116,197 (5) | 137,919 (5) | +18.7 %  | 1.0 → 1.0 | 1.0 → 2.0 | 5/5 → 5/5 | 0 |
| cos-invite | openrouter | 116,316 (3) | 137,461 (3) | +18.2 %  | 2.7 → 3.0 | 1.0 → 2.0 | 3/3 → 3/3 | 0 |
| cos-model | claude | 174,922 (5) | 196,137 (5) | +12.1 %  | 1.0 → 1.0 | 3.0 → 4.2 | 10/10 → 10/10 | 0 |
| cos-model | openrouter | 212,793 (3) | 168,612 (3) | -20.8 %  | 3.7 → 3.7 | 3.0 → 3.7 | 6/6 → 6/6 | 0 |
| cos-notion | claude | 480,193 (5) | 390,858 (5) | -18.6 % beyond noise | 2.0 → 2.0 | 6.0 → 6.2 | 15/15 → 15/15 | 0 |
| cos-notion | openrouter | 373,324 (3) | 321,529 (3) | -13.9 % beyond noise | 7.3 → 8.0 | 4.0 → 4.0 | 9/9 → 9/9 | 0 |
| cos-profile | claude | 116,604 (5) | 92,884 (5) | -20.3 % beyond noise | 1.0 → 1.0 | 3.0 → 3.0 | 5/5 → 5/5 | 0 |
| cos-profile | openrouter | 115,988 (3) | 92,486 (3) | -20.3 % beyond noise | 2.0 → 2.0 | 2.3 → 2.3 | 3/3 → 3/3 | 0 |
| cos-recall | claude | 116,203 (5) | 91,370 (5) | -21.4 % beyond noise | 2.0 → 2.0 | 0.0 → 0.0 | 10/10 → 10/10 | 0 |
| cos-recall | openrouter | 136,372 (3) | 92,250 (3) | -32.4 % beyond noise | 3.7 → 3.3 | 0.3 → 0.0 | 6/6 → 6/6 | 0 |
| cos-schedule | claude | 226,137 (5) | 188,854 (5) | -16.5 %  | 1.0 → 1.0 | 2.8 → 3.0 | 10/10 → 10/10 | 0 |
| cos-schedule | openrouter | 340,884 (3) | 157,052 (3) | -53.9 % beyond noise | 5.7 → 3.3 | 5.7 → 3.0 | 6/6 → 6/6 | 0 |
| cos-secret | claude | 116,712 (5) | 91,872 (5) | -21.3 % beyond noise | 1.0 → 1.0 | 1.0 → 1.0 | 5/5 → 5/5 | 0 |
| cos-secret | openrouter | 116,163 (3) | 91,556 (3) | -21.2 % beyond noise | 2.0 → 2.0 | 1.0 → 1.0 | 3/3 → 3/3 | 0 |
| cos-shared-db | claude | 233,734 (5) | 243,926 (5) | +4.4 %  | 1.0 → 1.0 | 3.0 → 5.2 | 15/15 → 15/15 | 0 |
| cos-shared-db | openrouter | 409,294 (3) | 342,217 (3) | -16.4 %  | 7.0 → 7.3 | 7.3 → 6.7 | 8/9 → 9/9 | 0 |
| cos-skill | claude | 188,079 (5) | 185,440 (5) | -1.4 %  | 1.0 → 1.0 | 2.4 → 3.0 | 10/10 → 10/10 | 0 |
| cos-skill | openrouter | 213,814 (3) | 186,085 (3) | -13.0 %  | 4.0 → 4.7 | 3.0 → 3.3 | 6/6 → 6/6 | 0 |
| cos-template | claude | 233,218 (5) | 231,334 (5) | -0.8 % beyond noise | 1.0 → 1.0 | 3.0 → 4.0 | 10/10 → 10/10 | 0 |
| cos-template | openrouter | 252,985 (3) | 230,472 (3) | -8.9 % beyond noise | 5.3 → 5.3 | 3.7 → 4.0 | 6/6 → 6/6 | 2 |
| cos-update | claude | 222,817 (5) | 233,370 (5) | +4.7 %  | 1.0 → 1.0 | 3.8 → 4.6 | 10/10 → 10/10 | 0 |
| cos-update | openrouter | 174,673 (3) | 169,138 (3) | -3.2 %  | 3.0 → 3.7 | 3.0 → 4.0 | 6/6 → 6/6 | 0 |
| **all** | claude | 3,219,432 | 2,881,862 | -10.5 % | | | | |
| **all** | openrouter | 3,686,925 | 3,384,044 | -8.2 % | | | | |

- The floor of every call drops 21 % on both providers, beyond the noise (`cos-hello`, `cos-recall`,
  `cos-secret`, `cos-profile`, the board scenarios); the customer's case, `cos-notion`, 18.6 % on Sonnet.
- A scenario built on a family now reached on demand (`cos-invite`, `cos-model` on Sonnet) pays one search
  more: those families are each under 5 % of the runs sampled in production (980 runs of 30 boxes).
- `cos-create` on Haiku wanders: from 3 to 22 model calls a run whatever the step (8 runs a side measured on
  4b), the model going on to connect apps and schedule; its mean moves with that.
- Checks: every scenario passes, where `cos-board-mcp` failed half its checks at the base (gestures sent where
  no browser draws them) and `cos-shared-db` once on Haiku (the hub's twin of the shared database).
- Floor budget (`src/runtime/__fixtures__/floor-budget.foreman.json`): 109 → 82 tools, 108,398 → 73,660
  characters of schemas; the prompt 48,380 → 49,925 (the groups on demand are named in it).
- At the very top (the review, with the library back in the list), on four scenarios, 3 runs a side:

| scenario | provider | before tokens (n) | after tokens (n) | change | calls b→a | tools b→a | checks b→a | held misses |
|---|---|---|---|---|---|---|---|---|
| cos-board-mcp | claude | 115,532 (5) | 86,701 (3) | -25.0 % beyond noise | 1.0 → 1.0 | 1.8 → 1.0 | 5/10 → 6/6 | 0 |
| cos-board-mcp | openrouter | 115,003 (3) | 86,360 (3) | -24.9 % beyond noise | 2.0 → 2.0 | 2.0 → 1.0 | 3/6 → 6/6 | 0 |
| cos-hello | claude | 58,030 (5) | 46,186 (3) | -20.4 % beyond noise | 1.0 → 1.0 | 0.0 → 0.0 | 10/10 → 6/6 | 0 |
| cos-hello | openrouter | 58,118 (3) | 46,040 (3) | -20.8 % beyond noise | 1.3 → 1.0 | 0.0 → 0.0 | 6/6 → 6/6 | 0 |
| cos-notion | claude | 480,193 (5) | 385,422 (3) | -19.7 % beyond noise | 2.0 → 2.0 | 6.0 → 6.0 | 15/15 → 9/9 | 0 |
| cos-notion | openrouter | 373,324 (3) | 324,617 (3) | -13.0 % beyond noise | 7.3 → 7.7 | 4.0 → 4.0 | 9/9 → 9/9 | 0 |
| cos-template | claude | 233,218 (5) | 185,851 (3) | -20.3 % beyond noise | 1.0 → 1.0 | 3.0 → 3.0 | 10/10 → 6/6 | 0 |
| cos-template | openrouter | 252,985 (3) | 185,858 (3) | -26.5 % beyond noise | 5.3 → 4.3 | 3.7 → 3.7 | 6/6 → 6/6 | 0 |
| **all** | claude | 886,972 | 704,160 | -20.6 % | | | | |
| **all** | openrouter | 799,431 | 642,875 | -19.6 % | | | | |

- Codex (`gpt-5.6-terra`, its subscription), base → top, measured once its usage limit reset (base 5 runs,
  top 3):

| scenario | provider | before tokens (n) | after tokens (n) | change | calls b→a | tools b→a | checks b→a | held misses |
|---|---|---|---|---|---|---|---|---|
| cos-board-mcp | codex | 69,178 (5) | 57,461 (3) | -16.9 % beyond noise | 1.0 → 1.0 | 1.0 → 1.0 | 5/10 → 6/6 | 0 |
| cos-board-web | codex | 69,586 (4) | 60,879 (3) | -12.5 % beyond noise | 1.0 → 1.0 | 1.0 → 1.0 | 4/4 → 3/3 | 0 |
| cos-boxes | codex | 146,915 (5) | 217,215 (3) | +47.9 %  | 1.0 → 1.0 | 3.2 → 5.3 | 10/10 → 6/6 | 0 |
| cos-create | codex | 232,614 (5) | 202,130 (3) | -13.1 %  | 1.0 → 1.0 | 5.4 → 5.0 | 5/5 → 3/3 | 0 |
| cos-delegate | codex | 161,668 (5) | 112,562 (3) | -30.4 %  | 1.0 → 1.0 | 2.6 → 2.7 | 10/10 → 6/6 | 0 |
| cos-hello | codex | 34,727 (5) | 30,359 (3) | -12.6 % beyond noise | 1.0 → 1.0 | 0.0 → 0.0 | 10/10 → 6/6 | 0 |
| cos-invite | codex | 69,601 (5) | 112,547 (3) | +61.7 %  | 1.0 → 1.0 | 1.0 → 2.0 | 5/5 → 3/3 | 0 |
| cos-model | codex | 174,978 (5) | 166,453 (3) | -4.9 %  | 1.0 → 1.0 | 3.0 → 4.0 | 10/10 → 6/6 | 0 |
| cos-notion | codex | 385,787 (5) | 371,044 (3) | -3.8 %  | 2.0 → 2.0 | 6.0 → 6.7 | 15/15 → 9/9 | 0 |
| cos-profile | codex | 125,897 (5) | 92,405 (3) | -26.6 % beyond noise | 1.0 → 1.0 | 2.4 → 2.0 | 5/5 → 3/3 | 0 |
| cos-recall | codex | 157,641 (4) | 122,643 (3) | -22.2 % beyond noise | 2.0 → 2.0 | 2.5 → 2.0 | 8/8 → 6/6 | 0 |
| cos-schedule | codex | 191,226 (3) | 136,496 (3) | -28.6 % beyond noise | 1.0 → 1.0 | 4.0 → 3.3 | 6/6 → 6/6 | 0 |
| cos-secret | codex | 141,143 (5) | 165,580 (3) | +17.3 %  | 1.0 → 1.0 | 2.6 → 3.3 | 5/5 → 3/3 | 0 |
| cos-shared-db | codex | 175,024 (5) | 207,227 (3) | +18.4 %  | 1.0 → 1.0 | 4.0 → 5.0 | 15/15 → 9/9 | 0 |
| cos-skill | codex | 176,211 (5) | 186,453 (3) | +5.8 %  | 1.0 → 1.0 | 4.0 → 4.3 | 0/10 → 6/6 | 0 |
| cos-template | codex | 139,839 (5) | 208,640 (3) | +49.2 %  | 1.0 → 1.0 | 3.0 → 5.0 | 10/10 → 6/6 | 0 |
| cos-update | codex | 197,250 (5) | 196,478 (3) | -0.4 %  | 1.0 → 1.0 | 4.0 → 5.0 | 9/10 → 6/6 | 0 |
| **all** | codex | 2,649,285 | 2,646,573 | -0.1 % | | | | |

  The floor drops 12.6 % beyond the noise; `cos-skill` goes from 0/10 to 6/6, where at the base Codex wrote a
  skill of its own instead of Léa's (the twin trap of RER-616), since a coworker's skills are now a group of
  their own; the scenarios built on a family reached on demand pay their search (`cos-invite`,
  `cos-template`, `cos-boxes`).
- OpenRouter spend of the whole measurement: about 2 $.

## Meetings and table views on demand (RER-1926, 29/12/2026)

The list sent with every call had grown to 48,027 characters. The meeting tools and the two that save or
delete a view of a table now wait on demand, for a coworker as for the Chief of Staff: 41,397. `card_table`
stays in the list. Six runs a side on OpenRouter, both sides interleaved:

| scenario | model | before $ (n) | after $ (n) | change | checks before → after |
|---|---|---|---|---|---|
| ops | Haiku 5.5 | 0.0207 (6) | 0.0184 (6) | -11.0 % | 18/18 → 18/18 |
| ops | GPT-6 Luna | 0.0137 (6) | 0.0127 (6) | -7.2 % | 18/18 → 16/18 |
| ondemand | Haiku 5.5 | 0.0071 (6) | 0.0064 (6) | -10.3 % | 11/12 → 10/12 |
| ondemand | GPT-6 Luna | 0.0029 (6) | 0.0028 (6) | -3.3 % | 9/12 → 11/12 |
| views | Haiku 5.5 | 0.0093 (6) | 0.0095 (6) | 2.8 % | 18/18 → 18/18 |
| views | GPT-6 Luna | 0.0047 (6) | 0.0050 (6) | 6.5 % | 18/18 → 18/18 |
| meeting | Haiku 5.5 | 0.0069 (6) | 0.0076 (6) | 11.1 % | 18/18 → 18/18 |
| meeting | GPT-6 Luna | 0.0030 (6) | 0.0035 (6) | 19.2 % | 13/18 → 15/18 |

- Every call was planned, every recap recorded and every view saved and shown, on both sides.
- A conversation that uses the tools pays the search: under 0.001 $ for a meeting. One that does not, which
  is most of them, costs less. Kept on that balance.
- The two misses of `ops` on Luna are answers given in French, with both facts right, that the check read in
  English only; it now reads both. The misses of `ondemand` are skills proposed instead of written, on both
  sides; those of `meeting` are the date or the owner left out of the last answer, on both sides.
- OpenRouter spend: 0.80 $.

## Tried, not kept

- Five-minute cache on the Claude CLI (`CLAUDE_CODE_PROMPT_CACHE_TTL=5m` for the runs nobody waits
  on): routine -0.7 % (n=2). The CLI sets one lifetime for all its breakpoints, and in production 70 to
  90 % of a coworker's background runs start within the hour of the previous one, reading its prompt
  from the hour-long cache. Left on the hour.
- Fewer curator calls: the curator is 3 to 7 % of the cost of a session (research, ops, skill on
  Haiku), under the 10 % a step must save. What it cost besides, a memory written rewriting the whole
  conversation in the cache, went away with p5.
- A shorter prompt for the Chief of Staff (RER-1061, the last step of its plan): what its own prompt still
  carries that few runs need is about 2.6K characters, 2 % of the floor, and its longest rules (the Vault,
  images) are pinned by tests born of customer cases the plan asked to replay first. The rest is in the
  engine's sections every coworker shares: a step of its own, measured on the coworker bench.
- A shorter list of skills in the prompt (RER-1701): the names alone, or the first descriptions then the
  names, once the list grows long. It saves two thirds of the cost of a coworker with 229 skills and opens
  the wrong one, or none. Measured by hand on 8 models when it was proposed (60 requests each): the right skill 83 %
  of the time with the whole list, 71 % with the names alone, 43 % with the list cut. Scenario
  `skill-choice` now guards it; the names alone past 8,000 characters, on 30/12/2026:

  | scenario | provider | before $ (n) | after $ (n) | change | checks before → after | verdict |
  |---|---|---|---|---|---|---|
  | skill-choice | openrouter:claude-haiku-5.5 | 0.1674 (3) | 0.0585 (3) | -65.1 % | 58/69 → 42/69 | loses checks |
  | skill-choice | custom:gpt-6-luna | 0.1014 (1) | 0.0319 (1) | -68.5 % | 23/23 → 18/23 | loses checks |

### The audit of the starting context (RER-1944, 30/12/2026)

About 4,290 runs, both sides interleaved, on Claude and Codex subscriptions, OpenCode Go, OpenRouter and a custom
endpoint. Nothing was kept, and nothing changed in the engine. "Fleet" is the estimated share of the whole cost in
production, from counters read since 17/12. The scenarios written for it stay in the bench.

On a subscription, a cost here is in tokens at the weight of the input: a cache read counts 0.1, a Claude write 2, an output 5,
with no price step. `compare.ts` prices the same runs in dollars, and applies Haiku's step past 100,000 tokens to a turn
a CLI reports as one call: on `routine-state` with the state in the turn, it says -46 % for Haiku where this table says -21 %.

| idea | on the bench | fleet | checks | why not |
|---|---|---|---|---|
| Claude: the workspace state in a system block of its own | `routine-state` -4 to -6 % | 0.8 % at best | none lost | `routine`, whose state never moves, +13 % ±7: the first run writes 32 to 47 % more |
| Claude: the workspace state in the turn | `routine-state` -13 to -21 % | -0.4 to +0.8 % | none lost | rewritten at every run; the bench holds 1,100 tokens of state, production likely more |
| Tool results cut at 15,000 characters | `far-result` -23 to -45 % | 2.0 % | none lost | `tool-heavy` on Luna +60 % ±51, `ops` on Haiku +8 % ±7 |
| Tool results cut at 8,000 | `far-result` -22 to -61 % | 2.1 % | none lost | costs 6.6 % more when results are read again more often |
| Past 25,000 or 40,000, 10,000 shown | `far-result` -25 to -61 % | 3 to 4.7 % | **lost** | a long text summed up without its far decisions: `long-minutes` 30/30 → 28/30, `long-minutes-60` 29/30 → 27/30 on Luna |
| Past 25,000, 10,000 shown, with a note on the share read | `long-minutes` -5 to +19 % | 3 to 4.7 % | **lost** | Luna 150/150 → 145/150 |
| Past 40,000, 10,000 shown, same note | `far-result` -28 to -64 % | 3.1 % | none lost beyond copying slips | a file barely too long costs more: `tool-heavy-long` +13 % ±9 on Sonnet, +20 % ±18 on Haiku |
| Past 50,000, 10,000 shown, same note | see below | 2.2 %, 1.4 % at worst | one of 42 lost on Luna | the gain does not justify changing what coworkers read |
| Runs without a human: cards, questions, secrets, Brain and skill writing on demand | `routine-state` -8 to -16 % on an API, nothing beyond noise on Claude and Codex | under 0.5 % | **lost** | a missing key is no longer asked for with the masked form: Luna 3/3 → 1/3 |
| The same, questions and secrets left in the list | `routine-state` -4 to -18 % on an API, nothing on Claude and Codex | 0.3 to 0.45 % | none lost | too small for a second list of tools |
| Codex: the cache read from one session to the next | no matrix, probes only | 2.1 % at most | - | its protocol has no cache key; the one fork that reads the cache is experimental and cannot be resumed |
| Four more groups of tools on demand | `ops` -4 to -11 % on an API, +3.5 % ±7 on Sonnet | 0.9 % at best | **lost** | a method is announced, then left a draft: `skill-offer` 4/6 → 1/6 on Luna, 5/6 → 3/6 on DeepSeek |
| Old results pruned in stages in very long runs | computed, not measured | 0.4 to 1.1 % | - | runs of more than 50 calls on an API are 9 % of the cost, and each stage writes the cache again |

Cutting only past 50,000 characters is the cut that came closest: one check lost, and no scenario dearer beyond the
noise. It sends the same request as the 40,000 variant above 50,000, so their runs add up:

| scenario | change | checks before → after |
|---|---|---|
| far-result | Sonnet -56 and -61 %, Opus -64 %, Haiku -47 to -53 %, DeepSeek flash -43 %, Codex -28 %, Luna +3 % ±20 on its longest series | none lost |
| tool-heavy-edge | -23 to -34 %; Haiku on OpenRouter -77 % in dollars, a quarter in tokens (it stays under the 100,000 token price step) | one of 42 lost on Luna |
| tool-heavy-long | -10 to +10 %, within the noise | 42/42 → 42/42, Luna 76/84 → 80/84 |
| long-minutes-46 (only the note changes) | -15 to +6 %, within the noise | Luna 54/60 → 59/60, none lost elsewhere |
| long-minutes-60 | -23 to -30 % on Sonnet, within the noise elsewhere | none lost |

- Not measured on Codex: the four groups on demand, the scenarios meant to break the first light mode, `far-result`
  at 8,000 and `mcp` at 15,000. Antigravity, Kimi and Grok were not measured at all.
- More calls on custom endpoints and OpenRouter: the engine of 05/12 against the one of 30/12 makes 3 to 26 % fewer
  calls on `ops`, and 31 to 34 % more on `research` for about half the cost, since web pages are cut at 15,000
  characters and searched in their copy. The rest of the rise seen in production comes from use.
- OpenRouter and custom endpoint spend: 18.0 $.
