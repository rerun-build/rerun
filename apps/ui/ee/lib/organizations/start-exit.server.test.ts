import { beforeEach, describe, expect, it, vi } from 'vitest'

import { landingUrl } from '@/lib/site'

const mocks = vi.hoisted(() => ({
    context: null as { workspace: { onboarded_at: string | null } } | null,
    needed: false,
}))
vi.mock('server-only', () => ({}))
vi.mock('@/app/api/_auth/ownership', () => ({
    requireWorkspaceContext: async () => {
        if (!mocks.context) throw new Error('signed out')
        return mocks.context
    },
}))
vi.mock('@/lib/onboarding/welcome.server', () => ({ readWelcomeState: async () => ({ needed: mocks.needed }) }))

const { startExitHref } = await import('./start-exit.server')

describe('closing the white label form', () => {
    beforeEach(() => {
        mocks.context = { workspace: { onboarded_at: null } }
        mocks.needed = true
    })

    it('takes an account whose workspace still owes its onboarding back to the white label page', async () => {
        await expect(startExitHref()).resolves.toBe(landingUrl('/white-label'))
    })

    it('takes an account already onboarded home', async () => {
        mocks.context = { workspace: { onboarded_at: '2026-12-01T00:00:00Z' } }
        await expect(startExitHref()).resolves.toBe('/')
    })

    it('takes home a workspace the onboarding no longer asks for', async () => {
        mocks.needed = false
        await expect(startExitHref()).resolves.toBe('/')
    })

    it('takes home an account without a workspace to read', async () => {
        mocks.context = null
        await expect(startExitHref()).resolves.toBe('/')
    })
})
