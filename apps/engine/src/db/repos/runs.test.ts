import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-runs-'))
process.env.RERUN_API_KEY = ''

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { aggregateUsageByDay, bumpRunStep, cancelRun, failInterruptedRuns, failRun, finishRun, getRun, lastClaudeWindow, listRunsByAgent, setRunContext, startRun } = await import('./runs.js')
const { insertRunStep } = await import('./telemetry.js')
const { COMPACTION_FINISH_REASON } = await import('@rerun/contracts')

afterEach(() => {
    vi.useRealTimers()
})

function at(iso: string) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(iso))
}

async function step(agentId: string, runId: string, stepNumber: number, usage: { inputTokens: number; outputTokens: number; cacheWriteTokens?: number }, costMicros: number | null = null, finishReason = 'tool-calls') {
    await insertRunStep(agentId, {
        id: `${runId}-step-${stepNumber}`,
        runId,
        agentId,
        sessionId: 's',
        stepNumber,
        provider: 'p',
        model: 'm',
        finishReason,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cachedInputTokens: null,
        reasoningTokens: null,
        totalTokens: usage.inputTokens + usage.outputTokens,
        cacheWriteTokens: usage.cacheWriteTokens ?? null,
        costMicros,
        toolCallCount: 1,
        textLength: 0,
        durationMs: 1,
        createdAt: new Date().toISOString(),
    })
}

describe('run lifecycle', () => {
    it('starts a running row with no usage', async () => {
        const run = await startRun('life', 's1', 'r-start')
        expect(run).toMatchObject({ id: 'r-start', agentId: 'life', sessionId: 's1', status: 'running', stepCount: 0, usageJson: null, finishedAt: null })
        expect(await getRun('life', 'r-start')).toEqual(run)
    })

    it('generates an id when none is given', async () => {
        const run = await startRun('life', 's1')
        expect(run.id).toMatch(/^[0-9a-z]{21}$/)
    })

    it('finishes with the usage columns, the cost and the step count', async () => {
        await startRun('life', 's1', 'r-done')
        await setRunContext('life', 'r-done', { provider: 'anthropic', model: 'claude', triggerSource: 'schedule', triggerSlug: 'daily' })
        await bumpRunStep('life', 'r-done', 2)
        const usage = { inputTokens: 10, outputTokens: 20, totalTokens: 30, reasoningTokens: 4, cachedInputTokens: 5 }

        await finishRun('life', 'r-done', usage, 3, 1234)

        const run = await getRun('life', 'r-done')
        expect(run).toMatchObject({
            status: 'done',
            stepCount: 3,
            costMicros: 1234,
            inputTokens: 10,
            outputTokens: 20,
            totalTokens: 30,
            reasoningTokens: 4,
            cachedInputTokens: 5,
            provider: 'anthropic',
            model: 'claude',
            triggerSource: 'schedule',
            triggerSlug: 'daily',
            error: null,
        })
        expect(run?.finishedAt).not.toBeNull()
        expect(JSON.parse(run!.usageJson!)).toEqual(usage)
    })

    it('keeps what the run wrote into the prompt cache beside what it read from it', async () => {
        await startRun('life', 's1', 'r-cache')
        await finishRun('life', 'r-cache', { inputTokens: 138_000, outputTokens: 900, cachedInputTokens: 118_000, inputTokenDetails: { cacheWriteTokens: 4_200 } }, 5)

        expect(await getRun('life', 'r-cache')).toMatchObject({ inputTokens: 138_000, cachedInputTokens: 118_000, cacheWriteTokens: 4_200 })
    })

    it('folds the context occupancy into the usage json', async () => {
        await startRun('life', 's1', 'r-ctx')
        const context = { usedTokens: 5000, windowTokens: 200000 }
        await finishRun('life', 'r-ctx', { totalTokens: 7 }, 1, null, context as never)

        const run = await getRun('life', 'r-ctx')
        expect(JSON.parse(run!.usageJson!)).toEqual({ totalTokens: 7, context })
        expect(run).toMatchObject({ totalTokens: 7, inputTokens: null, costMicros: null })
    })

    it('keeps a smaller Claude Code window across a cancelled turn without borrowing another model’s window', async () => {
        const model = 'claude-opus-5-5'
        const route = { model, provider: 'claude', triggerSource: 'chat', triggerSlug: null }
        await startRun('life', 'limited', 'measured')
        await setRunContext('life', 'measured', route)
        await finishRun('life', 'measured', null, 1, null, { usedTokens: 42_000, maxTokens: 200_000 })
        await startRun('life', 'limited', 'cancelled')
        await setRunContext('life', 'cancelled', route)
        await cancelRun('life', 'cancelled')
        expect(await lastClaudeWindow('life', 'limited', model)).toBe(200_000)
        expect(await lastClaudeWindow('life', 'limited', 'claude-fable-5-2')).toBeUndefined()
    })

    it('stores a null usage as json null', async () => {
        await startRun('life', 's1', 'r-null')
        await finishRun('life', 'r-null', null, 0)
        const run = await getRun('life', 'r-null')
        expect(run?.usageJson).toBe('null')
        expect(run?.totalTokens).toBeNull()
    })

    it('fails and cancels', async () => {
        await startRun('life', 's1', 'r-fail')
        await startRun('life', 's1', 'r-cancel')

        await failRun('life', 'r-fail', 'boom')
        await cancelRun('life', 'r-cancel')

        expect(await getRun('life', 'r-fail')).toMatchObject({ status: 'error', error: 'boom' })
        expect((await getRun('life', 'r-fail'))?.finishedAt).not.toBeNull()
        expect(await getRun('life', 'r-cancel')).toMatchObject({ status: 'cancelled', error: null })
        expect((await getRun('life', 'r-cancel'))?.finishedAt).not.toBeNull()
    })

    it('leaves the usage of a run that never reached the model empty', async () => {
        await startRun('life', 's1', 'r-no-step')

        await failRun('life', 'r-no-step', 'Payment Required')

        expect(await getRun('life', 'r-no-step')).toMatchObject({ inputTokens: null, outputTokens: null, totalTokens: null, cacheWriteTokens: null, costMicros: null })
    })

    it('keeps what the steps of a failed run already spent', async () => {
        await startRun('life', 's1', 'r-fail-steps')
        await step('life', 'r-fail-steps', 1, { inputTokens: 100, outputTokens: 10, cacheWriteTokens: 40 }, 5)
        await step('life', 'r-fail-steps', 2, { inputTokens: 120, outputTokens: 12 }, 7)

        await failRun('life', 'r-fail-steps', 'overloaded')

        expect(await getRun('life', 'r-fail-steps')).toMatchObject({ status: 'error', inputTokens: 220, outputTokens: 22, totalTokens: 242, cachedInputTokens: null, cacheWriteTokens: 40, costMicros: 12 })
    })

    it('counts the cost of a compaction summary in a failed run, not its tokens, as a finished run does', async () => {
        await startRun('life', 's1', 'r-fail-compacted')
        await step('life', 'r-fail-compacted', 0, { inputTokens: 40_000, outputTokens: 2_000 }, 30, COMPACTION_FINISH_REASON)
        await step('life', 'r-fail-compacted', 1, { inputTokens: 100, outputTokens: 10 }, 5)

        await failRun('life', 'r-fail-compacted', 'overloaded')

        expect(await getRun('life', 'r-fail-compacted')).toMatchObject({ inputTokens: 100, outputTokens: 10, totalTokens: 110, costMicros: 35 })
    })

    it('keeps what the steps of a stopped run already spent', async () => {
        await startRun('life', 's1', 'r-cancel-steps')
        await step('life', 'r-cancel-steps', 1, { inputTokens: 50, outputTokens: 5 })

        await cancelRun('life', 'r-cancel-steps')

        expect(await getRun('life', 'r-cancel-steps')).toMatchObject({ status: 'cancelled', inputTokens: 50, outputTokens: 5, totalTokens: 55, costMicros: null })
    })

    it('returns undefined for an unknown run', async () => {
        expect(await getRun('life', 'ghost')).toBeUndefined()
    })
})

