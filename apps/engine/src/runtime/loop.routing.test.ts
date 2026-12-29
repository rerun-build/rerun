import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-routing-'))
process.env.RERUN_HUB_BASE_URL = 'https://hub.test'
process.env.RERUN_API_KEY = 'engine-key'

// What the hub's decision model answers next, and every message it was asked about.
const { answers, asked, runs, hold } = vi.hoisted(() => ({
    answers: [] as Array<{ status: 'routed' | 'low-confidence' | 'unavailable'; route: string | null; confidence: number | null } | 'down'>,
    // Set, the hub holds its answer until the request is aborted.
    hold: { on: false, reached: null as null | (() => void) },
    asked: [] as Array<{ message: string; routes: Array<{ name: string; criterion: string }> }>,
    runs: [] as Array<{ connectionId: string; model: string; effort: unknown }>,
}))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('../tools/registry.js', () => ({ buildTools: async () => ({ tools: {}, close: async () => {} }) }))

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        resolveModel: (agent: { resolved: { connection: { id: string } | null; model: string } }, _override: unknown, _tools: unknown, _mcp: unknown, options: { effort?: unknown } = {}) => {
            runs.push({ connectionId: agent.resolved.connection?.id ?? '', model: agent.resolved.model, effort: options.effort })
            const parts = [
                { type: 'stream-start', warnings: [] },
                { type: 'text-start', id: '1' },
                { type: 'text-delta', id: '1', delta: `answered by ${agent.resolved.model}` },
                { type: 'text-end', id: '1' },
                { type: 'finish', finishReason: { unified: 'stop' }, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
            ]
            return {
                model: new MockLanguageModelV3({
                    doStream: async () => ({
                        stream: new ReadableStream({
                            start(controller) {
                                for (const part of parts) controller.enqueue(part as never)
                                controller.close()
                            },
                        }),
                    }),
                }),
                close: async () => {},
            }
        },
    }
})

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { eq } = await import('drizzle-orm')
const { readRouteEntry } = await import('@rerun/contracts')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { clearAgentCache, getAgent } = await import('../agents/registry.js')
const { createSession, getSession } = await import('../db/repos/sessions.js')
const { getRun, startRun } = await import('../db/repos/runs.js')
const { abortRun } = await import('./run-control.js')
const { listMessages } = await import('../db/repos/messages.js')
const { saveCheckpoint } = await import('../db/repos/checkpoints.js')
const { getSystemDb } = await import('../db/systemDb.js')
const { messages } = await import('../db/schema.js')
const { createConnection } = await import('../connections/store.js')
const { clearBoxRoutes, writeBoxRoutes, writeRoutesOfSpace } = await import('../connections/routes.js')
const { setAgentBoxes } = await import('../brain/boxes.js')
const { runAgent } = await import('./loop.js')

const id = 'routedagent'
let claude: string

const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.startsWith('https://hub.test')) return realFetch(input, init)
    if (!url.endsWith('/api/route')) return new Response('not found', { status: 404 })
    asked.push(JSON.parse(String(init?.body)))
    if (hold.on) {
        hold.reached?.()
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true }))
    }
    const answer = answers.shift() ?? 'down'
    return answer === 'down' ? new Response('down', { status: 503 }) : Response.json(answer)
}) as typeof fetch

const ROUTES = [
    { id: 'r1', name: 'Summaries', description: 'asks to summarize a thread', examples: ['Summarize this thread'], pick: null as { connectionId: string; model: string } | null, effort: null, template: 'summaries' },
    { id: 'r2', name: 'Code', description: 'asks to write, review or debug code', examples: [], pick: null as { connectionId: string; model: string } | null, effort: 'high' as const, template: 'code' },
]

async function send(message: string, sessionId?: string, override?: Parameters<typeof runAgent>[3]) {
    const session = sessionId ?? (await createSession(id, message)).id
    const run = await runAgent(await getAgent(id), session, message, override, undefined, undefined, { source: 'chat' })
    const outcome = await run.settled
    return { run, sessionId: session, outcome }
}

const storedRoutes = async (sessionId: string) => (await listMessages(id, sessionId)).flatMap(row => (row.toolCallsJson ? (JSON.parse(row.toolCallsJson) as unknown[]).map(readRouteEntry).filter(Boolean) : []))

async function ageMessages(sessionId: string, ms: number) {
    const { db } = await getSystemDb(id)
    await db.update(messages).set({ createdAt: new Date(Date.now() - ms).toISOString() }).where(eq(messages.sessionId, sessionId))
}

