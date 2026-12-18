import { describe, expect, it } from 'vitest'
import { AcpRequestError } from './acp/client.js'
import { isKimiClientMcpCall, kimiFailureOf, kimiPromptBlocks, kimiRetryNotice, kimiToolCall, type KimiFailure } from './kimi-stream.js'

const userTurn = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] })

// What `session/prompt` answered on an account without a Kimi Code plan (17/12/2026).
const NO_PLAN = 'Authentication required: Your current subscription does not have access to Kimi Code right now. Upgrade your plan to keep coding with Kimi Code: https://www.kimi.com/code/#pricing'

describe('the tool calls of Kimi Code', () => {
    it('keeps the name a client server tool is given, and its input', () => {
        expect(kimiToolCall({ title: 'mcp__rerun__fs_list', rawInput: { path: '.' } })).toEqual({ toolName: 'mcp__rerun__fs_list', input: { path: '.' } })
        expect(kimiToolCall({ name: 'mcp__notion__search', rawInput: 'not an object' })).toEqual({ toolName: 'mcp__notion__search', input: {} })
    })

    it('approves only the tools of a server the run handed over', () => {
        expect(isKimiClientMcpCall({ title: 'mcp__rerun__shell' })).toBe(true)
        expect(isKimiClientMcpCall({ title: 'Shell' })).toBe(false)
        expect(isKimiClientMcpCall({})).toBe(false)
    })
})

describe('kimiPromptBlocks', () => {
    it('opens a new session on Rerun\'s prompt, and leaves it out of a resumed one', () => {
        expect(kimiPromptBlocks([userTurn('Hello')], false, 'You are Ana.')).toEqual([
            { type: 'text', text: 'You are Ana.' },
            { type: 'text', text: 'Hello' },
        ])
        expect(kimiPromptBlocks([userTurn('Hello')], true, 'You are Ana.')).toEqual([{ type: 'text', text: 'Hello' }])
        expect(kimiPromptBlocks([userTurn('Hello')], false, undefined)).toEqual([{ type: 'text', text: 'Hello' }])
    })
})

// Kimi's own words, as its docs and the CLI carry them (2.10.1); the 429 and 403 texts are still to be
// seen on a real account (M14).
const REFUSALS: Array<[string, unknown, KimiFailure | null]> = [
    ['an account without Kimi Code', new AcpRequestError('session/prompt', { code: -32000, message: NO_PLAN }), { kind: 'no_plan' }],
    ['a membership Kimi cannot verify', new Error('403 We are unable to verify your membership benefits'), { kind: 'no_plan' }],
    ['a model the tier does not serve', new Error('403 Your current subscription does not have access to k3.1-pro-highspeed'), { kind: 'model' }],
    [
        'a model the tier does not serve, as the CLI passes it on (17/12/2026)',
        new AcpRequestError('session/prompt', { code: -32000, message: 'Authentication required: Your current subscription does not have access to k3.1-pro-highspeed. Upgrade to higher-tier Kimi Code plans. Upgrade: https://www.kimi.com/code?from=server_k31-pro-highspeed_error#pricing' }),
        { kind: 'model' },
    ],
    ['a context the tier does not serve', new Error('403 Your current subscription supports only k3.1-pro up to 256K context'), { kind: 'model' }],
    ['a spent 5-hour window', new Error("429 You've reached your 5-hour usage limit"), { kind: 'limit', window: 'session' }],
    ['a spent week', new Error("429 You've reached your weekly (7-day) usage limit"), { kind: 'limit', window: 'weekly' }],
    ['a spent month', new Error("429 You've reached your monthly usage limit"), { kind: 'limit', window: 'monthly' }],
    ['too many requests at once', new Error("429 You've reached your concurrent request limit"), { kind: 'concurrency' }],
    ['a CLI Kimi no longer serves', new Error('403 access_terminated_error: Kimi Code is only available for Coding Agents'), { kind: 'client_refused' }],
    ['a conversation past the model', new Error('400 Invalid request: exceeded model token limit'), { kind: 'context' }],
    ['a sign-in refused at session/new', new AcpRequestError('session/new', { code: -32000, message: 'Authentication required' }), { kind: 'signed_out' }],
    ['a key refused', new Error('401 The API Key appears to be invalid or may have expired'), { kind: 'signed_out' }],
    ['a stored sign-in Kimi rejected at refresh', new Error('Stored token for "kimi-code-env-0e4f99c69cc27850" was rejected; re-login required.'), { kind: 'signed_out' }],
    ['a sign-in with no refresh token left', new AcpRequestError('session/prompt', { code: -32603, message: 'Token for "kimi-code-env-0e4f99c69cc27850" has no refresh_token; re-login required.' }), { kind: 'signed_out' }],
    ['no sign-in on disk', new Error('No token for "kimi-code-env-0e4f99c69cc27850". Run /login to authenticate.'), { kind: 'signed_out' }],
    ['a busy service, left to the retries', new Error("429 We're receiving too many requests"), null],
    ['an engine overloaded, left to the retries', new Error('429 The engine is currently overloaded, please try again later'), null],
    ['a CLI that died', new Error('Kimi Code stopped: exited with 1'), null],
    ['an internal error', new AcpRequestError('session/prompt', { code: -32603, message: 'Internal error' }), null],
]

describe('kimiFailureOf', () => {
    it.each(REFUSALS)('reads %s', (_case, error, failure) => {
        expect(kimiFailureOf(error)).toEqual(failure)
    })
})

describe('kimiRetryNotice', () => {
    const chunk = (text: string) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }) as const

    it('reads the retries Kimi Code announces in the answer, and nothing the model wrote', () => {
        const notice = '\n\nModel request failed; retrying (attempt 3) · in 2s · provider · Error: Stored token for "kimi-code-env-0e4f99c69cc27850" was rejected; re-login required.'
        expect(kimiRetryNotice(chunk(notice))).toBe(notice.trim())
        expect(kimiFailureOf(kimiRetryNotice(chunk(notice)))).toEqual({ kind: 'signed_out' })
        expect(kimiRetryNotice(chunk('The model request failed earlier, so I retried it.'))).toBeNull()
        expect(kimiRetryNotice({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: notice } })).toBeNull()
    })
})
