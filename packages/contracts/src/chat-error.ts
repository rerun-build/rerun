import { ENGINE_SECRETS_LOCKED_CODE } from './engine-data-key.js'
import { RERUN_BUDGET_ERROR_CODE } from './run-errors.js'

// What the chat can say something useful about. `generic` is the catch-all, and still gets a block
// of its own rather than the raw provider text.
export type ChatErrorKind = 'budget' | 'usage_limit' | 'unauthorized' | 'overloaded' | 'context_window' | 'provider_error' | 'thinking_replay' | 'interrupted' | 'run_in_flight' | 'session_gone' | 'session_archived' | 'machine_memory' | 'machine_disk' | 'machine_busy' | 'machine_starting' | 'tool_loop' | 'connection_lost' | 'generic'

// A run the engine paused rather than ended stopped on a spent plan, or on an endpoint that failed every
// attempt its owner set (RER-1514), whose words are the server's own: the pause, not the wording, says it
// carries on. Only what never ends a run (the Rerun credit, which the engine never pauses on, a send
// turned away, a conversation gone) keeps its card.
const NEVER_PAUSED_KINDS: readonly ChatErrorKind[] = ['budget', 'run_in_flight', 'session_gone', 'session_archived', 'connection_lost']
export const resumesByItself = (kind: ChatErrorKind | null | undefined): boolean => kind != null && !NEVER_PAUSED_KINDS.includes(kind)

// The AI SDK throws `new Error(await response.text())` on a failed /api/chat request, so
// what reaches the UI is the raw response body: the `Response.json({ error })` envelope of
// our own handlers, or an empty string when Next answers a 500 with no body at all.
export function unwrapChatError(raw: string | null | undefined): string {
    const message = (raw ?? '').trim()
    if (!message.startsWith('{')) return message

    try {
        const parsed = JSON.parse(message) as { error?: unknown }
        return typeof parsed.error === 'string' ? parsed.error : message
    } catch {
        return message
    }
}

// The engine stores `errorMessageOf(error)`, which keeps `String()` of an AI SDK error, so
// `runs.error` reads "AI_APICallError: You've hit your session limit". The class name means nothing
// to the person reading it: it never reaches the screen. Codex hands over the backend's whole JSON
// body (`{"type":"error","status":400,"error":{"message":"…"}}`), of which only the sentence is read.
export function stripErrorPrefix(message: string): string {
    const stripped = message.replace(/^(?:AI_)?[A-Za-z]*Error:\s*/, '').trim()
    if (!stripped.startsWith('{')) return stripped
    try {
        const parsed = JSON.parse(stripped) as { error?: { message?: unknown } }
        return typeof parsed.error?.message === 'string' ? parsed.error.message : stripped
    } catch {
        return stripped
    }
}

// What the engine stores when OpenCode refuses a Console model for lack of credits (402), and when
// the Go plan is out on one of its windows. The window and its reset follow the second one:
// "OpenCode Go limit reached: weekly window · resets Nov 6, 3:00 PM UTC".
export const OPENCODE_CREDITS_USED_UP = 'OpenCode Console credits used up'
export const OPENCODE_GO_LIMIT = 'OpenCode Go limit reached'

// What the engine stores when an OpenAI API key's account has no prepaid credits left, ahead of
// OpenAI's own sentence: OpenAI answers either "You have no credits remaining" or the older "You
// exceeded your current quota", and the second one is also Gemini's plain per-minute rate limit.
export const OPENAI_API_CREDITS_USED_UP = 'OpenAI API credits used up'

// What the engine stores, ahead of Codex's own sentence, when the ChatGPT workspace a Codex sign-in
// bills is out of credits or at its spend cap. Codex's words alone say "workspace", and a gateway
// quoting them is not ChatGPT: only the engine knows the run went through Codex.
export const CHATGPT_WORKSPACE_LIMIT = 'ChatGPT workspace limit reached'

