import { mobileApi, type CoworkerDomainView } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The Email page of the mobile settings: the domain the coworkers' addresses are on, read only.
const state = vi.hoisted(() => ({
    db: null as FakeSupabase | null,
    ctx: null as WorkspaceContext | null,
    offer: 'open' as 'none' | 'locked' | 'open',
    domain: null as { domain: string; status: 'pending' | 'verified' | 'error'; problem: 'records' | 'removed' | null; records: never[]; lastCheckedAt: string | null } | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({ ...(await importOriginal<object>()), requireWorkspaceContext: async () => state.ctx }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), coworkerDomainOffer: () => state.offer }))
vi.mock('@rerun/cloud/coworker-domain.server', () => ({ readWorkspaceCoworkerDomain: async () => state.domain, verifiedWorkspaceCoworkerDomain: async () => null }))

describe('the Email page of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        vi.stubEnv('COWORKER_EMAIL_DOMAIN', 'rerun.email')
        state.db = fakeSupabase(
            tableResolver({
                agents: [
                    { id: 'a-nora', name: 'Nora', kind: 'coworker', engine_agent_id: 'nora', email_local_part: 'nora', workspace_id: 7, created_at: '2026-12-01T09:00:00.000Z' },
                    { id: 'a-cos', name: 'Chief of Staff', kind: 'foreman', engine_agent_id: 'foreman', email_local_part: 'chief.k7f2', workspace_id: 7, created_at: '2026-12-02T09:00:00.000Z' },
                ],
            }),
        )
        state.ctx = contractContext(state.db)
        state.offer = 'open'
        state.domain = null
        return () => vi.unstubAllEnvs()
    })

    const read = async () => {
        const { GET } = await import('@/app/api/v1/coworker-domain/route')
        return callRoute(GET, mobileApi.getCoworkerDomain)
    }

    it('lists every address on the shared domain, the Chief of Staff first, until the workspace’s own is verified', async () => {
        state.domain = { domain: 'agents.acme.com', status: 'pending', problem: 'records', records: [], lastCheckedAt: null }
        const view = (await expectContract(mobileApi.getCoworkerDomain, await read())) as CoworkerDomainView
        expect(view).toEqual({
            sharedDomain: 'rerun.email',
            domain: { domain: 'agents.acme.com', status: 'pending', problem: 'records' },
            coworkers: [
                { agentId: 'foreman', name: 'Chief of Staff', address: 'chief.k7f2@rerun.email' },
                { agentId: 'a-nora', name: 'Nora', address: 'nora@rerun.email' },
            ],
        })
    })

    it('moves the addresses to the domain once verified', async () => {
        state.domain = { domain: 'agents.acme.com', status: 'verified', problem: null, records: [], lastCheckedAt: null }
        const view = (await expectContract(mobileApi.getCoworkerDomain, await read())) as CoworkerDomainView
        expect(view.coworkers.map(coworker => coworker.address)).toEqual(['chief.k7f2@agents.acme.com', 'nora@agents.acme.com'])
    })

    it('answers 404 where no workspace has a domain of its own, and 403 to a member', async () => {
        state.offer = 'none'
        expect((await read()).status).toBe(404)
        state.offer = 'open'
        state.ctx = contractContext(state.db as FakeSupabase, { role: 'member' })
        expect((await read()).status).toBe(403)
    })
})
