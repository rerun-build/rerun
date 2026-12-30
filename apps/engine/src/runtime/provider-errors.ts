import { APICallError, LoadAPIKeyError, RetryError } from 'ai'
import { ANTHROPIC_KEY_NOT_SCOPED, ANTIGRAVITY_SUSPENDED, ANTIGRAVITY_VERIFY_ACCOUNT, CHATGPT_SPEND_CAP, CHATGPT_WORKSPACE_CREDITS, CHATGPT_WORKSPACE_LIMIT, CLAUDE_NO_SUBSCRIPTION, CONTEXT_WINDOW, googleQuotaOf, MODEL_NOT_IN_PLAN, OPENAI_API_CREDITS_USED_UP, PROVIDER_OVERLOADED, PROVIDER_UNAUTHORIZED, RERUN_BUDGET_ERROR_CODE, RUN_ERROR_CODES, stripErrorPrefix, SUBSCRIPTION_LIMIT, urlHost, type Provider, type RunErrorCode } from '@rerun/contracts'
import type { SwitchReason } from '../agents/backups.js'
import { parseJsonOr } from '../lib/json.js'
import { isRerunBudgetError } from './budget-latch.js'

// The raw finish reason `openrouterStreamRetryMiddleware` puts on a step whose stream was cut and
// could not be replayed. A finish rather than an error part: `onFinish` is the callback that keeps
// the steps the run had already completed.
export const STREAM_CUT_RAW_REASON = 'stream_cut'

// The message is what the chat classifies as an interrupted run, so the notice offers to pick the
// run back up instead of showing a raw stack.
export class ProviderStreamCutError extends Error {
    constructor() {
        super('the provider ended the turn without a result')
        this.name = 'ProviderStreamCutError'
    }
}

// A request the provider turned down as malformed: the same request will be turned down again, so
// the reason is kept in the message. It still reads "Provider returned error", which is what the chat
// classifies as a refusal.
export class ProviderRefusedError extends Error {
    constructor(reason: string | null) {
        super(reason ? `Provider returned error: ${reason}` : 'Provider returned error')
        this.name = 'ProviderRefusedError'
    }
}

// A 401 on a Claude token the engine itself replaced or let lapse while the run held it: the
// connection is fine, the run was only cut off, and the chat offers to pick it back up.
export class ClaudeSignInRenewedError extends Error {
    constructor() {
        super('interrupted: Claude sign-in renewed during the run')
        this.name = 'ClaudeSignInRenewedError'
    }
}

// The CLI providers report a failed turn as a *finish*, not as an error: codex maps
// `turn/completed status:'failed'` to a plain finish part carrying `usage_limit_exceeded` or
// `context_window_exceeded` as its raw reason, and claude-code does the same with
// `error_during_execution`. Without this table a spent subscription reads as a successful, empty
// turn: the run is stored `done`, a "completed" notification goes out and the curator runs.
const RAW_FINISH_CODES: Record<string, RunErrorCode> = {
    usage_limit_exceeded: RUN_ERROR_CODES.usageLimit,
    context_window_exceeded: RUN_ERROR_CODES.contextWindow,
    error_max_turns: RUN_ERROR_CODES.contextWindow,
    error_during_execution: RUN_ERROR_CODES.turnFailed,
    [STREAM_CUT_RAW_REASON]: RUN_ERROR_CODES.streamIncomplete,
}

export function classifyFinishReason(finishReason: string | undefined, rawFinishReason: string | undefined): RunErrorCode | null {
    if (rawFinishReason && RAW_FINISH_CODES[rawFinishReason]) return RAW_FINISH_CODES[rawFinishReason]
    if (finishReason === 'error') return RUN_ERROR_CODES.turnFailed
    return null
}

// `length` on its own is a genuine `max_tokens` truncation, which is a successful turn. Only a raw
// reason we recognise as a failure turns a finish into an error.
export function isFailedFinish(finishReason: string | undefined, rawFinishReason: string | undefined): boolean {
    return classifyFinishReason(finishReason, rawFinishReason) !== null
}

// A custom endpoint is a server its owner runs, often on their own machine: one that is stopped,
// asleep or out of the engine's reach fails before any HTTP status exists, and the SDK's own
// "Cannot connect to API" does not say which address it tried.
export class CustomEndpointUnreachableError extends Error {
    constructor(host: string, code: string) {
        super(`Could not reach the custom endpoint at ${host} (${code}). Check that the server is running and reachable from the engine.`)
        this.name = 'CustomEndpointUnreachableError'
    }
}

