import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-screen-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

type Grant = { card: string; window: { app: string; title: string | null }; windowId: string | null; approvedAt: number | null }
const granted = vi.hoisted(() => ({ screen: null as Grant | null, kept: new Map<string, Grant>() }))
vi.mock('../../remote/access.js', () => ({
    commandGranted: async () => false,
    screenGranted: async (_ctx: unknown, computer: string) => granted.kept.get(computer) ?? granted.screen,
    keptScreenGrant: (_ctx: unknown, computer: string) => granted.kept.get(computer) ?? null,
    takeUpKeptScreen: (_ctx: unknown, computer: string, grant: Grant) => void granted.kept.set(computer, grant),
}))
const brand = vi.hoisted(() => ({ name: 'Rerun' }))
vi.mock('../../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../brand/brand.js')>()), productName: () => brand.name }))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { WebSocketServer } = await import('ws')
const { readFile, rm, writeFile } = await import('node:fs/promises')
const { acceptComputer } = await import('../../remote/socket.js')
const { forgetComputer } = await import('../../remote/registry.js')
const { addComputerRule, readComputers, upsertComputer } = await import('../../remote/store.js')
const { remoteComputersPath, remoteDir } = await import('../../config/paths.js')
const { connectFakeComputer, FakeRemoteError } = await import('../../remote/__fixtures__/fake-computer.js')
const { endRunScreenSessions, stopScreenSessions, screenCapture } = await import('../../remote/screen-sessions.js')
const { remoteComputerTools } = await import('./remote.js')

type Fake = Awaited<ReturnType<typeof connectFakeComputer>>

const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
let wss: InstanceType<typeof WebSocketServer>
let fake: Fake | null = null
let card = 0

const CHROME = { id: 'w1', app: 'Google Chrome', title: 'ChatGPT', bounds: { x: 100, y: 80, width: 1200, height: 800 } }
const NOTES = { id: 'w2', app: 'Notes', title: 'Video ideas', bounds: { x: 0, y: 0, width: 600, height: 400 } }
const JPEG = Buffer.from('fake-jpeg').toString('base64')

const newCtx = (unattended = false) => ({ agent: { id: 'a1', config: { name: 'Julia' } }, sessionId: 's1', author: { id: 'u1', name: 'Léa' }, turnOrder: 'message-first', provider: 'anthropic', model: 'claude', unattended }) as never

async function run(ctx: unknown, name: string, input: Record<string, unknown>): Promise<unknown> {
    const tool = remoteComputerTools(ctx as never)[name] as { inputSchema: { parse: (v: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<unknown> }
    return tool.execute(tool.inputSchema.parse(input), { toolCallId: 'x', messages: [] })
}

const screenHandlers = (overrides: Partial<Record<string, (params: Record<string, unknown>) => unknown>> = {}) => ({
    'screen.windows': () => ({ windows: [CHROME, NOTES] }),
    'screen.begin': ({ windowId }: Record<string, unknown>) => ({ session: 'sess-1', window: windowId === 'w1' ? CHROME : NOTES }),
    'screen.capture': () => ({ jpegBase64: JPEG, width: 1200, height: 800, scale: 1 }),
    'screen.act': () => ({ done: true }),
    'screen.end': () => ({ ended: true }),
    ...overrides,
})

async function connect(options: Parameters<typeof connectFakeComputer>[1] = {}): Promise<Fake> {
    fake = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, { capabilities: ['shell', 'files', 'jobs', 'screen'], ...options })
    await fake.welcome
    return fake
}

const grant = (window: { app: string; title: string | null } = { app: 'Google Chrome', title: 'ChatGPT' }, windowId: string | null = null) => {
    granted.screen = { card: `card-${++card}`, window, windowId, approvedAt: Date.now() }
}

const { default: sharp } = await import('sharp')
// Grey levels 32 apart: each one is a new view to the screen budget, which forgives 24.
const greyJpeg = async (level: number) => (await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: level, g: level, b: level } } }).jpeg().toBuffer()).toString('base64')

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

