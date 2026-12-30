import {
    ANTHROPIC_API_CREDITS,
    ANTHROPIC_API_SPEND_LIMIT,
    ANTIGRAVITY_LIMIT,
    ANTIGRAVITY_MODEL_NOT_IN_PLAN,
    ANTIGRAVITY_SUSPENDED,
    ANTIGRAVITY_VERIFY_ACCOUNT,
    AZURE_DEPLOYMENT_MISSING,
    MICROSOFT_LIMIT,
    MICROSOFT_MODEL_NOT_IN_LICENSE,
    MICROSOFT_NO_LICENSE,
    ANTHROPIC_KEY_NOT_SCOPED,
    CHATGPT_SPEND_CAP,
    CHATGPT_WORKSPACE_CREDITS,
    CHATGPT_WORKSPACE_LIMIT,
    CLAUDE_NO_SUBSCRIPTION,
    GROK_MODEL_NOT_IN_PLAN,
    GROK_NO_SUBSCRIPTION,
    GROK_WEEKLY_LIMIT,
    KIMI_CLIENT_REFUSED,
    KIMI_CONCURRENCY,
    KIMI_LIMIT,
    KIMI_MODEL_NOT_IN_PLAN,
    KIMI_NO_PLAN,
    isOpenaiApiCredits,
    OPENCODE_CREDITS_USED_UP,
    OPENCODE_GO_LIMIT,
    classifyChatError,
    googleQuotaOf,
    isOpencodePrivacyMessage,
    stripErrorPrefix,
    type ChatErrorKind,
} from './chat-error.js'
import type { Provider } from './agent.js'
import { modelLabel } from './models.js'

// The Rerun proxy returns 402 { error: 'rerun_budget_exhausted' } when a workspace
// has spent its monthly demo budget; the engine surfaces that marker in its run
// error. Runs after `unwrapChatError`, never before.
export function isBudgetExhausted(message: string): boolean {
    return classifyChatError(message) === 'budget'
}

// Which plan ran out, and over which window. Read from the text because that is all there is: the
// run carries no error code, and codex throws its server's message away and keeps only
// `usage_limit_exceeded` as a raw finish reason — which is precisely what identifies it, since
// claude-code's own raw reasons are `error_max_turns` and `error_during_execution`.
//
// `not_in_plan` is a model the plan does not include at all ("Fable 5.1 requires usage credits"),
// `credits` the paid overage spent (or, on `openai` and `anthropic`, the API account's prepaid
// credits), `spend` an organization's monthly cap, `no_subscription` an account with no plan at all,
// `verify` an account Google holds back until its owner verifies it (`verifyUrl`, when Google gave one),
// `suspended` an account Google turned Antigravity off for.
export type SubscriptionLimit = {
    plan: 'claude' | 'chatgpt' | 'opencode' | 'openai' | 'anthropic' | 'grok' | 'google' | 'antigravity' | 'kimi' | 'microsoft' | null
    scope: 'session' | 'weekly' | 'monthly' | 'model' | 'not_in_plan' | 'credits' | 'spend' | 'no_subscription' | 'verify' | 'suspended'
    modelName?: string
    resetsAt?: string
    verifyUrl?: string
}

// The provider whose mark stands for a plan that ran out, on the web and in the app.
export const SUBSCRIPTION_PLAN_PROVIDERS = { claude: 'claude', anthropic: 'anthropic', opencode: 'opencode', grok: 'grok', chatgpt: 'openai', openai: 'openai', google: 'google', antigravity: 'antigravity', kimi: 'kimi', microsoft: 'microsoft' } as const satisfies Record<NonNullable<SubscriptionLimit['plan']>, Provider>

// Claude appends " · resets 6:50pm (UTC)", Codex ends on "or try again at 4:44 PM.".
function resetTimeOf(message: string): string | undefined {
    const time = /· resets ([^·]+)/i.exec(message)?.[1] ?? retryTimeOf(message)
    return time?.trim() || undefined
}

