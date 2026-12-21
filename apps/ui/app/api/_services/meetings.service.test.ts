import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { EngineRequestError, getMeeting } from '@/lib/engine/client'
import { readMeeting } from './meetings.service'

const ACTOR = { kind: 'user' as const, userId: 'u1', workspaceId: 7, role: 'member' as const, boxScope: 'all' as const, organizationStaff: false }
const CONN = { baseUrl: 'http://engine.test', apiKey: 'k', workspaceId: 7 }

vi.mock('@/app/api/_auth/access', () => ({
    requireLightSessionActor: vi.fn(async () => ACTOR),
    agentRowIdOfAnyId: vi.fn(async (agentId: string) => (agentId === 'engine-ava' ? 'row-ava' : agentId)),
}))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn(async () => ({ engineAgentId: 'engine-ava', conn: CONN })) }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), getMeeting: vi.fn() }))

const MEETING = { id: 'm1', agentId: 'engine-ava', provider: 'meet' as const, title: 'Weekly', url: 'https://meet.google.com/abc-defg-hij', state: 'live' as const, events: [] }

describe('readMeeting', () => {
    beforeEach(() => vi.clearAllMocks())

    // The card holds the engine id the tool returned: the access check takes the coworker's row.
    it('reads a meeting of a coworker named by its engine id, through the access check of its row', async () => {
        vi.mocked(getMeeting).mockResolvedValue(MEETING)
        expect(await readMeeting('engine-ava', 'm1')).toEqual({ meeting: MEETING })
        expect(resolveAgentTarget).toHaveBeenCalledWith('row-ava', 'use', ACTOR)
        expect(getMeeting).toHaveBeenCalledWith(CONN, 'engine-ava', 'm1')
    })

    it('says a meeting the engine no longer knows is gone', async () => {
        vi.mocked(getMeeting).mockRejectedValue(new EngineRequestError('meeting not found', 404))
        expect(await readMeeting('engine-ava', 'm1')).toEqual({ gone: true })
    })
})