describe('Smart routing picks a model per conversation and never moves it between boundaries', () => {
    beforeAll(async () => {
        await migrate()
        claude = (await createConnection({ name: 'Claude', provider: 'anthropic', models: ['claude-opus-4-8', 'claude-sonnet-4-8'], extraModels: [], keys: { ANTHROPIC_API_KEY: 'sk-ant-test' } } as never)).id
        ROUTES[0].pick = { connectionId: claude, model: 'claude-sonnet-4-8' }
        ROUTES[1].pick = { connectionId: claude, model: 'claude-opus-4-8' }
        await mkdir(agentDir(id), { recursive: true })
    })

    beforeEach(async () => {
        clearAgentCache()
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'routed', connectionId: claude, provider: 'anthropic', model: 'claude-opus-4-8', smartRouting: true }))
        await writeBoxRoutes({ enabled: true, routes: ROUTES })
    })

    afterEach(async () => {
        answers.length = 0
        asked.length = 0
        hold.on = false
        hold.reached = null
        runs.length = 0
        await clearBoxRoutes()
        await writeRoutesOfSpace('marketing', null)
        await setAgentBoxes({})
    })

    it('routes the first message, runs on the route, and stores the route on the conversation, the run and the transcript', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 })
        const { run, sessionId, outcome } = await send('Summarize this email thread')

        expect(outcome.kind).toBe('done')
        expect(asked).toEqual([{ message: 'Summarize this email thread', routes: [expect.objectContaining({ name: 'Summaries', criterion: expect.stringContaining('The first message asks to summarize a thread. For example: "Summarize this thread".') }), expect.objectContaining({ name: 'Code' })] }])
        expect(runs).toEqual([{ connectionId: claude, model: 'claude-sonnet-4-8', effort: null }])
        expect(run.route).toMatchObject({ name: 'Summaries', status: 'routed', boundary: 'first-message', model: 'claude-sonnet-4-8' })
        expect(JSON.parse((await getSession(id, sessionId))!.routeJson!)).toMatchObject({ name: 'Summaries', model: 'claude-sonnet-4-8' })
        expect(JSON.parse((await getRun(id, run.runId))!.routeJson!)).toMatchObject({ name: 'Summaries' })
        expect(await storedRoutes(sessionId)).toEqual([expect.objectContaining({ name: 'Summaries', boundary: 'first-message' })])
    })

    it('keeps the model and the effort for the next messages, without asking again', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 }, { status: 'routed', route: 'Code', confidence: 0.95 })
        const { sessionId } = await send('Summarize this email thread')
        const second = await send('Now fix the failing test in the repository', sessionId)
        const third = await send('And write a script for it', sessionId)

        expect(asked).toHaveLength(1)
        expect(runs.map(r => [r.model, r.effort])).toEqual([
            ['claude-sonnet-4-8', null],
            ['claude-sonnet-4-8', null],
            ['claude-sonnet-4-8', null],
        ])
        expect(second.run.route).toBeUndefined()
        expect(third.run.route).toBeUndefined()
        expect(await storedRoutes(sessionId)).toHaveLength(1)
    })

    it('routes again after a pause longer than the cache, and says so when the route moves', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 }, { status: 'routed', route: 'Code', confidence: 0.95 })
        const { sessionId } = await send('Summarize this email thread')
        await ageMessages(sessionId, 2 * 60 * 60 * 1000)
        const later = await send('Fix the failing test in the repository', sessionId)

        expect(asked.map(a => a.message)).toEqual(['Summarize this email thread', 'Fix the failing test in the repository'])
        expect(runs.map(r => [r.model, r.effort])).toEqual([
            ['claude-sonnet-4-8', null],
            ['claude-opus-4-8', 'high'],
        ])
        expect(later.run.route).toMatchObject({ name: 'Code', boundary: 'idle', effort: 'high' })
    })

    it('routes again after six minutes when the conversation caches for five', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 }, { status: 'routed', route: 'Code', confidence: 0.95 })
        const { sessionId } = await send('Summarize this email thread')
        await ageMessages(sessionId, 6 * 60 * 1000)
        const later = await send('Fix the failing test in the repository', sessionId)

        expect(later.run.route).toMatchObject({ name: 'Code', boundary: 'idle' })
    })

    it('routes again after a compaction, quietly when the route stays', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 }, { status: 'routed', route: 'Summaries', confidence: 0.8 })
        const { sessionId } = await send('Summarize this email thread')
        const [last] = (await listMessages(id, sessionId)).slice(-1)
        await new Promise(done => setTimeout(done, 5))
        await saveCheckpoint(id, sessionId, { summaryMessage: { role: 'user', content: 'summary' }, throughMessageId: last.id, throughCreatedAt: last.createdAt })
        const after = await send('And the next one', sessionId)

        expect(asked).toHaveLength(2)
        expect(after.run.route).toBeUndefined()
        expect(JSON.parse((await getSession(id, sessionId))!.routeJson!)).toMatchObject({ boundary: 'compaction', name: 'Summaries' })
    })

    it('takes the fallback model when the decision model hesitates or the hub does not answer', async () => {
        answers.push({ status: 'low-confidence', route: null, confidence: 0.3 }, 'down')
        const hesitant = await send('hm')
        const down = await send('Summarize this')

        expect(runs.map(r => r.model)).toEqual(['claude-opus-4-8', 'claude-opus-4-8'])
        expect(hesitant.run.route).toMatchObject({ name: null, status: 'low-confidence' })
        expect(down.run.route).toMatchObject({ name: null, status: 'unavailable' })
    })

    it('leaves a coworker off Smart routing, a workspace that switched it off and a model asked for the turn alone', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 })
        await send('Summarize this', undefined, { connectionId: claude, model: 'claude-opus-4-8' })
        await writeBoxRoutes({ enabled: false, routes: ROUTES })
        await send('Summarize this')
        await writeBoxRoutes({ enabled: true, routes: ROUTES })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'routed', connectionId: claude, provider: 'anthropic', model: 'claude-opus-4-8', smartRouting: false }))
        clearAgentCache()
        await send('Summarize this')

        expect(asked).toHaveLength(0)
        expect(runs.map(r => r.model)).toEqual(['claude-opus-4-8', 'claude-opus-4-8', 'claude-opus-4-8'])
    })

    it("picks from the coworker's own routes when it has them", async () => {
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'routed', connectionId: claude, provider: 'anthropic', model: 'claude-opus-4-8', smartRouting: true, routes: [ROUTES[1]] }))
        clearAgentCache()
        answers.push({ status: 'routed', route: 'Code', confidence: 0.9 })
        await send('Fix the failing test')

        expect(asked[0].routes.map(route => route.name)).toEqual(['Code'])
        expect(runs.map(r => [r.model, r.effort])).toEqual([['claude-opus-4-8', 'high']])
    })

    it("picks from its Box's routes before the workspace's, and its own before its Box's", async () => {
        await setAgentBoxes({ [id]: 'marketing' })
        await writeRoutesOfSpace('marketing', [ROUTES[1]])
        answers.push({ status: 'routed', route: 'Code', confidence: 0.9 })
        await send('Fix the failing test')
        expect(asked[0].routes.map(route => route.name)).toEqual(['Code'])

        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'routed', connectionId: claude, provider: 'anthropic', model: 'claude-opus-4-8', smartRouting: true, routes: [ROUTES[0]] }))
        clearAgentCache()
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 })
        await send('Summarize this email thread')
        expect(asked[1].routes.map(route => route.name)).toEqual(['Summaries'])
    })

    it("keeps the workspace's routes for a coworker whose Box has none, and none once the workspace switched it off", async () => {
        await setAgentBoxes({ [id]: 'sales' })
        await writeRoutesOfSpace('marketing', [ROUTES[1]])
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 })
        await send('Summarize this email thread')
        expect(asked[0].routes.map(route => route.name)).toEqual(['Summaries', 'Code'])

        await setAgentBoxes({ [id]: 'marketing' })
        await writeBoxRoutes({ enabled: false, routes: ROUTES })
        await send('Fix the failing test')
        expect(asked).toHaveLength(1)
    })

    it('stops a run whose Stop arrives while the hub is still picking the route, before any model call', async () => {
        hold.on = true
        const reached = new Promise<void>(done => (hold.reached = done))
        const session = await createSession(id, 'Summarize this')
        const row = await startRun(id, session.id)
        const started = (async () => (await runAgent(await getAgent(id), session.id, 'Summarize this', undefined, undefined, row.id, { source: 'chat' })).settled)()
        await reached
        await abortRun(row.id)

        const outcome = await started.then(
            settled => settled,
            () => ({ kind: 'cancelled' as const })
        )
        expect(outcome.kind).toBe('cancelled')
        expect(runs).toEqual([])
        expect((await getRun(id, row.id))!.status).toBe('cancelled')
    })

    it('forgets the route of a conversation that ran off it, so switching back on does not bring it back mid-conversation', async () => {
        answers.push({ status: 'routed', route: 'Summaries', confidence: 0.9 })
        const { sessionId } = await send('Summarize this email thread')
        await writeBoxRoutes({ enabled: false, routes: ROUTES })
        await send('And the next one', sessionId)
        expect((await getSession(id, sessionId))!.routeJson).toBeNull()

        await writeBoxRoutes({ enabled: true, routes: ROUTES })
        const back = await send('One more', sessionId)
        expect(asked).toHaveLength(1)
        expect(runs.map(r => r.model)).toEqual(['claude-sonnet-4-8', 'claude-opus-4-8', 'claude-opus-4-8'])
        expect(back.run.route).toBeUndefined()
    })
})