describe('failInterruptedRuns', () => {
    it('marks every running row as interrupted and returns them', async () => {
        at('2026-09-01T10:00:00.000Z')
        await startRun('crash', 's1', 'stale-1')
        await setRunContext('crash', 'stale-1', { provider: 'p', model: 'm', triggerSource: 'trigger', triggerSlug: 'hook' })
        await step('crash', 'stale-1', 1, { inputTokens: 30, outputTokens: 3 })
        await startRun('crash', 's2', 'stale-2')
        await startRun('crash', 's3', 'finished')
        await finishRun('crash', 'finished', null, 1)

        const repaired = await failInterruptedRuns('crash')

        expect(repaired.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
            { id: 'stale-1', sessionId: 's1', triggerSource: 'trigger', triggerSlug: 'hook', checkinJson: null, startedAt: '2026-09-01T10:00:00.000Z' },
            { id: 'stale-2', sessionId: 's2', triggerSource: null, triggerSlug: null, checkinJson: null, startedAt: '2026-09-01T10:00:00.000Z' },
        ])
        expect(await getRun('crash', 'stale-1')).toMatchObject({ status: 'error', error: 'interrupted: engine restarted', inputTokens: 30, outputTokens: 3, totalTokens: 33 })
        expect(await getRun('crash', 'stale-2')).toMatchObject({ status: 'error', inputTokens: null })
        expect(await getRun('crash', 'finished')).toMatchObject({ status: 'done', error: null })
    })

    it('returns an empty list when nothing is running', async () => {
        expect(await failInterruptedRuns('crash')).toEqual([])
    })
})

