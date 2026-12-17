import { describe, expect, it } from 'vitest'
import { KIMI_NO_PLAN } from '@rerun/contracts'
import { AcpRequestError } from './acp/client.js'
import { KIMI_SIGN_IN_REFUSED, isKimiClientMcpCall, kimiPromptBlocks, kimiRefusal, kimiToolCall } from './kimi-stream.js'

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

describe('kimiRefusal', () => {
    it('reads an account without Kimi Code before a sign-in refused: both come as -32000', () => {
        expect(kimiRefusal(new AcpRequestError('session/prompt', { code: -32000, message: NO_PLAN }))).toBe(KIMI_NO_PLAN)
        expect(kimiRefusal(new Error('403 We are unable to verify your membership benefits'))).toBe(KIMI_NO_PLAN)
        expect(kimiRefusal(new AcpRequestError('session/new', { code: -32000, message: 'Authentication required' }))).toBe(KIMI_SIGN_IN_REFUSED)
        expect(kimiRefusal(new Error('401 The API Key appears to be invalid or may have expired'))).toBe(KIMI_SIGN_IN_REFUSED)
    })

    it('leaves anything else as it came', () => {
        expect(kimiRefusal(new Error('Kimi Code stopped: exited with 1'))).toBeNull()
        expect(kimiRefusal(new AcpRequestError('session/prompt', { code: -32603, message: 'Internal error' }))).toBeNull()
    })
})
