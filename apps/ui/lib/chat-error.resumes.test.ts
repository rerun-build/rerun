import { describe, expect, it } from 'vitest'
import { classifyChatError, resumesByItself, type ChatErrorKind } from './chat-error'

describe('resumesByItself (RER-1514)', () => {
    it('lets the pause speak for whatever the endpoint answered', () => {
        const gateway = classifyChatError('Provider returned error: 502 Bad Gateway')
        expect(gateway).toBe('provider_error')
        const kinds: ChatErrorKind[] = [gateway, 'usage_limit', 'overloaded', 'interrupted', 'generic']
        expect(kinds.every(resumesByItself)).toBe(true)
    })

    it('keeps the card of what never ends a run', () => {
        const kinds: (ChatErrorKind | null)[] = ['budget', 'run_in_flight', 'session_gone', 'session_archived', null]
        expect(kinds.some(resumesByItself)).toBe(false)
    })
})