const UNREACHABLE = /\b(ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT)\b/

export function unreachableEndpointError(baseUrl: string | undefined, error: unknown): CustomEndpointUnreachableError | null {
    const cause = RetryError.isInstance(error) ? error.lastError : error
    const code = UNREACHABLE.exec(errorText(cause))?.[1] ?? UNREACHABLE.exec(errorText((cause as { cause?: unknown })?.cause))?.[1]
    if (!code) return null
    return new CustomEndpointUnreachableError(baseUrl ? (urlHost(baseUrl) ?? baseUrl) : 'its address', code)
}

// undici gave up waiting for a model: for its headers, or for the next piece of its body. The SDK
// keeps undici's words in the message or in the cause ("Cannot connect to API: Headers Timeout Error").
const FETCH_TIMED_OUT = /headers timeout|body timeout|UND_ERR_(?:HEADERS|BODY)_TIMEOUT/i

export function isFetchTimeout(error: unknown): boolean {
    const cause = RetryError.isInstance(error) ? error.lastError : error
    return FETCH_TIMED_OUT.test(errorText(cause)) || FETCH_TIMED_OUT.test(errorText((cause as { cause?: unknown })?.cause))
}


function serialized(value: unknown): string {
    try {
        return JSON.stringify(value) ?? String(value)
    } catch {
        return String(value)
    }
}

function errorText(error: unknown): string {
    if (error instanceof Error) return `${error.message} ${String((error as { cause?: unknown }).cause ?? '')}`
    return typeof error === 'object' && error !== null ? serialized(error) : String(error)
}

// What a failed run stores and shows. `@ai-sdk/openai` hands an error event of the Responses stream
// over as the raw chunk, `{ type: 'error', error: { code, message } }`, which `String()` turns into
// "[object Object]".
export function errorMessageOf(error: unknown): string {
    if (error instanceof Error || typeof error !== 'object' || error === null) return String(error)
    const { message, error: inner } = error as { message?: unknown; error?: { message?: unknown } }
    const innerMessage = inner?.message
    if (typeof innerMessage === 'string' && innerMessage) return innerMessage
    if (typeof message === 'string' && message) return message
    return serialized(error)
}

// OpenRouter answers a refusal with its own "Provider returned error" and puts what the model provider
// said in `error.metadata.raw`, often a JSON body of its own. The SDK's parsed `data` drops `metadata`,
// so it is read from the raw response body. Mistral puts its `message` at the root of the body, where
// the SDK does not look either.
export function upstreamReason(error: unknown): string | null {
    if (!APICallError.isInstance(error) || !error.responseBody) return null
    const body = parseJsonOr(error.responseBody, null) as { error?: { message?: unknown; metadata?: { raw?: unknown } }; message?: unknown } | null
    const raw = body?.error?.metadata?.raw
    if (typeof raw === 'string') {
        const nested = parseJsonOr(raw, null) as { message?: unknown; error?: { message?: unknown } } | null
        const message = nested?.message ?? nested?.error?.message
        return typeof message === 'string' ? message : raw
    }
    const message = body?.error?.message ?? body?.message
    return typeof message === 'string' && message !== error.message ? message : null
}

// `@ai-sdk/google` already makes the body's message the error's own, so `upstreamReason` finds
// nothing more in it: the error's message is then the reason, unless it is OpenRouter's bare refusal.
export function refusalReason(error: unknown): string | null {
    const upstream = upstreamReason(error)
    if (upstream) return upstream
    if (!APICallError.isInstance(error) || !error.responseBody) return null
    return /^provider returned error$/i.test(error.message.trim()) ? null : error.message
}

// The provider's own error code: on an error event of the OpenAI Responses stream, or in the body of
// a refused call, which the SDK keeps out of the error's message.
function providerErrorCodeOf(error: unknown): string | null {
    const cause = RetryError.isInstance(error) ? error.lastError : error
    if (APICallError.isInstance(cause)) {
        const body = (cause.data ?? (cause.responseBody ? parseJsonOr(cause.responseBody, null) : null)) as { error?: { code?: unknown } } | null
        return typeof body?.error?.code === 'string' ? body.error.code : null
    }
    if (cause instanceof Error || typeof cause !== 'object' || cause === null) return null
    const code = (cause as { error?: { code?: unknown } }).error?.code
    return typeof code === 'string' ? code : null
}

