import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-mac-apps-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const granted = vi.hoisted(() => ({ commands: new Set<string>() }))
vi.mock('../../remote/access.js', () => ({ commandGranted: async (_ctx: unknown, computer: string, command: string) => granted.commands.has(`${computer}:${command}`) }))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { WebSocketServer } = await import('ws')
const { rm } = await import('node:fs/promises')
const { analyzeCommand } = await import('@rerun/contracts')
const { acceptComputer } = await import('../../remote/socket.js')
const { forgetComputer, listComputerViews } = await import('../../remote/registry.js')
const { upsertComputer } = await import('../../remote/store.js')
const { remoteDir } = await import('../../config/paths.js')
const { connectFakeComputer, FakeRemoteError } = await import('../../remote/__fixtures__/fake-computer.js')
const { macAppApprovalLine, macAppCallOf, remoteMacAppTools } = await import('./remote-mac-apps.js')
const { remoteComputersNote } = await import('../../agents/remote-computers-note.js')

type Fake = Awaited<ReturnType<typeof connectFakeComputer>>

const studio = { id: 'c1', handle: 'studio-mac', name: 'Studio Mac' }
let wss: InstanceType<typeof WebSocketServer>
let fake: Fake | null = null

const ctx = (unattended = false) => ({ agent: { id: 'a1' }, sessionId: 's1', author: { id: 'u1', name: 'Claire' }, turnOrder: 'message-first', unattended }) as never

