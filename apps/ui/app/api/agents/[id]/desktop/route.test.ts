import { beforeEach, describe, expect, it, vi } from 'vitest'

const openDesktopAction = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_actions/desktop.actions', () => ({ openDesktopAction }))

const { POST } = await import('./route')

const ask = (body: unknown) => POST(new Request('http://hub.test/api/agents/agent-1/desktop', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'agent-1' }) })

describe('POST /api/agents/:id/desktop', () => {
    beforeEach(() => openDesktopAction.mockReset())

    it('hands back the socket of the screen, in the mode asked', async () => {
        openDesktopAction.mockResolvedValue({ ok: true, socketUrl: 'wss://hub.test/desktop', dock: true })
        expect(await (await ask({ mode: 'watch', timeZone: 'Europe/Paris' })).json()).toEqual({ ok: true, socketUrl: 'wss://hub.test/desktop', dock: true })
        expect(openDesktopAction).toHaveBeenCalledWith('agent-1', 'watch', 'Europe/Paris')
    })

    it('says why there is no screen, a coworker out of reach included', async () => {
        const refusal = { ok: false, error: 'Coworker not found', code: 'coworkerNotFound', denied: 'not_found' }
        openDesktopAction.mockResolvedValue(refusal)
        expect(await (await ask({ mode: 'watch' })).json()).toEqual(refusal)
    })

    it('refuses a mode it does not know', async () => {
        expect((await ask({ mode: 'steal' })).status).toBe(400)
        expect((await ask(null)).status).toBe(400)
        expect(openDesktopAction).not.toHaveBeenCalled()
    })
})
