import { mobileApi, type EngineSetHealthSharing, type HealthDataView, type HealthSharingAnswer, type SetHealthSharing } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

// The health data a phone shares: kept by the machine of the workspace, the hub only names who and which coworkers.
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null, db: null as ReturnType<typeof fakeSupabase> | null, engine: true }))
const engine = vi.hoisted(() => ({ supportsHealthData: vi.fn(), readHealthSharing: vi.fn(), setHealthSharing: vi.fn(), sendHealthDays: vi.fn(), forgetHealthData: vi.fn() }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: async () => (state.engine ? { conn: { baseUrl: 'http://engine' } } : null) }))
vi.mock('@/lib/engine/client', () => engine)

const SHARING: SetHealthSharing = { source: 'apple-health', deviceId: 'phone-1', kinds: ['steps', 'sleep'], access: { everyone: false, agentIds: ['agent-scout', 'foreman', 'agent-elsewhere'] } }
const answer = (agentIds: string[]): HealthSharingAnswer => ({ sharing: { source: 'apple-health', deviceId: 'phone-1', kinds: ['steps', 'sleep'], access: { everyone: false, agentIds }, syncedAt: null } })
const DAYS = { deviceId: 'phone-1', timezone: 'Europe/Paris', days: [{ date: '2026-12-29', steps: 4200, sleep: null, heart: null, workouts: [] }] }

const routes = () => import('@/app/api/v1/me/health-data/route')

beforeEach(() => {
    vi.clearAllMocks()
    state.engine = true
    state.db = fakeSupabase((table, calls) => tableResolver({ agents: [{ id: 'agent-scout', engine_agent_id: 'scout', workspace_id: contractContext(fakeSupabase()).workspace.id }] })(table, calls))
    state.ctx = contractContext(state.db)
    engine.supportsHealthData.mockResolvedValue(true)
})

describe('the health data a phone shares', () => {
    it('is not offered by a machine that predates it, nor to the team of an organization', async () => {
        engine.supportsHealthData.mockResolvedValue(false)
        const { GET, PUT } = await routes()
        expect(await expectContract(mobileApi.getHealthData, await callRoute(GET, mobileApi.getHealthData))).toEqual({ available: false, sharing: null })
        expect(await expectContract(mobileApi.shareHealthData, await callRoute(PUT, mobileApi.shareHealthData, { body: SHARING }), 409)).toMatchObject({ code: 'healthDataUnavailable' })

        engine.supportsHealthData.mockResolvedValue(true)
        state.ctx = { ...state.ctx!, organizationStaff: true }
        expect(await expectContract(mobileApi.getHealthData, await callRoute(GET, mobileApi.getHealthData))).toEqual({ available: false, sharing: null })
        expect(engine.readHealthSharing).not.toHaveBeenCalled()
    })

    it('names the person and the coworkers as the machine knows them, and drops one of another workspace', async () => {
        engine.setHealthSharing.mockImplementation(async (_conn: unknown, _member: string, sent: EngineSetHealthSharing) => answer(sent.access.agentIds))
        const { PUT } = await routes()
        const view = (await expectContract(mobileApi.shareHealthData, await callRoute(PUT, mobileApi.shareHealthData, { body: SHARING }))) as HealthDataView
        const [, memberId, sent] = engine.setHealthSharing.mock.calls[0]!
        expect(memberId).toBe(state.ctx!.userId)
        expect(sent.personName).toBeTruthy()
        expect(sent.access.agentIds).toEqual(['scout', 'foreman'])
        expect(view.sharing?.access.agentIds).toEqual(['agent-scout', 'foreman'])
    })

    it('hands the days over, and says when this phone no longer shares', async () => {
        engine.sendHealthDays.mockResolvedValue({ sharing: null })
        const { POST } = await import('@/app/api/v1/me/health-data/days/route')
        expect(await expectContract(mobileApi.sendHealthDays, await callRoute(POST, mobileApi.sendHealthDays, { body: DAYS }))).toEqual({ available: true, sharing: null })
        expect(engine.sendHealthDays).toHaveBeenCalledWith(expect.anything(), state.ctx!.userId, DAYS)
        await expectContract(mobileApi.sendHealthDays, await callRoute(POST, mobileApi.sendHealthDays, { body: { ...DAYS, days: [{ date: 'today' }] } }), 400)
    })

    it('stops sharing', async () => {
        engine.forgetHealthData.mockResolvedValue({ sharing: null })
        const { DELETE } = await routes()
        expect(await expectContract(mobileApi.stopSharingHealthData, await callRoute(DELETE, mobileApi.stopSharingHealthData))).toEqual({ available: true, sharing: null })
        expect(engine.forgetHealthData).toHaveBeenCalledWith(expect.anything(), state.ctx!.userId)
    })
})

describe('a member who leaves', () => {
    it('takes their health data with them, and a machine that does not answer never blocks it', async () => {
        const { forgetMemberHealthData } = await import('@/app/api/_services/health-data.service')
        engine.forgetHealthData.mockResolvedValue({ sharing: null })
        await forgetMemberHealthData(7, 'user-2')
        expect(engine.forgetHealthData).toHaveBeenCalledWith(expect.anything(), 'user-2')

        engine.forgetHealthData.mockRejectedValue(new Error('unreachable'))
        await expect(forgetMemberHealthData(7, 'user-2')).resolves.toBeUndefined()
        state.engine = false
        await expect(forgetMemberHealthData(7, 'user-2')).resolves.toBeUndefined()
    })
})
