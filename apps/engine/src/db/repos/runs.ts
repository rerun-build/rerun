import { and, desc, eq, getTableColumns, gte, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { COMPACTION_FINISH_REASON, type ContextOccupancy, type RunStarter } from '@rerun/contracts'
import { getSystemDb, type SystemDb } from '../systemDb.js'
import { runs, runSteps, type RunRow } from '../schema.js'
import { newId, nowIso } from '../../lib/ids.js'

export type UsageBucket = {
    day: string
    model: string | null
    inputTokens: number
    outputTokens: number
    cachedInputTokens: number
    reasoningTokens: number
    totalTokens: number
    costMicros: number
    runCount: number
}

export async function aggregateUsageByDay(agentId: string, sinceIso: string | null): Promise<UsageBucket[]> {
    const { db } = await getSystemDb(agentId)
    const day = sql<string>`substr(${runs.startedAt}, 1, 10)`
    const conditions = [eq(runs.agentId, agentId), ne(runs.status, 'running')]
    if (sinceIso) conditions.push(gte(runs.startedAt, sinceIso))
    return db
        .select({
            day,
            model: runs.model,
            inputTokens: sql<number>`coalesce(sum(${runs.inputTokens}), 0)`,
            outputTokens: sql<number>`coalesce(sum(${runs.outputTokens}), 0)`,
            cachedInputTokens: sql<number>`coalesce(sum(${runs.cachedInputTokens}), 0)`,
            reasoningTokens: sql<number>`coalesce(sum(${runs.reasoningTokens}), 0)`,
            totalTokens: sql<number>`coalesce(sum(${runs.totalTokens}), 0)`,
            costMicros: sql<number>`coalesce(sum(${runs.costMicros}), 0)`,
            runCount: sql<number>`count(*)`,
        })
        .from(runs)
        .where(and(...conditions))
        .groupBy(day, runs.model)
        .orderBy(day)
}

export async function getRun(agentId: string, id: string): Promise<RunRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.select().from(runs).where(eq(runs.id, id)).limit(1)
    return rows[0]
}

export type RunFilter = { limit?: number; sessionId?: string; status?: string; triggerSlug?: string }

// The run of a session that finished last, the one starting now aside.
export async function latestFinishedRun(agentId: string, sessionId: string, exceptRunId?: string): Promise<ListedRun | undefined> {
    const { db } = await getSystemDb(agentId)
    const conditions = [eq(runs.sessionId, sessionId), sql`${runs.finishedAt} is not null`]
    if (exceptRunId) conditions.push(ne(runs.id, exceptRunId))
    const { scriptOutput: _output, ...listed } = getTableColumns(runs)
    const rows = await db.select(listed).from(runs).where(and(...conditions)).orderBy(desc(runs.startedAt)).limit(1)
    return rows[0]
}

// A list never carries what a script printed: that is read one run at a time, with `getRun`.
export type ListedRun = Omit<RunRow, 'scriptOutput'>

export async function listRunsByAgent(agentId: string, { limit = 50, sessionId, status, triggerSlug }: RunFilter = {}): Promise<ListedRun[]> {
    const { db } = await getSystemDb(agentId)
    const conditions = [eq(runs.agentId, agentId), or(isNull(runs.triggerSource), ne(runs.triggerSource, DELEGATE_RUN_SOURCE))!]
    if (sessionId) conditions.push(eq(runs.sessionId, sessionId))
    if (status) conditions.push(eq(runs.status, status))
    if (triggerSlug) conditions.push(eq(runs.triggerSlug, triggerSlug))
    const { scriptOutput: _output, ...listed } = getTableColumns(runs)
    return db
        .select(listed)
        .from(runs)
        .where(and(...conditions))
        .orderBy(desc(runs.startedAt))
        .limit(limit)
}

export async function startRun(agentId: string, sessionId: string, id: string = newId()): Promise<RunRow> {
    const row: RunRow = {
        id,
        agentId,
        sessionId,
        status: 'running',
        stepCount: 0,
        usageJson: null,
        provider: null,
        model: null,
        triggerSource: null,
        triggerSlug: null,
        checkinJson: null,
        costMicros: null,
        inputTokens: null,
        outputTokens: null,
        cachedInputTokens: null,
        reasoningTokens: null,
        totalTokens: null,
        cacheWriteTokens: null,
        starterKind: null,
        starterId: null,
        startedAt: nowIso(),
        finishedAt: null,
        error: null,
        exitCode: null,
        scriptOutput: null,
        routeJson: null,
        outcome: null,
    }
    const { db } = await getSystemDb(agentId)
    await db.insert(runs).values(row)
    return row
}