// An OpenAI API key whose account has no prepaid credits left. Stored under the sentence the chat
// names OpenAI by, since OpenAI's older wording reads like any provider's rate limit.
class OpenAiCreditsError extends Error {
    constructor(reason: string) {
        super(`${OPENAI_API_CREDITS_USED_UP}: ${reason}`)
        this.name = 'OpenAiCreditsError'
    }
}

export function openAiCreditsError(provider: Provider, error: unknown): OpenAiCreditsError | null {
    if (provider !== 'openai') return null
    if (providerErrorCodeOf(error) !== 'insufficient_quota' && !/no credits remaining/i.test(errorText(error))) return null
    const cause = RetryError.isInstance(error) ? error.lastError : error
    return new OpenAiCreditsError(stripErrorPrefix(errorMessageOf(cause)))
}

// A ChatGPT workspace, billed by a Codex sign-in, out of credits or at its spend cap. Stored under
// the sentence the chat names ChatGPT by: Codex only says "workspace", which reads as Rerun's own.
class ChatGptWorkspaceError extends Error {
    constructor(reason: string) {
        super(`${CHATGPT_WORKSPACE_LIMIT}: ${reason}`)
        this.name = 'ChatGptWorkspaceError'
    }
}

export function chatGptWorkspaceError(provider: Provider, error: unknown): ChatGptWorkspaceError | null {
    if (provider !== 'codex') return null
    const text = errorText(error)
    if (!CHATGPT_WORKSPACE_CREDITS.test(text) && !CHATGPT_SPEND_CAP.test(text)) return null
    const cause = RetryError.isInstance(error) ? error.lastError : error
    return new ChatGptWorkspaceError(stripErrorPrefix(errorMessageOf(cause)))
}

function apiCallErrorCode(error: unknown): RunErrorCode | null {
    if (!APICallError.isInstance(error)) return null
    const data = error.data as { exitCode?: unknown; code?: unknown } | undefined
    if (error.statusCode === 401 || data?.exitCode === 401) return RUN_ERROR_CODES.unauthorized
    if (typeof data?.code === 'string' && /^(401|unauthorized|auth)$/i.test(data.code)) return RUN_ERROR_CODES.unauthorized
    if (error.statusCode === 429) return RUN_ERROR_CODES.overloaded
    if (error.isRetryable && PROVIDER_OVERLOADED.test(errorText(error))) return RUN_ERROR_CODES.overloaded
    return null
}

// The providers whose 402 nothing words: an OpenRouter key, and a custom endpoint or an Azure resource
// (`customEndpointFetch` keeps the status under its own sentence). Whatever the server says after it, the
// account behind the connection cannot pay for the request, and another connection of the chain can.
const PAYS_FROM_ITS_OWN_CREDIT = new Set<Provider>(['openrouter', 'custom', 'azure'])

export function paymentRequired(provider: Provider, error: unknown): boolean {
    if (!PAYS_FROM_ITS_OWN_CREDIT.has(provider)) return false
    const cause = RetryError.isInstance(error) ? error.lastError : error
    return APICallError.isInstance(cause) && cause.statusCode === 402
}

export const isClaudePlanEnded = (error: unknown): boolean => CLAUDE_NO_SUBSCRIPTION.test(errorText(error))

function isServerError(error: unknown): boolean {
    const cause = RetryError.isInstance(error) ? error.lastError : error
    return APICallError.isInstance(cause) && cause.statusCode !== undefined && cause.statusCode >= 500
}

// undici's own words when the server hangs up mid-answer ("TypeError: terminated", "other side
// closed") or the socket dies under it, and the AI SDK's for a request that never got an answer.
const CONNECTION_CUT = /^terminated\b|TypeError: terminated|other side closed|socket hang up|Cannot connect to API|\b(ECONNRESET|EPIPE|UND_ERR_SOCKET)\b/i

export function isConnectionLost(error: unknown): boolean {
    const cause = RetryError.isInstance(error) ? error.lastError : error
    const nested = (cause as { cause?: unknown })?.cause
    return [cause, nested].some(e => CONNECTION_CUT.test(errorText(e)) || UNREACHABLE.test(errorText(e)))
}

