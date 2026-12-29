import { CLIENT_HEADER } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ctx = { workspace: { id: 7 }, authUser: { is_anonymous: false } }
const state = { phase: 'discover', firstName: 'Ada', foreman: {}, answers: {} }

vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn(async () => ctx) }))
vi.mock('@/lib/foreman/state', () => ({ loadForemanState: vi.fn(async () => state) }))
vi.mock('@/lib/onboarding/welcome.server', () => ({ readWelcomeState: vi.fn(async () => ({ needed: true })) }))
vi.mock('@/lib/foreman/surface.server', () => ({ resolveForemanSurface: vi.fn(async () => 'engine') }))
vi.mock('@/lib/foreman/conversation', () => ({ sweepForemanThreads: vi.fn(async () => undefined) }))
const afterTasks: Array<() => unknown> = []
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: (task: () => unknown) => void afterTasks.push(task) }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: vi.fn(async () => true) }))

const { loadForemanState } = await import('@/lib/foreman/state')
const { sweepForemanThreads } = await import('@/lib/foreman/conversation')
const { resolveForemanSurface } = await import('@/lib/foreman/surface.server')
const { readWelcomeState } = await import('@/lib/onboarding/welcome.server')
const { workspaceHasChiefOfStaff } = await import('@/lib/foreman/availability.server')
const { GET } = await import('./route')

describe('GET /api/chat/foreman/state', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        afterTasks.splice(0)
        ctx.authUser.is_anonymous = false
        vi.mocked(resolveForemanSurface).mockResolvedValue('engine' as never)
        vi.mocked(readWelcomeState).mockResolvedValue({ needed: true } as never)
        vi.mocked(loadForemanState).mockResolvedValue(state as never)
        vi.mocked(workspaceHasChiefOfStaff).mockResolvedValue(true)
    })

    it('sends a workspace that still owes the welcome page there, whatever tab it was opened in', async () => {
        const body = await (await GET(new Request('http://hub.test/api/chat/foreman/state'))).json()
        expect(body).toMatchObject({ welcome: true, surface: 'onboarding', greet: false })
    })

    it('never sends a running workspace to the welcome page', async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion' } as never)
        const body = await (await GET(new Request('http://hub.test/api/chat/foreman/state'))).json()
        expect(body.welcome).toBeUndefined()
        expect(body.surface).toBe('engine')
        expect(readWelcomeState).not.toHaveBeenCalled()
    })

    it("tells the app of a white label workspace given no Chief of Staff there is none, and its browser the machine it has", async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion', foreman: { name: 'Ada' } } as never)
        vi.mocked(workspaceHasChiefOfStaff).mockResolvedValue(false)
        const web = await (await GET(new Request('http://hub.test/api/chat/foreman/state'))).json()
        expect(web).toMatchObject({ surface: 'engine', greet: false })
        expect(web.name).toBeUndefined()
        const app = await (await GET(new Request('http://hub.test/api/chat/foreman/state', { headers: { [CLIENT_HEADER]: 'ios/1.4.0 (120)' } }))).json()
        expect(app).toMatchObject({ surface: 'none', greet: false })
    })

    it("owes the first words to the people of the workspace, never to the organization's team", async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion', answers: { onboarding: { greetPending: true } } } as never)
        expect(await (await GET(new Request('http://hub.test/api/chat/foreman/state'))).json()).toMatchObject({ greet: true })

        const { requireWorkspaceContext } = await import('@/app/api/_auth/ownership')
        vi.mocked(requireWorkspaceContext).mockResolvedValueOnce({ ...ctx, organizationStaff: true } as never)
        expect(await (await GET(new Request('http://hub.test/api/chat/foreman/state'))).json()).toMatchObject({ greet: false })
    })

    // RER-1169: a thread of the Chief of Staff the hub left working once its run was over showed it busy for weeks.
    it("sweeps the caller's threads left working after answering, on a workspace whose Chief of Staff runs on the machine", async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion' } as never)
        await GET(new Request('http://hub.test/api/chat/foreman/state'))
        expect(sweepForemanThreads).not.toHaveBeenCalled()
        await Promise.all(afterTasks.map(task => task()))
        expect(sweepForemanThreads).toHaveBeenCalledWith(ctx)
    })

    it('sweeps nothing for an anonymous visitor, nor where the Chief of Staff does not run on the machine', async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion' } as never)
        ctx.authUser.is_anonymous = true
        await GET(new Request('http://hub.test/api/chat/foreman/state'))
        ctx.authUser.is_anonymous = false
        vi.mocked(resolveForemanSurface).mockResolvedValue('onboarding' as never)
        await GET(new Request('http://hub.test/api/chat/foreman/state'))
        expect(afterTasks).toEqual([])
    })

    it('talks to the Chief of Staff of a white label workspace its organization gave one', async () => {
        vi.mocked(loadForemanState).mockResolvedValue({ ...state, phase: 'companion', foreman: { name: 'Ada' } } as never)
        const app = await (await GET(new Request('http://hub.test/api/chat/foreman/state', { headers: { [CLIENT_HEADER]: 'ios/1.4.0 (120)' } }))).json()
        expect(app).toMatchObject({ surface: 'engine', name: 'Ada' })
        expect(workspaceHasChiefOfStaff).toHaveBeenCalledWith(7)
    })
})