// A script routine's run has no conversation: its session stays empty, and the routine it belongs to
// is read from its trigger, like any scheduled run.
export const SCRIPT_RUN_SESSION_ID = ''

export async function startScriptRun(agentId: string, slug: string, id: string = newId()): Promise<RunRow> {
    const row = await startRun(agentId, SCRIPT_RUN_SESSION_ID, id)
    const { db } = await getSystemDb(agentId)
    const scheduled = { triggerSource: 'schedule', triggerSlug: slug, starterKind: 'schedule', starterId: slug } as const
    await db.update(runs).set(scheduled).where(eq(runs.id, row.id))
    return { ...row, ...scheduled }
}

export async function listRunningScriptRuns(agentId: string): Promise<Pick<RunRow, 'id' | 'triggerSlug' | 'startedAt'>[]> {
    const { db } = await getSystemDb(agentId)
    return db
        .select({ id: runs.id, triggerSlug: runs.triggerSlug, startedAt: runs.startedAt })
        .from(runs)
        .where(and(eq(runs.status, 'running'), eq(runs.sessionId, SCRIPT_RUN_SESSION_ID)))
}

export type ScriptRunResult = { status: 'done' | 'error' | 'cancelled'; exitCode: number | null; output: string; error: string | null }

// Written whatever the row says, so a job on a computer that ends after the engine restarted, or
// after its run was cancelled, leaves what really happened.
export async function settleScriptRun(agentId: string, id: string, result: ScriptRunResult): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ status: result.status, finishedAt: nowIso(), exitCode: result.exitCode, scriptOutput: result.output, error: result.error }).where(eq(runs.id, id))
}

export type RunContextPatch = { provider: string; model: string; triggerSource: string; triggerSlug: string | null; routeJson?: string | null }

export async function setRunContext(agentId: string, id: string, patch: RunContextPatch): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set(patch).where(eq(runs.id, id))
}

// What a routine's run in its conversation found: `nothing_new` leaves no message there (RER-1295).
export async function setRunOutcome(agentId: string, id: string, outcome: 'nothing_new'): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ outcome }).where(eq(runs.id, id))
}

export async function setRunStarter(agentId: string, id: string, starter: RunStarter): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ starterKind: starter.kind, starterId: starter.id }).where(eq(runs.id, id))
}

export async function bumpRunStep(agentId: string, id: string, stepCount: number): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ stepCount }).where(eq(runs.id, id))
}

type UsageTokens = { inputTokens?: number; outputTokens?: number; totalTokens?: number; reasoningTokens?: number; cachedInputTokens?: number; inputTokenDetails?: { cacheWriteTokens?: number } }

export async function finishRun(agentId: string, id: string, usage: UsageTokens | null | undefined, stepCount: number, costMicros: number | null = null, context?: ContextOccupancy): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({
        status: 'done',
        finishedAt: nowIso(),
        usageJson: JSON.stringify(context ? { ...usage, context } : (usage ?? null)),
        stepCount,
        costMicros,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        cachedInputTokens: usage?.cachedInputTokens ?? null,
        reasoningTokens: usage?.reasoningTokens ?? null,
        totalTokens: usage?.totalTokens ?? null,
        cacheWriteTokens: usage?.inputTokenDetails?.cacheWriteTokens ?? null,
    }).where(eq(runs.id, id))
}

// What a conversation cost after its last run had finished (a summary taken while it was idle) goes to that run.
export async function addRunCost(agentId: string, id: string, costMicros: number): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ costMicros: sql`coalesce(${runs.costMicros}, 0) + ${costMicros}` }).where(eq(runs.id, id))
}

// Marks a run copied from a sub-coworker: it counts in Usage, and is never taken for a turn of the
// coworker itself (its run list, its status, the errors the Chief of Staff reads).
export const DELEGATE_RUN_SOURCE = 'delegate'

// A delegate's database is deleted with it once its task is over: its runs move to the coworker that
// delegated, which started them and whose Usage must show what they spent.
export async function adoptDelegateRuns(parentId: string, delegateId: string): Promise<void> {
    const { db: delegateDb } = await getSystemDb(delegateId)
    const delegated = await delegateDb.select().from(runs)
    if (!delegated.length) return
    const { db } = await getSystemDb(parentId)
    const stoppedAt = nowIso()
    await db
        .insert(runs)
        .values(delegated.map(run => ({
            ...run,
            agentId: parentId,
            triggerSource: DELEGATE_RUN_SOURCE,
            starterKind: 'coworker',
            starterId: parentId,
            ...(run.status === 'running' ? { status: 'cancelled', finishedAt: stoppedAt } : {}),
        })))
        .onConflictDoNothing()
}

