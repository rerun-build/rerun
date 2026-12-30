import { describe, expect, it } from 'vitest'
import { findUnknownPendingCall } from '@rerun/contracts'

describe('findUnknownPendingCall', () => {
    const assistant = (...parts: object[]) => ({ role: 'assistant', parts })
    const unknown = { type: 'dynamic-tool', toolName: 'rerun__request_signature', toolCallId: 'call-9', state: 'input-available', input: { document: 'NDA', reason: 'Sign the NDA' } }

    it('finds a call the client cannot name that the run stopped on', () => {
        expect(findUnknownPendingCall([assistant({ type: 'text', text: 'Before I go on' }, unknown)])).toEqual({ toolCallId: 'call-9', toolName: 'request_signature', input: unknown.input })
    })

    it('leaves a known HITL to its own block, and an answered call alone', () => {
        expect(findUnknownPendingCall([assistant({ type: 'tool-ask_user', toolCallId: 'call-1', input: { questions: [] } })])).toBeNull()
        expect(findUnknownPendingCall([assistant({ ...unknown, state: 'output-available', output: 'ok' })])).toBeNull()
        expect(findUnknownPendingCall([assistant(unknown, { type: 'tool-web_search', toolCallId: 'call-10', output: [] })])).toBeNull()
    })

    it('reads past the replies offered under an answer', () => {
        const replies = { type: 'dynamic-tool', toolName: 'suggest_replies', toolCallId: 'call-11', state: 'input-available', input: { replies: ['Thanks'] } }
        expect(findUnknownPendingCall([assistant({ type: 'text', text: 'Done' }, replies)])).toBeNull()
        expect(findUnknownPendingCall([assistant(unknown, replies)])?.toolCallId).toBe('call-9')
    })

    it('finds nothing once the human has spoken', () => {
        expect(findUnknownPendingCall([assistant(unknown), { role: 'user', parts: [{ type: 'text', text: 'Done' }] }])).toBeNull()
    })
})
