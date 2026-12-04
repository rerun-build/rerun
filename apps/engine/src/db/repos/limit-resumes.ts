import { getSystemDb } from '../systemDb.js'

export type LimitResumeRow = { sessionId: string; runId: string; connectionId: string; overrideJson: string | null; triggerJson: string; resumesAt: string; pausedSince: string }

const rowOf = (row: Record<string, unknown>): LimitResumeRow => ({
    sessionId: String(row.session_id),
    runId: String(row.run_id),
    connectionId: String(row.connection_id),
    overrideJson: (row.override_json as string | null) ?? null,
    triggerJson: String(row.trigger_json),
    resumesAt: String(row.resumes_at),
    pausedSince: String(row.paused_since),
})

export async function saveLimitResume(agentId: string, resume: LimitResumeRow): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({
        sql: 'INSERT OR REPLACE INTO limit_resumes (session_id, run_id, connection_id, override_json, trigger_json, resumes_at, paused_since) VALUES (?, ?, ?, ?, ?, ?, ?)',
        args: [resume.sessionId, resume.runId, resume.connectionId, resume.overrideJson, resume.triggerJson, resume.resumesAt, resume.pausedSince],
    })
}

export async function deleteLimitResume(agentId: string, sessionId: string): Promise<boolean> {
    const { client } = await getSystemDb(agentId)
    const result = await client.execute({ sql: 'DELETE FROM limit_resumes WHERE session_id = ?', args: [sessionId] })
    return result.rowsAffected > 0
}

export async function listDueLimitResumes(agentId: string, now: string): Promise<LimitResumeRow[]> {
    const { client } = await getSystemDb(agentId)
    const result = await client.execute({ sql: 'SELECT * FROM limit_resumes WHERE resumes_at <= ? ORDER BY resumes_at', args: [now] })
    return result.rows.map(row => rowOf(row as unknown as Record<string, unknown>))
}
