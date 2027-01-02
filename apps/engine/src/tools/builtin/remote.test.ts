import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-tools-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const granted = vi.hoisted(() => ({ commands: new Set<string>() }))
vi.mock('../../remote/access.js', () => ({ commandGranted: async (_ctx: unknown, computer: string, command: string) => granted.commands.has(`${computer}:${command}`), screenGranted: async () => null }))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { WebSocketServer } = await import('ws')
const { rm } = await import('node:fs/promises')
const { acceptComputer } = await import('../../remote/socket.js')
const { forgetComputer, liveConnection } = await import('../../remote/registry.js')
const { upsertComputer } = await import('../../remote/store.js')
const { remoteDir } = await import('../../config/paths.js')
const { connectFakeComputer, FakeRemoteError } = await import('../../remote/__fixtures__/fake-computer.js')
const { remoteComputerTools } = await import('./remote.js')

type Fake = Awaited<ReturnType<typeof connectFakeComputer>>

const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
let wss: InstanceType<typeof WebSocketServer>
let fake: Fake | null = null

const ctx = (abortSignal?: AbortSignal, unattended = false) => ({ agent: { id: 'a1' }, sessionId: 's1', author: { id: 'u1', name: 'Claire' }, turnOrder: 'message-first', abortSignal, unattended }) as never

