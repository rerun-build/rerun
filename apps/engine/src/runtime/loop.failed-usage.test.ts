import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-failed-usage-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { answers } = vi.hoisted(() => ({ answers: [] as string[][] }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
vi.mock('../desktop/session.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../desktop/session.js')>()),
    computerAvailable: () => true,
    humanDriving: () => false,
    holdDesktop: () => () => {},
}))
vi.mock('../desktop/takeover.js', async importOriginal => ({ ...(await importOriginal<typeof import('../desktop/takeover.js')>()), holdOpenBrowser: () => () => {} }))
vi.mock('../desktop/control.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../desktop/control.js')>()),
    controlScreen: async (agentId: string) => ({ agentId }),
    captureScreen: async () => ({ image: Buffer.from('shot'), mediaType: 'image/jpeg', width: 1280, height: 720, view: Buffer.alloc(400) }),
    click: async () => {},
}))

const { afterAll, afterEach, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { aggregateUsageByDay, getRun } = await import('../db/repos/runs.js')
const { listRunSteps } = await import('../db/repos/telemetry.js')
const { createConnection } = await import('../connections/store.js')
const { abortRun } = await import('./run-control.js')
const { runAgent } = await import('./loop.js')

const id = 'failedusageagent'
const PAUSE = 'pause'
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const delta = (choice: Record<string, unknown>) => event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: {}, finish_reason: null, ...choice }] })
const usage = event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })
const end = (reason: string) => [delta({ finish_reason: reason }), usage, 'data: [DONE]\n\n']
const screenshot = () => [delta({ delta: { role: 'assistant', tool_calls: [{ index: 0, id: `call-${Math.random()}`, type: 'function', function: { name: 'computer', arguments: JSON.stringify({ action: 'screenshot' }) } }] } }), ...end('tool_calls')]
const failure = [event({ error: { message: 'Streaming response failed: [500] Internal server error', type: 'server_error' } }), 'data: [DONE]\n\n']
const hangs = [delta({ delta: { role: 'assistant', content: 'Thinking' } }), PAUSE]

describe('a run that called the model, then failed or was stopped', () => {
    let server: Server

    beforeAll(async () => {
        await migrate()
        server = createServer((req, res) => {
            req.resume().on('end', async () => {
                res.writeHead(200, { 'content-type': 'text/event-stream' })
                for (const line of answers.shift() ?? failure) {
                    if (line === PAUSE) await new Promise(r => setTimeout(r, 5_000))
                    else res.write(line)
                }
                res.end()
            })
        })
        await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready))
        const { port } = server.address() as { port: number }
        const connectionId = (await createConnection({ name: 'Flaky', provider: 'custom', baseUrl: `http://127.0.0.1:${port}/v1`, keys: {}, models: ['m'], extraModels: ['m'], vision: true })).id
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'flaky', connectionId, provider: 'custom', model: 'm', selfImprovement: { enabled: false } }))
    })

    afterAll(() => void server.close())
    afterEach(() => void (answers.length = 0))

    async function send(message: string) {
        const session = await createSession(id, message)
        return runAgent(await getAgent(id), session.id, message)
    }

    it('keeps the tokens of the three calls a failed run made', async () => {
        answers.push(screenshot(), screenshot(), screenshot(), failure)
        const run = await send('look')
        await run.settled

        expect(await getRun(id, run.runId)).toMatchObject({ status: 'error', stepCount: 3, inputTokens: 300, outputTokens: 30, totalTokens: 330 })
        expect(await aggregateUsageByDay(id, null)).toEqual([expect.objectContaining({ model: 'm', inputTokens: 300, outputTokens: 30, runCount: 1 })])
    }, 20_000)

    it('keeps the tokens of the two calls a stopped run made', async () => {
        answers.push(screenshot(), screenshot(), hangs)
        const run = await send('look again')
        while ((await listRunSteps(id, run.runId)).length < 2) await new Promise(r => setTimeout(r, 50))
        await abortRun(run.runId)
        await run.settled

        expect(await getRun(id, run.runId)).toMatchObject({ status: 'cancelled', stepCount: 2, inputTokens: 200, outputTokens: 20, totalTokens: 220 })
        expect(await aggregateUsageByDay(id, null)).toEqual([expect.objectContaining({ model: 'm', inputTokens: 500, outputTokens: 50, runCount: 2 })])
    }, 20_000)
})
