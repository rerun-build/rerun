import { beforeEach, describe, expect, it, vi } from 'vitest'

import { routeMessage } from '@/lib/ai/route'
import { getAgent, listConnections } from '@/lib/engine/client'
import { coworkerSpaceId } from '@/app/api/_services/coworker-box.service'

import { routeAutomation } from './automation-route.service'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/route', () => ({ routeMessage: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ getAgent: vi.fn(), listConnections: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ coworkerSpaceId: vi.fn() }))

const conn = { url: 'http://engine', apiKey: 'k' } as never
const DIGESTS = { id: 'r1', name: 'Routine digests', description: 'asks for a recurring digest', examples: [], pick: { connectionId: 'claude', model: 'claude-haiku-5-5' }, effort: null, template: 'digests' }
const CODE = { id: 'r2', name: 'Code', description: 'asks for code', examples: [], pick: null, effort: 'high' as const, template: 'code' }

function engineWith({ enabled = true, own = null as unknown[] | null, connected = true, workspace = [DIGESTS, CODE] as unknown[], spaceRoutes = {} as Record<string, unknown[]>, spaceId = null as string | null } = {}) {
    vi.mocked(listConnections).mockResolvedValue({ connections: [{ id: 'claude', provider: 'claude', connected }], default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled, routes: workspace }, spaceRoutes } as never)
    vi.mocked(getAgent).mockResolvedValue({ config: { routes: own } } as never)
    vi.mocked(coworkerSpaceId).mockResolvedValue(spaceId)
}

describe('routeAutomation', () => {
    beforeEach(() => vi.clearAllMocks())

    it("gives the instruction the route's pair, frozen with the route's name", async () => {
        engineWith()
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Routine digests', confidence: 0.9 })
        expect(await routeAutomation(conn, 'a1', 'Every morning, a digest of the new leads')).toEqual({ connectionId: 'claude', provider: 'claude', model: 'claude-haiku-5-5', effort: null, smartRoute: { name: 'Routine digests' } })
        expect(vi.mocked(routeMessage).mock.calls[0][0]).toMatchObject({ message: 'Every morning, a digest of the new leads', routes: [{ name: 'Routine digests' }, { name: 'Code' }] })
    })

    it("follows the coworker's model with the route's effort when the route has no model, or one not connected", async () => {
        engineWith()
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Code', confidence: 0.9 })
        expect(await routeAutomation(conn, 'a1', 'Fix the build')).toEqual({ connectionId: null, provider: null, model: null, effort: 'high', smartRoute: { name: 'Code' } })
        engineWith({ connected: false })
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Routine digests', confidence: 0.9 })
        expect(await routeAutomation(conn, 'a1', 'Daily digest')).toMatchObject({ model: null, smartRoute: { name: 'Routine digests' } })
    })

    it('stays on Smart routing with no route when the model hesitates, and asks nothing when routing is off', async () => {
        engineWith()
        vi.mocked(routeMessage).mockResolvedValue({ status: 'low-confidence', route: null, confidence: 0.2 })
        expect(await routeAutomation(conn, 'a1', 'hm')).toEqual({ connectionId: null, provider: null, model: null, effort: null, smartRoute: { name: null } })
        engineWith({ enabled: false })
        expect((await routeAutomation(conn, 'a1', 'Daily digest')).smartRoute).toEqual({ name: null })
        expect(routeMessage).toHaveBeenCalledTimes(1)
    })

    it("reads the coworker's own routes when it has them", async () => {
        engineWith({ own: [CODE] })
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Code', confidence: 0.9 })
        await routeAutomation(conn, 'a1', 'Fix the build')
        expect(vi.mocked(routeMessage).mock.calls[0][0].routes.map(route => route.name)).toEqual(['Code'])
    })

    it("reads its Box's routes before the workspace's, and its own before both", async () => {
        engineWith({ workspace: [], spaceRoutes: { marketing: [DIGESTS] }, spaceId: 'marketing' })
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Routine digests', confidence: 0.9 })
        expect((await routeAutomation(conn, 'a1', 'Daily digest')).smartRoute).toEqual({ name: 'Routine digests' })
        expect(vi.mocked(routeMessage).mock.calls[0][0].routes.map(route => route.name)).toEqual(['Routine digests'])

        engineWith({ own: [CODE], spaceRoutes: { marketing: [DIGESTS] }, spaceId: 'marketing' })
        await routeAutomation(conn, 'a1', 'Fix the build')
        expect(vi.mocked(routeMessage).mock.calls[1][0].routes.map(route => route.name)).toEqual(['Code'])
    })

    it('routes nothing for a Box whose own list is empty, even with workspace routes', async () => {
        engineWith({ spaceRoutes: { marketing: [] }, spaceId: 'marketing' })
        expect((await routeAutomation(conn, 'a1', 'Daily digest')).smartRoute).toEqual({ name: null })
        expect(routeMessage).not.toHaveBeenCalled()
    })
})