async function run(name: string, input: Record<string, unknown>, abortSignal?: AbortSignal, unattended = false): Promise<unknown> {
    const tools = remoteComputerTools(ctx(abortSignal, unattended))
    const tool = tools[name] as { inputSchema: { parse: (v: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<unknown> }
    return tool.execute((tool.inputSchema as unknown as { parse: (v: unknown) => unknown }).parse(input), { toolCallId: 'x', messages: [] })
}

async function connect(options: Parameters<typeof connectFakeComputer>[1] = {}): Promise<Fake> {
    fake = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, options)
    await fake.welcome
    return fake
}

beforeEach(async () => {
    await rm(remoteDir(), { recursive: true, force: true })
    granted.commands.clear()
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

const ran = (command: string, extra: Record<string, unknown> = {}) => ({ exitCode: 0, stdout: `ran ${command}\n`, stderr: '', truncated: false, timedOut: false, durationMs: 1234, ...extra })

// The cap of registry.test.ts never sees these: its runs have no computer linked, so the family is not built.
describe('the descriptions of the remote tools', () => {
    it('stay within what the OpenAI chat API accepts, with the longer card timing of a message-first model', () => {
        for (const [name, t] of Object.entries(remoteComputerTools(ctx()))) expect((t.description ?? '').length, name).toBeLessThanOrEqual(1_024)
    })
})

describe('remote_computers', () => {
    it('lists each computer with what the coworker needs to pick one', async () => {
        await connect({ facts: { gpus: ['NVIDIA RTX 4090'], memoryBytes: 64 * 1024 ** 3 } })
        await upsertComputer({ id: 'c2', handle: 'laptop', name: 'Laptop' })
        const { computers } = (await run('remote_computers', {})) as { computers: Record<string, unknown>[] }
        expect(computers[0]).toMatchObject({ computer: '#studio-pc', status: 'online', os: 'macOS 15.1', shell: 'zsh', workingFolder: '/Users/claire/Rerun', gpus: ['NVIDIA RTX 4090'], memoryGB: 64, offers: ['shell', 'files', 'jobs'] })
        expect(computers[1]).toMatchObject({ computer: '#laptop', status: 'offline' })
        await forgetComputer('c2')
    })
})

describe('remote_exec', () => {
    it('asks for the yes first, and runs nothing before it', async () => {
        const computer = await connect({ handlers: { 'exec.run': ({ command }) => ran(String(command)) } })
        const answer = (await run('remote_exec', { computer: '#studio-pc', command: 'ffmpeg -version' })) as { status: string; instruction: string }
        expect(answer.status).toBe('needs_approval')
        expect(answer.instruction).toContain('request_computer_access')
        expect(computer.requests).toEqual([])
    })

    it('runs an approved command there, as the person who asked, and reads back what it printed', async () => {
        const computer = await connect({ handlers: { 'exec.run': ({ command }) => ran(String(command), { stderr: 'warning' }) } })
        granted.commands.add('studio-pc:ffmpeg -version')
        const text = (await run('remote_exec', { computer: 'studio-pc', command: 'ffmpeg -version', cwd: 'Rushes', timeoutSeconds: 30 })) as string
        expect(text).toBe('#studio-pc · exit 0 · 1.2 s\nran ffmpeg -version\n\n[stderr]\nwarning')
        expect(computer.requests[0]).toMatchObject({ method: 'exec.run', params: { command: 'ffmpeg -version', cwd: 'Rushes', timeoutMs: 30_000, author: 'Claire' } })
    })

    it('says when a command timed out or its output was trimmed', async () => {
        await connect({ handlers: { 'exec.run': () => ran('x', { timedOut: true, exitCode: null, truncated: true, stdout: '' }) } })
        granted.commands.add('studio-pc:make')
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'make', timeoutSeconds: 5 })).toBe('Timed out after 5 s and was stopped on #studio-pc · output trimmed in the middle\n(no output)')
    })

    it('turns an MCP tool Codex could not get approved on the computer into a card to ask in the chat', async () => {
        const stderr = 'mcp: leadocean/search_companies started\nmcp: leadocean/search_companies (failed)\nMCP tool call requires approval, but approval policy is never'
        await connect({ handlers: { 'exec.run': () => ran('x', { stdout: "The call didn't run.\n", stderr }) } })
        granted.commands.add('studio-pc:codex exec "Find bakeries"')
        const text = (await run('remote_exec', { computer: '#studio-pc', command: 'codex exec "Find bakeries"' })) as string
        expect(text).toContain('[stderr]\nmcp: leadocean/search_companies started')
        expect(text).toContain('call request_computer_access with computer "#studio-pc"')
        expect(text).toContain('-c mcp_servers.leadocean.tools.search_companies.approval_mode=approve')
    })

    it('never sends what raises privileges or wipes a disk, approved or not', async () => {
        const computer = await connect({ protocol: { min: 1, max: 5 } })
        granted.commands.add('studio-pc:sudo rm -rf /tmp/x')
        granted.commands.add('studio-pc:doas ls')
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'sudo rm -rf /tmp/x' })).toMatch(/^Not run: it runs sudo, which this computer allows only once its owner switches on Admin commands in This computer/)
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'doas ls' })).toMatch(/^Not run: it asks for administrator rights/)
        expect(computer.requests).toEqual([])
    })

    it('names the computers it knows when asked for one it does not, and says when there is none', async () => {
        expect(await run('remote_exec', { computer: '#nope', command: 'ls' })).toBe('No computer is called #nope. The linked ones: #studio-pc.')
        await forgetComputer('c1')
        expect(await run('remote_exec', { computer: '#nope', command: 'ls' })).toMatch(/^No computer is linked/)
    })

    it('runs nothing on a computer that is offline or paused, and says so', async () => {
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls' })).toMatch(/^#studio-pc is offline/)
        const computer = await connect({ paused: true })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls' })).toMatch(/^#studio-pc is paused by its owner/)
        expect(computer.requests).toEqual([])
    })

    it('reads a refusal of the computer back to the coworker', async () => {
        await connect({
            handlers: {
                'exec.run': () => {
                    throw new FakeRemoteError('not_found', 'No folder at /x on this computer.')
                },
            },
        })
        granted.commands.add('studio-pc:ls')
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls', cwd: '/x' })).toBe('No folder at /x on this computer.')
    })

    it('says the command may have run when the computer drops in the middle', async () => {
        const computer = await connect({ handlers: { 'exec.run': () => new Promise(() => {}) } })
        granted.commands.add('studio-pc:sleep 100')
        const running = run('remote_exec', { computer: '#studio-pc', command: 'sleep 100' })
        await vi.waitFor(() => expect(computer.requests).toHaveLength(1))
        computer.ws.terminate()
        expect(await running).toMatch(/went offline before it answered/)
    })

    it('stops the command on the computer when the run is stopped', async () => {
        const computer = await connect({ handlers: { 'exec.run': () => new Promise(() => {}), 'exec.cancel': () => ({ cancelled: true }) } })
        granted.commands.add('studio-pc:sleep 100')
        const abort = new AbortController()
        const running = run('remote_exec', { computer: '#studio-pc', command: 'sleep 100' }, abort.signal)
        await vi.waitFor(() => expect(computer.requests).toHaveLength(1))
        abort.abort()
        await expect(running).rejects.toMatchObject({ code: 'cancelled' })
        await vi.waitFor(() => expect(computer.requests.map(request => request.method)).toEqual(['exec.run', 'exec.cancel']))
        expect(computer.requests[1].params).toEqual({ execId: computer.requests[0].params.execId })
        expect(liveConnection('c1')).not.toBeNull()
    })
})

