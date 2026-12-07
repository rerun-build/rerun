import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-checkin-run-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const state = vi.hoisted(() => ({
    provider: 'claude' as string,
    backupFree: false,
    sessions: [] as string[],
    runs: [] as Array<{ sessionId: string; trigger: unknown }>,
}))

vi.mock('../agents/registry.js', () => ({
    getAgent: async (id: string) => ({ id, brief: undefined, config: { enabled: true, kind: 'foreman', proactive: { enabled: true, connectionId: 'claude-sub', model: 'opus' } } }),
}))
vi.mock('../agents/availability.js', () => ({
    automationModel: async (_agent: unknown, pinned: { connectionId?: string | null; model?: string | null }) => ({ provider: state.provider, connectionId: pinned.connectionId ?? undefined, model: pinned.model ?? 'm' }),
}))
vi.mock('../agents/backups.js', () => ({ pickBackup: async () => (state.backupFree ? { connection: { id: 'codex-sub' }, provider: 'codex', model: 'gpt-6-sol' } : null) }))
vi.mock('../db/repos/sessions.js', () => ({
    createSession: async (_agentId: string, title: string) => {
        state.sessions.push(title)
        return { id: `sess-${state.sessions.length}` }
    },
}))
vi.mock('../db/repos/members.js', () => ({ listMembers: async () => [] }))
vi.mock('./brief.js', () => ({ fetchCheckinBrief: async () => ({ instructions: 'Check in.' }) }))
vi.mock('./log.js', async importOriginal => ({ ...(await importOriginal<typeof import('./log.js')>()), listReports: async () => [], writeCheckinLog: async () => {} }))
vi.mock('../runtime/headless-run.js', () => ({
    startHeadlessRun: async (_agent: unknown, sessionId: string, _message: string, _override: unknown, trigger: unknown) => {
        state.runs.push({ sessionId, trigger })
        return { runId: `run-${state.runs.length}`, settled: Promise.resolve({ kind: 'done' }) }
    },
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { refuseLatchedCheckin, startCheckin } = await import('./run.js')
const { armPlanLimitLatch, clearPlanLimitLatch } = await import('../connections/plan-limits.js')
const { armBudgetLatch, clearBudgetLatch } = await import('../runtime/budget-latch.js')

const promise = { slug: 'come-back', name: 'Come back', body: 'Check the invoices.', connectionId: null, model: null }

const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
}

afterEach(async () => {
    await settle()
    clearPlanLimitLatch('claude-sub')
    clearBudgetLatch()
    state.provider = 'claude'
    state.backupFree = false
    state.sessions = []
    state.runs = []
})

describe('an automatic check-in', () => {
    it('does not start on a spent subscription with no backup free, and says why', async () => {
        armPlanLimitLatch('claude-sub')

        await expect(startCheckin('pulse')).rejects.toMatchObject({ status: 429, code: 'subscription_limited' })
        await expect(refuseLatchedCheckin(promise)).rejects.toMatchObject({ status: 429, code: 'subscription_limited' })
        expect(state.sessions).toHaveLength(0)
        expect(state.runs).toHaveLength(0)
    })

    it('does not start on the Rerun models while the budget is latched', async () => {
        state.provider = 'rerun'
        armBudgetLatch()

        await expect(startCheckin('pulse')).rejects.toMatchObject({ status: 402, code: 'budget_latched' })
        expect(state.runs).toHaveLength(0)
    })

    it('starts on a spent subscription when a backup is free', async () => {
        armPlanLimitLatch('claude-sub')
        state.backupFree = true

        await expect(refuseLatchedCheckin(promise)).resolves.toBeUndefined()
        await startCheckin('pulse')

        expect(state.runs).toHaveLength(1)
    })

    it('starts when nothing is latched', async () => {
        await startCheckin('promise', promise)

        expect(state.runs[0]).toMatchObject({ trigger: { source: 'checkin', slug: 'come-back', reason: 'promise' } })
    })
})

describe('a check-in someone asked for', () => {
    it('starts through the latches', async () => {
        armPlanLimitLatch('claude-sub')

        await startCheckin('manual')

        expect(state.runs).toHaveLength(1)
    })
})