const conversationTokens = (column: SQLiteColumn) => sql<number | null>`sum(CASE WHEN ${runSteps.finishReason} IS NULL OR ${runSteps.finishReason} <> ${COMPACTION_FINISH_REASON} THEN ${column} END)`

// A run that ends badly has no total from the provider: what its steps already spent is the sum
// of their own rows. A column no step reported stays null rather than reading as zero. As in
// `finishRun`, a compaction summary adds its cost to the run's, not its tokens.
// `throughStep`: only the model steps of the attempts a backup took the run over from. A summary is
// left out, cost included: the backup numbers its own from the SDK's step, and counts their cost itself.
async function stepUsageOf(db: SystemDb['db'], runId: string, throughStep?: number) {
    const [usage] = await db
        .select({
            inputTokens: conversationTokens(runSteps.inputTokens),
            outputTokens: conversationTokens(runSteps.outputTokens),
            cachedInputTokens: conversationTokens(runSteps.cachedInputTokens),
            reasoningTokens: conversationTokens(runSteps.reasoningTokens),
            totalTokens: conversationTokens(runSteps.totalTokens),
            cacheWriteTokens: conversationTokens(runSteps.cacheWriteTokens),
            costMicros: sql<number | null>`sum(${runSteps.costMicros})`,
        })
        .from(runSteps)
        .where(throughStep === undefined ? eq(runSteps.runId, runId) : and(eq(runSteps.runId, runId), lte(runSteps.stepNumber, throughStep), or(isNull(runSteps.finishReason), ne(runSteps.finishReason, COMPACTION_FINISH_REASON))))
    return usage
}

export type StepsUsage = Awaited<ReturnType<typeof stepUsageOf>>

export async function earlierAttemptsUsage(agentId: string, runId: string, throughStep: number): Promise<StepsUsage> {
    const { db } = await getSystemDb(agentId)
    return stepUsageOf(db, runId, throughStep)
}

export async function failRun(agentId: string, id: string, error: string): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ status: 'error', finishedAt: nowIso(), error, ...(await stepUsageOf(db, id)) }).where(eq(runs.id, id))
}

export async function cancelRun(agentId: string, id: string): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(runs).set({ status: 'cancelled', finishedAt: nowIso(), ...(await stepUsageOf(db, id)) }).where(eq(runs.id, id))
}

export type InterruptedRun = { id: string; sessionId: string; triggerSource: string | null; triggerSlug: string | null; checkinJson: string | null; startedAt: string }

// Returns the rows it repaired rather than a count: a run interrupted mid-flight also left a
// conversation stuck on the hub, and only these ids can tell it the run is over.
// `keepOpenScriptJobs`: a script whose job is still out on a linked computer was not interrupted by
// the restart. Its run stays running, for `resumeScriptJobs` to take up again. `keepRun` spares the
// others that go on without the engine.
export async function failInterruptedRuns(agentId: string, { keepOpenScriptJobs = false, keepRun = async () => false }: { keepOpenScriptJobs?: boolean; keepRun?: (run: InterruptedRun) => Promise<boolean> } = {}): Promise<InterruptedRun[]> {
    const { db } = await getSystemDb(agentId)
    const running = eq(runs.status, 'running')
    const interrupted = keepOpenScriptJobs ? and(running, sql`${runs.id} NOT IN (SELECT run_id FROM remote_jobs WHERE run_id IS NOT NULL AND ended_at IS NULL)`) : running
    const found = await db
        .select({ id: runs.id, sessionId: runs.sessionId, triggerSource: runs.triggerSource, triggerSlug: runs.triggerSlug, checkinJson: runs.checkinJson, startedAt: runs.startedAt })
        .from(runs)
        .where(interrupted)
    const stale: InterruptedRun[] = []
    for (const run of found) if (!(await keepRun(run))) stale.push(run)
    if (stale.length === 0) return []
    const finishedAt = nowIso()
    for (const run of stale) await db.update(runs).set({ status: 'error', finishedAt, error: 'interrupted: engine restarted', ...(await stepUsageOf(db, run.id)) }).where(eq(runs.id, run.id))
    return stale
}