describe('the rules of the computer', () => {
    const handlers = { 'exec.run': ({ command }: Record<string, unknown>) => ran(String(command)) }

    it('runs a program the owner always allowed without a card, and asks for any other', async () => {
        await upsertComputer(studio, { allowedPrograms: ['ffmpeg', 'ffprobe'] })
        const computer = await connect({ handlers })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffprobe a.mov | ffmpeg -i - b.mp4' })).toMatch(/^#studio-pc · exit 0/)
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffprobe a.mov | python3 x.py' })).toMatchObject({ status: 'needs_approval' })
        expect(computer.requests).toHaveLength(1)
    })

    it('asks every time for a command that hides what it runs, and says why', async () => {
        await upsertComputer(studio, { allowedPrograms: ['bash', 'ffmpeg'] })
        await connect({ handlers })
        const answer = (await run('remote_exec', { computer: '#studio-pc', command: 'bash -c "ffmpeg -i a b"' })) as { instruction: string }
        expect(answer.instruction).toContain('asks every time')
    })

    it('asks for every command on "ask every time", and for none on "full access"', async () => {
        await upsertComputer(studio, { mode: 'ask', allowedPrograms: ['ffmpeg'] })
        const computer = await connect({ handlers, protocol: { min: 1, max: 5 } })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffmpeg -version' })).toMatchObject({ status: 'needs_approval' })
        await upsertComputer(studio, { mode: 'full' })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'bash -c "make"' })).toMatch(/^#studio-pc · exit 0/)
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'sudo make install' })).toMatch(/^Not run: it runs sudo/)
        expect(computer.requests).toHaveLength(1)
    })

    it('asks for a sudo command each time where the owner switched on Admin commands, and runs it once approved', async () => {
        const computer = await connect({ handlers, capabilities: ['shell', 'files', 'jobs', 'admin'] })
        const answer = (await run('remote_exec', { computer: '#studio-pc', command: 'sudo apt update' })) as { status: string; instruction: string }
        expect(answer).toMatchObject({ status: 'needs_approval' })
        expect(answer.instruction).toContain('asks every time')
        expect(computer.requests).toEqual([])
        granted.commands.add('studio-pc:sudo apt update')
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'sudo apt update' })).toBe('#studio-pc · exit 0 · 1.2 s\nran sudo apt update\n')
        expect(computer.requests.map(request => request.params.command)).toEqual(['sudo apt update'])
    })

    // RER-2121: the person who linked the computer may turn Admin commands on from elsewhere.
    describe('on a computer whose owner can turn Admin commands on from elsewhere', () => {
        const SUDO = 'sudo xcodebuild -license accept'
        const exec = () => run('remote_exec', { computer: '#studio-pc', command: SUDO })
        const ask = (commands = [SUDO]) => run('request_computer_access', { computer: '#studio-pc', reason: 'Accept the license', commands })

        it.each(['ask', 'remember', 'full'] as const)('sends a sudo command to a card that asks for them, in mode %s', async mode => {
            await upsertComputer(studio, { mode })
            const computer = await connect({ handlers })
            expect(await exec()).toMatchObject({ status: 'needs_approval', instruction: expect.stringContaining('has not turned on Admin commands') })
            expect(await ask()).toMatchObject({ card: { computerId: 'c1', always: null, admin: true } })
            expect(computer.requests).toEqual([])
        })

        it('runs it after the yes, once the computer itself says they are on', async () => {
            granted.commands.add(`studio-pc:${SUDO}`)
            const computer = await connect({ handlers: { ...handlers, 'admin.sync': () => ({ on: true }) } })
            expect(await exec()).toContain(`ran ${SUDO}`)
            expect(computer.requests.map(request => request.method)).toEqual(['admin.sync', 'exec.run'])
        })

        it('runs nothing after a yes that turned nothing on, and asks no second time', async () => {
            granted.commands.add(`studio-pc:${SUDO}`)
            const computer = await connect({ handlers: { ...handlers, 'admin.sync': () => ({ on: false }) } })
            expect(await exec()).toMatch(/^Not run: Admin commands are still off on #studio-pc/)
            await expect(ask()).rejects.toThrow(/^Not asked: this command already has a yes/)
            expect(computer.requests.map(request => request.method)).toEqual(['admin.sync'])
        })

        it('refuses outright, without a card, where the computer cannot lend sudo', async () => {
            const computer = await connect({ handlers, facts: { adminSupported: false } })
            expect(await exec()).toMatch(/^Not run: it runs sudo, which this computer cannot lend/)
            expect(((await ask()) as { card: Record<string, unknown> }).card).not.toHaveProperty('admin')
            expect(computer.requests).toEqual([])
        })

        it('still refuses outright what no yes can lift, and leaves an ordinary command its own card', async () => {
            await connect({ handlers })
            expect(await run('remote_exec', { computer: '#studio-pc', command: 'sudo reboot' })).toMatch(/^Not run: .*wipe a disk/)
            const card = (await ask(['make'])) as { card: Record<string, unknown> }
            expect(card.card).not.toHaveProperty('admin')
        })
    })

    it('runs a sudo command without a card on "full access" where the owner switched on Admin commands', async () => {
        await upsertComputer(studio, { mode: 'full' })
        const computer = await connect({ handlers, capabilities: ['shell', 'files', 'jobs', 'admin'] })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'sudo systemctl restart nginx' })).toMatch(/^#studio-pc · exit 0/)
        expect(computer.requests).toHaveLength(1)
    })

    it('takes no work without someone in the chat when its owner said so', async () => {
        await upsertComputer(studio, { allowedPrograms: ['ffmpeg'], unattended: false })
        const computer = await connect({ handlers })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffmpeg -version' }, undefined, true)).toMatch(/only takes work while someone is in the chat/)
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffmpeg -version' })).toMatch(/^#studio-pc · exit 0/)
        await upsertComputer(studio, { unattended: true })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ffmpeg -version' }, undefined, true)).toMatch(/^#studio-pc · exit 0/)
        expect(computer.requests).toHaveLength(2)
    })
})

