import { Hono } from 'hono'
import { runTaughtTaskSchema, saveTaughtTaskSchema, teachStartSchema } from '@rerun/contracts'
import { endTeaching, startTeaching, teachState } from '../../desktop/teach.js'
import { startTaskRun, taskRun } from '../../desktop/task-run.js'
import { notFound } from '../../lib/errors.js'
import { deleteTaughtTask, listTaughtTasks, readTaughtTask, saveTaughtTask } from '../../taught-tasks/store.js'
import { existingAgentId } from '../agent-id.js'

export const teachRoutes = new Hono()

teachRoutes.get('/', c => c.json({ teaching: teachState(existingAgentId(c.req.param('id'))) }))

teachRoutes.post('/', async c => {
    const id = existingAgentId(c.req.param('id'))
    return c.json({ teaching: await startTeaching(id, teachStartSchema.parse(await c.req.json())) }, 201)
})

teachRoutes.post('/stop', async c => c.json({ task: await endTeaching(existingAgentId(c.req.param('id')), { keep: true }) }))

teachRoutes.delete('/', async c => {
    await endTeaching(existingAgentId(c.req.param('id')), { keep: false })
    return c.json({ teaching: null })
})

export const taughtTaskRoutes = new Hono()

taughtTaskRoutes.get('/', async c => c.json({ tasks: await listTaughtTasks(existingAgentId(c.req.param('id'))) }))

taughtTaskRoutes.get('/:slug', async c => {
    const task = await readTaughtTask(existingAgentId(c.req.param('id')), c.req.param('slug'))
    if (!task) throw notFound('task')
    return c.json(task)
})

taughtTaskRoutes.put('/:slug', async c => c.json(await saveTaughtTask(existingAgentId(c.req.param('id')), c.req.param('slug'), saveTaughtTaskSchema.parse(await c.req.json()))))

taughtTaskRoutes.delete('/:slug', async c => {
    await deleteTaughtTask(existingAgentId(c.req.param('id')), c.req.param('slug'))
    return c.json({ ok: true })
})

taughtTaskRoutes.post('/:slug/run', async c => c.json(await startTaskRun(existingAgentId(c.req.param('id')), c.req.param('slug'), runTaughtTaskSchema.parse(await c.req.json())), 202))

taughtTaskRoutes.get('/:slug/runs/:toolCallId', c => {
    const run = taskRun(existingAgentId(c.req.param('id')), c.req.param('toolCallId'))
    if (!run) throw notFound('run')
    return c.json(run)
})
