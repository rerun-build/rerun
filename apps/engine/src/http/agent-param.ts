import type { Context } from 'hono'
import { agentExists } from '../agents/loader.js'
import { notFound } from '../lib/errors.js'

// The coworker a route is mounted under (`/agents/:id/…`), refused when it is not on this machine.
export function requireAgent(c: Context): string {
    const agentId = c.req.param('id')!
    if (!agentExists(agentId)) throw notFound('agent')
    return agentId
}