describe('"Always asks" for a coworker with a mode of its own', () => {
    const handlers = { 'exec.run': ({ command }: Record<string, unknown>) => ran(String(command)) }
    const own = (mode: 'remember' | 'full', askAlways: string[]) => upsertComputer(studio, { mode: 'ask', coworkers: [{ agentId: 'a1', mode, expiresAt: null }], askAlways })

    it('asks for a command run in one of its folders, in full access, until a yes covers it', async () => {
        await own('full', ['/Volumes/Clients'])
        const computer = await connect({ handlers })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls', cwd: '/Volumes/Clients/acme' })).toMatchObject({ status: 'needs_approval' })
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls', cwd: '/Volumes/Rushes' })).toMatch(/^#studio-pc · exit 0/)
        granted.commands.add('studio-pc:ls')
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'ls', cwd: '/Volumes/Clients/acme' })).toMatch(/^#studio-pc · exit 0/)
        expect(computer.requests).toHaveLength(2)
    })

    it('tells the coworker in full access that Always asks holds back a script, and which program', async () => {
        await own('full', ['rm', '~/.ssh'])
        const computer = await connect({ handlers })
        const answer = (await run('remote_exec', { computer: '#studio-pc', command: 'bash -c "echo ok"' })) as { status: string; instruction: string }
        expect(answer.status).toBe('needs_approval')
        expect(answer.instruction).toContain('its owner listed rm under Always asks')
        expect(answer.instruction).toContain('a variable assigned before the program')
        expect(answer.instruction).toContain('a short reason that tells the user it waits for their yes because rm is under Always asks in the settings of #studio-pc')
        await own('full', ['~/.ssh'])
        expect(await run('remote_exec', { computer: '#studio-pc', command: 'bash -c "echo ok"' })).toMatch(/^#studio-pc · exit 0/)
        expect(computer.requests).toHaveLength(1)
    })

    it('shows the card for a command in one of its folders, rather than saying it needs none', async () => {
        await own('full', ['/Volumes/Clients'])
        await connect()
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['ls'], cwd: '/Volumes/Clients' })) as { status: string }).status).toBe('delivered')
    })

    it('offers no "always" for what it holds back', async () => {
        await own('remember', ['git', '/Volumes/Clients'])
        await connect()
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['git push'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['/Volumes/Clients/acme/a.pdf'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['ffmpeg -version'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: { rule: 'program', value: 'ffmpeg', interpreter: false } })
    })
})