describe('request_computer_access for the screen', () => {
    it('finds the window the coworker named and puts it on the card, with no "always"', async () => {
        await connect({ handlers: screenHandlers() })
        const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'Thumbnails', screen: { app: 'Chrome', window: 'chatgpt' } })) as { status: string; card: unknown }
        expect(answer.status).toBe('delivered')
        expect(answer.card).toEqual({ computerId: 'c1', always: null, window: { id: 'w1', app: 'Google Chrome', title: 'ChatGPT' }, lasting: { agentId: 'a1', agentName: 'Julia', routines: true } })
    })

    it('shows no card for a window that is not open, and lists the ones that are', async () => {
        await connect({ handlers: screenHandlers() })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Figma' } })).rejects.toThrow(/no Figma window is open on #studio-pc\. Open windows: Google Chrome \(ChatGPT\), Notes \(Video ideas\)/)
    })

    // RER-1344: told "not open", a Chief of Staff had the app reopened, then quit it and rewrote its settings.
    it('says the Rerun app never offers its own windows, instead of calling it not open', async () => {
        let listed = 0
        await connect({ handlers: screenHandlers({ 'screen.windows': () => (listed++, { windows: [CHROME, NOTES] }) }) })
        for (const app of ['Rerun', 'rerun staging', 'Rerun.app', 'rerun desktop']) {
            await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app } })).rejects.toThrow(/never lets coworkers use its own windows.*do not quit nor reconfigure the app through commands/)
        }
        expect(listed).toBe(0)
    })

    it("refuses the desktop app of an organization, built under the workspace's brand", async () => {
        brand.name = 'Nordlys'
        try {
            let listed = 0
            await connect({ handlers: screenHandlers({ 'screen.windows': () => (listed++, { windows: [CHROME, NOTES] }) }) })
            await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Nordlys' } })).rejects.toThrow(/Nordlys desktop app never lets coworkers use its own windows/)
            expect(listed).toBe(0)
        } finally {
            brand.name = 'Rerun'
        }
    })

    it('still finds a page of Rerun open in a browser', async () => {
        const RERUN_TAB = { ...CHROME, id: 'w3', title: 'Dashboard | Rerun' }
        await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [RERUN_TAB, NOTES] }) }) })
        const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window: 'Rerun' } })) as { status: string }
        expect(answer.status).toBe('delivered')
    })

    it('shows no card when the computer cannot share its screen, or nobody is there to watch', async () => {
        await connect({ capabilities: ['shell', 'files', 'jobs'], handlers: screenHandlers() })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/does not let coworkers use its screen/)
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/nobody is in the chat/)
    })

    it('says why when the screen is locked', async () => {
        await connect({
            handlers: screenHandlers({
                'screen.windows': () => {
                    throw new FakeRemoteError('locked', 'locked')
                },
            }),
        })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/#studio-pc is locked/)
    })

    // RER-1133: "asleep" read as the computer asleep, by someone who saw it online.
    it('says the display is off, not the computer asleep, on the card and on a look', async () => {
        const asleep = () => {
            throw new FakeRemoteError('asleep', 'The screen is asleep.')
        }
        await connect({ handlers: screenHandlers({ 'screen.windows': asleep, 'screen.begin': asleep }) })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/display of #studio-pc is off: the computer is on/)
        grant()
        const refused = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string; message: string }
        expect(refused).toMatchObject({ status: 'refused', reason: 'asleep' })
        expect(refused.message).toMatch(/display of #studio-pc is off: the computer is on/)
    })

    it('shows no card for a Windows window run as administrator', async () => {
        await connect({ facts: { os: 'win' }, handlers: screenHandlers({ 'screen.windows': () => ({ windows: [{ ...NOTES, app: 'Task Manager', title: 'Task Manager', elevated: true }, CHROME] }) }) })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Task Manager' } })).rejects.toThrow(/Task Manager window on #studio-pc runs as administrator/)
    })

    // RER-767: a model that fills every optional field named a made-up window next to its commands,
    // and every card for them was refused.
    it('leaves aside a window named next to commands or paths: the card is for them', async () => {
        const computer = await connect({ facts: { os: 'win', shell: 'powershell' }, handlers: screenHandlers() })
        const command = 'Get-ChildItem -Path "$env:LOCALAPPDATA" -Directory -Recurse -Depth 5'
        for (const screen of [{ app: 'not-used', window: 'not-used' }, { app: ' ', window: ' ' }, { app: 'PowerShell', window: 'Windows PowerShell' }]) {
            const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', commands: [command], cwd: 'C:\\Users\\lea\\Rerun', paths: [], screen })) as { status: string; note?: string; card: { window?: unknown } }
            expect(answer.status).toBe('delivered')
            expect(answer.note).toMatch(/left aside/)
            expect(answer.card.window).toBeUndefined()
        }
        const commandsOnly = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', commands: [command] })) as { note?: string }
        expect(commandsOnly.note).toBeUndefined()
        const byPath = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', commands: [], cwd: '', paths: ['D:\\Saves'], screen: { app: 'Explorer' } })) as { card: { window?: unknown } }
        expect(byPath.card.window).toBeUndefined()
        expect(computer.requests.map(request => request.method)).not.toContain('screen.windows')
    })

    it('asks for something: commands, paths or a window', () => {
        const schema = (remoteComputerTools(newCtx()).request_computer_access as { inputSchema: { safeParse: (v: unknown) => { success: boolean } } }).inputSchema
        expect(schema.safeParse({ computer: 'x', reason: 'y', commands: [], paths: [] }).success).toBe(false)
        expect(schema.safeParse({ computer: 'x', reason: 'y', screen: { app: 'Chrome' } }).success).toBe(true)
    })
})

