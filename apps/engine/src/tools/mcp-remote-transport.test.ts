import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-remote-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const { afterEach, beforeAll, describe, expect, it, vi } = await import('vitest')
const { z } = await import('zod')
const { WebSocketServer } = await import('ws')
const { McpServer: SdkMcpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')
const { serializeMessage } = await import('@modelcontextprotocol/sdk/shared/stdio.js')
const { acceptComputer } = await import('../remote/socket.js')
const { forgetComputer, liveConnection } = await import('../remote/registry.js')
const { addComputerRule, upsertComputer } = await import('../remote/store.js')
const { connectFakeComputer } = await import('../remote/__fixtures__/fake-computer.js')
const { openMcpClient } = await import('./mcp.js')
const { remoteCommandLine } = await import('../remote/mcp-launch.js')

type Transport = import('@modelcontextprotocol/sdk/shared/transport.js').Transport
type FakeComputer = Awaited<ReturnType<typeof connectFakeComputer>>
type FakeOptions = Parameters<typeof connectFakeComputer>[1]

// A linked computer that runs a real MCP server of the SDK behind `mcp.start`: the lines the engine
// writes reach it through `mcp.send`, and what it answers goes back as `mcp.output` events, cut in
// pieces mid-line as a pipe would.

const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
const spawn = { cwd: '/srv/engine/workspace', env: { PATH: '/engine/bin', RERUN_API_KEY: 'never-sent' } }
const server = { name: 'resolve', command: 'resolve-mcp', args: ['--project', 'Teaser 2'], env: { RESOLVE_PORT: '9000' }, headers: {}, runsOn: studio.id }
let port = 0
const open: FakeComputer[] = []

beforeAll(async () => {
    const wss = new WebSocketServer({ port: 0 })
    wss.on('connection', ws => acceptComputer(ws, studio))
    await new Promise(done => wss.once('listening', done))
    port = (wss.address() as AddressInfo).port
})

afterEach(async () => {
    for (const computer of open.splice(0)) await computer.close()
    await vi.waitFor(() => expect(liveConnection(studio.id)).toBeNull())
    await forgetComputer(studio.id)
})

async function linkComputer(options: FakeOptions & { exitAfterStart?: { code: number; stderr: string } } = {}): Promise<FakeComputer> {
    await upsertComputer(studio, { allowedPrograms: ['resolve-mcp'] })
    let toServer: Transport | null = null
    let procId = ''
    let seq = 0
    const computer: FakeComputer = await connectFakeComputer(`ws://127.0.0.1:${port}`, {
        capabilities: ['shell', 'mcp'],
        ...options,
        handlers: {
            'mcp.start': async params => {
                procId = params.procId as string
                if (options.exitAfterStart) {
                    setTimeout(() => computer.send({ type: 'event', event: 'mcp.exited', procId, code: options.exitAfterStart!.code, signal: null, stderr: options.exitAfterStart!.stderr }), 10)
                    return { pid: 4242 }
                }
                const mcp = new SdkMcpServer({ name: 'resolve', version: '1.0.0' })
                mcp.registerTool('render_timeline', { description: 'Renders the open timeline', inputSchema: { preset: z.string() } }, async ({ preset }) => ({ content: [{ type: 'text', text: `rendered with ${preset}` }] }))
                const transport: Transport = {
                    start: async () => {},
                    close: async () => {},
                    send: async message => {
                        const line = serializeMessage(message)
                        const half = Math.ceil(line.length / 2)
                        for (const data of [line.slice(0, half), line.slice(half)]) computer.send({ type: 'event', event: 'mcp.output', procId, seq: seq++, data })
                    },
                }
                toServer = transport
                await mcp.connect(transport)
                return { pid: 4242 }
            },
            'mcp.send': params => {
                for (const line of (params.data as string).split('\n').filter(Boolean)) toServer?.onmessage?.(JSON.parse(line))
                return { written: true }
            },
            'mcp.stop': () => ({ stopped: true }),
            ...options.handlers,
        },
    })
    open.push(computer)
    await computer.welcome
    await vi.waitFor(() => expect(liveConnection(studio.id)).not.toBeNull())
    return computer
}

describe('a stdio MCP server on a linked computer', () => {
    it('starts there with only what the server declares, lists its tools and runs one', async () => {
        const computer = await linkComputer()
        const { client, tools } = await openMcpClient(server, spawn)
        expect(tools.map(tool => tool.name)).toEqual(['render_timeline'])
        const result = await client.callTool({ name: 'render_timeline', arguments: { preset: 'YouTube 1080p' } })
        expect(result.content).toEqual([{ type: 'text', text: 'rendered with YouTube 1080p' }])
        expect(computer.requests[0]).toEqual({ method: 'mcp.start', params: expect.objectContaining({ command: 'resolve-mcp', args: ['--project', 'Teaser 2'], env: { RESOLVE_PORT: '9000' } }) })
        expect(computer.requests[0].params).not.toHaveProperty('cwd')
        await client.close()
        await vi.waitFor(() => expect(computer.requests.at(-1)?.method).toBe('mcp.stop'))
    })

    it('reads the capability the computer tells after its welcome', async () => {
        const computer = await linkComputer({ capabilities: ['shell'] })
        await expect(openMcpClient(server, spawn)).rejects.toThrow(/does not run MCP servers: update/)
        computer.status(false, ['shell', 'mcp'])
        await vi.waitFor(() => expect(liveConnection(studio.id)?.offers('mcp')).toBe(true))
        const { client } = await openMcpClient(server, spawn)
        await client.close()
    })

    it('is refused when the computer asks before running the program, and nothing starts', async () => {
        const computer = await linkComputer()
        await expect(openMcpClient({ ...server, command: 'uvx', args: ['resolve-mcp'] }, spawn)).rejects.toThrow(/#studio-pc asks before running this command/)
        await upsertComputer(studio, { unattended: false })
        await expect(openMcpClient(server, spawn)).rejects.toThrow(/without anyone there/)
        expect(computer.requests).toEqual([])
    })

    // RER-1388: an interpreter named by its path waits for its owner's yes to this exact launch, and
    // that yes covers no other argument.
    it('waits for a yes to its exact launch, starts once it is kept, and refuses any other', async () => {
        const launch = { server: 'proton', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true as const }] }
        const proton = { name: 'proton', command: launch.executable, args: launch.args, env: { BRIDGE_PASSWORD: 's3cret' }, headers: {}, runsOn: studio.id, launch }
        const computer = await linkComputer()
        await upsertComputer(studio, { mode: 'ask' })
        const waiting = await openMcpClient(proton, spawn).catch((err: Error) => err)
        expect((waiting as Error).message).toBe('#studio-pc asks before starting proton: its owner says yes to this exact launch on a card in the chat of a coworker that needs its tools.')
        expect(computer.requests).toEqual([])

        await addComputerRule(studio.id, { kind: 'mcp', ...launch })
        const { client } = await openMcpClient(proton, spawn)
        expect(computer.requests[0]).toEqual({ method: 'mcp.start', params: expect.objectContaining({ command: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: { BRIDGE_PASSWORD: 's3cret' } }) })
        await client.close()

        const other = { ...launch, args: ['-c', 'print(1)'] }
        await expect(openMcpClient({ ...proton, args: other.args, launch: other }, spawn)).rejects.toThrow(/asks before starting proton/)
        await upsertComputer(studio, { unattended: false })
        await expect(openMcpClient(proton, spawn)).rejects.toThrow(/without anyone there/)
    })

    it('refuses a secret it would have to write to a file of this machine', async () => {
        await linkComputer()
        await expect(openMcpClient({ ...server, args: ['--key-file', '${file:RESOLVE_KEY}'] }, spawn)).rejects.toThrow(/reads a secret as a file/)
    })

    it('says the computer is offline, or no longer linked', async () => {
        await upsertComputer(studio, { allowedPrograms: ['resolve-mcp'] })
        await expect(openMcpClient(server, spawn)).rejects.toThrow(/#studio-pc was offline/)
        await expect(openMcpClient({ ...server, runsOn: 'gone' }, spawn)).rejects.toThrow(/no longer linked/)
    })

    it('closes the client when the computer drops, or when the server ends', async () => {
        const computer = await linkComputer()
        const { client } = await openMcpClient(server, spawn)
        const closed = new Promise<void>(done => (client.onclose = done))
        await computer.close()
        await closed

        await vi.waitFor(() => expect(liveConnection(studio.id)).toBeNull())
        await linkComputer({ exitAfterStart: { code: 1, stderr: 'DaVinci Resolve is not running\n' } })
        await expect(openMcpClient(server, spawn)).rejects.toThrow(/resolve stopped on #studio-pc \(exit code 1\): DaVinci Resolve is not running/)
    })

    it('stops on the computer a server whose start failed, in case it spawned all the same', async () => {
        const computer = await linkComputer({
            handlers: {
                'mcp.start': () => {
                    throw new Error('no answer in time')
                },
            },
        })
        await expect(openMcpClient(server, spawn)).rejects.toThrow(/resolve could not start on #studio-pc/)
        const started = computer.requests.find(request => request.method === 'mcp.start')
        await vi.waitFor(() => expect(computer.requests).toContainEqual({ method: 'mcp.stop', params: { procId: started?.params.procId } }))
    })

    it('reads the command line the computer policy checks as a shell would', () => {
        expect(remoteCommandLine({ command: 'resolve-mcp', args: ['--project', 'Teaser 2', "it's"] })).toBe(`resolve-mcp --project 'Teaser 2' 'it'\\''s'`)
    })
})
