import { describe, expect, it } from 'vitest'
import { createOpenAI } from '@ai-sdk/openai'
import { APICallError, generateText, LoadAPIKeyError, RetryError } from 'ai'
import { classifyChatError, describeSubscriptionLimit, RERUN_BUDGET_ERROR_CODE, RUN_ERROR_CODES } from '@rerun/contracts'
import { customEndpointFetch } from '../agents/custom-endpoint-fetch.js'
import { chatGptWorkspaceError, classifyFinishReason, classifyProviderError, errorMessageOf, isFailedFinish, isFetchTimeout, isSuspendedAccount, openAiCreditsError, ProviderRefusedError, refusalReason, STREAM_CUT_RAW_REASON, switchReasonOf, unreachableEndpointError, upstreamReason } from './provider-errors.js'

const apiError = (init: { statusCode?: number; message?: string; data?: unknown; isRetryable?: boolean; responseBody?: string }) =>
    new APICallError({
        message: init.message ?? 'boom',
        url: 'https://provider.test',
        requestBodyValues: {},
        statusCode: init.statusCode,
        data: init.data,
        isRetryable: init.isRetryable,
        responseBody: init.responseBody,
    })

// What `@ai-sdk/openai` hands over when the Responses stream carries an error event.
const openAiStreamError = (code: string, message: string) => ({ type: 'error', sequence_number: 2, error: { type: 'invalid_request_error', code, message, param: null } })

const MODEL_NOT_FOUND = 'The model `gpt-6-sol` does not exist or you do not have access to it.'

// An OpenAI API key whose account has no prepaid credits left (RER-106).
const OPENAI_NO_CREDITS = 'You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.'

const OPENAI_OLD_QUOTA = 'You exceeded your current quota, please check your plan and billing details.'
const openAiQuotaBody = (message: string) => ({ error: { message, type: 'insufficient_quota', param: null, code: 'insufficient_quota' } })
const afterRetries = (lastError: unknown) => new RetryError({ message: `Failed after 3 attempts. Last error: ${errorMessageOf(lastError)}`, reason: 'maxRetriesExceeded', errors: [lastError] })

const ANTHROPIC_NO_CREDIT = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'
const ANTHROPIC_SPEND_LIMIT = 'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'
const ANTHROPIC_WORKSPACE_SPEND_LIMIT = 'You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'
const ANTHROPIC_KEY_NOT_SCOPED = 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use. Add the header, or use an API key that is scoped to a workspace.'
const anthropic400 = (message: string) => apiError({ statusCode: 400, message, responseBody: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }) })

const SCHEMA_REFUSAL = 'tools.0.custom.input_schema: input_schema does not support oneOf, allOf, or anyOf at the top level'

// What OpenRouter answers when the model provider turns a request down.
const openRouterRefusal = (raw: unknown) =>
    apiError({ statusCode: 400, message: 'Provider returned error', responseBody: JSON.stringify({ error: { message: 'Provider returned error', code: 400, metadata: { raw, provider_name: 'Anthropic' } } }) })

const CLAUDE_PLAN_ENDED = "Claude Code can't use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)"

describe('classifyFinishReason', () => {
    it('reads a spent subscription off the raw finish reason', () => {
        expect(classifyFinishReason('length', 'usage_limit_exceeded')).toBe(RUN_ERROR_CODES.usageLimit)
    })

    it('reads a blown context window off the raw finish reason', () => {
        expect(classifyFinishReason('length', 'context_window_exceeded')).toBe(RUN_ERROR_CODES.contextWindow)
        expect(classifyFinishReason('length', 'error_max_turns')).toBe(RUN_ERROR_CODES.contextWindow)
    })

    it('reads a stream cut short off the raw finish reason', () => {
        expect(classifyFinishReason('error', STREAM_CUT_RAW_REASON)).toBe(RUN_ERROR_CODES.streamIncomplete)
    })

    it('treats a generic failed turn as an error even without a raw reason', () => {
        expect(classifyFinishReason('error', undefined)).toBe(RUN_ERROR_CODES.turnFailed)
        expect(classifyFinishReason('error', 'error_during_execution')).toBe(RUN_ERROR_CODES.turnFailed)
    })

    // A real max_tokens truncation is a successful turn; treating it as a failure would mark every
    // long answer as an error.
    it('leaves a bare length truncation alone', () => {
        expect(classifyFinishReason('length', 'max_tokens')).toBeNull()
        expect(isFailedFinish('length', 'max_tokens')).toBe(false)
        expect(isFailedFinish('stop', 'stop')).toBe(false)
    })
})

