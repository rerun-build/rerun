import { FOREMAN_AGENT_ID, auditActorSchema, type AuditActor, type AuditEvent, type AuditEventInput, type AuditEventsResponse } from '@rerun/contracts'
import { newId, nowIso } from '../../lib/ids.js'
import { getSystemDb } from '../systemDb.js'

const text = (value: unknown) => (value === null || value === undefined ? null : String(value))

function actorOf(row: Record<string, unknown>): AuditActor {
    const parsed = auditActorSchema.safeParse({ kind: row.actor_kind, id: text(row.actor_id) ?? '', name: text(row.actor_name) ?? '', email: text(row.actor_email) ?? '' })
    return parsed.success ? parsed.data : { kind: 'rerun' }
}

const eventOf = (row: Record<string, unknown>): AuditEvent => ({
    id: String(row.id),
    at: String(row.at),
    action: row.action as AuditEvent['action'],
    actor: actorOf(row),
    target: String(row.target),
    before: text(row.before),
    after: text(row.after),
    box: text(row.box),
    source: row.source as AuditEvent['source'],
})

export async function recordAuditEvent(input: AuditEventInput, at: string = nowIso()): Promise<AuditEvent> {
    const { client } = await getSystemDb(FOREMAN_AGENT_ID)
    const id = newId()
    const actor = input.actor
    await client.execute({
        sql: `INSERT INTO audit_events (id, at, action, actor_kind, actor_id, actor_name, actor_email, target, before, after, box, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
            id,
            at,
            input.action,
            actor.kind,
            actor.kind === 'rerun' ? null : actor.id,
            actor.kind === 'rerun' ? null : actor.name,
            actor.kind === 'member' ? actor.email : null,
            input.target,
            input.before ?? null,
            input.after ?? null,
            input.box ?? null,
            input.source,
        ],
    })
    return { ...input, id, at }
}

// The latest first. One more row than the limit is read to tell a full page from a cut one.
export async function listAuditEvents(range: { from: string; to: string; limit: number }): Promise<AuditEventsResponse> {
    const { client } = await getSystemDb(FOREMAN_AGENT_ID)
    const result = await client.execute({
        sql: 'SELECT * FROM audit_events WHERE at >= ? AND at <= ? ORDER BY at DESC, rowid DESC LIMIT ?',
        args: [range.from, range.to, range.limit + 1],
    })
    const rows = result.rows.map(row => eventOf(row as unknown as Record<string, unknown>))
    return { events: rows.slice(0, range.limit), truncated: rows.length > range.limit }
}
