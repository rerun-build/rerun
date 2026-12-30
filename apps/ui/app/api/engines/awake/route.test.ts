import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(async (token: string | null) => (token === 'box-key' ? { workspaceId: 7 } : null)) }))
vi.mock('@/app/api/_services/held-signals-delivery.service', () => ({ deliverHeldSignals: vi.fn(async () => {}) }))

const { deliverHeldSignals } = await import('@/app/api/_services/held-signals-delivery.service')
const { POST } = await import('./route')

const say = (token?: string) => POST(new Request('https://app.example/api/engines/awake', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} }))

describe('POST /api/engines/awake', () => {
    beforeEach(() => vi.mocked(deliverHeldSignals).mockClear())

    it('refuses a key of no machine', async () => {
        expect((await say()).status).toBe(401)
        expect((await say('other')).status).toBe(401)
        expect(deliverHeldSignals).not.toHaveBeenCalled()
    })

    it('delivers what waited for the workspace the key names', async () => {
        expect((await say('box-key')).status).toBe(200)
        expect(deliverHeldSignals).toHaveBeenCalledWith(7)
    })
})