describe('request_computer_access', () => {
    it('is a card:it hands back the delivery note and what "Always allow" would keep there', async () => {
        await connect()
        const result = (await run('request_computer_access', { computer: '#studio-pc', reason: 'Encode', commands: ['ffmpeg -i a.mov a.mp4'] })) as { status: string; card: unknown }
        expect(result.status).toBe('delivered')
        expect(result.card).toEqual({ computerId: 'c1', always: { rule: 'program', value: 'ffmpeg', interpreter: false } })
        const byPath = (await run('request_computer_access', { computer: '#studio-pc', reason: 'Encode', commands: ['/usr/local/bin/ffmpeg -i a.mov a.mp4'] })) as { card: unknown }
        expect(byPath.card).toEqual({ computerId: 'c1', always: null })
    })

    it('offers to keep the folder of files outside the allowed ones, never a place where secrets live', async () => {
        await connect()
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['/Volumes/Rushes/day2.mov', '/Volumes/Rushes/day3.mov'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: { rule: 'folder', value: '/Volumes/Rushes', interpreter: false } })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['~/.ssh/config'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['/a/x', '/b/y'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
    })

    it('offers no "always" where the owner keeps no rules, for an opaque command, or for an unknown computer', async () => {
        await upsertComputer(studio, { mode: 'ask' })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['ffmpeg -version'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
        await upsertComputer(studio, { mode: 'remember' })
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['sh -c ls'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: null })
        expect(((await run('request_computer_access', { computer: '#nope', reason: 'x', commands: ['ls'] })) as { card: unknown }).card).toEqual({ computerId: null, always: null })
    })

    // RER-729: a Windows computer in full access got seven cards for a folder on a mounted drive,
    // none of them needed, none able to offer "Always allow".
    it('shows no card for what the computer already lets through, and still asks where secrets live', async () => {
        const windows = { os: 'win' as const, shell: 'powershell', homeDir: 'C:\\Users\\claire', workDir: 'C:\\Users\\claire\\Rerun' }
        const contracts = 'T:\\Pro\\Office\\0. Signed contracts'
        await upsertComputer(studio, { mode: 'full' })
        await connect({ facts: windows })
        await expect(run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: [contracts] })).rejects.toThrow(/^Not asked: #studio-pc has full access/)
        await expect(run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: [`Get-ChildItem -LiteralPath '${contracts}' -Name | Select-Object -First 5`] })).rejects.toThrow(/^Not asked/)
        const secrets = (await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['~/.ssh/config'] })) as { status: string }
        expect(secrets.status).toBe('delivered')

        await upsertComputer(studio, { mode: 'remember', allowedFolders: ['T:\\Pro'], allowedPrograms: ['get-childitem'] })
        await expect(run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: [contracts] })).rejects.toThrow(/^Not asked: #studio-pc already lets/)
        await expect(run('request_computer_access', { computer: '#studio-pc', reason: 'x', commands: ['Get-ChildItem -Name'] })).rejects.toThrow(/^Not asked/)
        expect(((await run('request_computer_access', { computer: '#studio-pc', reason: 'x', paths: ['D:\\Rushes\\day2.mov'] })) as { card: unknown }).card).toEqual({ computerId: 'c1', always: { rule: 'folder', value: 'D:\\Rushes', interpreter: false } })
    })
})

