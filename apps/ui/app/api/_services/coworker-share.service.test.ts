import { engineRewindQuerySchema, type EngineRewind } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { readEngineRewind } from '@/lib/engine/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { CoworkerNumbersUnavailableError, readCoworkerShare, shareCoworker } from './coworker-share.service'

const updates: unknown[] = []
const client = {
    from: () => {
        const chain = {
            insert: async () => ({ error: null }),
            update: (payload: unknown) => {
                updates.push(payload)
                return chain
            },
            eq: async () => ({ error: null }),
        }
        return chain
    },
}

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => client }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<object>()), readEngineRewind: vi.fn() }))
vi.mock('@/app/api/_services/board-agents.service', () => ({ usableCoworkerRow: vi.fn() }))
// The organization's team answers to its brand in the workspace it runs, its clients to their own name.
vi.mock('@/app/api/_services/members.service', () => ({
    resolveWorkspaceIdentities: async (_db: unknown, workspaceId: number, ids: string[]) =>
        new Map(ids.map(id => [id, id === 'user-staff' && workspaceId === 7 ? { id: 'organization', email: null, name: 'Northwind Studio', avatarUrl: null } : { id, email: null, name: 'Lina Okafor', avatarUrl: null }])),
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: async () => ({ conn: {} }) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceAppUrl: async () => 'https://app.rerun.build' }))
vi.mock('@/lib/templates/catalog', () => ({ loadServiceCatalog: async () => new Map() }))
vi.mock('@rerun/cloud/billing.server', () => ({ referralCodeFor: async () => null }))

const WORKSPACE_ID = 7
// How PostgREST hands a timestamptz back: an offset, never a `Z`.
const CREATED_AT = '2026-03-14T10:05:00.123456+00:00'
const ctx = { workspace: { id: WORKSPACE_ID }, userId: 'user-1', authUser: { id: 'user-1' } } as unknown as WorkspaceContext

const numbers = (engineAgentId: string): EngineRewind => ({
    from: CREATED_AT,
    to: '2026-12-18T10:00:00.000Z',
    agentId: engineAgentId,
    coworkers: [{ agentId: engineAgentId, runs: 40, workMs: 90 * 3_600_000, delegatedRuns: 0 }],
    hours: [{ hour: '2026-12-01T09', runs: 40 }],
    longestRun: null,
    apps: [],
    pagesRead: 0,
    textChars: 0,
    filesWritten: 0,
    memory: null,
    firstRunAt: null,
})

// Each test reads its own coworker: the service keeps the machine's numbers per coworker.
function coworker(engineAgentId: string) {
    const agentId = `agent-${engineAgentId}`
    vi.mocked(selectMaybeSingle).mockImplementation((async (_client: unknown, table: string) => {
        if (table === 'agents') return { data: { id: agentId, name: 'Scout', look: null, created_at: CREATED_AT, engine_agent_id: engineAgentId, workspace_id: WORKSPACE_ID }, error: null }
        if (table === 'workspaces') return { data: { name: 'Acme', timezone: 'UTC' }, error: null }
        return { data: { slug: 'k7f3q2', workspace_id: WORKSPACE_ID, agent_id: agentId, created_by: 'user-1', published_at: null, stats: null, referral_code: null }, error: null }
    }) as never)
    return agentId
}

beforeEach(() => {
    vi.mocked(readEngineRewind).mockReset()
    updates.length = 0
})

describe('the numbers of a shared coworker', () => {
    it('asks the machine from the coworker’s arrival, in a form it accepts', async () => {
        const agentId = coworker('scout')
        vi.mocked(readEngineRewind).mockResolvedValue(numbers('scout'))
        const view = await readCoworkerShare(ctx, agentId)
        const query = vi.mocked(readEngineRewind).mock.calls[0][1]
        expect(engineRewindQuerySchema.safeParse(query).success).toBe(true)
        expect(query.from).toBe('2026-03-14T10:05:00.123Z')
        expect(view.cards).toContain('work')
    })

    it('refuses to freeze a public page while the machine does not answer, and still shows the cards', async () => {
        const agentId = coworker('quill')
        vi.mocked(readEngineRewind).mockRejectedValue(new Error('timeout'))
        await expect(shareCoworker(ctx, agentId)).rejects.toBeInstanceOf(CoworkerNumbersUnavailableError)
        expect(updates).toEqual([])
        expect((await readCoworkerShare(ctx, agentId)).cards).toEqual(['portrait', 'start', 'invite'])
    })

    it('reads the machine again when it shares after a failed read', async () => {
        const agentId = coworker('atlas')
        vi.mocked(readEngineRewind).mockRejectedValueOnce(new Error('timeout'))
        await readCoworkerShare(ctx, agentId)
        vi.mocked(readEngineRewind).mockResolvedValue(numbers('atlas'))
        expect(await shareCoworker(ctx, agentId)).toBe('https://app.rerun.build/c/k7f3q2')
        expect(updates).toEqual([expect.objectContaining({ stats: expect.objectContaining({ runs: 40 }) })])
    })
})

describe('who signs a shared coworker', () => {
    it('is the first name of the member who shares it', async () => {
        const agentId = coworker('lina')
        vi.mocked(readEngineRewind).mockResolvedValue(numbers('lina'))
        await shareCoworker(ctx, agentId)
        expect(updates).toEqual([expect.objectContaining({ stats: expect.objectContaining({ owner: 'Lina' }) })])
    })

    it('is the whole brand when the team of the organization that runs the workspace shares it', async () => {
        const agentId = coworker('northwind')
        vi.mocked(readEngineRewind).mockResolvedValue(numbers('northwind'))
        const staff = { workspace: { id: WORKSPACE_ID }, userId: 'user-staff', authUser: { id: 'user-staff' }, organizationStaff: true } as unknown as WorkspaceContext
        await shareCoworker(staff, agentId)
        expect(updates).toEqual([expect.objectContaining({ created_by: 'user-staff', stats: expect.objectContaining({ owner: 'Northwind Studio' }) })])
    })
})