// What the engine stores when the Grok subscription refuses a run, in place of xAI's own body, which
// names the account's team: the week's allowance spent ("Grok weekly limit reached · resets Nov 30,
// 2:53 PM UTC"), an xAI account whose plan does not include Grok Build, or a model the plan does not
// serve ("Grok plan does not include `grok-4.7`").
export const GROK_WEEKLY_LIMIT = 'Grok weekly limit reached'
export const GROK_NO_SUBSCRIPTION = 'No Grok subscription on this xAI account'
export const GROK_MODEL_NOT_IN_PLAN = 'Grok plan does not include'

// What the engine stores when a Google AI plan refuses a run, in place of Antigravity's own words: a
// spent window of the model's quota group ("Google AI plan limit reached: weekly window, Gemini models
// · resets Dec 23, 10:09 AM UTC"), a model the account's tier does not serve ("Google AI plan does not
// include `agy/gemini-4-neon`"), an account Google wants verified before it serves it, with the link
// Google gave ("Google needs to verify this account · https://accounts.google.com/…"), or an account
// Google turned Antigravity off for, over its terms.
export const ANTIGRAVITY_LIMIT = 'Google AI plan limit reached'
export const ANTIGRAVITY_MODEL_NOT_IN_PLAN = 'Google AI plan does not include'
export const ANTIGRAVITY_VERIFY_ACCOUNT = 'Google needs to verify this account'
export const ANTIGRAVITY_SUSPENDED = "Google suspended this account's Antigravity access"

// What the engine stores when a Kimi Code plan refuses a run, in place of Kimi's own words: a spent window
// ("Kimi Code limit reached: 5-hour window · resets Dec 18, 3:00 PM UTC", weekly or monthly), an account
// whose plan has no Kimi Code (the Go tier, or no plan at all), a model the tier does not serve ("Kimi Code
// plan does not include `kimi/k3.1-pro-highspeed`"), the account held to fewer requests at once, and a CLI
// Kimi no longer serves.
export const KIMI_LIMIT = 'Kimi Code limit reached'
export const KIMI_NO_PLAN = 'No Kimi Code plan on this Kimi account'
export const KIMI_MODEL_NOT_IN_PLAN = 'Kimi Code plan does not include'
export const KIMI_CONCURRENCY = 'Kimi limits how many requests this account runs at once'
export const KIMI_CLIENT_REFUSED = 'Kimi refused this version of Kimi Code CLI'

// What the engine stores when an Azure resource refuses a run, ahead of Azure's own sentence, which names
// neither the provider nor what to do: the resource's key turned away (Azure says "Access denied due to
// invalid subscription key", also once its owner switched keys off), or a deployment the resource no
// longer has ("Azure resource has no deployment `gpt-6.2-sol`").
export const AZURE_KEY_REFUSED = 'Azure refused the key of this resource'
export const AZURE_DEPLOYMENT_MISSING = 'Azure resource has no deployment'

// What the engine stores when Microsoft 365 Copilot refuses a run, in place of its own words: the
// account's rate spent ("Microsoft 365 Copilot limit reached · resets 3:40 PM UTC", Microsoft blocks an
// account for 2 to 3 hours after about a hundred steps), a model the licence or the tenant does not serve
// ("Microsoft 365 Copilot does not serve `copilot/claude-opus`"), an account with no Copilot licence, or
// a conversation Copilot ended on its own.
export const MICROSOFT_LIMIT = 'Microsoft 365 Copilot limit reached'
export const MICROSOFT_MODEL_NOT_IN_LICENSE = 'Microsoft 365 Copilot does not serve'
export const MICROSOFT_NO_LICENSE = 'No Microsoft 365 Copilot licence on this account'
export const MICROSOFT_CONVERSATION_ENDED = 'Microsoft 365 Copilot ended this conversation'

// Azure turning a request down for what it says, which another try sends the same way: its content
// filter, and Claude on a subscription that keeps no data.
export const AZURE_REFUSAL = /content management policy|\bcontent_filter\b|responsibleaipolicyviolation|data retention required/i