// "try again at <time>" ends the message, on its last line: the time is what follows, without a closing period.
function retryTimeOf(message: string): string | undefined {
    const lastLine = message.slice(Math.max(...['\n', '\r', '\u2028', '\u2029'].map(lineBreak => message.lastIndexOf(lineBreak))) + 1)
    const said = /try again at /i.exec(lastLine)
    if (!said) return undefined
    const time = lastLine.slice(said.index + said[0].length)
    return time.length > 1 && time.endsWith('.') ? time.slice(0, -1) : time || undefined
}

const MODEL_LABEL_CHARACTER = /[\w.\- ]/

// The label is the run of name characters right before the first " requires usage credits" that has one.
function labelRequiringCredits(message: string): string | undefined {
    for (const { index } of message.matchAll(/ requires usage credits/gi)) {
        let start = index
        while (start > 0 && MODEL_LABEL_CHARACTER.test(message[start - 1])) start--
        if (start < index) return message.slice(start, index)
    }
    return undefined
}

function withReset(limit: SubscriptionLimit, message: string): SubscriptionLimit {
    const resetsAt = resetTimeOf(message)
    return resetsAt ? { ...limit, resetsAt } : limit
}

// Claude names the model by its label ("Fable 5.1 requires usage credits"), Codex by its id
// ("The 'gpt-6-astra' model is not supported", "The model `gpt-5.5` does not exist").
function modelNotInPlan(message: string): string | undefined {
    const label = labelRequiringCredits(message)
    if (label) return label.trim()
    const id = /the '([^']+)' model is not supported/i.exec(message)?.[1] ?? /the model `([^`]+)` does not exist/i.exec(message)?.[1]
    return id ? modelLabel(id) : undefined
}

// The engine rewrites what OpenCode answers into these two sentences (see `opencodeFetch`): its own
// wording names neither the plan nor the window. A key without a Go subscription is refused every Go
// model, free ones included, in OpenCode's own words.
function opencodeLimit(message: string, m: string): SubscriptionLimit | null {
    if (m.includes(OPENCODE_CREDITS_USED_UP.toLowerCase())) return { plan: 'opencode', scope: 'credits' }
    if (m.includes('active opencode go subscription is required')) return { plan: 'opencode', scope: 'not_in_plan' }
    if (!m.includes(OPENCODE_GO_LIMIT.toLowerCase())) return null
    const scope = m.includes('weekly') ? 'weekly' : m.includes('monthly') ? 'monthly' : 'session'
    return withReset({ plan: 'opencode', scope }, message)
}

// The engine writes these in place of what xAI answers (see `grokFetch`): xAI's body names the team.
function grokLimit(message: string, m: string): SubscriptionLimit | null {
    if (m.includes(GROK_NO_SUBSCRIPTION.toLowerCase())) return { plan: 'grok', scope: 'no_subscription' }
    if (m.includes(GROK_WEEKLY_LIMIT.toLowerCase())) return withReset({ plan: 'grok', scope: 'weekly' }, message)
    if (!m.includes(GROK_MODEL_NOT_IN_PLAN.toLowerCase())) return null
    const id = /grok plan does not include `([^`]+)`/i.exec(message)?.[1]
    return { plan: 'grok', scope: 'not_in_plan', ...(id ? { modelName: modelLabel(id) } : {}) }
}

// The engine writes these in place of what Antigravity answers (see `antigravityRefusal`).
function antigravityLimit(message: string, m: string): SubscriptionLimit | null {
    if (m.includes(ANTIGRAVITY_SUSPENDED.toLowerCase())) return { plan: 'antigravity', scope: 'suspended' }
    if (m.includes(ANTIGRAVITY_VERIFY_ACCOUNT.toLowerCase())) {
        const url = /https:\/\/accounts\.google\.com\/\S+/.exec(message)?.[0]
        return { plan: 'antigravity', scope: 'verify', ...(url ? { verifyUrl: url } : {}) }
    }
    if (m.includes(ANTIGRAVITY_MODEL_NOT_IN_PLAN.toLowerCase())) {
        const id = /google ai plan does not include `([^`]+)`/i.exec(message)?.[1]
        return { plan: 'antigravity', scope: 'not_in_plan', ...(id ? { modelName: modelLabel(id) } : {}) }
    }
    if (!m.includes(ANTIGRAVITY_LIMIT.toLowerCase())) return null
    return withReset({ plan: 'antigravity', scope: m.includes('weekly window') ? 'weekly' : 'session' }, message)
}

