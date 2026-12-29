import { and, desc, eq, isNotNull, ne } from 'drizzle-orm'
import type { SessionSource } from '@rerun/contracts'
import { getSystemDb } from '../systemDb.js'
import { compactionCheckpoints, messages, sessions, skillProposals, toolCalls, type SessionRow } from '../schema.js'
import { newId, nowIso } from '../../lib/ids.js'

export type SessionOrigin = { originAgentId: string; originSessionId: string }

export async function createSession(agentId: string, title = 'Untitled', origin?: SessionOrigin, source: SessionSource = 'dashboard'): Promise<SessionRow> {
    const now = nowIso()
    const row: SessionRow = {
        id: newId(),
        agentId,
        title,
        status: 'open',
        source,
        originAgentId: origin?.originAgentId ?? null,
        originSessionId: origin?.originSessionId ?? null,
        createdAt: now,
        updatedAt: now,
        routeJson: null,
        curatedThroughId: null,
        curatedThroughAt: null,
        folderId: null,
    }
    const { db } = await getSystemDb(agentId)
    await db.insert(sessions).values(row)
    return row
}

// The thread a conversation of another coworker already holds with this one: every call it sends
// carries on there, so five messages to the caller do not open five threads here (RER-1645).
export async function findCallThread(agentId: string, origin: SessionOrigin): Promise<SessionRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.agentId, agentId), eq(sessions.source, 'agent'), eq(sessions.originAgentId, origin.originAgentId), eq(sessions.originSessionId, origin.originSessionId), ne(sessions.status, SESSION_ARCHIVED)))
        .orderBy(desc(sessions.updatedAt))
        .limit(1)
    return rows[0]
}

export async function getSession(agentId: string, id: string): Promise<SessionRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1)
    return rows[0]
}

export async function listSessions(agentId: string): Promise<SessionRow[]> {
    const { db } = await getSystemDb(agentId)
    return db.select().from(sessions).where(eq(sessions.agentId, agentId)).orderBy(desc(sessions.updatedAt))
}

export async function touchSession(agentId: string, id: string, title?: string): Promise<void> {
    const patch: Partial<SessionRow> = { updatedAt: nowIso() }
    if (title) patch.title = title
    const { db } = await getSystemDb(agentId)
    await db.update(sessions).set(patch).where(eq(sessions.id, id))
}

// The route Smart routing holds for the conversation until its next boundary.
export async function setSessionRoute(agentId: string, id: string, routeJson: string): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(sessions).set({ routeJson }).where(eq(sessions.id, id))
}

// A turn that ran off its route: the conversation holds none until its next boundary routes it again.
export async function clearSessionRoute(agentId: string, id: string): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(sessions).set({ routeJson: null }).where(and(eq(sessions.id, id), isNotNull(sessions.routeJson)))
}

export async function setCuratedThrough(agentId: string, id: string, through: { id: string; createdAt: string }): Promise<void> {
    const { db } = await getSystemDb(agentId)
    await db.update(sessions).set({ curatedThroughId: through.id, curatedThroughAt: through.createdAt }).where(eq(sessions.id, id))
}

export async function sessionBelongsToAgent(id: string, agentId: string): Promise<boolean> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, id), eq(sessions.agentId, agentId))).limit(1)
    return rows.length > 0
}

const SESSION_ARCHIVED = 'archived'
const SESSION_OPEN = 'open'

export const isArchived = (session: Pick<SessionRow, 'status'> | undefined) => session?.status === SESSION_ARCHIVED

export async function setSessionArchived(agentId: string, id: string, archived: boolean): Promise<boolean> {
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .update(sessions)
        .set({ status: archived ? SESSION_ARCHIVED : SESSION_OPEN })
        .where(and(eq(sessions.id, id), eq(sessions.agentId, agentId)))
        .returning({ id: sessions.id })
    return rows.length > 0
}

// What the conversation said goes: its messages, the inputs and results of its tool calls, its
// summaries, its skill proposals and the jobs it waits on. Its runs and their steps stay: they only
// count tokens, and the usage of the month must not shrink because a thread was deleted.
export async function deleteSession(agentId: string, id: string): Promise<boolean> {
    const { db, client } = await getSystemDb(agentId)
    if (!(await sessionBelongsToAgent(id, agentId))) return false
    await client.batch(
        [
            { sql: 'DELETE FROM messages_fts WHERE message_id IN (SELECT id FROM messages WHERE session_id = ?)', args: [id] },
            { sql: 'DELETE FROM remote_jobs WHERE session_id = ?', args: [id] },
            { sql: 'DELETE FROM message_reactions WHERE session_id = ?', args: [id] },
        ],
        'write'
    )
    await db.delete(messages).where(eq(messages.sessionId, id))
    await db.delete(toolCalls).where(eq(toolCalls.sessionId, id))
    await db.delete(compactionCheckpoints).where(eq(compactionCheckpoints.sessionId, id))
    await db.delete(skillProposals).where(eq(skillProposals.sessionId, id))
    await db.delete(sessions).where(eq(sessions.id, id))
    return true
}