// What the engine stores when a custom endpoint answers 402, ahead of the server's own sentence. What
// a 402 means is up to each server, so the chat shows that sentence as it is.
export const CUSTOM_ENDPOINT_REFUSED = 'Custom endpoint refused the request'

// Claude Code builds its own sentence: "You've hit your ${limit}" with the limit named after the
// window that ran out (`session limit`, `weekly limit`, `Opus limit`, `Sonnet limit`), optionally
// followed by " · resets <time>". The older wording ("Claude AI usage limit reached|<epoch>") is
// still produced by older builds, and codex reports nothing but its raw finish reason.
//
// A model the plan does not include reads the same to the user, whose move is the same: pick
// another one. Claude says "Fable 5.1 requires usage credits", "Usage credits required for 1M
// context" for a `[1m]` variant (or "You're out of usage credits" once they are spent), Codex
// "The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account".
// Shared with the engine's `classifyProviderError`, so both ends agree.
export const SUBSCRIPTION_LIMIT =
    /hit your (?:session|weekly|opus|sonnet|usage) limit|usage limit reached|usage_limit_exceeded|5-hour limit|quota exceeded|monthly spend limit|usage credits|not supported when using codex with a chatgpt account|does not exist or you do not have access|opencode console credits used up|opencode go limit reached|active opencode go subscription is required|openai api credits used up|no credits remaining|insufficient_quota|credit balance is too low|reached your specified (?:workspace )?api usage limits|workspace is out of credits\. (?:add credits to continue|ask your workspace owner)|hit your spend cap set (?:in|by)|grok weekly limit reached|no grok subscription on this xai account|grok plan does not include|google ai plan limit reached|google ai plan does not include|google needs to verify this account|google suspended this account's antigravity access|kimi code limit reached|no kimi code plan on this kimi account|kimi code plan does not include|azure resource has no deployment|microsoft 365 copilot limit reached|microsoft 365 copilot does not serve|no microsoft 365 copilot licence on this account/i

// Claude Code turned away by the account's plan, not by its sign-in: the plan ended, a payment is past
// due, or the account never had one that includes Claude Code. Kept out of `SUBSCRIPTION_LIMIT`: nothing
// refills, and the engine reports it as an account turned away, which is what tells the admins.
export const CLAUDE_NO_SUBSCRIPTION = /can['’]t use your claude subscription|claude code isn['’]t included in your plan/i

// The subset of `SUBSCRIPTION_LIMIT` that names OpenAI: the engine's sentence, or OpenAI's own one,
// which points at platform.openai.com. An OpenAI-compatible gateway answering `insufficient_quota`
// or "no credits remaining" is out of credits too, but OpenAI is not where the user tops it up.
const OPENAI_NO_CREDITS = 'no credits remaining'
const OPENAI_CONSOLE = 'platform.openai.com'

export function isOpenaiApiCredits(message: string): boolean {
    const m = message.toLowerCase()
    if (m.includes(OPENAI_API_CREDITS_USED_UP.toLowerCase())) return true
    // OpenAI's sentence, then its console further on the same line.
    return m.split(/[\n\r\u2028\u2029]/).some(line => {
        const said = line.indexOf(OPENAI_NO_CREDITS)
        return said >= 0 && line.includes(OPENAI_CONSOLE, said + OPENAI_NO_CREDITS.length)
    })
}

// Anthropic's own sentence for an API account with no credit, answered as a 400 rather than a 402,
// so nothing but the text tells it from a malformed request.
export const ANTHROPIC_API_CREDITS = /credit balance is too low to access the anthropic api/i

// Anthropic's sentence for a key at the spend limit its owner set in the Console, on the organization
// or on one of its workspaces, a 400 as well.
export const ANTHROPIC_API_SPEND_LIMIT = /reached your specified (?:workspace )?api usage limits/i

