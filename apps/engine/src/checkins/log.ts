import { FOREMAN_AGENT_ID, checkinPointsSchema, checkinReasonSchema, type CheckinEntry } from '@rerun/contracts'
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getSystemDb } from '../db/systemDb.js'
import { runs } from '../db/schema.js'

// What a check-in made of its run, kept on the run row: why it woke and what it concluded (`note`,
// its final message), and once it decided to speak, to whom, about which coworkers, under which title
// and with which points, and when the hub was told. `clearedAt`: when someone cleared it from the card's Recent list; it then
// leaves that list and what the next check-ins know, but still counts against the promise cap, and
// one the hub never heard is still announced.
export const checkinLogSchema = z.object({
    reason: checkinReasonSchema,
    note: z.string().optional(),
    reportedTo: z.string().optional(),
    about: z.array(z.string()).optional(),
    title: z.string().optional(),
    points: checkinPointsSchema.optional(),
    announcedAt: z.string().optional(),
    clearedAt: z.string().optional(),
})
export type CheckinLog = z.infer<typeof checkinLogSchema>

export function parseCheckinLog(json: string | null | undefined): CheckinLog | null {
    if (!json) return null
    try {
        const parsed = checkinLogSchema.safeParse(JSON.parse(json))
        return parsed.success ? parsed.data : null
    } catch {
        return null
    }
}

export async function readCheckinLog(runId: string): Promise<CheckinLog | null> {
    const { db } = await getSystemDb(FOREMAN_AGENT_ID)
    const [row] = await db.select({ checkinJson: runs.checkinJson }).from(runs).where(eq(runs.id, runId))
    return parseCheckinLog(row?.checkinJson)
}

// Merged over what the row already holds: the reason is written when the run starts, the rest as it ends.
export async function writeCheckinLog(runId: string, patch: Partial<CheckinLog>): Promise<void> {
    const { db } = await getSystemDb(FOREMAN_AGENT_ID)
    const current = await readCheckinLog(runId)
    const next = checkinLogSchema.parse({ ...current, ...patch })
    await db.update(runs).set({ checkinJson: JSON.stringify(next) }).where(eq(runs.id, runId))
}

// The latest check-ins, newest first, for the Chief of Staff's card.
export async function listCheckins(limit = 20): Promise<CheckinEntry[]> {
    const { db } = await getSystemDb(FOREMAN_AGENT_ID)
    const rows = await db
        .select({ runId: runs.id, sessionId: runs.sessionId, status: runs.status, startedAt: runs.startedAt, checkinJson: runs.checkinJson })
        .from(runs)
        .where(and(eq(runs.triggerSource, 'checkin'), sql`case when json_valid(${runs.checkinJson}) then json_extract(${runs.checkinJson}, '$.clearedAt') end is null`))
        .orderBy(desc(runs.startedAt))
        .limit(limit)
    return rows.flatMap(({ checkinJson, ...row }) => {
        const log = parseCheckinLog(checkinJson)
        return log ? [{ ...row, ...log }] : []
    })
}

// Takes every finished check-in out of the Recent list. The runs stay (usage, cost, the promise cap),
// and so does one under way, which ends as usual. `keep`: the check-in still being settled, whose run
// is already done but whose note and announcement are not written yet.
// One statement, so a log written meanwhile is neither overwritten nor loses its `clearedAt`.
export async function clearCheckins({ keep = null, now = new Date() }: { keep?: string | null; now?: Date } = {}): Promise<number> {
    const { client } = await getSystemDb(FOREMAN_AGENT_ID)
    const { rowsAffected } = await client.execute({
        sql: `UPDATE runs SET checkin_json = json_set(checkin_json, '$.clearedAt', ?)
              WHERE trigger_source = 'checkin' AND status <> 'running' AND id IS NOT ?
                AND json_valid(checkin_json) AND json_extract(checkin_json, '$.clearedAt') IS NULL`,
        args: [now.toISOString(), keep],
    })
    return rowsAffected
}

// What its latest check-ins told someone, newest first. A check-in writes no memory of its own, so
// this is how the next one knows what was already raised.
export async function listReports(limit = 5): Promise<CheckinEntry[]> {
    return (await listCheckins()).filter(checkin => checkin.status === 'done' && checkin.title && checkin.note).slice(0, limit)
}
