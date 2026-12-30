import { beforeEach, describe, expect, it, vi } from 'vitest'

import { notifyBudgetExhausted } from '@/ee/services/budgetNotification.service'
import { announceLowCredit, getWorkspaceBudget, recordPaidDataUsage, type WorkspaceBudget } from '@/ee/services/rerunBudget.service'
import { chargeManagedCall, checkManagedCredit } from './managedCall.service'

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/ee/services/budgetNotification.service', () => ({ notifyBudgetExhausted: vi.fn() }))
vi.mock('@/ee/services/rerunBudget.service', async () => {
    const actual = await vi.importActual<typeof import('@/ee/services/rerunBudget.service')>('@/ee/services/rerunBudget.service')
    return { remainingMicros: actual.remainingMicros, ensureCurrentPeriod: async (budget: WorkspaceBudget) => budget, getWorkspaceBudget: vi.fn(), recordPaidDataUsage: vi.fn(), announceLowCredit: vi.fn() }
})

const budget = (overrides: Partial<WorkspaceBudget> = {}): WorkspaceBudget => ({ workspaceId: 7, budgetMicros: 1_000_000, usedMicros: 0, topupMicros: 0, periodAnchor: '2026-12-01T00:00:00Z', currentPeriodEnd: null, paused: false, managed: false, closed: false, ...overrides })

describe('managed calls on the Rerun credit', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('RERUN_CREDIT_PRICE_MULTIPLIER', '1.25')
    })

    it('lets a call through when what is left covers it at the credit margin', async () => {
        vi.mocked(getWorkspaceBudget).mockResolvedValue(budget({ usedMicros: 750_000 }))

        expect(await checkManagedCredit(7, 200_000)).toBe('ok')
        expect(notifyBudgetExhausted).not.toHaveBeenCalled()
    })

    it('refuses a post with a link on a credit that only covers a read, and tells the workspace', async () => {
        vi.mocked(getWorkspaceBudget).mockResolvedValue(budget({ usedMicros: 900_000 }))

        expect(await checkManagedCredit(7, 200_000)).toBe('exhausted')
        expect(notifyBudgetExhausted).toHaveBeenCalledWith(7)
    })

    it('counts the top-up once the month is spent', async () => {
        vi.mocked(getWorkspaceBudget).mockResolvedValue(budget({ usedMicros: 1_000_000, topupMicros: 300_000 }))

        expect(await checkManagedCredit(7, 200_000)).toBe('ok')
    })

    it('says a paused credit is paused', async () => {
        vi.mocked(getWorkspaceBudget).mockResolvedValue(budget({ paused: true }))

        expect(await checkManagedCredit(7, 15_000)).toBe('paused')
    })

    it('refuses a credit the organization closed, whatever is left of it, and tells nobody it ran out', async () => {
        vi.mocked(getWorkspaceBudget).mockResolvedValue(budget({ managed: true, closed: true }))

        expect(await checkManagedCredit(7, 15_000)).toBe('closed')
        expect(notifyBudgetExhausted).not.toHaveBeenCalled()
    })

    it('writes the call in the paid data ledger at the credit margin', async () => {
        const billed = await chargeManagedCall({ workspaceId: 7, engineAgentId: 'agent-1', provider: 'x', operation: 'post', costMicros: 15_000 })

        expect(billed).toBe(18_750)
        expect(recordPaidDataUsage).toHaveBeenCalledWith({
            workspace_id: 7,
            engine_agent_id: 'agent-1',
            tool: 'managed',
            capability: 'managed.x.post',
            served_by: 'x',
            outcome: 'ok',
            provider_cost_micros: 15_000,
            billed_micros: 18_750,
        })
        expect(announceLowCredit).toHaveBeenCalledWith(7, 18_750)
    })
})
