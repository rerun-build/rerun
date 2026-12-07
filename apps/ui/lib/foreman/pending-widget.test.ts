import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { findPendingEngineHitl, isEngineHitl, keepsComposer } from './pending-widget'

const assistant = (parts: unknown[]): UIMessage => ({ id: 'm1', role: 'assistant', parts }) as UIMessage
const user = (): UIMessage => ({ id: 'm2', role: 'user', parts: [{ type: 'text', text: 'never mind' }] }) as UIMessage

describe('isEngineHitl', () => {
    it('reads the two questions the engine foreman stops on', () => {
        expect(isEngineHitl('ask_user')).toBe(true)
        expect(isEngineHitl('request_approval')).toBe(true)
    })

    it('reads no other tool as a question', () => {
        expect(isEngineHitl('create_agent')).toBe(false)
    })
})

describe('keepsComposer', () => {
    it('keeps the composer under a request drafted for the team only', () => {
        expect(keepsComposer({ toolName: 'request_feature', toolCallId: 'c1', input: {} })).toBe(true)
        expect(keepsComposer({ toolName: 'ask_user', toolCallId: 'c1', input: {} })).toBe(false)
    })
})

describe('findPendingEngineHitl', () => {
    const question = { questions: [{ question: 'Which Box?', options: ['Sales', 'Ops'] }] }

    it('finds the question the engine foreman stopped on', () => {
        const parts = [{ type: 'tool-ask_user', toolCallId: 'h1', state: 'output-available', input: question, output: { status: 'delivered' } }]
        expect(findPendingEngineHitl([assistant(parts)], 'ready')).toEqual({ toolName: 'ask_user', toolCallId: 'h1', input: question, output: { status: 'delivered' } })
    })

    it('finds the computer card, with what the engine added to it', () => {
        const input = { computer: '#studio-pc', reason: 'Render', commands: ['ffmpeg -i a.mov b.mp4'] }
        const output = { status: 'delivered', card: { computerId: 'c1', always: { rule: 'program', value: 'ffmpeg', interpreter: false } } }
        const parts = [{ type: 'tool-request_computer_access', toolCallId: 'h4', state: 'output-available', input, output }]
        expect(findPendingEngineHitl([assistant(parts)], 'ready')).toEqual({ toolName: 'request_computer_access', toolCallId: 'h4', input, output })
        expect(isEngineHitl('request_computer_access')).toBe(true)
    })

    // Claude reaches the builtins through the bridged MCP server, which namespaces their names.
    it('reads a bridged call under its plain name', () => {
        const parts = [{ type: 'dynamic-tool', toolName: 'mcp__rerun__request_approval', toolCallId: 'h2', state: 'output-available', input: { approvals: [{ action: 'Delete Scout' }] } }]
        expect(findPendingEngineHitl([assistant(parts)], 'ready')?.toolName).toBe('request_approval')
    })

    it('lets go once the user replied', () => {
        const parts = [{ type: 'tool-ask_user', toolCallId: 'h1', state: 'output-available', input: question }]
        expect(findPendingEngineHitl([assistant(parts), user()], 'ready')).toBeNull()
    })

    it('ignores a call with nothing to ask', () => {
        expect(findPendingEngineHitl([assistant([{ type: 'tool-ask_user', toolCallId: 'h3', state: 'output-available', input: {} }])], 'ready')).toBeNull()
    })

    it('waits for the stream to end before showing anything', () => {
        const parts = [{ type: 'tool-ask_user', toolCallId: 'h1', state: 'output-available', input: question }]
        expect(findPendingEngineHitl([assistant(parts)], 'streaming')).toBeNull()
        expect(findPendingEngineHitl([assistant(parts)], 'submitted')).toBeNull()
    })

    it('skips a spend the hub could not price, as a coworker chat does', () => {
        const spend = { type: 'tool-request_spend', toolCallId: 'h5', state: 'output-available', input: { purpose: 'Find 40 emails in Bordeaux' } }
        const priced = { status: 'delivered', quote: { totalMicros: 120000, lines: [], creditLeftMicros: 5000000 } }
        expect(findPendingEngineHitl([assistant([{ ...spend, output: priced }])], 'ready')?.toolName).toBe('request_spend')
        expect(findPendingEngineHitl([assistant([{ ...spend, output: { type: 'text', value: 'Could not price this.' } }])], 'ready')).toBeNull()
    })

    it('skips a sign-in the engine refused, as a coworker chat does', () => {
        const signIn = { type: 'dynamic-tool', toolName: 'mcp__rerun__request_mcp_sign_in', toolCallId: 'h6', input: { name: 'docs' } }
        expect(findPendingEngineHitl([assistant([{ ...signIn, state: 'output-available', output: { status: 'delivered' } }])], 'ready')?.toolName).toBe('request_mcp_sign_in')
        expect(findPendingEngineHitl([assistant([{ ...signIn, state: 'output-error', errorText: 'from the Vault' }, { type: 'text', text: 'Sign in from the Vault.' }])], 'ready')).toBeNull()
    })
})
