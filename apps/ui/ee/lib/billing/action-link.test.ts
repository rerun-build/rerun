import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUnsubscribeToken } from '@/lib/email/unsubscribeToken'
import { ACTION_LINK_TTL_MS, actionLinkPath, actionLinkUrl, createActionLinkToken, verifyActionLinkToken, type ActionLink } from './action-link'

const NOW = new Date('2026-12-14T12:00:00Z')
const LINK: ActionLink = { action: 'checkout', userId: 'user-1', workspaceId: 42, expiresAt: NOW.getTime() + ACTION_LINK_TTL_MS }

describe('action links', () => {
    beforeEach(() => vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret'))
    afterEach(() => vi.unstubAllEnvs())

    it('reads back what it was written for', () => {
        expect(verifyActionLinkToken(createActionLinkToken(LINK), NOW)).toEqual(LINK)
        expect(verifyActionLinkToken(createActionLinkToken({ ...LINK, action: 'trial' }), NOW)?.action).toBe('trial')
    })

    it('stops working after a week', () => {
        const token = createActionLinkToken(LINK)
        expect(verifyActionLinkToken(token, new Date(LINK.expiresAt - 1))).not.toBeNull()
        expect(verifyActionLinkToken(token, new Date(LINK.expiresAt))).toBeNull()
    })

    it('refuses a link whose workspace, person or action was changed', () => {
        const [, signature] = createActionLinkToken(LINK).split('.')
        const forged = Buffer.from(JSON.stringify([1, 'checkout', 'user-1', 43, LINK.expiresAt])).toString('base64url')
        expect(verifyActionLinkToken(`${forged}.${signature}`, NOW)).toBeNull()
        expect(verifyActionLinkToken('garbage', NOW)).toBeNull()
        expect(verifyActionLinkToken(`${forged}.`, NOW)).toBeNull()
    })

    it('refuses a link signed with another secret, and an unsubscribe token', () => {
        const token = createActionLinkToken(LINK)
        vi.stubEnv('UNSUBSCRIBE_SECRET', 'another')
        expect(verifyActionLinkToken(token, NOW)).toBeNull()
        expect(verifyActionLinkToken(createUnsubscribeToken('user-1'), NOW)).toBeNull()
    })

    it('goes back to its page naming its email and its failure, when there is one', () => {
        expect(actionLinkPath('abc.DEF-1')).toBe('/go/abc.DEF-1')
        expect(actionLinkPath('abc.DEF-1', { em: 'trial_ended' })).toBe('/go/abc.DEF-1?em=trial_ended')
        expect(actionLinkPath('abc.DEF-1', { em: 'trial_ended', error: 'generic' })).toBe('/go/abc.DEF-1?em=trial_ended&error=generic')
    })

    it('writes a link to the page of the app', () => {
        const url = actionLinkUrl('https://app.rerun.build', 'trial', 'user-1', 42, NOW)
        expect(url).toMatch(/^https:\/\/app\.rerun\.build\/go\/[\w-]+\.[\w-]+$/)
        expect(verifyActionLinkToken(url.split('/go/')[1], NOW)).toEqual({ action: 'trial', userId: 'user-1', workspaceId: 42, expiresAt: NOW.getTime() + ACTION_LINK_TTL_MS })
    })
})
