import { beforeEach, describe, expect, it, vi } from 'vitest'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { GET } from './route'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))
vi.mock('@rerun/cloud/engines', () => ({ meetingSlots: vi.fn(async (workspaceId: number) => (workspaceId === 7 ? 1 : null)) }))

const ask = (token?: string) => GET(new Request('https://hub.test/api/meetings', { headers: token ? { authorization: `Bearer ${token}` } : {} }))

describe('GET /api/meetings', () => {
    beforeEach(() => {
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === 'box-7' ? ({ workspaceId: 7 } as Awaited<ReturnType<typeof authenticateEngineToken>>) : null))
    })

    it('tells a box how many calls its machine runs', async () => {
        const res = await ask('box-7')
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ slots: 1 })
    })

    it('answers nothing to a box it does not know', async () => {
        expect((await ask('stranger')).status).toBe(401)
        expect((await ask()).status).toBe(401)
    })
})