// An Anthropic key created for every workspace of its organization: `/v1/models` lists the models
// for it, then every message needs an `anthropic-workspace-id` header the engine does not send. The
// key has to be replaced, so it reads as a connection to redo, not as a refusal.
export const ANTHROPIC_KEY_NOT_SCOPED = /not scoped to a workspace/i

// The subsets of `SUBSCRIPTION_LIMIT` Codex says of the ChatGPT workspace it bills, which is not the
// Rerun one: its credits are spent, or it reached the spend cap its owner set.
export const CHATGPT_WORKSPACE_CREDITS = /workspace is out of credits\. (?:add credits to continue|ask your workspace owner)/i
export const CHATGPT_SPEND_CAP = /hit your spend cap set (?:in|by)/i

// The subset of `SUBSCRIPTION_LIMIT` that names a model the plan does not include, rather than a
// window that ran out. The chat words both the same way, but the engine reports it under its own
// code: waiting for a reset does not bring the model back, and the funnel must not read it as a
// spent quota.
export const MODEL_NOT_IN_PLAN = /not supported when using codex with a chatgpt account|does not exist or you do not have access|requires usage credits|usage credits required|model_not_found|active opencode go subscription is required|grok plan does not include|google ai plan does not include|kimi code plan does not include|azure resource has no deployment|microsoft 365 copilot does not serve/i

// OpenCode turns a Go model away when the account's privacy settings exclude it: served outside
// Europe and the United States, or by an endpoint that trains on what it is sent. Only the account
// owner can change that, in the OpenCode console, so the chat names the setting. OpenCode rewords
// the sentence (RER-699) but keeps the link to the setting, so the link to opencode.ai alone is enough.
const OPENCODE_PRIVACY_SENTENCE = /(?:this opencode go model|every provider serving this model) (?:is hosted outside|trains on request data)/i
const OPENCODE_PRIVACY_SETTING = /\/settings\/privacy#(?:training|regions)\b/i

// The link is `opencode.ai/`, then the setting's path further in the same unbroken run of text: each run
// is read once, from its first `opencode.ai/`.
export function isOpencodePrivacyMessage(message: string): boolean {
    if (OPENCODE_PRIVACY_SENTENCE.test(message)) return true
    const sites = /opencode\.ai\//gi
    const blank = /\s/g
    for (let site = sites.exec(message); site; site = sites.exec(message)) {
        blank.lastIndex = site.index
        const runEnd = blank.exec(message)?.index ?? message.length
        if (OPENCODE_PRIVACY_SETTING.test(message.slice(sites.lastIndex, runEnd))) return true
        sites.lastIndex = runEnd
    }
    return false
}

// Claude Code reports a dead OAuth token as "Failed to authenticate. API Error: 401 Invalid bearer
// token", OpenRouter as "No auth credentials found", the Codex CLI a ChatGPT sign-in it cannot renew
// as "Your access token could not be refreshed because your refresh token was already used" (or has
// expired, or was revoked). Codex answers `deactivated_workspace` for a ChatGPT workspace whose plan
// ended: the sign-in has to move to an account whose plan is active. Shared with the engine's
// `classifyProviderError`.
export const PROVIDER_UNAUTHORIZED =
    /not logged in|please login|invalid api key|invalid x-api-key|unauthorized|authentication failed|failed to authenticate|authentication_error|invalid bearer token|oauth token has expired|been revoked|no auth credentials|access token could not be refreshed|deactivated_workspace|azure refused the key|\b401\b/i

// A provider with no room for the request right now. Codex says so in its own words: "Selected
// model is at capacity. Please try a different model.", Gemini "This model is currently experiencing
// high demand." Shared with the engine's `classifyProviderError`.
export const PROVIDER_OVERLOADED = /overloaded|rate.?limit|too many requests|at capacity|high demand|service unavailable/i