async function run(input: Record<string, unknown>, unattended = false): Promise<unknown> {
    const tool = remoteMacAppTools(ctx(unattended)).remote_mac_app as unknown as { inputSchema: { parse: (v: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<unknown> }
    return tool.execute(tool.inputSchema.parse(input), { toolCallId: 'x', messages: [] })
}

// The Mac says what it lends once the welcome told it the engine speaks the `apps` protocol.
async function connect(apps: string[], handler: (params: Record<string, unknown>) => unknown = () => ({ data: { items: [] } })): Promise<Fake> {
    fake = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, { handlers: { 'apps.call': handler } })
    await fake.welcome
    fake.send({ type: 'event', event: 'status', paused: false, capabilities: ['shell', 'files', 'jobs', ...(apps.length ? ['apps'] : [])], apps })
    await vi.waitFor(async () => expect((await listComputerViews())[0]?.capabilities.includes('apps')).toBe(apps.length > 0))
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

describe('the line a write is approved as', () => {
    it('reads as one plain program the owner can always allow, and stays the same for the same call', () => {
        const call = { action: 'messages.send', to: '+1 555 0100', text: "It's $20 `now`, eval $(rm)" } as const
        const line = macAppApprovalLine(call)
        expect(line).toMatch(/^apple-messages send --to '\+1 555 0100' --text '.*' --sha [0-9a-f]{12}$/)
        expect(analyzeCommand(line)).toEqual({ programs: ['apple-messages'], opaque: false, interpreter: false })
        expect(macAppApprovalLine(call)).toBe(line)
        expect(macAppApprovalLine({ ...call, text: 'Something else' })).not.toBe(line)
    })

    it('leaves the defaults out and keeps a plain call free of a digest', () => {
        expect(macAppApprovalLine({ action: 'reminders.create', title: 'Buy milk', list: 'Groceries' })).toBe("apple-reminders create --title 'Buy milk' --list 'Groceries'")
        expect(macAppApprovalLine({ action: 'calendar.create', title: 'Dentist', start: '2026-12-20T10:00:00+01:00', end: '2026-12-20T11:00:00+01:00', allDay: false })).toBe("apple-calendar create --title 'Dentist' --start '2026-12-20T10:00:00+01:00' --end '2026-12-20T11:00:00+01:00'")
    })

    it('turns the flat input into the call the Mac reads, or says what is missing', () => {
        expect(macAppCallOf({ computer: '#m', action: 'mail.draft', to: 'a@b.co, c@d.co', subject: 'Hi', body: 'Hello' })).toEqual({ call: { action: 'mail.draft', to: ['a@b.co', 'c@d.co'], subject: 'Hi', body: 'Hello' } })
        expect(macAppCallOf({ computer: '#m', action: 'calendar.events', start: '2026-12-20T00:00:00Z', end: '2026-12-21T00:00:00Z' })).toEqual({ call: { action: 'calendar.events', from: '2026-12-20T00:00:00Z', to: '2026-12-21T00:00:00Z', limit: 50 } })
        expect(macAppCallOf({ computer: '#m', action: 'messages.send', to: '+1' })).toEqual({ error: expect.stringContaining('text') })
    })
})

describe('remote_mac_app', () => {
    it('reads an app the owner turned on at once, as the person who asked', async () => {
        const mac = await connect(['reminders'], () => ({ data: { items: [{ id: 'r1', title: 'Buy milk' }] } }))
        expect(await run({ computer: '#studio-mac', action: 'reminders.list' })).toBe('#studio-mac · Reminders · reminders.list\n{"items":[{"id":"r1","title":"Buy milk"}]}')
        expect(mac.requests).toEqual([{ method: 'apps.call', params: { call: { action: 'reminders.list', includeCompleted: false, limit: 50 }, author: 'Claire' } }])
    })

    it('asks for the yes before a write, then runs the approved one', async () => {
        const mac = await connect(['messages'], () => ({ data: { sent: true, service: 'iMessage' } }))
        const input = { computer: '#studio-mac', action: 'messages.send', to: '+15550100', text: 'On my way' }
        const answer = (await run(input)) as { status: string; instruction: string }
        expect(answer.status).toBe('needs_approval')
        expect(answer.instruction).toContain(`commands ["apple-messages send --to '+15550100' --text 'On my way'"]`)
        expect(mac.requests).toEqual([])
        granted.commands.add("studio-mac:apple-messages send --to '+15550100' --text 'On my way'")
        expect(await run(input)).toBe('#studio-mac · Messages · messages.send\n{"sent":true,"service":"iMessage"}')
    })

    it('writes without a card on a Mac in full access, and with one the owner always allowed', async () => {
        await upsertComputer(studio, { mode: 'full' })
        await connect(['reminders'], () => ({ data: { item: { id: 'r2' } } }))
        expect(await run({ computer: '#studio-mac', action: 'reminders.create', title: 'Call the bank' })).toContain('reminders.create')
        await upsertComputer(studio, { mode: 'remember', allowedPrograms: ['apple-reminders'] })
        expect(await run({ computer: '#studio-mac', action: 'reminders.complete', id: 'r2' })).toContain('reminders.complete')
    })

    it('sends a text that names sudo or reboot: it is a message, not a command', async () => {
        await upsertComputer(studio, { mode: 'full' })
        const mac = await connect(['messages'], () => ({ data: { sent: true } }))
        expect(await run({ computer: '#studio-mac', action: 'messages.send', to: '+15550100', text: 'Run sudo apt update; reboot' })).toContain('messages.send')
        expect(mac.requests).toHaveLength(1)
    })

    it('says which app is off, and that a Mac without the apps needs its owner', async () => {
        await connect(['reminders'])
        expect(await run({ computer: '#studio-mac', action: 'notes.search' })).toMatch(/^Notes is off on #studio-mac: its owner turns it on in the Rerun desktop app \(My account › This computer\)/)
        await fake!.close()
        await connect([])
        expect(await run({ computer: '#studio-mac', action: 'reminders.lists' })).toMatch(/^#studio-mac does not lend its apps: its owner turns them on in the Rerun desktop app \(My account › This computer\)/)
    })

    it('keeps out of routines a Mac that only works while someone is in the chat', async () => {
        await upsertComputer(studio, { unattended: false })
        const mac = await connect(['reminders'])
        expect(await run({ computer: '#studio-mac', action: 'reminders.lists' }, true)).toMatch(/^Not run: #studio-mac only takes work while someone is in the chat/)
        expect(mac.requests).toEqual([])
    })

    it("passes on the Mac's refusal of a missing permission", async () => {
        await connect(['messages'], () => {
            throw new FakeRemoteError('permission', 'Full Disk Access is off for Rerun on this Mac: its owner turns it on in System Settings › Privacy & Security.')
        })
        expect(await run({ computer: '#studio-mac', action: 'messages.chats' })).toBe('#studio-mac refused or failed: Full Disk Access is off for Rerun on this Mac: its owner turns it on in System Settings › Privacy & Security.')
    })

    it('tells the coworkers which apps a Mac lends', async () => {
        await connect(['reminders', 'notes'])
        expect(await remoteComputersNote(true)).toContain('lends its Mac apps Reminders, Notes (remote_mac_app)')
    })

    it('leaves remote_mac_app out of the note while no Mac lends an app', async () => {
        await connect([])
        expect(await remoteComputersNote(true)).not.toContain('remote_mac_app')
    })
})