// RER-1388: the card that asks to start one MCP server on its computer shows the launch the engine
// built from the server as declared, never a secret, and only where a yes would change something.
describe('request_computer_access for an MCP server', () => {
    const proton = { name: 'proton-diag', command: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: { BRIDGE_PASSWORD: '${BRIDGE_PASSWORD}', BRIDGE_HOST: '127.0.0.1' }, headers: {}, runsOn: 'c1' }
    const withServers = (mcpServers: unknown[]) => ({ agent: { id: 'a1', config: { mcpServers }, env: { BRIDGE_PASSWORD: 's3cret' } }, sessionId: 's1', author: { id: 'u1', name: 'Claire' }, turnOrder: 'message-first', unattended: false }) as never

    async function ask(input: Record<string, unknown>, mcpServers: unknown[] = [proton]): Promise<{ card: unknown; note?: string }> {
        const tool = remoteComputerTools(withServers(mcpServers)).request_computer_access as unknown as { inputSchema: { parse: (v: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<{ card: unknown; note?: string }> }
        return tool.execute(tool.inputSchema.parse(input), { toolCallId: 'x', messages: [] })
    }

    it('shows the exact launch, with the secret named and never its value, alone on its card', async () => {
        await upsertComputer(studio, { mode: 'ask' })
        await connect({ capabilities: ['shell', 'mcp'] })
        const result = await ask({ computer: '#studio-pc', reason: 'Diagnose the bridge', mcp: 'proton-diag', commands: ['ls'] })
        expect(result.card).toEqual({
            computerId: 'c1',
            always: null,
            mcpLaunch: { server: 'proton-diag', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true }, { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' }] },
        })
        expect(result.note).toMatch(/Only the MCP server is on this card/)
        expect(JSON.stringify(result)).not.toContain('s3cret')
    })

    it('is not asked where a yes would change nothing, or for a server it does not have there', async () => {
        await upsertComputer(studio, { mode: 'full' })
        await connect({ capabilities: ['shell', 'mcp'] })
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' })).rejects.toThrow(/^Not asked: #studio-pc already lets proton-diag start/)
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'resolve' })).rejects.toThrow(/no MCP server named "resolve"/)
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' }, [{ ...proton, runsOn: undefined }])).rejects.toThrow(/is not a command that starts on #studio-pc/)
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' }, [{ ...proton, args: ['--key', '${file:KEY}'] }])).rejects.toThrow(/reads a secret as a file/)
        await upsertComputer(studio, { mode: 'ask' })
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' }, [{ ...proton, command: '${PYTHON_BIN}' }])).rejects.toThrow(/starts a program read from a variable/)
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' }, [{ ...proton, args: ['x'.repeat(5000)] }])).rejects.toThrow(/too long to show on a card/)
        await upsertComputer(studio, { mode: 'ask', unattended: false })
        await expect(ask({ computer: '#studio-pc', reason: 'x', mcp: 'proton-diag' })).rejects.toThrow(/only takes work while someone is in a chat/)
    })
})