// The engine writes these in place of what Kimi answers (see `kimiFailureSentence` in the engine).
function kimiLimit(message: string, m: string): SubscriptionLimit | null {
    if (m.includes(KIMI_NO_PLAN.toLowerCase())) return { plan: 'kimi', scope: 'no_subscription' }
    if (m.includes(KIMI_MODEL_NOT_IN_PLAN.toLowerCase())) {
        const id = /kimi code plan does not include `([^`]+)`/i.exec(message)?.[1]
        return { plan: 'kimi', scope: 'not_in_plan', ...(id ? { modelName: modelLabel(id) } : {}) }
    }
    if (!m.includes(KIMI_LIMIT.toLowerCase())) return null
    const scope = m.includes('weekly window') ? 'weekly' : m.includes('monthly window') ? 'monthly' : 'session'
    return withReset({ plan: 'kimi', scope }, message)
}

// An Azure deployment that is gone is no plan of the person's: the notice names the model and offers another.
function azureLimit(message: string, m: string): SubscriptionLimit | null {
    if (!m.includes(AZURE_DEPLOYMENT_MISSING.toLowerCase())) return null
    const id = /azure resource has no deployment `([^`]+)`/i.exec(message)?.[1]
    return { plan: null, scope: 'not_in_plan', ...(id ? { modelName: modelLabel(id) } : {}) }
}

// The engine writes these in place of what Copilot answers (see `agents/microsoft/model.ts`).
function microsoftLimit(message: string, m: string): SubscriptionLimit | null {
    if (m.includes(MICROSOFT_NO_LICENSE.toLowerCase())) return { plan: 'microsoft', scope: 'not_in_plan' }
    if (m.includes(MICROSOFT_MODEL_NOT_IN_LICENSE.toLowerCase())) {
        const id = /microsoft 365 copilot does not serve `([^`]+)`/i.exec(message)?.[1]
        return { plan: 'microsoft', scope: 'not_in_plan', ...(id ? { modelName: modelLabel(id) } : {}) }
    }
    if (!m.includes(MICROSOFT_LIMIT.toLowerCase())) return null
    return withReset({ plan: 'microsoft', scope: 'session' }, message)
}

export function describeSubscriptionLimit(raw: string): SubscriptionLimit {
    const message = stripErrorPrefix(raw)
    const m = message.toLowerCase()
    // Before the Claude rules: a Console model is often a Claude, and its 402 names it.
    const opencode = opencodeLimit(message, m)
    if (opencode) return opencode
    const grok = grokLimit(message, m)
    if (grok) return grok
    const antigravity = antigravityLimit(message, m)
    if (antigravity) return antigravity
    const kimi = kimiLimit(message, m)
    if (kimi) return kimi
    const azure = azureLimit(message, m)
    if (azure) return azure
    const microsoft = microsoftLimit(message, m)
    if (microsoft) return microsoft
    if (CLAUDE_NO_SUBSCRIPTION.test(message)) return { plan: 'claude', scope: 'no_subscription' }
    if (isOpenaiApiCredits(message)) return { plan: 'openai', scope: 'credits' }
    if (ANTHROPIC_API_CREDITS.test(message)) return { plan: 'anthropic', scope: 'credits' }
    if (ANTHROPIC_API_SPEND_LIMIT.test(message)) return { plan: 'anthropic', scope: 'spend' }
    const google = googleQuotaOf(message)
    if (google?.kind === 'model_excluded') return { plan: google.freeTier ? 'google' : null, scope: 'not_in_plan', modelName: modelLabel(google.model) }
    if (m.includes(CHATGPT_WORKSPACE_LIMIT.toLowerCase())) {
        if (CHATGPT_WORKSPACE_CREDITS.test(message)) return { plan: 'chatgpt', scope: 'credits' }
        if (CHATGPT_SPEND_CAP.test(message)) return { plan: 'chatgpt', scope: 'spend' }
    }
    const codex = m.includes('codex') || m.includes('chatgpt')
    if (m.includes('requires usage credits') || m.includes('usage credits required')) return { plan: 'claude', scope: 'not_in_plan', modelName: modelNotInPlan(message) }
    if (m.includes('not supported when using codex') || m.includes('does not exist or you do not have access')) return { plan: codex ? 'chatgpt' : null, scope: 'not_in_plan', modelName: modelNotInPlan(message) }
    if (m.includes('out of usage credits')) return { plan: 'claude', scope: 'credits' }
    if (m.includes('monthly spend limit')) return { plan: 'claude', scope: 'spend' }
    if (m.includes('hit your usage limit')) return withReset({ plan: 'chatgpt', scope: 'session' }, message)
    if (m.includes('session limit') || m.includes('5-hour limit')) return withReset({ plan: 'claude', scope: 'session' }, message)
    if (m.includes('weekly limit')) return withReset({ plan: 'claude', scope: 'weekly' }, message)
    if (m.includes('opus limit')) return withReset({ plan: 'claude', scope: 'model', modelName: 'Opus' }, message)
    if (m.includes('sonnet limit')) return withReset({ plan: 'claude', scope: 'model', modelName: 'Sonnet' }, message)
    if (m.includes('usage_limit_exceeded')) return { plan: 'chatgpt', scope: 'session' }
    if (m.includes('claude')) return { plan: 'claude', scope: 'session' }
    return { plan: null, scope: 'session' }
}

// Without a link of its own, Google's answer on its forum is the age check of the account.
const GOOGLE_AGE_VERIFICATION_URL = 'myaccount.google.com/age-verification'

const PLAN_LABELS: Record<'claude' | 'chatgpt' | 'opencode' | 'grok' | 'antigravity' | 'kimi' | 'microsoft', string> = { claude: 'Claude', chatgpt: 'ChatGPT', opencode: 'OpenCode Go', grok: 'Grok', antigravity: 'Google AI', kimi: 'Kimi Code', microsoft: 'Microsoft 365 Copilot' }

type TitledKind = Exclude<ChatErrorKind, 'generic' | 'usage_limit'>
type ExplainedKind = Exclude<TitledKind, 'run_in_flight'>

const EXPLAINED_KINDS: readonly ExplainedKind[] = ['budget', 'unauthorized', 'overloaded', 'context_window', 'provider_error', 'thinking_replay', 'interrupted', 'session_gone', 'session_archived', 'machine_memory', 'machine_disk', 'machine_busy', 'machine_starting', 'tool_loop', 'connection_lost']

type LimitTitleKey = 'usageLimit' | 'modelUnavailable' | 'anyModelUnavailable' | 'modelNotInPlan' | 'anyModelNotInPlan' | 'credits' | 'spend' | 'window' | 'model' | 'claudeSession' | 'usage' | 'opencodeCredits' | 'opencodeNoGo' | 'opencodeWindow' | 'opencode' | 'openaiCredits' | 'anthropicCredits' | 'anthropicSpend' | 'grokNoSubscription' | 'kimiNoPlan' | 'claudeNoPlan' | 'googleFreeTier' | 'antigravityVerify' | 'antigravitySuspended'
type LimitMessageKey = 'googleFreeTier' | 'grokNoSubscription' | 'kimiNoPlan' | 'claudeNoPlan' | 'monthlyResets' | 'monthly' | 'antigravityVerify' | 'antigravityVerifyLink' | 'antigravitySuspended' | 'openaiCredits' | 'anthropicCredits' | 'anthropicSpend' | 'chatgptCredits' | 'chatgptSpend' | 'opencodeCredits' | 'opencodeNoGo' | 'opencodeWindowResets' | 'opencodeWindow' | 'modelUnavailable' | 'anyModelUnavailable' | 'modelNotInPlan' | 'anyModelNotInPlan' | 'usageLimit' | 'credits' | 'spend' | 'weeklyResets' | 'weekly' | 'model' | 'sessionResets' | 'session'

// The `chatErrors` namespace: next-intl's, use-intl's or the server's `t` of it fits as is.
export type ChatErrorCopy = (key: 'generic' | 'modelAtCapacity.title' | 'modelAtCapacity.message' | 'providerRefusal.message' | 'anthropicKeyNotScoped.title' | 'anthropicKeyNotScoped.message' | `kimi.${KimiNotice}.title` | `kimi.${KimiNotice}.message` | 'noAi.title' | 'noAi.message' | 'opencodePrivacy.title' | 'opencodePrivacy.region' | 'opencodePrivacy.training' | `titles.${TitledKind}` | `messages.${ExplainedKind}` | `limits.titles.${LimitTitleKey}` | `limits.messages.${LimitMessageKey}`, values?: Record<string, string>) => string

// The same copy where the organization closed the credits: a run they no longer pay for has no AI to run
// on, and nothing says what used to pay for it.
export function withoutCreditWords(t: ChatErrorCopy): ChatErrorCopy {
    return (key, values) => t(key === 'titles.budget' ? 'noAi.title' : key === 'messages.budget' ? 'noAi.message' : key, values)
}

function noPlanKey(limit: SubscriptionLimit): 'claudeNoPlan' | 'kimiNoPlan' | 'grokNoSubscription' {
    if (limit.plan === 'claude') return 'claudeNoPlan'
    return limit.plan === 'kimi' ? 'kimiNoPlan' : 'grokNoSubscription'
}

function opencodeLimitMessage(limit: SubscriptionLimit, t: ChatErrorCopy): string {
    if (limit.scope === 'credits') return t('limits.messages.opencodeCredits')
    if (limit.scope === 'not_in_plan') return t('limits.messages.opencodeNoGo')
    return limit.resetsAt ? t('limits.messages.opencodeWindowResets', { window: limit.scope, resetsAt: limit.resetsAt }) : t('limits.messages.opencodeWindow', { window: limit.scope })
}

function opencodeLimitTitle(limit: SubscriptionLimit, t: ChatErrorCopy): string {
    if (limit.scope === 'credits') return t('limits.titles.opencodeCredits')
    if (limit.scope === 'not_in_plan') return t('limits.titles.opencodeNoGo')
    if (limit.scope === 'weekly' || limit.scope === 'monthly') return t('limits.titles.opencodeWindow', { window: limit.scope })
    return t('limits.titles.opencode')
}

// The one line the notice puts under its title. It names the plan the user pays for rather than
// "the provider", because a Box can hold both and only one of them is out.
export function subscriptionLimitMessage(limit: SubscriptionLimit, t: ChatErrorCopy): string {
    if (limit.plan === 'opencode') return opencodeLimitMessage(limit, t)
    if (limit.scope === 'no_subscription') return t(`limits.messages.${noPlanKey(limit)}`)
    if (limit.scope === 'suspended') return t('limits.messages.antigravitySuspended')
    if (limit.scope === 'verify') return limit.verifyUrl ? t('limits.messages.antigravityVerifyLink', { url: limit.verifyUrl }) : t('limits.messages.antigravityVerify', { url: GOOGLE_AGE_VERIFICATION_URL })
    if (limit.plan === 'openai') return t('limits.messages.openaiCredits')
    if (limit.plan === 'anthropic') return limit.scope === 'spend' ? t('limits.messages.anthropicSpend') : t('limits.messages.anthropicCredits')
    if (limit.plan === 'google') return t('limits.messages.googleFreeTier', { model: limit.modelName ?? '' })
    if (limit.scope === 'not_in_plan') {
        const model = limit.modelName
        if (!limit.plan) return model ? t('limits.messages.modelUnavailable', { model }) : t('limits.messages.anyModelUnavailable')
        const plan = PLAN_LABELS[limit.plan]
        return model ? t('limits.messages.modelNotInPlan', { plan, model }) : t('limits.messages.anyModelNotInPlan', { plan })
    }
    if (!limit.plan) return t('limits.messages.usageLimit')
    if (limit.plan === 'chatgpt' && limit.scope === 'credits') return t('limits.messages.chatgptCredits')
    if (limit.plan === 'chatgpt' && limit.scope === 'spend') return t('limits.messages.chatgptSpend')
    const plan = PLAN_LABELS[limit.plan]
    if (limit.scope === 'credits') return t('limits.messages.credits', { plan })
    if (limit.scope === 'spend') return t('limits.messages.spend', { plan })
    if (limit.scope === 'weekly') return limit.resetsAt ? t('limits.messages.weeklyResets', { plan, resetsAt: limit.resetsAt }) : t('limits.messages.weekly', { plan })
    if (limit.scope === 'monthly') return limit.resetsAt ? t('limits.messages.monthlyResets', { plan, resetsAt: limit.resetsAt }) : t('limits.messages.monthly', { plan })
    if (limit.scope === 'model') return t('limits.messages.model', { plan, model: limit.modelName ?? '' })
    return limit.resetsAt ? t('limits.messages.sessionResets', { plan, resetsAt: limit.resetsAt }) : t('limits.messages.session', { plan })
}

export function subscriptionLimitTitle(limit: SubscriptionLimit, t: ChatErrorCopy): string {
    if (limit.plan === 'opencode') return opencodeLimitTitle(limit, t)
    if (limit.scope === 'no_subscription') return t(`limits.titles.${noPlanKey(limit)}`)
    if (limit.scope === 'suspended') return t('limits.titles.antigravitySuspended')
    if (limit.scope === 'verify') return t('limits.titles.antigravityVerify')
    if (limit.plan === 'openai') return t('limits.titles.openaiCredits')
    if (limit.plan === 'anthropic') return limit.scope === 'spend' ? t('limits.titles.anthropicSpend') : t('limits.titles.anthropicCredits')
    if (limit.plan === 'google') return t('limits.titles.googleFreeTier', { model: limit.modelName ?? '' })
    if (limit.scope === 'not_in_plan') {
        const model = limit.modelName
        if (!limit.plan) return model ? t('limits.titles.modelUnavailable', { model }) : t('limits.titles.anyModelUnavailable')
        const plan = PLAN_LABELS[limit.plan]
        return model ? t('limits.titles.modelNotInPlan', { plan, model }) : t('limits.titles.anyModelNotInPlan', { plan })
    }
    if (!limit.plan) return t('limits.titles.usageLimit')
    const plan = PLAN_LABELS[limit.plan]
    if (limit.scope === 'credits') return t('limits.titles.credits', { plan })
    if (limit.scope === 'spend') return t('limits.titles.spend', { plan })
    if (limit.scope === 'weekly' || limit.scope === 'monthly') return t('limits.titles.window', { plan, window: limit.scope })
    if (limit.scope === 'model') return t('limits.titles.model', { plan, model: limit.modelName ?? '' })
    return limit.plan === 'claude' ? t('limits.titles.claudeSession', { plan }) : t('limits.titles.usage', { plan })
}

// Codex's wording when one model has no room while the provider itself is fine: the notice names
// the model rather than the provider, and points at the other models as much as at a retry.
function isModelAtCapacity(kind: ChatErrorKind, message: string): boolean {
    return kind === 'overloaded' && /at capacity/i.test(message)
}

// Two refusals of Kimi that no window or plan explains: the account busy elsewhere, and a version of
// Kimi Code CLI Kimi no longer serves. Neither is retried, so each says what to do instead.
type KimiNotice = 'concurrency' | 'clientRefused'

function kimiNoticeOf(message: string): KimiNotice | null {
    if (message.includes(KIMI_CONCURRENCY)) return 'concurrency'
    if (message.includes(KIMI_CLIENT_REFUSED)) return 'clientRefused'
    return null
}

// Reconnecting the same key fails the same way: the notice says which key to make instead.
export function isAnthropicKeyNotScoped(kind: ChatErrorKind, message: string): boolean {
    return kind === 'unauthorized' && ANTHROPIC_KEY_NOT_SCOPED.test(message)
}

// Another model may well run, so the notice still offers one, but it says which OpenCode setting
// turned this one away: "switch to another model" alone sent people round the whole catalog.
function isOpencodePrivacyRefusal(kind: ChatErrorKind, message: string): boolean {
    return kind === 'provider_error' && isOpencodePrivacyMessage(message)
}

// What the provider said when it turned the request down, as the engine kept it: the only way to tell a
// size limit from an unsupported parameter (RER-848). A body quoted whole can run to pages. Only what
// follows the marker is a reason: a retried 5xx reads "Failed after 3 attempts. Last error: Provider
// returned error", with nothing after it.
const REFUSAL_REASON_MAX_LENGTH = 300
const PROVIDER_REFUSAL_REASON = /provider returned error:\s*(\S[\s\S]*)$/i

function providerRefusalReason(message: string): string | null {
    const reason = PROVIDER_REFUSAL_REASON.exec(stripErrorPrefix(message))?.[1]?.trim()
    if (!reason) return null
    return reason.length > REFUSAL_REASON_MAX_LENGTH ? `${reason.slice(0, REFUSAL_REASON_MAX_LENGTH)}…` : reason
}

// A generic error has no headline worth more than its own text, so it gets none.
export function chatErrorTitle(kind: ChatErrorKind, message: string, t: ChatErrorCopy): string | null {
    const kimi = kimiNoticeOf(message)
    if (kimi) return t(`kimi.${kimi}.title`)
    if (kind === 'generic') return null
    if (kind === 'usage_limit') return subscriptionLimitTitle(describeSubscriptionLimit(message), t)
    if (isModelAtCapacity(kind, message)) return t('modelAtCapacity.title')
    if (isAnthropicKeyNotScoped(kind, message)) return t('anthropicKeyNotScoped.title')
    if (isOpencodePrivacyRefusal(kind, message)) return t('opencodePrivacy.title')
    return t(`titles.${kind}`)
}

const isExplainedKind = (kind: ChatErrorKind): kind is ExplainedKind => (EXPLAINED_KINDS as readonly ChatErrorKind[]).includes(kind)

// An error no kind explains reads as the provider wrote it, untranslated: it is all there is to say.
// `quoteReason: false` keeps a refusal to its short sentence, for a push cut at a lock screen's length.
export function friendlyError(message: string, t: ChatErrorCopy, { quoteReason = true }: { quoteReason?: boolean } = {}): string {
    if (!message) return t('generic')
    const kind = classifyChatError(message)
    if (kind === 'usage_limit') return subscriptionLimitMessage(describeSubscriptionLimit(message), t)
    const kimi = kimiNoticeOf(message)
    if (kimi) return t(`kimi.${kimi}.message`)
    if (isModelAtCapacity(kind, message)) return t('modelAtCapacity.message')
    if (isAnthropicKeyNotScoped(kind, message)) return t('anthropicKeyNotScoped.message')
    if (isOpencodePrivacyRefusal(kind, message)) return /trains on request data|privacy#training\b/i.test(message) ? t('opencodePrivacy.training') : t('opencodePrivacy.region')
    const refusalReason = kind === 'provider_error' && quoteReason ? providerRefusalReason(message) : null
    if (refusalReason) return t('providerRefusal.message', { reason: refusalReason })
    if (isExplainedKind(kind)) return t(`messages.${kind}`)
    return stripErrorPrefix(message) || t('generic')
}

/**
 * The run a teammate holds the conversation with, when that is why a send was refused. Read from
 * the raw response body, before `unwrapChatError` reduces it to its `error` field.
 */
export function teammateRunOf(rawMessage: string): { runId: string | null } | null {
    try {
        const body = JSON.parse(rawMessage) as { heldByTeammate?: unknown; runId?: unknown }
        if (body.heldByTeammate !== true) return null
        return { runId: typeof body.runId === 'string' ? body.runId : null }
    } catch {
        return null
    }
}

// The send started the agent's install while another conversation already runs it: the chat
// answers with that conversation, for the tab to open instead of a second install.
export function installInFlightOf(rawMessage: string): { sessionId: string } | null {
    try {
        const body = JSON.parse(rawMessage) as { error?: unknown; sessionId?: unknown }
        if (body.error !== 'install_in_flight' || typeof body.sessionId !== 'string') return null
        return { sessionId: body.sessionId }
    } catch {
        return null
    }
}