// Google answers every quota with "You exceeded your current quota" (which `SUBSCRIPTION_LIMIT` reads
// as a spent plan), then one line per quota the request ran into. A limit of 0 is a model the key's
// tier does not serve at all (Gemini 4 Carbon on a free AI Studio key): waiting never brings it back,
// and only a free-tier metric says that billing would. A per-minute quota frees up within the minute,
// a per-day one is a spent allowance (RER-1158).
export type GoogleQuota = { kind: 'model_excluded' | 'per_day' | 'per_minute'; model: string; freeTier: boolean }

const GOOGLE_QUOTA_LINE = /quota exceeded for metric: generativelanguage\.googleapis\.com\/([^,\s]+), limit: (\d+), model: ([^,\s]+)(?:, description: ([^\n]*))?/gi

export function googleQuotaOf(message: string): GoogleQuota | null {
    const lines = [...message.matchAll(GOOGLE_QUOTA_LINE)].map(([, metric, limit, model, description = '']) => ({ limit: Number(limit), model: model!, freeTier: /free_tier/i.test(metric!), description: description.toLowerCase() }))
    const quota = (kind: GoogleQuota['kind'], line: (typeof lines)[number]): GoogleQuota => ({ kind, model: line.model, freeTier: line.freeTier })
    const excluded = lines.find(line => line.limit === 0)
    if (excluded) return quota('model_excluded', excluded)
    const daily = lines.find(line => line.description.includes('per day'))
    if (daily) return quota('per_day', daily)
    const perMinute = lines.find(line => line.description.includes('per minute'))
    return perMinute ? quota('per_minute', perMinute) : null
}

// A conversation that no longer fits the model. Sending it again hits the same wall, so the way out
// is a larger model or a fresh conversation. Shared with the engine's `classifyProviderError`.
// The last one is `codex app-server` refusing a turn over 1,048,576 characters (JSON-RPC -32602).
export const CONTEXT_WINDOW = /context.?window|too many tokens|prompt is too long|input exceeds the maximum length/i

// The machine of the workspace, not the model: its memory or its disk ran out (the engine's own
// sentences, SQLite, the kernel), or it was too busy to finish a request in time. A bare ENOSPC is not
// the disk (the inotify watches, a full /tmp), and a bare undici timeout is as often a provider that
// never answered: the engine says the disk is full, or the machine too busy, in its own sentence once
// it has measured it.
export const MACHINE_MEMORY = /memory of the machine (is full|filled up)|cannot allocate memory|\benomem\b/i
export const MACHINE_DISK = /disk of the machine is full|sqlite_full|database or disk is full|\bdisk_full\b/i
export const MACHINE_BUSY = /machine was too busy/i

// The engine's sentence for a run it stopped because the model kept sending the same call and
// getting the same answer back (`ToolLoopError`).
export const TOOL_LOOP = /times in a row with the same input/i

// The API quotes the field names ("Invalid `signature` in `thinking` block"), a copy pasted out of a
// chat often loses the backticks.
const THINKING_REPLAY_REJECTED = /invalid `?signature`? in `?thinking`? block/i

// The engine's answer to a session id its coworker does not hold, and the code the hub answers with
// instead, whether it caught the mismatch itself or relays the engine's refusal.
export const ENGINE_SESSION_NOT_FOUND = 'session not found for this agent'
export const SESSION_NOT_FOUND = 'session_not_found'

// The engine's code and the hub's for a turn sent to an archived conversation: it runs again only once
// it is restored.
export const SESSION_ARCHIVED = 'session_archived'

// The hub's code for an answer sent from a card that no longer ends its conversation: answered
// meanwhile from the island, the inbox, a phone or by a teammate. Nothing was sent: the chat reads the
// conversation again instead.
export const REQUEST_ALREADY_ANSWERED = 'request_already_answered'

// Set by the phone when its network cut a reply it was reading and every attempt to pick the run up
// again failed: the run itself may well have finished on the machine (RER-1648).
export const STREAM_DROPPED = 'stream_dropped'

