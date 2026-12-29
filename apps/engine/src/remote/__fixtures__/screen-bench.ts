import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

// The bench of the screen tools' tests: an engine with linked computers on, and #studio-pc, a fake
// computer that connects to it. Imported before anything else of the engine, after the test file
// mocked `remote/access.js` with `screen-grants.ts`.

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-screen-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const { afterEach, beforeEach } = await import('vitest')
const { WebSocketServer } = await import('ws')
const { rm } = await import('node:fs/promises')
const { acceptComputer } = await import('../socket.js')
const { forgetComputer } = await import('../registry.js')
const { upsertComputer } = await import('../store.js')
const { remoteDir } = await import('../../config/paths.js')
const { connectFakeComputer } = await import('./fake-computer.js')
const { granted } = await import('./screen-grants.js')
const { remoteComputerTools } = await import('../../tools/builtin/remote.js')

type Fake = Awaited<ReturnType<typeof connectFakeComputer>>

export const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
let wss: InstanceType<typeof WebSocketServer>
let fake: Fake | null = null

export const CHROME = { id: 'w1', app: 'Google Chrome', title: 'ChatGPT', bounds: { x: 100, y: 80, width: 1200, height: 800 } }
export const NOTES = { id: 'w2', app: 'Notes', title: 'Video ideas', bounds: { x: 0, y: 0, width: 600, height: 400 } }
const JPEG = Buffer.from('fake-jpeg').toString('base64')

export const newCtx = (unattended = false) => ({ agent: { id: 'a1', config: { name: 'Julia' } }, sessionId: 's1', author: { id: 'u1', name: 'Léa' }, turnOrder: 'message-first', provider: 'anthropic', model: 'claude', unattended }) as never

export async function run(ctx: unknown, name: string, input: Record<string, unknown>): Promise<unknown> {
    const tool = remoteComputerTools(ctx as never)[name] as { inputSchema: { parse: (v: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<unknown> }
    return tool.execute(tool.inputSchema.parse(input), { toolCallId: 'x', messages: [] })
}

export const screenHandlers = (overrides: Partial<Record<string, (params: Record<string, unknown>) => unknown>> = {}) => ({
    'screen.windows': () => ({ windows: [CHROME, NOTES] }),
    'screen.begin': ({ windowId }: Record<string, unknown>) => ({ session: 'sess-1', window: windowId === 'w1' ? CHROME : NOTES }),
    'screen.capture': () => ({ jpegBase64: JPEG, width: 1200, height: 800, scale: 1 }),
    'screen.act': () => ({ done: true }),
    'screen.end': () => ({ ended: true }),
    ...overrides,
})

export async function connect(options: Parameters<typeof connectFakeComputer>[1] = {}): Promise<Fake> {
    fake = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, { capabilities: ['shell', 'files', 'jobs', 'screen'], ...options })
    await fake.welcome
    return fake
}

beforeEach(async () => {
    await rm(remoteDir(), { recursive: true, force: true })
    granted.screen = null
    granted.kept.clear()
    wss = new WebSocketServer({ port: 0 })
    wss.on('connection', ws => acceptComputer(ws, studio))
    await new Promise(done => wss.once('listening', done))
    await upsertComputer(studio)
})

afterEach(async () => {
    await fake?.close()
    fake = null
    await forgetComputer('c1')
    await new Promise(done => wss.close(done))
})
