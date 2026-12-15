import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-coworker-mode-'))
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
const { sessionClaimCount } = await import('../runtime/run-control.js')
const { connectFakeComputer } = await import('./__fixtures__/fake-computer.js')
const { startScriptedModel, computerCommandScript } = await import('./__fixtures__/scripted-model.mjs')

// One computer in "Ask every time", one coworker with full access of its own: its commands run
// without a card, another coworker's still wait for a yes, and the access ends on its date.

const COMMAND = 'ffmpeg -i day2.mov teaser.mp4'
const studio = { id: 'c2', handle: 'studio-pc', name: 'Studio PC' }
const app = createServer()
let model: Awaited<ReturnType<typeof startScriptedModel>>
let wss: InstanceType<typeof WebSocketServer>
let computer: Awaited<ReturnType<typeof connectFakeComputer>>
let trusted = ''
let other = ''

const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function chat(agentId: string, message: string): Promise<void> {
    const res = await send('POST', `/agents/${agentId}/chat`, { message, author: { id: 'u1', name: 'Claire' } })
    expect(res.status).toBe(200)
    await res.text()
    await vi.waitFor(() => expect(sessionClaimCount()).toBe(0), { timeout: 10_000 })
}

async function createAgent(name: string, connectionId: string): Promise<string> {
    const res = await send('POST', '/agents', { config: { name, connectionId, provider: 'custom', model: 'scripted' } })
    expect(res.status).toBe(201)
    return ((await res.json()) as { id: string }).id
}

const setCoworkers = (coworkers: unknown[]) => send('PUT', `/remote/computers/${studio.id}`, { handle: studio.handle, name: studio.name, settings: { coworkers } })

beforeAll(async () => {
    await migrate()
    model = await startScriptedModel(computerCommandScript({ computer: 'studio-pc', command: COMMAND }))
    const connection = await send('POST', '/connections', { name: 'Scripted', provider: 'custom', baseUrl: model.url, models: ['scripted'] })
    const { id: connectionId } = (await connection.json()) as { id: string }
    trusted = await createAgent('builder', connectionId)
    other = await createAgent('scout', connectionId)

    expect((await send('PUT', `/remote/computers/${studio.id}`, { handle: studio.handle, name: studio.name, settings: { mode: 'ask', coworkers: [{ agentId: trusted, mode: 'full', expiresAt: null }] } })).status).toBe(200)
    wss = new WebSocketServer({ port: 0 })
    wss.on('connection', ws => acceptComputer(ws, studio))
    await new Promise(done => wss.once('listening', done))
    computer = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, {
        handlers: { 'exec.run': ({ command }) => ({ exitCode: 0, stdout: `encoded ${command}\n`, stderr: '', truncated: false, timedOut: false, durationMs: 1000 }) },
    })
    await computer.welcome
    await vi.waitFor(() => expect(liveConnection(studio.id)).not.toBeNull())
}, 30_000)

afterAll(async () => {
    await computer?.close()
    await forgetComputer(studio.id)
    await new Promise(done => wss.close(done))
    await model.close()
})

describe('an approval mode of its own for one coworker', () => {
    it('keeps it on the computer, beside the computer mode', async () => {
        const res = await send('GET', '/remote/computers')
        const { computers } = (await res.json()) as { computers: { id: string; settings: unknown }[] }
        expect(computers.find(item => item.id === studio.id)?.settings).toMatchObject({ mode: 'ask', coworkers: [{ agentId: trusted, mode: 'full', expiresAt: null }], askAlways: [] })
    })

    it('runs the commands of the coworker with full access, without a card', async () => {
        await chat(trusted, 'Encode the teaser on #studio-pc')
        expect(computer.requests.map(request => request.method)).toEqual(['exec.run'])
    }, 30_000)

    it('still asks for the commands of every other coworker', async () => {
        await chat(other, 'Encode the teaser on #studio-pc')
        expect(computer.requests).toHaveLength(1)
    }, 30_000)

    it('asks again once the access has ended', async () => {
        expect((await setCoworkers([{ agentId: trusted, mode: 'full', expiresAt: new Date(Date.now() - 60_000).toISOString() }])).status).toBe(200)
        await chat(trusted, 'Encode it again on #studio-pc')
        expect(computer.requests).toHaveLength(1)
    }, 30_000)
})
