---
name: investigate-bug
description: Start of every bug, before any fix. Read the report (a Linear issue of the team RER, a customer message, a screenshot), dig through every source that can hold the cause (production and staging logs, PostHog, Dokploy, Trigger.dev, Supabase, the customer's engine box, the mobile crash reports, the providers), reproduce the bug, find the exact root cause and report it with the smallest fix proposed. Use whenever a bug, an incident or a customer complaint comes in, or when someone says "investigate this bug", "why does X happen", "reproduce the bug", "find the cause", « analyse ce bug », « regarde cette carte », « reproduis le bug », « trouve la cause ».
---

# investigate-bug: find the exact cause before fixing

Reply in the user's language. Notes, logs and captures go in `.context/bugs/<slug>/`.

**You are cleared to look everywhere.** Production, staging, the customer's account, their engine box,
every log and every dashboard the tools reach: read them all, without asking first. The only limit is
**read-only on production and staging**: never write, restart, redeploy, update or delete there, and
never on a customer's account. A cause guessed from the code alone is not a cause found: go and get the
log line, the row or the replay that proves it.

## 1. Read the report

- A Linear issue (team `RER`): `get_issue`, then `list_comments` (the discussion is not in the issue),
  then the screenshots and videos (`extract_images`, `get_attachment`). Issues filed before 12/11/2026
  may still be Notion cards: fetch the page, its comments and its attachments.
- A customer message (support chat, email): read the whole conversation, not only the last line.
- Write down in one line each: what was expected, what happened, who (workspace id, user), where
  (web, desktop, mobile, engine, email, phone…), when (date and time, with the timezone), how often
  (once, always, since a release).
- A missing piece you cannot find yourself in the sources below: ask for it now rather than guess.

## 2. Check it was not fixed already

- Search the history for the symptom and the area: `git log -i --grep=<keyword>`,
  `git log -S<symbol> -- <path>`, and the PRs, merged and open
  (`gh pr list --state all --search "<keyword>"`). History before 2026-10-29 lives in the private
  `rerun-build/rerun-monorepo-archive`; what Rerun Cloud runs differently lives in `cloud/`
  (`git -C cloud log`, repo `rerun-build/rerun-cloud`).
- Search Linear (`list_issues` with a `query`) for an issue with the same symptom, done or open.
- A fix found: check it reached where the bug was seen. Is the commit on `master`? Is the app's
  `/api/version` (staging or prod) at or after it? Does the customer's engine box run a version that
  includes it (`/health`)? On mobile, does the build in the customer's hands include it?
  - Not shipped yet: the answer is "fixed in <PR>, not deployed to <env>". Stop there.
  - Shipped and the bug is back: a regression or an incomplete fix. Find what reopened it
    (`git log` on the fixed lines since the fix) and start from the old fix and its test.
- An open PR or another workspace already on it: say so instead of starting a second fix.

## 3. Dig through every source

Go through every source that touches the path of the bug, around the reported time (a window of a few
minutes to an hour on each side). Keep a list of what you read and what it showed: it goes into the
report. A source you skip needs a reason ("the bug never reaches the engine").

| Source | What it tells | How to read it |
|---|---|---|
| PostHog | front-end and server exceptions, the user's session replay, the events before the bug | MCP `posthog` (`exec`): `error-tracking`, `session-recording`, `event`, `execute-sql` (HogQL) filtered on the user or the workspace |
| App logs (hub) | server errors, failed routes, timeouts, crashes of the Next app | MCP `dokploy`: `application-readLogs` of the prod or staging app, `deployment-all` for what was deployed when |
| Trigger.dev | background tasks: their input, output, error and retries | MCP `trigger`: `list_runs` filtered on the task and the time, then `get_run_details` |
| Supabase | the rows involved, auth, Postgres errors, edge functions | MCP `supabase`: `execute_sql` with a `select` only, `query_logs` (api, postgres, auth, edge functions), `get_issues` |
| The engine box | the coworker's transcript, runs, tool calls and their errors, the engine's own logs | see "The customer's engine box" below |
| Mobile app | crashes, JS errors, the build and its version | MCP `expo`: `observe_errors`, `observe_error_occurrences`, `observe_session`, `testflight_crashes`, `playstore_crashes`, `sentry_issue` |
| Emails, SMS, calls | whether a message left, bounced or was refused, and why | MCP `resend` (`list-emails`, `get-email`, `list-logs`), MCP `bird` (`email_get`, `sms_list_events`, `voice_calls_get`, `request_logs_get`) |
| Billing | the customer's subscription, invoices, failed payments, webhooks | MCP `stripe` (`stripe_api_read`), read only |
| Support | what the customer said and tried, word for word | MCP `crisp` (`search_conversations`, `get_conversation`) |
| A provider or third party | an outage, a changed API, a known issue on their side | their status page and changelog, the error body their API returned |
| The code that shipped | what changed in that area around that date | `git log --since=... -- <path>`, the merged PRs, `/api/version` of the environment |

A tool that does not load or refuses (MCP missing, expired token): say which one, use the next way in
(the raw API, the CLI, SSH), and never drop the source silently.

### The customer's engine box

Transcripts and runs live on the box, not in Supabase.

- Find it: `agents.workspace_id` of the account, then `engine_pool.claimed_by_workspace_id`
  (`engine_host`).
- Read it through the engine API: `/health`, `/agents/:id`, `/sessions/:sid/messages`, `/runs`,
  `/runs/:rid/tools`, `/runs/:rid/steps`. With `cloud/` in the checkout, the scripts of the
  `harness-use-case` skill do it without printing the key (`.claude/skills/harness-use-case/scripts/`): `box.sh <workspace> GET <path>`,
  `fetch-transcripts.sh <engine_agent_id>` (a whole coworker plus `timeline.txt`), and
  `engine-tunnel.sh <engine_host>` first when the host does not answer directly.
- When the API is not enough, SSH to the host (`cloud/infra/incus-host/hosts.txt`), then into the box:
  `incus exec <box> -- journalctl -u rerun --since "<time>"`, `update.log` and the data-dir (layout in
  `apps/engine/README.md`), disk and memory (`df -h`, `free -m`). Look only: no restart, no
  `rerun update`, no file edited, no data deleted.
- Note the model and the provider connection the customer's run actually used (`runs`): a replay on
  another model proves nothing.
- Never paste the engine API key, a token or the customer's private content in a message, a commit or
  an issue. Quote only what proves the cause.

## 4. Reproduce

Climb this ladder until the bug shows, starting from the cheapest step that can trigger it:

1. **A failing test** on the line you suspect, when the evidence already points at it.
2. **The local stack** (`pnpm db:start`, `pnpm cloud env:local`): a `pnpm verify:ui` scenario in
   `.context/verify/` that clicks the reported path, with the same plan, role and data shape as the
   customer (copy the shape, never their private content). An engine bug: the engine of this checkout
   with the customer's model.
3. **A test slot** (`test-slots` skill): a copy of production, its own Trigger.dev branch and box, for a
   bug that needs real data, a real provider or a real box.
4. **A replay on the real product** with the team's own workspace and the customer's model, as the
   `harness-use-case` skill does (`repro.mjs`), for a coworker that behaved badly.
5. **The mobile app** on Expo Cloud (`expo-cloud-simulator` skill), on the build the customer runs.

- Never reproduce on the customer's account, and never with their credentials.
- A replay that spends money (paid models, paid data, SMS, calls): announce the estimate and ask for a
  cap before running it.
- Keep the exact steps that trigger it. A bug reproduced is a bug whose fix can be proved.
- Not reproducible: say so, list every step of the ladder you tried, and keep going from the evidence.
  Never present a guessed cause as a found one.

## 5. Find the root cause

- Trace the code path from the symptom back to the line that is wrong (`file:line`).
- The cause must explain **every** symptom of the report and every error found in step 3. One left
  over: keep digging.
- Tell the trigger (what the user did) apart from the cause (what the code does wrong).
- Other places with the same flaw: list them, do not fix them.
- The cause is a vulnerability: stop and switch to the `security-fix` skill.
- The cause is at a third party (a provider, an API, an MCP server's publisher): draft the email to
  them in `.context/bugs/<slug>/email.md`, in English, with the request, the answer and the time.
  Show it and send it only when the user says so. Never write to the customer.

## 6. Report, then wait

An isolated bug (one customer, a cause outside Rerun: their provider, their network, their config) or
an odd one (inconsistent, unexplained, or a fix out of proportion with the impact) opens the report
with an alert: what makes it isolated or odd, the evidence, and a recommendation (fix, close, or dig
further). Never plan nor write the fix until the user says to go on, even when asked to fix it upfront.

Unless the user already asked for the fix, stop here and give:

- **Symptom**: one sentence.
- **Already fixed?**: the earlier fix or issue found (and whether it shipped), or "nothing found".
- **Sources read**: each source of step 3 with what it showed ("PostHog: 3 `TypeError` at 14:02 in
  the replay", "Trigger.dev: nothing in the window"), and the ones skipped with why.
- **Reproduction**: the steps and the rung of the ladder where it showed, or "not reproduced" with
  what was tried.
- **Root cause**: `file:line` and why, with the evidence (log line, row, run, capture).
- **Proposed fix**: the smallest diff that removes the cause. A wider refactor is mentioned in one
  line, never folded into the fix. A cause outside Rerun: the draft email, and the issue to close as
  Done with the cause in a comment.
- **Open questions**, if any.

Save the same report in `.context/bugs/<slug>/report.md` for the agent that will fix it.
