import { AUDIT_EVENTS_LIMIT, auditEventInputSchema, auditEventsQuerySchema } from '@rerun/contracts'
import { Hono } from 'hono'
import { listAuditEvents, recordAuditEvent } from '../../db/repos/audit.js'
import { badRequest } from '../../lib/errors.js'

// The hub is the only caller: it writes what a member, an API key or a coworker did through it, and
// reads the log back for the admins of the workspace.
export const auditRoutes = new Hono()

auditRoutes.post('/events', async c => {
    const parsed = auditEventInputSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) throw badRequest('invalid audit event')
    return c.json({ event: await recordAuditEvent(parsed.data) }, 201)
})

auditRoutes.get('/events', async c => {
    const parsed = auditEventsQuerySchema.safeParse({ from: c.req.query('from'), to: c.req.query('to') })
    if (!parsed.success || parsed.data.from > parsed.data.to) throw badRequest('invalid audit query')
    return c.json(await listAuditEvents({ ...parsed.data, limit: AUDIT_EVENTS_LIMIT }))
})
