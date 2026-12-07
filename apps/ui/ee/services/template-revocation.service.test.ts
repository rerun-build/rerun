import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'
import { emitCoworkerChange } from '@/lib/webhooks/hub-events'
import { pauseAgentSchedules, resumeAgentSchedules } from '@/app/api/_services/agent.service'
import { pauseTemplateAgentSchedules, reenableAgentsForTemplate, revokeTemplateAccess } from './template-revocation.service'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerChange: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/agent.service', () => ({ pauseAgentSchedules: vi.fn(async () => {}), resumeAgentSchedules: vi.fn(async () => {}) }))

const DB_DOWN = { message: 'db down' }

type Answers = { purchaseError?: unknown; agentsWriteError?: unknown; agentsReadError?: unknown; agents?: { id: string }[] }

function useDb({ purchaseError = null, agentsWriteError = null, agentsReadError = null, agents = [{ id: 'a1' }] }: Answers = {}) {
    const fake = fakeSupabase((table, calls) => {
        if (table === 'template_purchases') return { error: purchaseError }
        if (table === 'agents') return writeMethodOf(calls) ? { data: agentsWriteError ? null : agents, error: agentsWriteError } : { data: agentsReadError ? null : agents, error: agentsReadError }
        return undefined
    })
    vi.mocked(createServiceRoleClient).mockReturnValue(fake.client)
    return fake
}

beforeEach(() => {
    vi.clearAllMocks()
})

describe('revokeTemplateAccess', () => {
    it('closes the purchase and pauses its coworkers', async () => {
        const db = useDb()

        await revokeTemplateAccess(42, 'tpl_1')

        expect(db.writes('template_purchases')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ status: 'canceled' }) })])
        expect(db.writes('agents')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ disabled_reason: 'template_revoked:tpl_1' }) })])
        expect(emitCoworkerChange).toHaveBeenCalledWith('a1', 'coworker.paused', { reason: 'template_revoked', template_id: 'tpl_1' })
    })

    // Stripe only retries an event it got an error for: a revocation that did not land must not answer 200.
    it('throws when the purchase cannot be closed, before touching the coworkers', async () => {
        const db = useDb({ purchaseError: DB_DOWN })

        await expect(revokeTemplateAccess(42, 'tpl_1')).rejects.toThrow('failed to revoke tpl_1 for workspace 42: db down')
        expect(db.writes('agents')).toEqual([])
    })

    it('throws when the coworkers cannot be paused, and announces nothing', async () => {
        useDb({ agentsWriteError: DB_DOWN })

        await expect(revokeTemplateAccess(42, 'tpl_1', 'refunded')).rejects.toThrow('failed to pause the coworkers of tpl_1 for workspace 42: db down')
        expect(emitCoworkerChange).not.toHaveBeenCalled()
    })
})

describe('pauseTemplateAgentSchedules', () => {
    it('throws when the coworkers cannot be read, so the task retries', async () => {
        useDb({ agentsReadError: DB_DOWN })

        await expect(pauseTemplateAgentSchedules(42, 'tpl_1')).rejects.toThrow('failed to read the coworkers of tpl_1')
        expect(pauseAgentSchedules).not.toHaveBeenCalled()
    })
})

describe('reenableAgentsForTemplate', () => {
    it('gives back the coworkers a revocation paused', async () => {
        const db = useDb()

        await reenableAgentsForTemplate(42, 'tpl_1')

        expect(db.writes('agents')).toEqual([expect.objectContaining({ payload: { disabled_at: null, disabled_reason: null } })])
        expect(resumeAgentSchedules).toHaveBeenCalledWith('a1')
    })

    it('throws when the coworkers cannot be read', async () => {
        const db = useDb({ agentsReadError: DB_DOWN })

        await expect(reenableAgentsForTemplate(42, 'tpl_1')).rejects.toThrow('failed to read the coworkers of tpl_1')
        expect(db.writes('agents')).toEqual([])
    })

    it('throws when the coworkers cannot be given back, and resumes nothing', async () => {
        useDb({ agentsWriteError: DB_DOWN })

        await expect(reenableAgentsForTemplate(42, 'tpl_1')).rejects.toThrow('failed to give back the coworkers of tpl_1 to workspace 42: db down')
        expect(resumeAgentSchedules).not.toHaveBeenCalled()
        expect(emitCoworkerChange).not.toHaveBeenCalled()
    })
})
