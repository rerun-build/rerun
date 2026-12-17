import { createServiceRoleClient } from '@/supabase/serviceRole'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { logRerunUsage, recordOrganizationKeyUsage, recordPaidDataUsage, recordRerunUsage, settlePaidCall } from './rerunBudget.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/webhooks/emit', () => ({ workspaceListensTo: vi.fn(async () => false), emitWebhookEvent: vi.fn() }))

const DB_DOWN = { message: 'db down' }

const rpc = vi.fn()
const insert = vi.fn()
const settled = vi.fn()

function settleChain() {
    const chain = { eq: () => chain, select: settled }
    return chain
}

const USAGE = { workspaceId: 7, model: 'anthropic/claude', tier: 'balanced' as const, inputTokens: 10, outputTokens: 20, costMicros: 1_500 }
const PAID_EVENT = { workspace_id: 7, tool: 'paid_data', capability: 'treg.people.email.find', outcome: 'ok', provider_cost_micros: 20_000, billed_micros: 30_000 }

beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockResolvedValue({ error: null })
    insert.mockResolvedValue({ error: null })
    settled.mockResolvedValue({ data: [{ id: 1 }], error: null })
    vi.mocked(createServiceRoleClient).mockReturnValue({ rpc, from: () => ({ insert, update: () => settleChain() }) } as never)
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.mocked(console.error).mockRestore()
    vi.unstubAllEnvs()
})

describe('recordRerunUsage', () => {
    it('debits the credit and records the call', async () => {
        await recordRerunUsage(USAGE)

        expect(rpc).toHaveBeenCalledWith('consume_rerun_credit', { p_workspace_id: 7, p_micros: 1_500 })
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ workspace_id: 7, billed: true, cost_micros: 1_500, billed_micros: 1_500 }))
    })

    it('debits the cost times the margin, and keeps what OpenRouter charged next to it', async () => {
        vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', '1.25')

        await recordRerunUsage(USAGE)

        expect(rpc).toHaveBeenCalledWith('consume_rerun_credit', { p_workspace_id: 7, p_micros: 1_875 })
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ billed: true, cost_micros: 1_500, billed_micros: 1_875 }))
    })

    it.each(['abc', '0', '-1', ''])('debits at cost when the margin reads %j', async value => {
        vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', value)

        await recordRerunUsage(USAGE)

        expect(rpc).toHaveBeenCalledWith('consume_rerun_credit', { p_workspace_id: 7, p_micros: 1_500 })
    })

    it('takes nothing for a call an organization paid with its key, whatever the margin', async () => {
        vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', '1.25')

        await recordOrganizationKeyUsage(USAGE)

        expect(rpc).not.toHaveBeenCalled()
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ billed: false, paid_by: 'organization', cost_micros: 1_500, billed_micros: 0 }))
    })

    it('takes nothing for the call of the onboarding guide, on the house', async () => {
        await logRerunUsage(USAGE)

        expect(rpc).not.toHaveBeenCalled()
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ billed: false, paid_by: 'rerun', cost_micros: 1_500, billed_micros: 0 }))
    })

    it('still records the call when the debit fails, then says so', async () => {
        rpc.mockResolvedValue({ error: DB_DOWN })

        await expect(recordRerunUsage(USAGE)).rejects.toThrow('failed to take 1500 micros off workspace 7: db down')
        expect(insert).toHaveBeenCalled()
    })

    it('says so when the record fails', async () => {
        insert.mockResolvedValue({ error: DB_DOWN })

        await expect(recordRerunUsage(USAGE)).rejects.toThrow('failed to record the usage of workspace 7')
    })
})

describe('recordPaidDataUsage', () => {
    it('says so when the debit fails, after recording the call', async () => {
        rpc.mockResolvedValue({ error: DB_DOWN })

        await expect(recordPaidDataUsage(PAID_EVENT)).rejects.toThrow('failed to take 30000 micros off workspace 7')
        expect(insert).toHaveBeenCalledWith(PAID_EVENT)
    })

    it('debits nothing for a call nobody is billed for', async () => {
        await recordPaidDataUsage({ ...PAID_EVENT, billed_micros: 0 })

        expect(rpc).not.toHaveBeenCalled()
    })

    it('says so when the record fails', async () => {
        insert.mockResolvedValue({ error: DB_DOWN })

        await expect(recordPaidDataUsage(PAID_EVENT)).rejects.toThrow('failed to record the paid data call of workspace 7')
    })
})

describe('settlePaidCall', () => {
    it('logs a debit that fails, and keeps the call settled', async () => {
        rpc.mockResolvedValue({ error: DB_DOWN })

        expect(await settlePaidCall(7, 'treg-1', 'ok', 360_000)).toBe(true)
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('failed to take 360000 micros off workspace 7'), { tregCallId: 'treg-1' })
    })

    it('logs a settle that fails, and bills nothing', async () => {
        settled.mockResolvedValue({ data: null, error: DB_DOWN })

        expect(await settlePaidCall(7, 'treg-1', 'ok', 360_000)).toBe(false)
        expect(rpc).not.toHaveBeenCalled()
        expect(console.error).toHaveBeenCalledWith('[credit] failed to settle a paid generation', 7, 'treg-1', 'db down')
    })
})
