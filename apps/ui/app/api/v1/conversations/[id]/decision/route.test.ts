import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

const readConversationDecision = vi.fn()
vi.mock('@/app/api/_services/reply.service', () => ({ readConversationDecision: (...args: unknown[]) => readConversationDecision(...args) }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => ({ userId: 'user-1', authUser: { id: 'user-1' }, workspace: { id: 7 }, supabase: {} }),
}))

const { GET } = await import('./route')
const read = () => callRoute(GET, mobileApi.getConversationDecision, { params: { id: 'session-1' } })

describe('/api/v1/conversations/:id/decision', () => {
    beforeEach(() => readConversationDecision.mockReset())

    it('hands the app the buttons of the card the conversation waits on', async () => {
        readConversationDecision.mockResolvedValue({ toolCallId: 'call-1', form: 'choose', choices: ['Pro', 'Team'] })
        expect(await expectContract(mobileApi.getConversationDecision, await read())).toEqual({ toolCallId: 'call-1', form: 'choose', choices: ['Pro', 'Team'] })
        expect(readConversationDecision).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'session-1')
    })

    it('answers null when the request is answered in its conversation', async () => {
        readConversationDecision.mockResolvedValue(null)
        expect(await expectContract(mobileApi.getConversationDecision, await read())).toBeNull()
    })
})
