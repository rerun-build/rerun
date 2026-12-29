import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { callRoute, expectContract } from '@/test/mobile-contract'

const answerForemanSecretRequest = vi.fn()
vi.mock('@/app/api/_services/secret-request.service', () => ({ answerForemanSecretRequest: (...args: unknown[]) => answerForemanSecretRequest(...args) }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => ({ userId: 'user-1', authUser: { id: 'user-1' }, workspace: { id: 7 }, supabase: {} }),
}))

const { POST } = await import('./route')
const answer = (values: Record<string, string>) => callRoute(POST, mobileApi.answerForemanSecretRequest, { params: { id: 'conv-1' }, body: { values } })

describe('/api/v1/foreman/conversations/:id/secret', () => {
    beforeEach(() => {
        answerForemanSecretRequest.mockReset()
    })

    it('names the Vault entry a form of the Chief of Staff sent the key to, with the caller as the one who typed it', async () => {
        answerForemanSecretRequest.mockResolvedValue({ id: 'item-serper', name: 'Serper' })
        expect(await expectContract(mobileApi.answerForemanSecretRequest, await answer({ SERPER_API_KEY: 'k' }))).toEqual({ vaultEntry: { id: 'item-serper', name: 'Serper' } })
        expect(answerForemanSecretRequest).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'conv-1', { SERPER_API_KEY: 'k' })
    })

    it('answers null when the form kept the key in its own variables', async () => {
        answerForemanSecretRequest.mockResolvedValue(null)
        expect(await expectContract(mobileApi.answerForemanSecretRequest, await answer({ SERPER_API_KEY: 'k' }))).toEqual({ vaultEntry: null })
    })

    it('refuses a key the conversation did not ask for', async () => {
        answerForemanSecretRequest.mockRejectedValue(new AccessDeniedError('secretNotRequested'))
        expect((await answer({ OTHER_KEY: 'x' })).status).toBe(403)
    })
})
