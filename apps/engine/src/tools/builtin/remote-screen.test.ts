import { vi } from 'vitest'

vi.mock('../../remote/access.js', () => import('../../remote/__fixtures__/screen-grants.js'))
const brand = vi.hoisted(() => ({ name: 'Rerun' }))
vi.mock('../../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../brand/brand.js')>()), productName: () => brand.name }))

const { CHROME, NOTES, connect, newCtx, run, screenHandlers, studio } = await import('../../remote/__fixtures__/screen-bench.js')
const { describe, expect, it } = await import('vitest')
const { readFile, writeFile } = await import('node:fs/promises')
const { grant, granted } = await import('../../remote/__fixtures__/screen-grants.js')
const { FakeRemoteError } = await import('../../remote/__fixtures__/fake-computer.js')
const { addComputerRule, readComputers, upsertComputer } = await import('../../remote/store.js')
const { remoteComputersPath } = await import('../../config/paths.js')
const { endRunScreenSessions, stopScreenSessions } = await import('../../remote/screen-sessions.js')
const { remoteComputerTools } = await import('./remote.js')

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

    it('says a window not listed in a Wayland session may run on Wayland, instead of telling to open it', async () => {
        await connect({ facts: { os: 'linux' }, handlers: screenHandlers({ 'screen.windows': () => ({ windows: [NOTES], wayland: true }) }) })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Google Chrome' } })).rejects.toThrow(/no Google Chrome window is open on #studio-pc\. Open windows: Notes \(Video ideas\)\. #studio-pc runs Linux in a Wayland session, where only the windows of X11 apps can be used/)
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

    // RER-1694: told "not open", the user had moved Audials to a second desktop for the coworker.
    it('says a Windows window is on another desktop, and prefers the one on screen', async () => {
        const AWAY = { ...NOTES, id: 'w5', app: 'Audials', title: 'Audials One', otherDesktop: true }
        await connect({ facts: { os: 'win' }, handlers: screenHandlers({ 'screen.windows': () => ({ windows: [AWAY, CHROME, { ...CHROME, id: 'w6', title: 'Gmail', otherDesktop: true }] }) }) })
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Audials' } })).rejects.toThrow(/Audials window on #studio-pc is on another desktop of Windows.*move it to the desktop they are on/)
        const onScreen = (await run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Chrome' } })) as { card: { window: { id: string } } }
        expect(onScreen.card.window.id).toBe('w1')
        await expect(run(newCtx(), 'request_computer_access', { computer: '#studio-pc', reason: 'x', screen: { app: 'Figma' } })).rejects.toThrow(/Open windows: Audials \(Audials One\) on another desktop, Google Chrome \(ChatGPT\), Google Chrome \(Gmail\) on another desktop/)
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
