import { messageLinkOf } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { desktopOpenTargetOf } from './desktop-open-target'

const messagePath = messageLinkOf('', { agentId: 'agent-1', sessionId: 'session-1', messageId: 'message-1' })

describe('desktopOpenTargetOf', () => {
    it('offers the page itself', () => {
        expect(desktopOpenTargetOf('/', '?agent=agent-1&session=session-1&message=message-1')).toBe(messagePath)
        expect(desktopOpenTargetOf('/settings', '')).toBe('/settings')
    })

    it('offers the page a signed-out link was going to', () => {
        expect(desktopOpenTargetOf('/auth', `?next=${encodeURIComponent(messagePath)}`)).toBe(messagePath)
    })

    it('offers nothing on the sign-in page without a page to go to', () => {
        expect(desktopOpenTargetOf('/auth', '')).toBeNull()
        expect(desktopOpenTargetOf('/auth', '?next=')).toBeNull()
    })

    it('never hands the app a page of another host', () => {
        expect(desktopOpenTargetOf('/auth', `?next=${encodeURIComponent('//evil.example/x')}`)).toBeNull()
        expect(desktopOpenTargetOf('/auth', `?next=${encodeURIComponent('https://evil.example')}`)).toBeNull()
    })

    it('keeps the sign-in steps in this browser', () => {
        expect(desktopOpenTargetOf('/auth', `?next=${encodeURIComponent('/auth/desktop?challenge=abc')}`)).toBeNull()
        expect(desktopOpenTargetOf('/auth/desktop', '?challenge=abc')).toBeNull()
        expect(desktopOpenTargetOf('/auth/two-step', '')).toBeNull()
    })

    it('keeps the round trip of a published page in this browser', () => {
        expect(desktopOpenTargetOf('/auth', `?next=${encodeURIComponent('/published-auth?slug=site')}`)).toBeNull()
        expect(desktopOpenTargetOf('/published-auth', '?slug=site')).toBeNull()
    })
})