// The engine's code for a message sent under an approval card its coworker addressed to another member
// (`approver` of its config): that member alone answers it, and nothing else lands in the conversation
// until they do. The body names them (`approver`).
export const APPROVER_ONLY = 'approver_only'

// A bare 402 is the Rerun proxy's: the SDK drops its `rerun_budget_exhausted` body for the status
// text. A custom endpoint's 402 comes under the engine's own sentence: what the server wrote after it
// can quote a "402" of its own (a team id) and says nothing of the Rerun credit. Neither does a "402"
// inside a provider's item id ("fc_…afbf402050…") or a message index ("messages.402"). Nor does the
// 402 of ChatGPT's own backend, which a Codex sign-in reaches without going through Rerun: its URL, or
// its `deactivated_workspace` code when Codex leaves the URL out.
const HTTP_402 = /(?<![\w.])402\b/
const CHATGPT_BACKEND = 'chatgpt.com/backend-api'
const DEACTIVATED_WORKSPACE = 'deactivated_workspace'

function isRerunCreditRefusal(m: string): boolean {
    if (m.includes(RERUN_BUDGET_ERROR_CODE)) return true
    if (m.includes(CUSTOM_ENDPOINT_REFUSED.toLowerCase()) || m.includes(CHATGPT_BACKEND) || m.includes(DEACTIVATED_WORKSPACE)) return false
    return m.includes('payment required') || HTTP_402.test(m)
}

// Classified on the text rather than on a code, because what reaches the chat is `runs.error`, the
// flattened provider message the engine stored. The patterns mirror the engine's own
// `classifyProviderError`, so both ends agree on what a spent subscription looks like.
export function classifyChatError(message: string): ChatErrorKind {
    const m = message.toLowerCase()
    if (!m) return 'generic'
    if (m === STREAM_DROPPED) return 'connection_lost'
    // Anthropic refusing a thinking block the engine replayed against another tool list: the engine
    // built the request wrong, so another model fails the same way while a fresh run starts clean.
    if (THINKING_REPLAY_REJECTED.test(m)) return 'thinking_replay'
    if (TOOL_LOOP.test(m)) return 'tool_loop'
    if (isRerunCreditRefusal(m)) return 'budget'
    if (m.includes('run_in_flight')) return 'run_in_flight'
    if (m.includes(SESSION_ARCHIVED)) return 'session_archived'
    if (m.includes(SESSION_NOT_FOUND) || m.includes(ENGINE_SESSION_NOT_FOUND)) return 'session_gone'
    if (googleQuotaOf(m)?.kind === 'per_minute') return 'overloaded'
    if (CLAUDE_NO_SUBSCRIPTION.test(m) || SUBSCRIPTION_LIMIT.test(m)) return 'usage_limit'
    if (m.includes('interrupted: engine restarted') || m.includes('interrupted: claude sign-in renewed') || m.includes('ended the turn without a result')) return 'interrupted'
    if (PROVIDER_UNAUTHORIZED.test(m) || ANTHROPIC_KEY_NOT_SCOPED.test(m)) return 'unauthorized'
    if (MACHINE_DISK.test(m)) return 'machine_disk'
    if (MACHINE_MEMORY.test(m)) return 'machine_memory'
    if (MACHINE_BUSY.test(m)) return 'machine_busy'
    // An engine that restarted while the app was out of reach waits for the key of its credentials: a
    // moment and it is back, whatever the size of the machine.
    if (m.includes(ENGINE_SECRETS_LOCKED_CODE)) return 'machine_starting'
    if (PROVIDER_OVERLOADED.test(m)) return 'overloaded'
    if (CONTEXT_WINDOW.test(m)) return 'context_window'
    // OpenRouter's own wording when the model provider behind it refuses the request. The refusal
    // repeats on every retry of the same conversation, so the way out is another model.
    if (m.includes('provider returned error') || AZURE_REFUSAL.test(m) || m.includes(MICROSOFT_CONVERSATION_ENDED.toLowerCase())) return 'provider_error'
    return 'generic'
}
