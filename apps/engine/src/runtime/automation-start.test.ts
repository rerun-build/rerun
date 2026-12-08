import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-automation-start-'))
process.env.RERUN_LOG_LEVEL = 'fatal'

const state = vi.hoisted(() => ({
    backupFree: false,
    backupAsked: [] as string[][],
    sessions: [] as Array<{ agentId: string; title: string; source: string }>,
    sent: [] as Array<Record<string, unknown>>,
}))

vi.mock('../agents/backups.js', () => ({
    pickBackup: async (tried: ReadonlySet<string>) => {
        state.backupAsked.push([...tried])
        return state.backupFree ? { connection: { id: 'codex-sub' }, provider: 'codex', model: 'gpt-6-sol' } : null
    },
}))
vi.mock('../db/repos/sessions.js', () => ({
    createSession: async (agentId: string, title: string, _origin: unknown, source: string) => {
        state.sessions.push({ agentId, title, source })
        return { id: `sess-${state.sessions.length}` }
    },
}))
vi.mock('./notify.js', () => ({
    sendNotification: async (input: Record<string, unknown>) => {
        state.sent.push(input)
        return { delivered: true }
    },
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { openAutomationSession, refuseLatchedAutomation, refuseSpentBudget } = await import('./automation-start.js')
const { armBudgetLatch, clearBudgetLatch } = await import('./budget-latch.js')
const { armPlanLimitLatch, clearPlanLimitLatch } = await import('../connections/plan-limits.js')

afterEach(() => {
    clearBudgetLatch()
    clearPlanLimitLatch('claude-sub')
    state.backupFree = false
    state.backupAsked = []
    state.sessions = []
    state.sent = []
})

describe('refuseLatchedAutomation', () => {
    it('lets a run start when nothing is latched', async () => {
        await expect(refuseLatchedAutomation({ provider: 'rerun', model: 'm' })).resolves.toBeUndefined()
        await expect(refuseLatchedAutomation({ provider: 'claude', connectionId: 'claude-sub', model: 'opus' })).resolves.toBeUndefined()
    })

    it('refuses a run on the Rerun models while the budget is latched, with a 402', async () => {
        armBudgetLatch()
        await expect(refuseLatchedAutomation({ provider: 'rerun', model: 'm' })).rejects.toMatchObject({ status: 402, code: 'budget_latched' })
    })

    it('lets a run on its own key through while the budget is latched', async () => {
        armBudgetLatch()
        await expect(refuseLatchedAutomation({ provider: 'anthropic', connectionId: 'own-key', model: 'm' })).resolves.toBeUndefined()
    })

    it('refuses a run on a spent subscription with no backup free, with a 429', async () => {
        armPlanLimitLatch('claude-sub')
        await expect(refuseLatchedAutomation({ provider: 'claude', connectionId: 'claude-sub', model: 'opus' })).rejects.toMatchObject({ status: 429, code: 'subscription_limited' })
        expect(state.backupAsked).toEqual([['claude-sub']])
    })

    it('lets a run on a spent subscription start when a backup is free', async () => {
        armPlanLimitLatch('claude-sub')
        state.backupFree = true
        await expect(refuseLatchedAutomation({ provider: 'claude', connectionId: 'claude-sub', model: 'opus' })).resolves.toBeUndefined()
    })

    it('asks for no backup when the subscription is not the latched one', async () => {
        armPlanLimitLatch('claude-sub')
        await expect(refuseLatchedAutomation({ provider: 'claude', connectionId: 'other-sub', model: 'opus' })).resolves.toBeUndefined()
        expect(state.backupAsked).toEqual([])
    })
})

describe('refuseSpentBudget', () => {
    it('refuses a run on the Rerun models while the budget is latched, with a 402', () => {
        armBudgetLatch()
        expect(() => refuseSpentBudget({ provider: 'rerun', model: 'm' })).toThrowError(expect.objectContaining({ status: 402, code: 'budget_latched' }))
    })

    it('lets a run start on a spent subscription, without asking for a backup', () => {
        armPlanLimitLatch('claude-sub')
        expect(() => refuseSpentBudget({ provider: 'claude', connectionId: 'claude-sub', model: 'opus' })).not.toThrow()
        expect(state.backupAsked).toEqual([])
    })
})

describe('openAutomationSession', () => {
    it('opens a session named after its source and announces it to the hub', async () => {
        const session = await openAutomationSession('on', 'trigger', 'inbound', { message: 'Triggered run: Inbound mail', title: 'Inbound mail' })

        expect(state.sessions).toEqual([{ agentId: 'on', title: 'trigger: inbound', source: 'trigger' }])
        expect(state.sent).toEqual([{ event: 'agent.session.created', kind: 'info', agentId: 'on', sessionId: session.id, runId: null, message: 'Triggered run: Inbound mail', title: 'Inbound mail', source: 'trigger' }])
    })
})
