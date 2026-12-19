import { Hono } from 'hono'
import { engineRewindQuerySchema } from '@rerun/contracts'
import { agentExists, listAgentIdsOnDisk } from '../../agents/loader.js'
import { readRewind } from '../../rewind/year.js'

export const rewindRoutes = new Hono()

rewindRoutes.get('/', async c => {
    const parsed = engineRewindQuerySchema.safeParse({ from: c.req.query('from'), to: c.req.query('to'), agentId: c.req.query('agentId') })
    if (!parsed.success || parsed.data.from >= parsed.data.to) return c.json({ error: 'invalid rewind window' }, 400)
    const { agentId, ...window } = parsed.data
    if (!agentId) return c.json(await readRewind(await listAgentIdsOnDisk(), window))
    if (!agentExists(agentId)) return c.json({ error: 'agent not found' }, 404)
    return c.json({ ...(await readRewind([agentId], window, { files: false })), agentId })
})
