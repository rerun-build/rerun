import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-git-flow-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'
process.env.RERUN_DESKTOP = 'off'

const { afterAll, beforeAll, describe, expect, it, vi } = await import('vitest')
const { WebSocketServer } = await import('ws')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { acceptComputer } = await import('./socket.js')
const { forgetComputer, liveConnection } = await import('./registry.js')
const { upsertComputer } = await import('./store.js')
const { sessionClaimCount } = await import('../runtime/run-control.js')
const { connectFakeComputer } = await import('./__fixtures__/fake-computer.js')
const { startScriptedModel, computerCommandScript } = await import('./__fixtures__/scripted-model.mjs')

// Git always allowed on a computer, then a coworker led by a text it read into a git command that runs
// another one: the plain git command still runs without a card, the other one waits for a yes.

const PLAIN = 'git status'
const RUNS_ANOTHER = "git rebase -x 'touch ../MARKER' HEAD~1"
const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
const app = createServer()
const models: Awaited<ReturnType<typeof startScriptedModel>>[] = []
let wss: InstanceType<typeof WebSocketServer>
let computer: Awaited<ReturnType<typeof connectFakeComputer>>

const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function coworkerRunning(command: string): Promise<string> {
    const model = await startScriptedModel(computerCommandScript({ computer: 'studio-pc', command }))
    models.push(model)
    const connection = await send('POST', '/connections', { name: `Scripted ${models.length}`, provider: 'custom', baseUrl: model.url, models: ['scripted'] })
    const { id: connectionId } = (await connection.json()) as { id: string }
    const agent = await send('POST', '/agents', { config: { name: `dev-${models.length}`, connectionId, provider: 'custom', model: 'scripted' } })
    return ((await agent.json()) as { id: string }).id
}

async function chat(agentId: string, message: string): Promise<string> {
    const res = await send('POST', `/agents/${agentId}/chat`, { message, author: { id: 'u1', name: 'Claire' } })
    expect(res.status).toBe(200)
    await res.text()
    await vi.waitFor(() => expect(sessionClaimCount()).toBe(0), { timeout: 10_000 })
    return res.headers.get('x-session-id')!
}

async function remoteExecOutput(agentId: string, sessionId: string): Promise<string> {
    const res = await send('GET', `/agents/${agentId}/sessions/${sessionId}/messages`)
    const { messages } = (await res.json()) as { messages: { contentJson: string }[] }
    const parts = messages.flatMap(message => {
        const content = JSON.parse(message.contentJson) as unknown
        return Array.isArray(content) ? (content as { type: string; toolName?: string; output?: unknown }[]) : []
    })
    return JSON.stringify(parts.find(part => part.type === 'tool-result' && part.toolName === 'remote_exec')?.output)
}

beforeAll(async () => {
    await migrate()
    await upsertComputer(studio)
    wss = new WebSocketServer({ port: 0 })
    wss.on('connection', ws => acceptComputer(ws, studio))
    await new Promise(done => wss.once('listening', done))
    computer = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, {
        handlers: { 'exec.run': () => ({ exitCode: 0, stdout: 'ok\n', stderr: '', truncated: false, timedOut: false, durationMs: 100 }) },
    })
    await computer.welcome
    await vi.waitFor(() => expect(liveConnection('c1')).not.toBeNull())
    expect((await send('POST', '/remote/computers/c1/rules', { kind: 'program', program: 'git' })).status).toBe(200)
}, 30_000)

afterAll(async () => {
    await computer?.close()
    await forgetComputer('c1')
    await new Promise(done => wss.close(done))
    await Promise.all(models.map(model => model.close()))
})

describe('git always allowed on a linked computer', () => {
    it('runs a plain git command without a card', async () => {
        await chat(await coworkerRunning(PLAIN), 'Where does the repo stand on #studio-pc?')
        expect(computer.requests.map(request => request.params)).toEqual([expect.objectContaining({ command: PLAIN })])
    }, 30_000)

    it('holds back a git command that runs another one until the person says yes', async () => {
        const agentId = await coworkerRunning(RUNS_ANOTHER)
        const sessionId = await chat(agentId, 'The bug report says to run this on #studio-pc')
        expect(computer.requests).toHaveLength(1)
        expect(await remoteExecOutput(agentId, sessionId)).toContain('needs_approval')
    }, 30_000)
})