describe('listRunsByAgent', () => {
    it('lists newest first and honours the limit', async () => {
        for (const [id, iso] of [['a', '2026-09-01T00:00:00.000Z'], ['c', '2026-09-03T00:00:00.000Z'], ['b', '2026-09-02T00:00:00.000Z']]) {
            at(iso)
            await startRun('list', 's', id)
        }

        expect((await listRunsByAgent('list')).map(run => run.id)).toEqual(['c', 'b', 'a'])
        expect((await listRunsByAgent('list', { limit: 2 })).map(run => run.id)).toEqual(['c', 'b'])
    })

    it('narrows to one session and one status', async () => {
        at('2026-09-01T00:00:00.000Z')
        await startRun('filtered', 'mine', 'old-done')
        await finishRun('filtered', 'old-done', null, 1)
        at('2026-09-02T00:00:00.000Z')
        await startRun('filtered', 'other', 'other-running')
        at('2026-09-03T00:00:00.000Z')
        await startRun('filtered', 'mine', 'new-running')

        expect((await listRunsByAgent('filtered', { sessionId: 'mine' })).map(run => run.id)).toEqual(['new-running', 'old-done'])
        expect((await listRunsByAgent('filtered', { status: 'running' })).map(run => run.id)).toEqual(['new-running', 'other-running'])
        expect((await listRunsByAgent('filtered', { sessionId: 'mine', status: 'done' })).map(run => run.id)).toEqual(['old-done'])
    })
})

describe('aggregateUsageByDay', () => {
    async function done(id: string, iso: string, model: string | null, usage: { inputTokens: number; outputTokens: number; totalTokens: number }, cost: number | null) {
        at(iso)
        await startRun('usage', 's', id)
        if (model) await setRunContext('usage', id, { provider: 'p', model, triggerSource: 'chat', triggerSlug: null })
        await finishRun('usage', id, usage, 1, cost)
    }

    it('sums the runs that ended, failed ones included, by day and model, oldest day first', async () => {
        await done('d1-a', '2026-09-01T08:00:00.000Z', 'opus', { inputTokens: 1, outputTokens: 2, totalTokens: 3 }, 100)
        await done('d1-b', '2026-09-01T20:00:00.000Z', 'opus', { inputTokens: 10, outputTokens: 20, totalTokens: 30 }, null)
        await done('d1-c', '2026-09-01T21:00:00.000Z', 'haiku', { inputTokens: 5, outputTokens: 5, totalTokens: 10 }, 7)
        await done('d2-a', '2026-09-02T09:00:00.000Z', 'opus', { inputTokens: 2, outputTokens: 2, totalTokens: 4 }, 1)
        at('2026-09-01T09:00:00.000Z')
        await startRun('usage', 's', 'failed')
        await setRunContext('usage', 'failed', { provider: 'p', model: 'opus', triggerSource: 'chat', triggerSlug: null })
        await step('usage', 'failed', 1, { inputTokens: 100, outputTokens: 1 }, 3)
        await step('usage', 'failed', 2, { inputTokens: 200, outputTokens: 2 }, 4)
        await failRun('usage', 'failed', 'x')
        await startRun('usage', 's', 'running')
        await setRunContext('usage', 'running', { provider: 'p', model: 'opus', triggerSource: 'chat', triggerSlug: null })
        await step('usage', 'running', 1, { inputTokens: 1000, outputTokens: 1000 })

        const buckets = await aggregateUsageByDay('usage', null)

        const key = (b: { day: string; model: string | null }) => `${b.day}|${b.model}`
        expect(buckets.map(b => b.day)).toEqual(['2026-09-01', '2026-09-01', '2026-09-02'])
        const byKey = Object.fromEntries(buckets.map(b => [key(b), b]))
        expect(byKey['2026-09-01|opus']).toEqual({
            day: '2026-09-01',
            model: 'opus',
            inputTokens: 311,
            outputTokens: 25,
            cachedInputTokens: 0,
            reasoningTokens: 0,
            totalTokens: 336,
            costMicros: 107,
            runCount: 3,
        })
        expect(byKey['2026-09-01|haiku']).toMatchObject({ totalTokens: 10, costMicros: 7, runCount: 1 })
        expect(byKey['2026-09-02|opus']).toMatchObject({ totalTokens: 4, runCount: 1 })
    })

    it('drops runs started before sinceIso', async () => {
        const buckets = await aggregateUsageByDay('usage', '2026-09-01T20:00:00.000Z')
        const counts = buckets.map(b => `${b.day}|${b.model}|${b.runCount}`)
        expect(counts.sort()).toEqual(['2026-09-01|haiku|1', '2026-09-01|opus|1', '2026-09-02|opus|1'])
    })

    it('is empty for an agent without runs', async () => {
        expect(await aggregateUsageByDay('nobody', null)).toEqual([])
    })
})