// A failure of the provider rather than of the request: the next model of the chain takes the turn
// over, where the same request would only be turned down again after a refusal or a full context.
const PASSING_FAILURES = new Set<RunErrorCode>([RUN_ERROR_CODES.overloaded, RUN_ERROR_CODES.streamIncomplete, RUN_ERROR_CODES.unavailable])

// Why a failed turn moves to a backup, if it does: the plan's limit, a passing failure, or an account
// its provider signed out (another account of the chain still answers).
export function switchReasonOf(errorCode: RunErrorCode | null | undefined): SwitchReason | null {
    if (errorCode === RUN_ERROR_CODES.usageLimit) return 'limit'
    if (errorCode === RUN_ERROR_CODES.unauthorized) return 'signedOut'
    return errorCode != null && PASSING_FAILURES.has(errorCode) ? 'error' : null
}

// An account its provider turned off: no window and no new try brings it back, only its owner's appeal.
export function isSuspendedAccount(error: unknown): boolean {
    return errorText(error).toLowerCase().includes(ANTIGRAVITY_SUSPENDED.toLowerCase())
}

export function classifyProviderError(provider: Provider, error: unknown): RunErrorCode | null {
    if (provider === 'rerun' && isRerunBudgetError(error)) return RERUN_BUDGET_ERROR_CODE
    const text = `${errorText(error)} ${upstreamReason(error) ?? ''} ${providerErrorCodeOf(error) ?? ''}`
    // Both CLIs surface a spent subscription as free text on a generic error, with no status code
    // and no error kind of their own. Claude Code names the window that ran out rather than saying
    // "usage limit" at all: "You've hit your session limit · resets 3pm".
    // Google words every quota as a spent one: a per-minute quota frees up on its own (`googleFetch`
    // already waited for it), a model outside the key's tier never does, so neither is paused for
    // like a plan's window.
    const googleQuota = googleQuotaOf(text)?.kind
    if (googleQuota === 'model_excluded') return RUN_ERROR_CODES.modelNotInPlan
    if (googleQuota === 'per_minute') return RUN_ERROR_CODES.overloaded
    if (MODEL_NOT_IN_PLAN.test(text)) return RUN_ERROR_CODES.modelNotInPlan
    // Worded like a plan limit in the chat as well, but a backup takes over and nothing is waited for.
    if (isSuspendedAccount(error)) return RUN_ERROR_CODES.unauthorized
    // The chat words it like a plan limit, but no window brings the account back: only its owner can,
    // at Google. Neither waited for nor handed to a backup, and not a sign-in to renew either.
    if (text.toLowerCase().includes(ANTIGRAVITY_VERIFY_ACCOUNT.toLowerCase())) return null
    if (isClaudePlanEnded(error)) return RUN_ERROR_CODES.unauthorized
    if (SUBSCRIPTION_LIMIT.test(text)) return RUN_ERROR_CODES.usageLimit
    if (LoadAPIKeyError.isInstance(error)) return RUN_ERROR_CODES.unauthorized
    // The AI SDK gives up on a retryable status after its own attempts and wraps the last one.
    const fromApiCall = apiCallErrorCode(RetryError.isInstance(error) ? error.lastError : error)
    if (fromApiCall) return fromApiCall
    if (ANTHROPIC_KEY_NOT_SCOPED.test(text)) return RUN_ERROR_CODES.unauthorized
    if (PROVIDER_UNAUTHORIZED.test(text)) return RUN_ERROR_CODES.unauthorized
    if (paymentRequired(provider, error)) return RUN_ERROR_CODES.usageLimit
    if (PROVIDER_OVERLOADED.test(text)) return RUN_ERROR_CODES.overloaded
    if (CONTEXT_WINDOW.test(text)) return RUN_ERROR_CODES.contextWindow
    // After the reasons: a gateway answers a blown context or a refused key upstream with a 5xx of its own.
    if (isServerError(error) || isFetchTimeout(error) || isConnectionLost(error)) return RUN_ERROR_CODES.unavailable
    // Checked last: a 400 that says why, a blown context or a bad key, is classified by its reason.
    if (APICallError.isInstance(error) && error.statusCode === 400) return RUN_ERROR_CODES.refused
    return null
}