// RER-1098, RER-1540: an app the user kept for a coworker, for an hour, until tonight or always.
describe('a window kept for longer', () => {
    const kept = (overrides: Partial<{ agentId: string; app: string; title: string; until: string | null }> = {}) => ({ agentId: 'a1', agentName: 'Julia', app: 'Google Chrome', title: 'ChatGPT', until: new Date(Date.now() + 3_600_000).toISOString(), ...overrides })
    const keepWindows = async (grants: ReturnType<typeof kept>[], settings: { unattended?: boolean } = {}) => {
        await upsertComputer(studio, settings)
        for (const grant of grants) await addComputerRule(studio.id, { kind: 'window', agentId: grant.agentId, agentName: grant.agentName, app: grant.app, title: grant.title, until: grant.until })
    }

    it('serves a routine, run after run, without a card', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        await keepWindows([kept()])
        for (const round of [1, 2]) {
            granted.kept.clear()
            const ctx = newCtx(true)
            await expect(run(ctx, 'request_computer_access', { computer: '#studio-pc', reason: 'Check the release', screen: { app: 'Chrome', window: 'chatgpt' } })).rejects.toThrow(/kept Chrome of #studio-pc for you until .*Start now with remote_screen look, without a card/)
            const looked = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
            expect(looked.status, `round ${round}`).toBe('done')
            await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'done', summary: 'Checked' })
            endRunScreenSessions(ctx)
        }
        expect(computer.requests.filter(request => request.method === 'screen.begin').map(request => request.params)).toMatchObject([{ windowId: 'w1' }, { windowId: 'w1' }])
    })

    it('asks again once its time ran out: a card with someone there, a refusal without', async () => {
        await connect({ handlers: screenHandlers() })
        await keepWindows([kept({ until: new Date(Date.now() - 1000).toISOString() })])
        const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })) as { status: string }
        expect(answer.status).toBe('delivered')
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/nobody is in the chat .* kept no such app/)
        const notYet = (await run(newCtx(true), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
        expect(notYet.status).toBe('needs_approval')
    })

    it('covers only the coworker it was kept for, and only that app', async () => {
        await connect({ handlers: screenHandlers() })
        await keepWindows([kept({ agentId: 'someone-else' }), kept({ app: 'Notes', title: 'Video ideas' })])
        const chrome = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })) as { status: string }
        expect(chrome.status).toBe('delivered')
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/nobody is in the chat/)
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Notes' } })).rejects.toThrow(/kept Notes of #studio-pc/)
    })

    it('covers no app whose name holds the one kept', async () => {
        const windows = [
            { ...NOTES, id: 'w3', app: 'Code', title: 'rerun' },
            { ...NOTES, id: 'w4', app: 'Xcode', title: 'Rerun.xcodeproj' },
            { ...NOTES, id: 'w5', app: 'GoodNotes', title: 'Sketches' },
            NOTES,
        ]
        await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows }) }) })
        await keepWindows([kept({ app: 'Code' }), kept({ app: 'Notes' })])
        for (const [app, keptApp] of [['Xcode', null], ['GoodNotes', null], ['Code', 'Code'], ['Notes', 'Notes']] as const) {
            const asked = run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app } })
            if (keptApp) await expect(asked, app).rejects.toThrow(`kept ${keptApp} of #studio-pc`)
            else await expect(asked, app).rejects.toThrow(/kept no such app/)
            granted.kept.clear()
        }
    })

    // RER-1767: the first look of a later run said a yes was needed, the ask said the app was kept,
    // and the coworker stopped between the two.
    it('takes up the kept app on the first look of a chat or a routine, and again once given back', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        await keepWindows([kept()])
        for (const unattended of [false, true]) {
            granted.kept.clear()
            const ctx = newCtx(unattended)
            for (const action of ['look', 'done', 'look'] as const) {
                const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action, summary: 'Checked' })) as { status: string }
                expect(answer.status, `${unattended ? 'routine' : 'chat'}: ${action}`).toBe(action === 'done' ? 'gave_back' : 'done')
            }
            endRunScreenSessions(ctx)
        }
        expect(computer.requests.filter(request => request.method === 'screen.begin').map(request => request.params)).toMatchObject([{ windowId: 'w1' }, { windowId: 'w1' }, { windowId: 'w1' }, { windowId: 'w1' }])
    })

    it('moves to the window of the kept app the ask names, after the first look took the front-most one', async () => {
        const GMAIL = { ...CHROME, id: 'w3', title: 'Gmail' }
        const computer = await connect({
            handlers: screenHandlers({
                'screen.windows': () => ({ windows: [GMAIL, CHROME, NOTES] }),
                'screen.begin': ({ windowId }: Record<string, unknown>) => ({ session: `sess-${windowId}`, window: windowId === 'w3' ? GMAIL : CHROME }),
            }),
        })
        await keepWindows([kept()])
        const ctx = newCtx()
        expect(((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { window: { title: string } }).window.title).toBe('Gmail')
        await expect(run(ctx, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window: 'ChatGPT' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
        const looked = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; window: { title: string } }
        expect(looked).toMatchObject({ status: 'done', window: { title: 'ChatGPT' } })
        expect(computer.requests.filter(request => request.method === 'screen.begin').map(request => request.params)).toMatchObject([{ windowId: 'w3' }, { windowId: 'w1' }])
        expect(computer.requests.filter(request => request.method === 'screen.end').map(request => request.params)).toMatchObject([{ session: 'sess-w3', reason: 'done' }])
        endRunScreenSessions(ctx)
    })

    it('names the kept apps when it cannot tell which one, and says the ask takes one up without a card', async () => {
        const windows = { list: [CHROME, NOTES] }
        const computer = await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: windows.list }) }) })
        await keepWindows([kept(), kept({ app: 'Notes' })])
        for (const open of [[CHROME, NOTES], []]) {
            windows.list = open
            const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; instruction: string }
            expect(answer.status).toBe('needs_approval')
            expect(answer.instruction).toMatch(/kept Chrome and Notes of #studio-pc for you/)
            expect(answer.instruction).toContain('without a card')
            expect(answer.instruction).not.toContain('end your turn')
        }
        expect(computer.requests.some(request => request.method === 'screen.begin')).toBe(false)
    })

    it('does not take a kept window again in the run where the person took the screen back', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        await keepWindows([kept()])
        const routine = newCtx(true)
        await expect(run(routine, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
        await run(routine, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        computer.send({ type: 'event', event: 'screen.ended', session: 'sess-1', reason: 'taken_back' })
        await new Promise(done => setTimeout(done, 50))
        expect(((await run(routine, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).status).toBe('ended')
        await expect(run(routine, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/took the screen of #studio-pc back in this run/)
        expect(((await run(routine, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).status).toBe('needs_approval')
        expect(computer.requests.filter(request => request.method === 'screen.begin')).toHaveLength(1)
        endRunScreenSessions(routine)

        const chat = newCtx()
        await expect(run(chat, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
        await run(chat, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(stopScreenSessions('a1', 's1')).toBe(1)
        expect(((await run(chat, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).status).toBe('ended')
        expect(((await run(chat, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).status).toBe('needs_approval')
        expect(computer.requests.filter(request => request.method === 'screen.begin')).toHaveLength(2)
        const card = (await run(chat, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })) as { status: string; card: { lasting: unknown } }
        expect(card.status).toBe('delivered')
        expect(card.card.lasting).toEqual({ agentId: 'a1', agentName: 'Julia', routines: true })
        endRunScreenSessions(chat)
    })

    // RER-1540: the yes is kept for the app, so a routine still finds it once the title changed.
    it('serves a routine on any window of the app kept, whatever its title now', async () => {
        const OTHER_TAB = { ...CHROME, id: 'w3', title: 'Gmail' }
        const computer = await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [CHROME, NOTES, OTHER_TAB] }) }) })
        await keepWindows([kept()])
        for (const [window, id] of [['chatgpt', 'w1'], ['gmail', 'w3'], ['Inbox', null]] as const) {
            const asked = run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window } })
            if (id) await expect(asked).rejects.toThrow(/kept Chrome of #studio-pc for you/)
            else await expect(asked).rejects.toThrow(/no Chrome window "Inbox" is open on #studio-pc\. Open windows: Google Chrome \(ChatGPT\), Notes \(Video ideas\), Google Chrome \(Gmail\)/)
            if (id) expect(granted.kept.get('studio-pc')?.windowId).toBe(id)
            granted.kept.clear()
        }
        expect(computer.requests.filter(request => request.method === 'screen.begin')).toHaveLength(0)
    })

    it('keeps the app, not the title of the window on the card, and replaces what that coworker kept of it before', async () => {
        await upsertComputer(studio)
        const legacy = [kept({ title: 'ChatGPT' }), kept({ title: 'Gmail' }), kept({ app: 'Notes', title: 'Video ideas' }), kept({ agentId: 'someone-else' })].map((grant, index) => ({ ...grant, id: `old-${index}`, grantedAt: new Date().toISOString() }))
        const file = JSON.parse(await readFile(remoteComputersPath(), 'utf8'))
        file.computers[0].settings.screenGrants = legacy
        await writeFile(remoteComputersPath(), JSON.stringify(file))
        await addComputerRule(studio.id, { kind: 'window', agentId: 'a1', agentName: 'Julia', app: 'Google Chrome', title: 'Docs', until: null })
        const grants = (await readComputers())[0]?.settings.screenGrants ?? []
        expect(grants.map(({ agentId, app, title, until }) => ({ agentId, app, title, until }))).toEqual([
            { agentId: 'a1', app: 'Notes', title: 'Video ideas', until: legacy[2]!.until },
            { agentId: 'someone-else', app: 'Google Chrome', title: 'ChatGPT', until: legacy[3]!.until },
            { agentId: 'a1', app: 'Google Chrome', title: '', until: null },
        ])
    })

    it('leaves a window kept before RER-1540 to that one window', async () => {
        await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [{ ...CHROME, title: 'Gmail' }, NOTES] }) }) })
        await upsertComputer(studio)
        const file = JSON.parse(await readFile(remoteComputersPath(), 'utf8'))
        file.computers[0].settings.screenGrants = [{ ...kept(), id: 'old', grantedAt: new Date().toISOString() }]
        await writeFile(remoteComputersPath(), JSON.stringify(file))
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/nobody is in the chat .* kept no such app/)
        const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })) as { status: string }
        expect(answer.status).toBe('delivered')
    })

    it('waits for a new yes on every window of the app once the person took the screen back in the run', async () => {
        const OTHER_TAB = { ...CHROME, id: 'w3', title: 'Gmail' }
        const computer = await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [CHROME, NOTES, OTHER_TAB] }) }) })
        await keepWindows([kept()])
        const routine = newCtx(true)
        await expect(run(routine, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window: 'chatgpt' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
        await run(routine, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        computer.send({ type: 'event', event: 'screen.ended', session: 'sess-1', reason: 'taken_back' })
        await new Promise(done => setTimeout(done, 50))
        await expect(run(routine, 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window: 'gmail' } })).rejects.toThrow(/took the screen of #studio-pc back in this run/)
        endRunScreenSessions(routine)
        granted.kept.clear()
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome', window: 'gmail' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
    })

    it('stays in the chats of a computer whose owner switched off work without anyone there', async () => {
        await connect({ handlers: screenHandlers() })
        await keepWindows([kept()], { unattended: false })
        await expect(run(newCtx(true), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/only takes work while someone is in the chat/)
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })).rejects.toThrow(/kept Chrome of #studio-pc/)
        const answer = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Notes' } })) as { card: { lasting: unknown } }
        expect(answer.card.lasting).toEqual({ agentId: 'a1', agentName: 'Julia', routines: false })
    })
})

