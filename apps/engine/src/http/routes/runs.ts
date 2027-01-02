import { Hono } from 'hono'
import { aggregateUsageByDay, cancelRun, getRun, listRunsByAgent, SCRIPT_RUN_SESSION_ID } from '../../db/repos/runs.js'
import { listRunSteps, listToolCalls, toolCallProgress } from '../../db/repos/telemetry.js'
import { collectAssistantText } from '../../db/repos/messages.js'
import { getSession } from '../../db/repos/sessions.js'
import { resumeStreamResponse } from '../../runtime/stream.js'
import { abortRun, liveRunsOf } from '../../runtime/run-control.js'
import { abortSubRun } from '../../tools/builtin/sub-run-watch.js'
import { emitRunTerminal, triggerFromRun } from '../../runtime/run-events.js'

const USAGE_RANGE_MS: Record<string, number> = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
}

export const usageRoutes = new Hono()

usageRoutes.get('/', async c => {
    const agentId = c.req.param('id')!
    const range = c.req.query('range') ?? '7d'
    const ms = USAGE_RANGE_MS[range]
    const sinceIso = range === 'all' ? null : ms ? new Date(Date.now() - ms).toISOString() : new Date(Date.now() - USAGE_RANGE_MS['7d']).toISOString()
    return c.json({ buckets: await aggregateUsageByDay(agentId, sinceIso) })
})

// What every conversation at work on the machine is doing right now, for the list of the coworkers.
export const liveRunRoutes = new Hono()

liveRunRoutes.get('/live', c => c.json({ runs: liveRunsOf() }))

export const runRoutes = new Hono()

runRoutes.post('/:rid/cancel', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')!
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.json({ error: 'run not found' }, 404)
    const stopping = abortRun(rid)
    const aborted = stopping !== null
    if (run.status === 'running') {
        await cancelRun(agentId, rid)
        // When the run loop is still there it announces its own end. When it is not -- the process
        // restarted, or the row outlived its loop -- nobody would ever tell the hub, and the
        // conversation would stay "working" on the dashboard with no way back.
        if (!aborted) {
            await emitRunTerminal({
                agentId,
                sessionId: run.sessionId,
                runId: rid,
                trigger: triggerFromRun(run),
                kind: 'done',
                cancelled: true,
                provider: run.provider ?? undefined,
                model: run.model ?? undefined,
            })
        }
    }
    await stopping
    return c.json({ ok: true, aborted })
})

runRoutes.post('/:rid/tasks/:taskId/cancel', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')!
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.json({ error: 'run not found' }, 404)
    return c.json({ ok: true, aborted: abortSubRun(c.req.param('taskId')!) })
})

runRoutes.get('/:rid/stream', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')!
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.body(null, 204)
    return resumeStreamResponse(rid)
})

runRoutes.get('/', async c => {
    const agentId = c.req.param('id')!
    const limitParam = Number(c.req.query('limit'))
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50
    const sessionId = c.req.query('session') || undefined
    const status = c.req.query('status') || undefined
    const triggerSlug = c.req.query('triggerSlug') || undefined
    return c.json({ runs: await listRunsByAgent(agentId, { limit, sessionId, status, triggerSlug }) })
})

// What each conversation at work is doing right now, read from the runs in memory. Before `/:rid`, which
// would take `live` for a run.
runRoutes.get('/live', c => c.json({ runs: liveRunsOf(c.req.param('id')!) }))

runRoutes.get('/:rid/steps', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')!
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.json({ error: 'run not found' }, 404)
    return c.json({ steps: await listRunSteps(agentId, rid) })
})

runRoutes.get('/:rid/tools', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')!
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.json({ error: 'run not found' }, 404)
    return c.json({ tools: await listToolCalls(agentId, rid) })
})

runRoutes.get('/:rid', async c => {
    const agentId = c.req.param('id')!
    const rid = c.req.param('rid')
    const run = await getRun(agentId, rid)
    if (!run || run.agentId !== agentId) return c.json({ error: 'run not found' }, 404)
    const { scriptOutput, ...row } = run
    // A script run has no conversation: what it printed is its output.
    const scripted = run.sessionId === SCRIPT_RUN_SESSION_ID
    const [output, progress, session] = await Promise.all([scripted ? scriptOutput : collectAssistantText(agentId, run.sessionId, run.startedAt, run.finishedAt), toolCallProgress(agentId, rid), scripted ? undefined : getSession(agentId, run.sessionId)])
    // The conversation of the coworker that called this one, when it was called (`call_agent`).
    return c.json({ ...row, output, toolCallCount: progress.count, lastToolCallAt: progress.lastAt, originAgentId: session?.originAgentId ?? null, originSessionId: session?.originSessionId ?? null })
})
