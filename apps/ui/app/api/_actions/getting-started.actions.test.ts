import { beforeEach, describe, expect, it, vi } from 'vitest'

const skipGettingStartedStep = vi.fn()
const ctx = { workspace: { id: 7 }, supabase: {} }

vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: async () => ctx }))
vi.mock('@/app/api/_services/getting-started.service', () => ({
    markGettingStarted: vi.fn(),
    restoreGettingStarted: vi.fn(),
    skipGettingStartedStep: (...args: unknown[]) => skipGettingStartedStep(...args),
}))

const { skipGettingStartedStepAction } = await import('./getting-started.actions')

describe('skipGettingStartedStepAction', () => {
    beforeEach(() => {
        skipGettingStartedStep.mockReset().mockResolvedValue(undefined)
    })

    it('skips the invitation of the current workspace', async () => {
        await skipGettingStartedStepAction('invite')
        expect(skipGettingStartedStep).toHaveBeenCalledWith(ctx.supabase, 7, 'invite')
    })

    it('refuses a step that has to be done', async () => {
        await expect(skipGettingStartedStepAction('ai_provider')).rejects.toThrow()
        expect(skipGettingStartedStep).not.toHaveBeenCalled()
    })
})
