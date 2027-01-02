import { Hono } from 'hono'
import { remoteComputerRuleSchema, remoteComputerUpsertSchema } from '@rerun/contracts'
import { remoteComputersEnabled } from '../../config/env.js'
import { notFound } from '../../lib/errors.js'
import { forgetComputer, listComputerViews, liveConnection, viewOf } from '../../remote/registry.js'
import { RemoteCallError } from '../../remote/connection.js'
import { HttpError } from '../../lib/errors.js'
import { addComputerRule, removeMcpLaunch, removeScreenGrant, upsertComputer } from '../../remote/store.js'
import { messagesChats } from '../../remote/messages-chats.js'
import { screenCapture, stopScreenSessions } from '../../remote/screen-sessions.js'
import { z } from 'zod'

// What the hub reads and writes about the computers linked to the workspace. Online or not is
// read from the socket each time, never from what the hub remembers.
export const remoteRoutes = new Hono()

remoteRoutes.use('*', async (_c, next) => {
    if (!remoteComputersEnabled()) throw notFound('remote computers')
    await next()
})

remoteRoutes.get('/computers', async c => c.json({ computers: await listComputerViews() }))

remoteRoutes.put('/computers/:computerId', async c => {
    const body = remoteComputerUpsertSchema.parse(await c.req.json())
    const stored = await upsertComputer({ id: c.req.param('computerId'), handle: body.handle, name: body.name }, body.settings)
    return c.json(viewOf(stored))
})

remoteRoutes.post('/computers/:computerId/rules', async c => {
    const rule = remoteComputerRuleSchema.parse(await c.req.json())
    const stored = await addComputerRule(c.req.param('computerId'), rule)
    if (!stored) throw notFound('computer')
    return c.json(viewOf(stored))
})

remoteRoutes.delete('/computers/:computerId/screen-grants/:grantId', async c => {
    const stored = await removeScreenGrant(c.req.param('computerId'), c.req.param('grantId'))
    if (!stored) throw notFound('computer')
    return c.json(viewOf(stored))
})

remoteRoutes.delete('/computers/:computerId/mcp-launches/:launchId', async c => {
    const stored = await removeMcpLaunch(c.req.param('computerId'), c.req.param('launchId'))
    if (!stored) throw notFound('computer')
    return c.json(viewOf(stored))
})

remoteRoutes.delete('/computers/:computerId', async c => {
    if (!(await forgetComputer(c.req.param('computerId')))) throw notFound('computer')
    return c.json({ ok: true })
})

function connectionOf(computerId: string) {
    const connection = liveConnection(computerId)
    if (!connection) throw new HttpError(409, 'computer offline')
    return connection
}

// The engine's own bookkeeping stays out of what the hub shows.
const shown = <T extends { context?: string }>(job: T): Omit<T, 'context'> => {
    const { context: _context, ...rest } = job
    return rest
}

async function relay<T>(call: () => Promise<T>): Promise<T> {
    try {
        return await call()
    } catch (err) {
        if (err instanceof RemoteCallError) throw new HttpError(err.code === 'not_found' ? 404 : 409, err.message)
        throw err
    }
}

remoteRoutes.get('/computers/:computerId/jobs', async c => {
    const connection = connectionOf(c.req.param('computerId'))
    const { jobs } = await relay(() => connection.call('job.list', {}))
    return c.json({ jobs: jobs.map(shown) })
})

remoteRoutes.get('/computers/:computerId/jobs/:jobId', async c => {
    const connection = connectionOf(c.req.param('computerId'))
    const logs = await relay(() => connection.call('job.logs', { jobId: c.req.param('jobId'), tailBytes: 4_000 }))
    return c.json({ ...logs, job: shown(logs.job) })
})

remoteRoutes.post('/computers/:computerId/jobs/:jobId/stop', async c => {
    const connection = connectionOf(c.req.param('computerId'))
    const { job } = await relay(() => connection.call('job.stop', { jobId: c.req.param('jobId') }))
    return c.json({ job: shown(job) })
})

// Its owner changed Admin commands from another device: the computer goes and reads it on the hub. An
// older app answers that it does not know the call, and reads nothing.
remoteRoutes.post('/computers/:computerId/admin/sync', async c => {
    const connection = connectionOf(c.req.param('computerId'))
    return c.json(await relay(() => connection.call('admin.sync', {}, { timeoutMs: 15_000 })))
})

remoteRoutes.get('/computers/:computerId/messages/chats', async c => c.json(await relay(() => messagesChats(c.req.param('computerId')))))

const conversationSchema = z.object({ agentId: z.string().min(1).max(100), sessionId: z.string().min(1).max(200) })

// Stop in the chat: the coworker's hands come off every window it drives in that conversation.
remoteRoutes.post('/screen/stop', async c => {
    const { agentId, sessionId } = conversationSchema.parse(await c.req.json())
    return c.json({ stopped: stopScreenSessions(agentId, sessionId) })
})

// The capture a step of the thread shows, while the engine still keeps it in memory.
remoteRoutes.get('/screen/captures/:captureId', c => {
    const { agentId, sessionId } = conversationSchema.parse({ agentId: c.req.query('agentId'), sessionId: c.req.query('sessionId') })
    const image = screenCapture(c.req.param('captureId'), agentId, sessionId)
    if (!image) throw notFound('capture')
    return c.body(new Uint8Array(image), 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' })
})