describe('classifyProviderError', () => {
    it('matches the claude usage limit message', () => {
        expect(classifyProviderError('claude', new Error('Claude AI usage limit reached|1750000000'))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    // Claude Code names the window that ran out instead of saying "usage limit": these are the four
    // sentences it builds, one per rate limit type.
    it('matches the window claude code names when a plan runs out', () => {
        expect(classifyProviderError('claude', new Error("You've hit your session limit · resets 3pm"))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('claude', new Error("You've hit your weekly limit · resets Nov 20, 3pm"))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('claude', new Error("You've hit your Opus limit · resets 3pm"))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('claude', new Error("You've hit your Sonnet limit"))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    // Read off the failed runs of real boxes: none of them carried an error code, so the chat showed
    // the raw text with nothing to click.
    it('matches a model the plan does not include, and a spent plan worded differently', () => {
        expect(classifyProviderError('claude', apiError({ message: 'Fable 5.1 requires usage credits. Switch to another model to continue.' }))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(
            classifyProviderError('claude', apiError({ message: 'API Error: Usage credits required for 1M context · turn on usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message (they take effect in a new session)' })),
        ).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(classifyProviderError('claude', apiError({ message: "You're out of usage credits. Switch to another model to continue." }))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('claude', apiError({ message: "You've hit your org's monthly spend limit · ask your admin to raise it at claude.ai/admin-settings/usage" }))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(
            classifyProviderError('codex', new Error('{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model is not supported when using Codex with a ChatGPT account."}}'))
        ).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(classifyProviderError('codex', new Error('unexpected status 404 Not Found: The model `gpt-5.5` does not exist or you do not have access to it.'))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(classifyProviderError('codex', new Error("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 4:44 PM."))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    // The body a ChatGPT account without the model answers with, as the hub stored it for 16 failed
    // runs: a spent quota resets, a missing model does not, so the two are told apart.
    it('reads a model the ChatGPT plan leaves out apart from a spent quota', () => {
        const body = '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6.1-sol\' model is not supported when using Codex with a ChatGPT account.","code":"model_not_found"}}'
        expect(classifyProviderError('codex', new Error(body))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(classifyProviderError('codex', apiError({ message: body, statusCode: 400, responseBody: body }))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        expect(classifyProviderError('codex', new Error('usage_limit_exceeded'))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    it('matches an expired CLI login', () => {
        expect(classifyProviderError('claude', new LoadAPIKeyError({ message: 'Authentication failed. Ensure Claude CLI is logged in.' }))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('codex', apiError({ statusCode: 401 }))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('codex', apiError({ data: { exitCode: 401 } }))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('claude', new Error('Failed to authenticate. API Error: 401 Invalid bearer token'))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('openrouter', new Error('No auth credentials found'))).toBe(RUN_ERROR_CODES.unauthorized)
        // The Codex CLI words a ChatGPT sign-in it cannot renew four ways (RER-788).
        for (const reason of ['because your refresh token was already used', 'because your refresh token has expired', 'because your refresh token was revoked', '']) {
            expect(classifyProviderError('codex', new Error(`Your access token could not be refreshed${reason ? ` ${reason}` : ''}. Please log out and sign in again.`))).toBe(RUN_ERROR_CODES.unauthorized)
        }
        // A ChatGPT workspace whose plan ended (RER-1137).
        const deactivated = 'unexpected status 402 Payment Required: Payment Required, url: https://chatgpt.com/backend-api/codex/responses, cf-ray: a69c042a493234ac-FRA, auth error: 402, auth error code: deactivated_workspace'
        expect(classifyProviderError('codex', new Error(deactivated))).toBe(RUN_ERROR_CODES.unauthorized)
    })

    // RER-2009: the sign-in works, the plan behind it does not. Not a spent quota: nothing refills, and the
    // admins hear of an account only through this code.
    it('keeps a Claude account with no active plan among the accounts turned away', () => {
        for (const message of [CLAUDE_PLAN_ENDED, "Claude Code isn't included in your plan · Upgrade to Pro to keep going: https://claude.ai/upgrade (if you just paid, try again shortly)"]) {
            for (const error of [new LoadAPIKeyError({ message }), new Error(message)]) {
                expect(classifyProviderError('claude', error)).toBe(RUN_ERROR_CODES.unauthorized)
                expect(switchReasonOf(classifyProviderError('claude', error))).toBe('signedOut')
            }
        }
    })

    it('matches an overloaded upstream', () => {
        expect(classifyProviderError('anthropic', apiError({ statusCode: 429 }))).toBe(RUN_ERROR_CODES.overloaded)
        expect(classifyProviderError('claude', new Error('Claude is overloaded, try again'))).toBe(RUN_ERROR_CODES.overloaded)
    })

    it('matches a model the provider has no room for right now', () => {
        expect(classifyProviderError('codex', new Error('Selected model is at capacity. Please try a different model.'))).toBe(RUN_ERROR_CODES.overloaded)
        expect(classifyProviderError('codex', new Error('exceeded retry limit, last status: 429 Too Many Requests'))).toBe(RUN_ERROR_CODES.overloaded)
    })

    it('delegates the managed budget to the budget latch', () => {
        expect(classifyProviderError('rerun', new Error(`AI_APICallError: ${RERUN_BUDGET_ERROR_CODE}`))).toBe(RERUN_BUDGET_ERROR_CODE)
        // Only the managed provider bills the workspace budget.
        expect(classifyProviderError('openai', new Error(`AI_APICallError: ${RERUN_BUDGET_ERROR_CODE}`))).toBeNull()
    })

    it('reads an overloaded provider through the retries the AI SDK gave up on', () => {
        const highDemand = 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'
        const lastError = apiError({ statusCode: 503, message: highDemand, isRetryable: true })
        const retried = new RetryError({ message: `Failed after 3 attempts. Last error: ${highDemand}`, reason: 'maxRetriesExceeded', errors: [lastError, lastError, lastError] })
        expect(classifyProviderError('google', retried)).toBe(RUN_ERROR_CODES.overloaded)
        const rateLimited = apiError({ statusCode: 429, message: 'Resource exhausted', isRetryable: true })
        expect(classifyProviderError('google', new RetryError({ message: 'Failed after 3 attempts.', reason: 'maxRetriesExceeded', errors: [rateLimited] }))).toBe(RUN_ERROR_CODES.overloaded)
    })

    it('leaves an unrecognised failure unclassified', () => {
        expect(classifyProviderError('openai', new Error('Unexpected token in the tool input'))).toBeNull()
    })

    // RER-1252: the failures a backup takes the turn over from, where an API key never reports a limit.
    it('reads a server error, a timeout and a cut connection as a provider that failed the turn', () => {
        for (const statusCode of [500, 502, 504]) expect(classifyProviderError('openrouter', apiError({ statusCode, message: 'Bad gateway' }))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openrouter', afterRetries(apiError({ statusCode: 502, message: 'Bad gateway', isRetryable: true })))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openai', apiError({ statusCode: 503, message: 'The server is overloaded', isRetryable: true }))).toBe(RUN_ERROR_CODES.overloaded)
        // A gateway that wraps the upstream reason in a 5xx of its own: the reason wins.
        expect(classifyProviderError('custom', apiError({ statusCode: 502, message: 'prompt is too long: 210000 tokens > 200000 maximum' }))).toBe(RUN_ERROR_CODES.contextWindow)
        expect(classifyProviderError('custom', afterRetries(apiError({ statusCode: 500, message: 'Upstream answered: unauthorized', isRetryable: true })))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('custom', new TypeError('terminated', { cause: new Error('other side closed') }))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openai', apiError({ message: 'Cannot connect to API: fetch failed', isRetryable: true }))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openai', new Error('read ECONNRESET'))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openai', new Error('Cannot connect to API: Headers Timeout Error'))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('custom', apiError({ message: 'Cannot connect to API: connect ECONNREFUSED 10.0.0.2:11434' }))).toBe(RUN_ERROR_CODES.unavailable)
        expect(classifyProviderError('openai', apiError({ statusCode: 401 }))).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyProviderError('openai', apiError({ statusCode: 400 }))).toBe(RUN_ERROR_CODES.refused)
    })

    it('moves to a backup on a limit, a passing failure or a signed-out account only', () => {
        expect(switchReasonOf(RUN_ERROR_CODES.usageLimit)).toBe('limit')
        expect(switchReasonOf(RUN_ERROR_CODES.unauthorized)).toBe('signedOut')
        for (const code of [RUN_ERROR_CODES.overloaded, RUN_ERROR_CODES.streamIncomplete, RUN_ERROR_CODES.unavailable]) expect(switchReasonOf(code)).toBe('error')
        for (const code of [RUN_ERROR_CODES.refused, RUN_ERROR_CODES.contextWindow, RUN_ERROR_CODES.authRenewed, RUN_ERROR_CODES.modelNotInPlan, RUN_ERROR_CODES.turnFailed, RERUN_BUDGET_ERROR_CODE, null] as const) expect(switchReasonOf(code)).toBeNull()
    })

    it('reads a 400 as a refusal, unless its reason says otherwise', () => {
        expect(classifyProviderError('rerun', openRouterRefusal(JSON.stringify({ message: SCHEMA_REFUSAL })))).toBe(RUN_ERROR_CODES.refused)
        expect(classifyProviderError('openai', apiError({ statusCode: 400 }))).toBe(RUN_ERROR_CODES.refused)
        expect(classifyProviderError('rerun', openRouterRefusal(JSON.stringify({ message: 'prompt is too long: 210000 tokens > 200000 maximum' })))).toBe(RUN_ERROR_CODES.contextWindow)
        expect(classifyProviderError('google', apiError({ statusCode: 400, message: 'Invalid API key' }))).toBe(RUN_ERROR_CODES.unauthorized)
    })

    // Codex's app-server refuses a turn over 1,048,576 characters, here a 5 MB memory recalled into it (RER-983).
    it('reads Codex refusing an oversized turn as a full context', () => {
        expect(classifyProviderError('codex', new Error('JSON-RPC error -32602: Input exceeds the maximum length of 1048576 characters.'))).toBe(RUN_ERROR_CODES.contextWindow)
    })

    it('reads an error event of the OpenAI Responses stream', () => {
        expect(classifyProviderError('openai', openAiStreamError('model_not_found', MODEL_NOT_FOUND))).toBe(RUN_ERROR_CODES.modelNotInPlan)
    })

    // Codex 0.171's own sentences for a ChatGPT workspace, with no status nor code beside them (RER-249).
    const CODEX_WORKSPACE_SENTENCES = [
        'Your workspace is out of credits. Add credits to continue.',
        'Your workspace is out of credits. Ask your workspace owner to refill in order to continue.',
        'You hit your spend cap set in your workspace. Increase your spend cap to continue.',
        'You hit your spend cap set by the owner of your workspace. Ask an owner to increase your spend cap to continue.',
    ]

    it.each(CODEX_WORKSPACE_SENTENCES)('reads a ChatGPT workspace that cannot spend any more as a spent plan: %s', message => {
        expect(classifyProviderError('codex', new Error(message))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    it.each(CODEX_WORKSPACE_SENTENCES)('names ChatGPT only when the run went through Codex: %s', message => {
        const stored = chatGptWorkspaceError('codex', new Error(message))
        expect(stored?.message).toBe(`ChatGPT workspace limit reached: ${message}`)
        expect(classifyProviderError('codex', stored)).toBe(RUN_ERROR_CODES.usageLimit)
        expect(chatGptWorkspaceError('custom', apiError({ statusCode: 400, message }))).toBeNull()
        expect(chatGptWorkspaceError('openai', new Error(message))).toBeNull()
    })

    it('leaves a Codex limit that is not the workspace one as it is', () => {
        expect(chatGptWorkspaceError('codex', new Error("You've hit your usage limit. Upgrade to Pro or try again at 4:44 PM."))).toBeNull()
    })

    // Read off the four failed runs of a box whose OpenAI key had no credits: stored without a code,
    // they reached the hub as a bare run_error and the chat as the raw sentence.
    it('reads an OpenAI API account out of credits as a spent quota', () => {
        const streamed = openAiStreamError('insufficient_quota', OPENAI_NO_CREDITS)
        expect(errorMessageOf(streamed)).toBe(OPENAI_NO_CREDITS)
        expect(classifyProviderError('openai', streamed)).toBe(RUN_ERROR_CODES.usageLimit)
        const refused = apiError({ statusCode: 429, message: OPENAI_NO_CREDITS, isRetryable: true, responseBody: JSON.stringify({ error: { type: 'insufficient_quota', code: 'insufficient_quota', message: OPENAI_NO_CREDITS } }) })
        expect(classifyProviderError('openai', refused)).toBe(RUN_ERROR_CODES.usageLimit)
    })

    // Both answered the first runs of an Anthropic key the connect check had let through (RER-124):
    // stored as refusals, the chat told the user to switch models.
    it('reads an Anthropic account with no credit as a spent quota', () => {
        expect(classifyProviderError('anthropic', anthropic400(ANTHROPIC_NO_CREDIT))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    // A key at the spend limit its owner set answered as a refusal, so no backup took the turn (RER-1615).
    it.each([ANTHROPIC_SPEND_LIMIT, ANTHROPIC_WORKSPACE_SPEND_LIMIT])('reads an Anthropic key at its spend limit as a spent quota a backup takes over from: %s', message => {
        const code = classifyProviderError('anthropic', anthropic400(message))
        expect(code).toBe(RUN_ERROR_CODES.usageLimit)
        expect(switchReasonOf(code)).toBe('limit')
    })

    it('reads an Anthropic key scoped to no workspace as a key to replace', () => {
        expect(classifyProviderError('anthropic', anthropic400(ANTHROPIC_KEY_NOT_SCOPED))).toBe(RUN_ERROR_CODES.unauthorized)
    })

    // OpenAI's older wording for the same code reads like any rate limit: only the body's code tells.
    it('reads insufficient_quota from the body of a refused call', () => {
        const refused = apiError({ statusCode: 429, message: OPENAI_OLD_QUOTA, isRetryable: true, data: openAiQuotaBody(OPENAI_OLD_QUOTA), responseBody: JSON.stringify(openAiQuotaBody(OPENAI_OLD_QUOTA)) })
        expect(classifyProviderError('openai', refused)).toBe(RUN_ERROR_CODES.usageLimit)
        const bodyOnly = apiError({ statusCode: 429, message: OPENAI_OLD_QUOTA, isRetryable: true, responseBody: JSON.stringify(openAiQuotaBody(OPENAI_OLD_QUOTA)) })
        expect(classifyProviderError('openai', bodyOnly)).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('openai', afterRetries(refused))).toBe(RUN_ERROR_CODES.usageLimit)
    })

    it('keeps a Gemini quota 429 as a rate limit', () => {
        const rateLimited = apiError({ statusCode: 429, message: 'You exceeded your current quota, please check your plan and billing details.', isRetryable: true })
        expect(classifyProviderError('google', rateLimited)).toBe(RUN_ERROR_CODES.overloaded)
    })

    // Google's 429s as a customer's box received them (RER-1158): the lines under the sentence say
    // which quota ran out. A model with a limit of 0 is out of the free tier and never comes back.
    it('waits for no window on a Google account its owner has to verify, and asks no sign-in again', () => {
        const error = new Error('Google needs to verify this account · https://accounts.google.com/signin/continue?sarp=1')
        expect(classifyProviderError('antigravity', error)).toBeNull()
        expect(classifyChatError(error.message)).toBe('usage_limit')
    })

    it('hands an account Google suspended to a backup, waiting for no window, while the chat words it like a limit', () => {
        const error = new Error("Google suspended this account's Antigravity access")
        expect(classifyProviderError('antigravity', error)).toBe(RUN_ERROR_CODES.unauthorized)
        expect(switchReasonOf(RUN_ERROR_CODES.unauthorized)).toBe('signedOut')
        expect(isSuspendedAccount(error)).toBe(true)
        expect(isSuspendedAccount(new Error('Antigravity sign-in refused (401)'))).toBe(false)
        expect(classifyChatError(error.message)).toBe('usage_limit')
    })

    it('reads a spent Google AI plan as a usage limit, and a model outside it as one it does not include', () => {
        expect(classifyProviderError('antigravity', new Error('Google AI plan limit reached · resets in 2h'))).toBe(RUN_ERROR_CODES.usageLimit)
        expect(classifyProviderError('antigravity', new Error('Google AI plan does not include `agy/claude-opus-5-5`'))).toBe(RUN_ERROR_CODES.modelNotInPlan)
    })

    describe('Google quota lines', () => {
        const head = 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. '
        const perMinute = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: 250000, model: gemini-3.5-flash-lite, description: Generate content input tokens per minute limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 16.049627195s.`
        const perDay = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 25m50.372990791s.`
        const noFreeTier = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: 0, model: gemini-4-carbon, description: Generate content input tokens per minute limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-4-carbon, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 20m53.732797536s.`
        const refused = (message: string) => afterRetries(apiError({ statusCode: 429, message, isRetryable: true }))

        it('reads the per-minute limit as a rate limit', () => {
            expect(classifyProviderError('google', refused(perMinute))).toBe(RUN_ERROR_CODES.overloaded)
        })

        it('keeps the per-day limit a usage limit', () => {
            expect(classifyProviderError('google', refused(perDay))).toBe(RUN_ERROR_CODES.usageLimit)
        })

        it('reads a model with no free-tier quota as one the key does not include', () => {
            expect(classifyProviderError('google', refused(noFreeTier))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        })

        it('reads a model with no paid quota as one the key does not include too', () => {
            expect(classifyProviderError('google', refused(noFreeTier.replaceAll('_free_tier_', '_paid_tier_')))).toBe(RUN_ERROR_CODES.modelNotInPlan)
        })
    })

    // RER-1764: what OpenRouter and custom endpoints answered in production once their credit ran out,
    // through the SDK the engine builds for them. A 402 used to fall to `null` and end the run.
    describe('a connection out of credit', () => {
        const answer402 = (body: unknown): typeof fetch => async () => new Response(JSON.stringify(body), { status: 402, statusText: 'Payment Required', headers: { 'content-type': 'application/json' } })
        const failedCall = (refusing: typeof fetch) =>
            generateText({ model: createOpenAI({ apiKey: 'k', baseURL: 'https://provider.test/v1', fetch: refusing }).chat('m'), prompt: 'hi', maxRetries: 0 }).then(
                () => null,
                (error: unknown) => error,
            )
        const cannotAfford = { error: { message: 'This request requires more credits, or fewer max_tokens. You requested up to 131072 tokens, but can only afford 13790. To increase, visit https://openrouter.ai/settings/keys and create a key with a higher total limit', code: 402 } }
        const noCredits = { error: { message: 'Insufficient credits. Add more using https://openrouter.ai/settings/credits', code: 402 } }
        const noBalance = { error: { message: 'Insufficient Balance', type: 'unknown_error', code: 'invalid_request_error' } }

        it.each([
            { what: 'an OpenRouter key that cannot afford the request', provider: 'openrouter', fetch: answer402(cannotAfford) },
            { what: 'an OpenRouter key with no credit', provider: 'openrouter', fetch: answer402(noCredits) },
            { what: 'a custom endpoint with no balance', provider: 'custom', fetch: customEndpointFetch(answer402(noBalance)) },
            { what: 'an Azure resource refusing payment', provider: 'azure', fetch: customEndpointFetch(answer402(noBalance)) },
        ] as const)('moves $what to a backup, as a limit', async ({ provider, fetch }) => {
            const errorCode = classifyProviderError(provider, await failedCall(fetch))
            expect(errorCode).toBe(RUN_ERROR_CODES.usageLimit)
            expect(switchReasonOf(errorCode)).toBe('limit')
        })

        it('leaves the 402 of the providers that word their own', () => {
            const payment = (message: string) => apiError({ statusCode: 402, message })
            expect(classifyProviderError('rerun', payment('Payment Required'))).not.toBe(RUN_ERROR_CODES.usageLimit)
            expect(classifyProviderError('codex', payment('deactivated_workspace'))).toBe(RUN_ERROR_CODES.unauthorized)
            expect(classifyProviderError('anthropic', payment('Payment Required'))).toBeNull()
        })
    })
})

describe('openAiCreditsError', () => {
    const refused = (message: string) => apiError({ statusCode: 429, message, isRetryable: true, data: openAiQuotaBody(message), responseBody: JSON.stringify(openAiQuotaBody(message)) })

    it('stores an OpenAI account out of credits under the sentence the chat names OpenAI by', () => {
        for (const error of [openAiStreamError('insufficient_quota', OPENAI_OLD_QUOTA), refused(OPENAI_OLD_QUOTA), afterRetries(refused(OPENAI_OLD_QUOTA)), refused(OPENAI_NO_CREDITS)]) {
            const stored = errorMessageOf(openAiCreditsError('openai', error))
            expect(stored).toMatch(/^OpenAiCreditsError: OpenAI API credits used up: You (exceeded|have no credits)/)
            expect(classifyChatError(stored)).toBe('usage_limit')
            expect(describeSubscriptionLimit(stored)).toEqual({ plan: 'openai', scope: 'credits' })
        }
    })

    it('leaves another provider and another error as they are', () => {
        expect(openAiCreditsError('custom', refused(OPENAI_OLD_QUOTA))).toBeNull()
        expect(openAiCreditsError('openai', apiError({ statusCode: 429, message: 'Rate limit reached for requests', isRetryable: true }))).toBeNull()
    })
})

describe('errorMessageOf', () => {
    it('keeps the sentence of an error event of the OpenAI Responses stream', () => {
        expect(errorMessageOf(openAiStreamError('model_not_found', MODEL_NOT_FOUND))).toBe(MODEL_NOT_FOUND)
        expect(errorMessageOf({ message: 'You exceeded your current quota.' })).toBe('You exceeded your current quota.')
    })

    it('keeps the class name of an Error, which the chat strips', () => {
        expect(errorMessageOf(apiError({ message: 'Payment Required' }))).toBe('AI_APICallError: Payment Required')
    })

    it('never stores "[object Object]" for an object it cannot read', () => {
        expect(errorMessageOf({ code: 'server_error' })).toBe('{"code":"server_error"}')
    })
})

describe('upstreamReason', () => {
    it("reads the model provider's message out of OpenRouter's metadata", () => {
        expect(upstreamReason(openRouterRefusal(JSON.stringify({ message: SCHEMA_REFUSAL })))).toBe(SCHEMA_REFUSAL)
        expect(upstreamReason(openRouterRefusal(JSON.stringify({ type: 'error', error: { message: SCHEMA_REFUSAL } })))).toBe(SCHEMA_REFUSAL)
        expect(upstreamReason(openRouterRefusal('plain text refusal'))).toBe('plain text refusal')
    })

    it('falls back to the error message of the body when it says more than the error', () => {
        expect(upstreamReason(apiError({ statusCode: 400, message: 'Bad Request', responseBody: JSON.stringify({ error: { message: 'max_tokens is too large' } }) }))).toBe('max_tokens is too large')
        expect(upstreamReason(apiError({ statusCode: 400, message: 'Bad Request', responseBody: JSON.stringify({ error: { message: 'Bad Request' } }) }))).toBeNull()
    })

    it('has nothing to say without a readable body', () => {
        expect(upstreamReason(apiError({ statusCode: 400 }))).toBeNull()
        expect(upstreamReason(apiError({ statusCode: 400, responseBody: '<html>502</html>' }))).toBeNull()
        expect(upstreamReason(new Error('Provider returned error'))).toBeNull()
    })
})

describe('refusalReason', () => {
    it("keeps Gemini's reason, which the Google provider already made the error's own message", () => {
        const reason = "Invalid value at 'tools[0].function_declarations[27].parameters.properties[1].value.enum[0]' (TYPE_STRING), true"
        const refusal = apiError({ statusCode: 400, message: reason, responseBody: JSON.stringify({ error: { code: 400, message: reason, status: 'INVALID_ARGUMENT' } }) })
        expect(classifyProviderError('google', refusal)).toBe(RUN_ERROR_CODES.refused)
        expect(refusalReason(refusal)).toBe(reason)
    })

    it("prefers the model provider's message, and never repeats OpenRouter's bare refusal", () => {
        expect(refusalReason(openRouterRefusal(JSON.stringify({ message: SCHEMA_REFUSAL })))).toBe(SCHEMA_REFUSAL)
        expect(refusalReason(apiError({ statusCode: 400, message: 'Provider returned error', responseBody: JSON.stringify({ error: { message: 'Provider returned error' } }) }))).toBeNull()
        expect(refusalReason(apiError({ statusCode: 400 }))).toBeNull()
    })

    it('keeps the reason Mistral puts at the root of its 400', async () => {
        const reason = 'Not the same number of function calls and responses: tool call(s) toolu_01AbC got no result before the next user message'
        const body = JSON.stringify({ object: 'error', message: reason, type: 'invalid_request_message_order', param: null, code: '3230', raw_status_code: 400 })
        const mistral = createOpenAI({ apiKey: 'k', baseURL: 'https://api.mistral.ai/v1', fetch: async () => new Response(body, { status: 400, statusText: 'Bad Request', headers: { 'Content-Type': 'application/json' } }) })
        const refusal = await generateText({ model: mistral.chat('mistral-large-latest'), prompt: 'hi', maxRetries: 0 }).catch(error => error)
        expect(classifyProviderError('custom', refusal)).toBe(RUN_ERROR_CODES.refused)
        expect(refusalReason(refusal)).toBe(reason)
    })

    it('says nothing more when the root message is only the status text', () => {
        expect(refusalReason(apiError({ statusCode: 400, message: 'Bad Request', responseBody: JSON.stringify({ object: 'error', message: 'Bad Request' }) }))).toBe('Bad Request')
        expect(upstreamReason(apiError({ statusCode: 400, message: 'Bad Request', responseBody: JSON.stringify({ object: 'error', message: 'Bad Request' }) }))).toBeNull()
    })
})

describe('ProviderRefusedError', () => {
    it('keeps the words the chat classifies, with the reason after them', () => {
        expect(new ProviderRefusedError(SCHEMA_REFUSAL).message).toBe(`Provider returned error: ${SCHEMA_REFUSAL}`)
        expect(new ProviderRefusedError(null).message).toBe('Provider returned error')
    })
})

describe('unreachableEndpointError', () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' }) })

    it('names the address and the reason a custom endpoint could not be reached', () => {
        const error = unreachableEndpointError('http://localhost:11434/v1', new APICallError({ message: 'Cannot connect to API: fetch failed', url: 'http://localhost:11434/v1/chat/completions', requestBodyValues: {}, cause: refused }))
        expect(error?.message).toBe('Could not reach the custom endpoint at localhost:11434 (ECONNREFUSED). Check that the server is running and reachable from the engine.')
    })

    it('looks through the retries the SDK wraps the last attempt in', () => {
        const last = new APICallError({ message: 'Cannot connect to API: getaddrinfo ENOTFOUND gpu.lan', url: 'http://gpu.lan/v1', requestBodyValues: {} })
        expect(unreachableEndpointError('http://gpu.lan/v1', new RetryError({ message: 'failed after 3 attempts', reason: 'maxRetriesExceeded', errors: [last] }))?.message).toContain('gpu.lan (ENOTFOUND)')
    })

    it('leaves an error the server answered alone', () => {
        expect(unreachableEndpointError('http://localhost:11434/v1', new APICallError({ message: 'Bad request', url: 'u', requestBodyValues: {}, statusCode: 400 }))).toBeNull()
    })
})

describe('isFetchTimeout', () => {
    const timedOut = (name: string, code: string, message: string) => Object.assign(new Error(message), { name, code })

    it('reads a provider that sent no header in time, as the SDK words it and through its retries', () => {
        const error = new APICallError({ message: 'Cannot connect to API: Headers Timeout Error', url: 'https://provider.test', requestBodyValues: {}, cause: timedOut('HeadersTimeoutError', 'UND_ERR_HEADERS_TIMEOUT', 'Headers Timeout Error') })
        expect(isFetchTimeout(error)).toBe(true)
        expect(isFetchTimeout(new RetryError({ message: 'failed after 3 attempts', reason: 'maxRetriesExceeded', errors: [error] }))).toBe(true)
    })

    it('reads a body cut for want of its next piece', () => {
        expect(isFetchTimeout(Object.assign(new TypeError('terminated'), { cause: timedOut('BodyTimeoutError', 'UND_ERR_BODY_TIMEOUT', 'Body Timeout Error') }))).toBe(true)
    })

    it('leaves an answer of the provider and a refused connection alone', () => {
        expect(isFetchTimeout(apiError({ statusCode: 529, message: 'Overloaded' }))).toBe(false)
        expect(isFetchTimeout(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' }) }))).toBe(false)
    })
})