describe('remote_screen', () => {
    it('needs the yes first and touches nothing before it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; instruction: string }
        expect(answer.status).toBe('needs_approval')
        expect(answer.instruction).toContain('screen { app, window }')
        expect(computer.requests).toEqual([])
    })

    it('opens one session on the approved window, then acts in it and answers with a capture of it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        const looked = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as Record<string, unknown>
        expect(looked).toMatchObject({ status: 'done', action: 'look', window: { app: 'Google Chrome', title: 'ChatGPT' }, size: [1200, 800] })
        expect(typeof looked.screenshotId).toBe('string')
        expect(screenCapture(String(looked.capture), 'a1', 's1')?.toString()).toBe('fake-jpeg')
        expect(screenCapture(String(looked.capture), 'a1', 'another conversation')).toBeNull()

        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 640, y: 420, target: 'Generate' })
        expect(computer.requests.map(request => request.method)).toEqual(['screen.windows', 'screen.begin', 'screen.capture', 'screen.act', 'screen.capture'])
        expect(computer.requests[1].params).toMatchObject({ windowId: 'w1', coworker: { id: 'a1', name: 'Julia' } })
        expect(computer.requests[3].params).toMatchObject({ session: 'sess-1', action: { action: 'click', x: 640, y: 420, button: 'left', double: false } })
        endRunScreenSessions(ctx)
    })

    it('refuses keys that would leave the window, without sending them', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'Command+Tab' })) as { status: string; reason: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(computer.requests.some(request => request.method === 'screen.act')).toBe(false)
        endRunScreenSessions(ctx)
    })

    it('reads the keys of a Windows computer: ctrl+arrows type, the Windows key is refused with a hint', async () => {
        const computer = await connect({ facts: { os: 'win' }, handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const word = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'ctrl+left' })) as { status: string }
        expect(word.status).toBe('done')
        const desktop = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'cmd+a' })) as { status: string; reason: string; message: string }
        expect(desktop).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(desktop.message).toContain('on Windows, shortcuts take ctrl')
        const switcher = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'Alt+Tab' })) as { reason: string }
        expect(switcher.reason).toBe('outside_window')
        expect(computer.requests.filter(request => request.method === 'screen.act').map(request => (request.params as { action: unknown }).action)).toEqual([{ action: 'key', keys: 'ctrl+left' }])
        endRunScreenSessions(ctx)
    })

    it('passes on a click outside the window, and lets the coworker aim again', async () => {
        await connect({
            handlers: screenHandlers({
                'screen.act': () => {
                    throw new FakeRemoteError('outside_window', 'That point is outside Google Chrome.')
                },
            }),
        })
        grant()
        const ctx = newCtx()
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 5000, y: 10 })) as { status: string; reason: string; message: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(answer.message).toContain('aim inside it')
        const again = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
        expect(again.status).toBe('done')
        endRunScreenSessions(ctx)
    })

    it('ends the session when the person takes the screen back, and spends the yes', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        computer.send({ type: 'event', event: 'screen.ended', session: 'sess-1', reason: 'taken_back' })
        await new Promise(done => setTimeout(done, 50))
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 1, y: 1 })) as { status: string; reason: string; instruction: string }
        expect(answer).toMatchObject({ status: 'ended', reason: 'taken_back' })
        expect(answer.instruction).toContain('took the screen back')
        const after = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
        expect(after.status).toBe('needs_approval')
    })

    it('stops from the chat: the computer is told, and the next call reads it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(stopScreenSessions('a1', 's1')).toBe(1)
        await new Promise(done => setTimeout(done, 50))
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { session: 'sess-1', reason: 'stopped' } })
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'ended', reason: 'stopped' })
    })

    it('gives the screen back with done', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'done', summary: '3 thumbnails saved' })).toMatchObject({ status: 'gave_back', summary: '3 thumbnails saved' })
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { reason: 'done' } })
    })

    it('says a locked computer once, then stops asking it for the rest of the run', async () => {
        const computer = await connect({
            handlers: screenHandlers({
                'screen.begin': () => {
                    throw new FakeRemoteError('locked', 'The screen is locked.')
                },
            }),
        })
        grant()
        const ctx = newCtx()
        const first = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string; message: string }
        expect(first).toMatchObject({ status: 'refused', reason: 'locked' })
        expect(first.message).toContain('do not retry')
        const sent = computer.requests.length
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toEqual(first)
        expect(computer.requests).toHaveLength(sent)
    })

    it('names the missing macOS permission', async () => {
        await connect({
            handlers: screenHandlers({
                'screen.begin': () => {
                    throw new FakeRemoteError('permission', 'Screen Recording is off for Rerun.')
                },
            }),
        })
        grant()
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { reason: string; message: string }
        expect(answer.reason).toBe('permission')
        expect(answer.message).toContain('Screen Recording is off for Rerun.')
        expect(answer.message).toContain('desktop app on #studio-pc (account, Desktop app tab)')
    })

    it('opens the session on the window the card showed, even once another one of the app is in front', async () => {
        const OTHER_CHROME = { ...CHROME, id: 'w3', title: 'ChatGPT – Images' }
        const computer = await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [OTHER_CHROME, CHROME, NOTES] }) }) })
        grant({ app: 'Google Chrome', title: null }, 'w1')
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(computer.requests[1]).toMatchObject({ method: 'screen.begin', params: { windowId: 'w1' } })
        endRunScreenSessions(ctx)
    })

    it('refuses the session when the window the card showed was closed', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant({ app: 'Google Chrome', title: 'ChatGPT' }, 'w9')
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'window_closed' })
        expect(computer.requests.some(request => request.method === 'screen.begin')).toBe(false)
    })

    it('takes the yes back when Stop was pressed before the session began', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        await new Promise(done => setTimeout(done, 5))
        expect(stopScreenSessions('a1', 's1')).toBe(0)
        const ctx = newCtx()
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'ended', reason: 'stopped' })
        expect(computer.requests).toEqual([])
    })

    it('lets the coworker fix a call it got wrong, without spending a capture', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click' })) as { status: string; reason: string; message: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'invalid' })
        expect(answer.message).toContain('Fix the call and try again.')
        expect(answer.message).not.toContain('do not retry')
        expect(computer.requests.filter(request => request.method === 'screen.capture')).toHaveLength(1)
        expect((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).toMatchObject({ status: 'done' })
        endRunScreenSessions(ctx)
    })

    it('carries a CLI coworker on to a new stretch after 60 captures, the way its own desktop does', async () => {
        let shot = 0
        await connect({ handlers: screenHandlers({ 'screen.capture': async () => ({ jpegBase64: await greyJpeg((shot++ % 8) * 32), width: 320, height: 200, scale: 1 }) }) })
        grant()
        const ctx = { ...(newCtx() as object), provider: 'claude' } as never
        try {
            const answers: { status: string; reason?: string; message?: string }[] = []
            for (let i = 0; i < 61; i++) answers.push((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason?: string; message?: string })
            expect(answers.slice(0, 60).every(answer => answer.status === 'done')).toBe(true)
            expect(answers[60]).toMatchObject({ status: 'refused', reason: 'carry-on' })
            expect(answers[60].message).toContain('the 60 screenshots of this stretch')
        } finally {
            endRunScreenSessions(ctx)
        }
    })

    it('stops a coworker going in circles on a window that never changes', async () => {
        await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        const answers: { status: string; reason?: string }[] = []
        for (let i = 0; i < 13; i++) answers.push((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason?: string })
        expect(answers.slice(0, 12).every(answer => answer.status === 'done')).toBe(true)
        expect(answers[12]).toMatchObject({ status: 'refused', reason: 'stuck' })
        endRunScreenSessions(ctx)
    })

    it('ends what the run still drives when the run is over', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        endRunScreenSessions(ctx)
        await new Promise(done => setTimeout(done, 50))
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { session: 'sess-1', reason: 'done' } })
    })
})
