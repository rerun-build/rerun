import { and, asc, count, desc, eq, isNull, max, ne, or } from 'drizzle-orm'
import { COMPACTION_FINISH_REASON } from '@rerun/contracts'
import { getSystemDb } from '../systemDb.js'
import { runSteps, toolCalls, type RunStepRow, type ToolCallRow } from '../schema.js'

export async function insertRunStep(agentId: string, row: typeof runSteps.$inferInsert): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.insert(runSteps).values(row)
}

export async function insertToolCall(agentId: string, row: ToolCallRow): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.insert(toolCalls).values(row)
}

export async function listRunSteps(agentId: string, runId: string): Promise<RunStepRow[]> {
    const { db } = await getSystemDb(agentId)
    return db.select().from(runSteps).where(eq(runSteps.runId, runId)).orderBy(asc(runSteps.stepNumber))
}

export async function listToolCalls(agentId: string, runId: string): Promise<ToolCallRow[]> {
    const { db } = await getSystemDb(agentId)
    return db.select().from(toolCalls).where(eq(toolCalls.runId, runId)).orderBy(asc(toolCalls.createdAt))
}

// How far a run got without reading its calls' inputs and results, which can weigh megabytes.
export async function toolCallProgress(agentId: string, runId: string): Promise<{ count: number; lastAt: string | null }> {
    const { db } = await getSystemDb(agentId)
    const [row] = await db.select({ count: count(), lastAt: max(toolCalls.createdAt) }).from(toolCalls).where(eq(toolCalls.runId, runId))
    return { count: row?.count ?? 0, lastAt: row?.lastAt ?? null }
}

// The last call of a run that read the conversation: a summary's own step read something else.
export async function lastConversationStep(agentId: string, runId: string): Promise<RunStepRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.select().from(runSteps).where(and(eq(runSteps.runId, runId), or(isNull(runSteps.finishReason), ne(runSteps.finishReason, COMPACTION_FINISH_REASON)))).orderBy(desc(runSteps.stepNumber)).limit(1)
    return rows[0]
}
