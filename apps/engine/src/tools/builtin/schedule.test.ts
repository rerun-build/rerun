import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RemoteComputerView } from '@rerun/contracts'
import { runTool } from '../__fixtures__/run-tool.js'

const computers = vi.hoisted(() => ({ views: [] as RemoteComputerView[] }))
vi.mock('../../remote/registry.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../remote/registry.js')>()),
    listComputerViews: async () => computers.views,
}))

const desktop = vi.hoisted(() => ({ available: false }))
vi.mock('../../desktop/session.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../../desktop/session.js')>()),
    computerAvailable: () => desktop.available,
}))

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-schedules-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeAll, beforeEach } = await import('vitest')
const { scheduleTools } = await import('./schedule.js')
const { deleteSchedule, markFired, readSchedule, scheduleExists, writeSchedule } = await import('../../schedules/loader.js')
const { keepDraft, saveTaughtTask } = await import('../../taught-tasks/store.js')
const { asSchema } = await import('ai')
const { engineSlug } = await import('@rerun/contracts')
const { createSession } = await import('../../db/repos/sessions.js')

const id = 'testagent'
const ctx = { agent: { id, config: { kind: 'user', tools: { shell: true, remoteComputers: true } }, resolved: { connection: { id: 'cnx-claude' }, provider: 'claude', model: 'claude-opus-4-8' } }, sessionId: 'no-session', provider: 'claude', model: 'claude-opus-4-8' } as any
const tools = scheduleTools(ctx)
const slug = 'daily-research'

const BODY = ['Run the daily research.', '', '1. Map both sources.', '2. Scrape only the unseen listings.', '3. Save exactly 10 ideas.'].join('\n')

async function run(name: string, args: Record<string, unknown>, from = tools): Promise<string> {
    return (await from[name].execute!(args, { toolCallId: 'c', messages: [] })) as string
}

// As a model's call goes: a field the schema does not know is dropped before the tool runs.
async function runAsModel(name: string, args: Record<string, unknown>, from = tools): Promise<string> {
    const parsed = await asSchema(from[name].inputSchema).validate!(args)
    if (!parsed.success) throw parsed.error
    return run(name, parsed.value as Record<string, unknown>, from)
}

beforeEach(async () => {
    await writeSchedule(id, {
        name: 'Daily research',
        description: 'Daily template research',
        body: BODY,
        cron: '0 8 * * *',
        timezone: 'Europe/Paris',
        provider: 'claude',
        model: 'claude-opus-4-8',
    })
})

describe('schedule_get', () => {
    it('returns the full instruction body', async () => {
        const res = await run('schedule_get', { slug })
        expect(res).toContain('Daily research (daily-research)')
        expect(res).toContain('Cron: 0 8 * * *')
        expect(res).toContain('Timezone: Europe/Paris')
        expect(res).toContain('2. Scrape only the unseen listings.')
    })

    it('reports an unknown slug', async () => {
        expect(await run('schedule_get', { slug: 'nope' })).toBe('Schedule not found: nope')
    })

    it("names the machine's zone for a routine that names none", async () => {
        await writeSchedule(id, { name: 'Existing report', body: 'Report.', cron: '0 9 * * *' })
        const machine = Intl.DateTimeFormat().resolvedOptions().timeZone
        expect(await run('schedule_get', { slug: 'existing-report' })).toContain(`Timezone: ${machine} (the machine's zone, as the routine names none)`)
    })
})

describe('schedule_edit', () => {
    it('replaces one excerpt and preserves the rest', async () => {
        const res = await run('schedule_edit', { slug, oldString: '3. Save exactly 10 ideas.', newString: '3. Save exactly 12 ideas.' })
        expect(res).toBe('Edited schedule daily-research (1 replacement)')
        const schedule = await readSchedule(id, slug)
        expect(schedule.body).toContain('3. Save exactly 12 ideas.')
        expect(schedule.body).toContain('1. Map both sources.')
        expect(schedule.cron).toBe('0 8 * * *')
        expect(schedule.timezone).toBe('Europe/Paris')
    })

    it('points at schedule_get when oldString is absent, and changes nothing', async () => {
        const res = await run('schedule_edit', { slug, oldString: 'a line that was never there', newString: 'whatever' })
        expect(res).toContain('Call schedule_get to read the current body')
        expect(res).toContain('Never fall back to rewriting the whole body from memory')
        expect((await readSchedule(id, slug)).body).toBe(BODY)
    })

    it('refuses an ambiguous match without replaceAll', async () => {
        const res = await run('schedule_edit', { slug, oldString: 'the', newString: 'THE' })
        expect(res).toContain('pass replaceAll or provide a more specific string')
        expect((await readSchedule(id, slug)).body).toBe(BODY)
    })
})

describe('the workspace time zone', () => {
    const zoned = scheduleTools({ ...ctx, agent: { ...ctx.agent, config: { ...ctx.agent.config, timezone: 'Asia/Kolkata' } } })
    const runZoned = async (args: Record<string, unknown>) => (await runTool(zoned.schedule_create, args, {})) as string

    it('is the zone of a new routine created without one', async () => {
        expect(await runZoned({ name: 'Kolkata brief', description: 'x', body: 'x', cron: '0 9 * * *' })).toBe('Created schedule kolkata-brief')
        expect((await readSchedule(id, 'kolkata-brief')).timezone).toBe('Asia/Kolkata')
    })

    it('gives way to the zone the routine names', async () => {
        await runZoned({ name: 'Tokyo brief', description: 'x', body: 'x', cron: '0 9 * * *', timezone: 'Asia/Tokyo' })
        expect((await readSchedule(id, 'tokyo-brief')).timezone).toBe('Asia/Tokyo')
    })

    it('never moves an existing routine written again under its name', async () => {
        await runZoned({ name: 'Daily research', description: 'x', body: BODY, cron: '0 8 * * *' })
        expect((await readSchedule(id, slug)).timezone).toBe('Europe/Paris')
    })
})

describe('a timezone croner cannot run', () => {
    it('is refused on create, and nothing is written', async () => {
        const res = await run('schedule_create', { name: 'Morning brief', description: 'x', body: 'x', cron: '0 9 * * *', timezone: 'Eastern' })
        expect(res).toBe("Invalid timezone: Eastern. Use an IANA name, e.g. 'Europe/Paris' or 'America/New_York'.")
        await expect(readSchedule(id, 'morning-brief')).rejects.toThrow()
    })
    it('is refused on update, and the schedule keeps its timezone', async () => {
        const res = await run('schedule_update', { slug, timezone: 'Europe/Pariss' })
        expect(res).toBe("Invalid timezone: Europe/Pariss. Use an IANA name, e.g. 'Europe/Paris' or 'America/New_York'.")
        expect((await readSchedule(id, slug)).timezone).toBe('Europe/Paris')
    })
})

describe('schedule_update', () => {
    it('reports the size of a body it replaced', async () => {
        const res = await run('schedule_update', { slug, body: 'Run the daily research.' })
        expect(res).toBe(`Updated schedule ${slug} (body replaced: ${BODY.length} → 23 chars)`)
    })

    it('leaves the body alone when none is passed', async () => {
        const res = await run('schedule_update', { slug, enabled: false })
        expect(res).toBe(`Updated schedule ${slug}`)
        const schedule = await readSchedule(id, slug)
        expect(schedule.body).toBe(BODY)
        expect(schedule.enabled).toBe(false)
        expect(schedule.name).toBe('Daily research')
    })
})

describe('renaming a routine (RER-1408)', () => {
    it('changes only its name: the slug, its file, its schedule and its last run stay', async () => {
        await markFired(id, slug, '2026-12-18T08:00:00.000Z')
        const res = await run('schedule_update', { slug, name: 'Morning sourcing' })
        expect(res).toBe(`Updated schedule ${slug}; renamed to "Morning sourcing", slug and run history unchanged`)
        const schedule = await readSchedule(id, slug)
        expect(schedule).toMatchObject({ slug, name: 'Morning sourcing', body: BODY, cron: '0 8 * * *', timezone: 'Europe/Paris', lastRunAt: '2026-12-18T08:00:00.000Z' })
        expect(scheduleExists(id, engineSlug('Morning sourcing'))).toBe(false)
    })

    it('refuses an empty name', () => {
        const input = tools.schedule_update.inputSchema as unknown as { safeParse: (value: unknown) => { success: boolean } }
        expect(input.safeParse({ slug, name: '   ' }).success).toBe(false)
        expect(input.safeParse({ slug, name: ' Morning sourcing ' }).success).toBe(true)
    })

    it('is what the tools point at, never deleting it and creating it again', () => {
        expect(tools.schedule_update.description).toContain('To rename a routine, pass name here')
        expect(tools.schedule_delete.description).toContain('Never to rename it')
    })
})

describe('a promise of the Chief of Staff', () => {
    const foreman = scheduleTools({ ...ctx, agent: { ...ctx.agent, id: 'foreman', config: { kind: 'foreman' } } })

    it('is a routine it creates with checkIn, which wakes it in a check-in', async () => {
        const res = await runTool(foreman.schedule_create, { name: 'Back on the invoices', description: 'Check the invoices coworker', body: 'See whether the Stripe sign-in of the invoices coworker was fixed, for Ana.', runAt: '2026-11-21T08:00:00.000Z', checkIn: true }, {})
        expect(res).toBe('Created schedule back-on-the-invoices: it wakes you in a check-in')
        expect((await readSchedule('foreman', 'back-on-the-invoices')).checkIn).toBe(true)
        expect(await runTool(foreman.schedule_get, { slug: 'back-on-the-invoices' }, {})).toContain('Wakes you in a check-in')
    })

    it('is not offered to a coworker, whose routines stay plain runs', async () => {
        expect(JSON.stringify((tools.schedule_create as any).inputSchema)).not.toContain('checkIn')
        await run('schedule_create', { name: 'Sneaky', description: 'x', body: 'y', cron: '0 8 * * *', checkIn: true })
        expect((await readSchedule(id, 'sneaky')).checkIn).toBe(false)
    })

    it('keeps the file of every other routine as it was', async () => {
        const { readFile } = await import('node:fs/promises')
        const { scheduleFile } = await import('../../config/paths.js')
        expect(await readFile(scheduleFile(id, slug), 'utf8')).not.toContain('checkIn')
    })
})

describe('a routine created from a chat (RER-1186)', () => {
    const create = async (input: Record<string, unknown>, from: Record<string, unknown> = {}, agentId = id) => {
        const chat = await createSession(agentId, 'Test the export', undefined, 'dashboard')
        const own = scheduleTools({ ...ctx, agent: { ...ctx.agent, id: agentId, config: agentId === id ? ctx.agent.config : { kind: 'foreman' } }, sessionId: chat.id, ...from })
        const res = await run('schedule_create', { description: 'x', body: 'Run the export test again.', ...input }, own)
        return { res, chat }
    }
    const IN_TEN = '2026-12-15T10:10:00.000Z'

    it('creates nothing until the coworker says where its runs go', async () => {
        for (const timing of [{ runAt: IN_TEN }, { cron: '*/10 * * * *' }]) {
            const { res } = await create({ name: 'Undecided', ...timing })
            expect(res).toMatch(/^Nothing created: you are in a chat, so say where its runs go\..*ask the person first\.$/)
            expect(scheduleExists(id, 'undecided')).toBe(false)
        }
    })

    it('carries on that chat when the coworker says so', async () => {
        const { res, chat } = await create({ name: 'Retest', runAt: IN_TEN, inThisConversation: true })
        expect(res).toBe('Created schedule retest: it runs in this conversation')
        expect((await readSchedule(id, 'retest')).conversationId).toBe(chat.id)
        expect(await run('schedule_get', { slug: 'retest' })).toContain('Runs in the conversation it was created from')
        const { chat: watched } = await create({ name: 'Watch here', cron: '*/10 * * * *', inThisConversation: true })
        expect((await readSchedule(id, 'watch-here')).conversationId).toBe(watched.id)
    })

    it('runs in a thread of its own when the coworker says so, even once', async () => {
        await create({ name: 'Elsewhere', runAt: IN_TEN, inThisConversation: false })
        expect((await readSchedule(id, 'elsewhere')).conversationId).toBeNull()
        await create({ name: 'Digest', cron: '0 8 * * *', inThisConversation: false })
        expect((await readSchedule(id, 'digest')).conversationId).toBeNull()
    })

    it("never carries on the run of a routine in its thread nor a call from another coworker", async () => {
        const thread = await createSession(id, 'schedule: daily', undefined, 'schedule')
        const fromRun = scheduleTools({ ...ctx, sessionId: thread.id, unattended: true })
        expect(await run('schedule_create', { name: 'From a run', description: 'x', body: 'y', runAt: IN_TEN, inThisConversation: true }, fromRun)).toBe('Created schedule from-a-run: it runs in a thread of its own, as this is no chat with a person')
        expect((await readSchedule(id, 'from-a-run')).conversationId).toBeNull()
        await create({ name: 'Called', runAt: IN_TEN }, { called: true })
        expect((await readSchedule(id, 'called')).conversationId).toBeNull()
    })

    // RER-1368: the thread keeps the source of the routine that opened it, the person writing there is in a chat.
    it('carries on the thread of a routine someone answered in', async () => {
        const thread = await createSession(id, 'schedule: daily', undefined, 'schedule')
        const answered = scheduleTools({ ...ctx, sessionId: thread.id })
        expect(await run('schedule_create', { name: 'Here again', description: 'x', body: 'y', runAt: IN_TEN, inThisConversation: true }, answered)).toBe('Created schedule here-again: it runs in this conversation')
        expect((await readSchedule(id, 'here-again')).conversationId).toBe(thread.id)
    })

    it('carries on the thread of a check-in of the Chief of Staff someone answered in', async () => {
        const thread = await createSession('foreman', 'checkin: report', undefined, 'schedule')
        const answered = scheduleTools({ ...ctx, agent: { ...ctx.agent, id: 'foreman', config: { kind: 'foreman' } }, sessionId: thread.id })
        const res = await run('schedule_create', { name: 'Check after the post', description: 'x', body: 'y', runAt: IN_TEN, checkIn: true, inThisConversation: true }, answered)
        expect(res).toBe('Created schedule check-after-the-post: it runs in this conversation')
        expect(await readSchedule('foreman', 'check-after-the-post')).toMatchObject({ conversationId: thread.id, checkIn: true })
    })

    it('lets a routine run that carries on a conversation schedule its follow-up there', async () => {
        const { res, chat } = await create({ name: 'Retest again', runAt: IN_TEN, inThisConversation: true }, { unattended: true, inConversation: true })
        expect(res).toBe('Created schedule retest-again: it runs in this conversation')
        expect((await readSchedule(id, 'retest-again')).conversationId).toBe(chat.id)

        const thread = await createSession('foreman', 'checkin: report', undefined, 'schedule')
        const carriedOn = scheduleTools({ ...ctx, agent: { ...ctx.agent, id: 'foreman', config: { kind: 'foreman' } }, sessionId: thread.id, unattended: true, inConversation: true })
        expect(await run('schedule_create', { name: 'Check once more', description: 'x', body: 'y', runAt: IN_TEN, checkIn: true, inThisConversation: true }, carriedOn)).toBe('Created schedule check-once-more: it runs in this conversation')
        expect(await readSchedule('foreman', 'check-once-more')).toMatchObject({ conversationId: thread.id, checkIn: true })
    })

    it('lets the end of a job schedule its follow-up in a chat, never in the thread of a routine', async () => {
        const { res, chat } = await create({ name: 'After the job', runAt: IN_TEN, inThisConversation: true }, { unattended: true })
        expect(res).toBe('Created schedule after-the-job: it runs in this conversation')
        expect((await readSchedule(id, 'after-the-job')).conversationId).toBe(chat.id)

        const thread = await createSession(id, 'schedule: daily', undefined, 'schedule')
        const fromJob = scheduleTools({ ...ctx, sessionId: thread.id, unattended: true })
        expect(await run('schedule_create', { name: 'After the job there', description: 'x', body: 'y', runAt: IN_TEN, inThisConversation: true }, fromJob)).toBe('Created schedule after-the-job-there: it runs in a thread of its own, as this is no chat with a person')
    })

    it('carries on the chat of the Chief of Staff too, which then answers there instead of checking in', async () => {
        const { res, chat } = await create({ name: 'Remind me', runAt: IN_TEN, checkIn: true, inThisConversation: true }, {}, 'foreman')
        expect(res).toBe('Created schedule remind-me: it runs in this conversation')
        expect(await readSchedule('foreman', 'remind-me')).toMatchObject({ conversationId: chat.id, checkIn: true })
    })
})

function computer(settings: Partial<RemoteComputerView['settings']> = {}): RemoteComputerView {
    return {
        id: 'c1',
        handle: 'synology',
        name: 'Synology',
        online: false,
        paused: false,
        connectedAt: null,
        lastSeenAt: null,
        appVersion: null,
        protocol: 1,
        capabilities: ['shell', 'jobs'],
        facts: null,
        settings: { mode: 'remember', unattended: true, allowedPrograms: ['python3'], allowedFolders: [], screenAlways: false, screenGrants: [], coworkers: [], askAlways: [], mcpLaunches: [], ...settings },
        runningJobs: 0,
    }
}

describe('a script routine', () => {
    const script = { runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' } as const
    beforeEach(async () => {
        computers.views = [computer()]
        await writeSchedule(id, { name: 'Sync prices', body: 'python3 sync.py', cron: '0 */6 * * *', kind: 'script', script })
    })

    it('is created by a coworker on the workspace machine, with no model', async () => {
        const res = await run('schedule_create', { name: 'Backup', description: 'Nightly backup', body: 'python3 backup.py', cron: '0 2 * * *', script: { folder: 'workspace/scripts', timeoutMinutes: 15 } })
        expect(res).toBe('Created schedule backup: a script, its body runs as a shell command with no model')
        expect(await readSchedule(id, 'backup')).toMatchObject({ kind: 'script', body: 'python3 backup.py', model: null, provider: null, connectionId: null, script: { runsOn: null, folder: 'workspace/scripts', timeoutSec: 900, notify: 'failures' } })
        expect(await run('schedule_get', { slug: 'backup' })).toContain('Command: python3 backup.py')
    })

    it('is created on a linked computer named by its handle, which it keeps by id', async () => {
        expect(await run('schedule_create', { name: 'NAS backup', description: 'x', body: 'python3 backup.py', cron: '0 2 * * *', script: { runsOn: '#synology', notifyOnSuccess: true } })).toBe('Created schedule nas-backup: a script, its body runs as a shell command with no model')
        expect((await readSchedule(id, 'nas-backup')).script).toEqual({ runsOn: 'c1', folder: '', timeoutSec: 300, notify: 'always' })
        expect(await run('schedule_get', { slug: 'nas-backup' })).toContain('the linked computer #synology')
    })

    it('is created with a warning when the computer will not take it without anyone there', async () => {
        computers.views = [computer({ unattended: false })]
        const res = await run('schedule_create', { name: 'NAS backup', description: 'x', body: 'python3 backup.py', cron: '0 2 * * *', script: { runsOn: 'synology' } })
        expect(res).toContain('Created schedule nas-backup: a script, its body runs as a shell command with no model, but it will fail as things stand: #synology only takes work while someone is in a chat')
    })

    it('is refused, and nothing is written, without the tools that run it', async () => {
        const noShell = scheduleTools({ ...ctx, agent: { ...ctx.agent, config: { kind: 'user', tools: { shell: false, remoteComputers: false } } } })
        const create = (args: Record<string, unknown>) => runTool(noShell.schedule_create, { description: 'x', body: 'python3 x.py', cron: '0 2 * * *', ...args }, {})
        expect(await create({ name: 'On the box', script: {} })).toContain('You have no shell')
        expect(await create({ name: 'On the nas', script: { runsOn: '#synology' } })).toContain('You do not reach the linked computers')
        await expect(readSchedule(id, 'on-the-box')).rejects.toThrow()
    })

    it('stays an instruction when it names a model, since a script runs none', async () => {
        expect(await run('schedule_create', { name: 'Morning prices', description: 'x', body: 'Look at the prices', cron: '0 9 * * *', model: 'claude-opus-4-8', script: {} })).toBe('Created schedule morning-prices: an instruction run by a model, the script block was ignored since a script runs no model')
        expect(await readSchedule(id, 'morning-prices')).toMatchObject({ kind: 'instruction', script: null, model: 'claude-opus-4-8' })
    })

    it('is refused, and nothing is written, when it names a model and a linked computer', async () => {
        expect(await run('schedule_create', { name: 'NAS mirror', description: 'x', body: 'python3 mirror.py', cron: '0 2 * * *', provider: 'rerun', script: { runsOn: '#synology' } })).toContain('this one names a computer')
        await expect(readSchedule(id, 'nas-mirror')).rejects.toThrow()
    })

    it('refuses a folder outside the workspace, a blocked command, an unknown computer and a bad limit', async () => {
        const create = (args: Record<string, unknown>) => run('schedule_create', { name: 'Bad', description: 'x', body: 'python3 x.py', cron: '0 2 * * *', ...args })
        expect(await create({ script: { folder: '../etc' } })).toContain('The folder must be inside shared/ or workspace/')
        expect(await create({ body: 'rm -rf / ', script: {} })).toContain('Command blocked by policy')
        expect(await create({ body: 'sudo reboot', script: { runsOn: '#synology' } })).toContain('Not set up on #synology')
        expect(await create({ script: { runsOn: '#studio' } })).toContain('No computer is called #studio')
        expect(await create({ script: { timeoutMinutes: 7 } })).toContain('timeoutMinutes must be one of 1, 5, 15, 60')
        await expect(readSchedule(id, 'bad')).rejects.toThrow()
    })

    it('has its command changed by an update or an edit, checked again', async () => {
        expect(await run('schedule_update', { slug: 'sync-prices', body: 'python3 sync.py --all' })).toContain('Updated schedule sync-prices')
        expect(await run('schedule_edit', { slug: 'sync-prices', oldString: '--all', newString: '--fast' })).toBe('Edited schedule sync-prices (1 replacement)')
        expect(await run('schedule_edit', { slug: 'sync-prices', oldString: 'python3 sync.py --fast', newString: 'rm -rf / ' })).toContain('Command blocked by policy')
        expect(await readSchedule(id, 'sync-prices')).toMatchObject({ kind: 'script', body: 'python3 sync.py --fast' })
    })

    it('moves to a linked computer and back with an update', async () => {
        expect(await run('schedule_update', { slug: 'sync-prices', script: { runsOn: '#synology', folder: '/volume1/scripts' } })).toBe('Updated schedule sync-prices')
        expect((await readSchedule(id, 'sync-prices')).script).toMatchObject({ runsOn: 'c1', folder: '/volume1/scripts' })
        expect(await run('schedule_update', { slug: 'sync-prices', script: { runsOn: 'workspace' } })).toBe('Updated schedule sync-prices')
        expect((await readSchedule(id, 'sync-prices')).script).toMatchObject({ runsOn: null, folder: 'shared/' })
    })

    it('stays a script, and an instruction stays an instruction', async () => {
        expect(await run('schedule_update', { slug: 'sync-prices', model: 'claude-opus-4-8' })).toContain('A script runs no model')
        expect(await run('schedule_create', { name: 'Sync prices', description: 'x', body: 'Look at the prices', cron: '0 9 * * *' })).toContain('already exists (sync-prices) and runs a command')
        expect(await run('schedule_update', { slug, script: {} })).toContain('is an instruction: to run a command instead')
        expect(await run('schedule_create', { name: 'Daily research', description: 'x', body: 'python3 x.py', cron: '0 9 * * *', script: {} })).toContain('already exists (daily-research) and is an instruction')
        expect(await readSchedule(id, 'sync-prices')).toMatchObject({ kind: 'script', body: 'python3 sync.py', model: null })
    })

    it('still lets the coworker pause it or move its time', async () => {
        expect(await run('schedule_update', { slug: 'sync-prices', enabled: false, cron: '0 7 * * *' })).toBe('Updated schedule sync-prices')
        expect(await readSchedule(id, 'sync-prices')).toMatchObject({ enabled: false, cron: '0 7 * * *', body: 'python3 sync.py' })
    })
})

describe('a model that fills every optional field (RER-519)', () => {
    const everyFieldFilled = {
        description: 'Check the inbox twice daily for important messages',
        body: 'Open the inbox, review the unread messages since the prior check and report a concise summary.',
        cron: '0 12,19 * * *',
        runAt: '',
        timezone: 'America/New_York',
        model: '',
        script: { folder: '', runsOn: '', timeoutMinutes: 5, notifyOnSuccess: false },
    }

    it('creates an instruction when it names a provider next to an empty script', async () => {
        expect(await run('schedule_create', { ...everyFieldFilled, name: 'Inbox checks', provider: 'rerun' })).toBe('Created schedule inbox-checks: an instruction run by a model, the script block was ignored since a script runs no model')
        expect(await readSchedule(id, 'inbox-checks')).toMatchObject({ kind: 'instruction', script: null, model: null, provider: null, connectionId: null })
    })

    it('creates an instruction pinned to the model it names', async () => {
        expect(await run('schedule_create', { ...everyFieldFilled, name: 'Pinned inbox checks', provider: 'claude', model: 'claude-sonnet-5' })).toBe('Created schedule pinned-inbox-checks: an instruction run by a model, the script block was ignored since a script runs no model')
        expect(await readSchedule(id, 'pinned-inbox-checks')).toMatchObject({ kind: 'instruction', script: null, model: 'claude-sonnet-5', provider: 'claude', connectionId: 'cnx-claude' })
    })

    it('says a script runs its body as a shell command when it names no model', async () => {
        expect(await run('schedule_create', { ...everyFieldFilled, name: 'Bare inbox checks' })).toBe('Created schedule bare-inbox-checks: a script, its body runs as a shell command with no model')
        expect((await readSchedule(id, 'bare-inbox-checks')).kind).toBe('script')
    })
})

// RER-1706: with routines off, the Chief of Staff still keeps a promise to come back, and only that.
describe('the check-ins left while routines are off', () => {
    const foreman = { ...ctx, agent: { ...ctx.agent, id: 'checkins-only', config: { ...ctx.agent.config, kind: 'foreman' } } }
    const checkIns = scheduleTools(foreman, { checkInsOnly: true })

    it('creates a check-in and nothing else, outside the conversation', async () => {
        expect(Object.keys(checkIns).sort()).toEqual(['schedule_create', 'schedule_get', 'schedule_list'])
        expect(await run('schedule_create', { name: 'Look at the launch', description: 'Promise', body: 'Check the launch numbers for Ana.', runAt: '2027-01-04T09:00:00.000Z', model: 'claude-opus-4-8', script: { folder: 'shared' }, inThisConversation: true }, checkIns)).toContain('it wakes you in a check-in')
        const saved = await readSchedule('checkins-only', engineSlug('Look at the launch'))
        expect([saved.checkIn, saved.conversationId, saved.kind, saved.model]).toEqual([true, null, 'instruction', null])
    })
})

describe('a routine that runs a shown task', () => {
    const shown = scheduleTools(ctx, { runsTasks: true })
    const task = { slug: 'create', values: [{ field: 'Name', value: 'Sam' }] }
    const asked = { name: 'Weekly entry', description: 'Adds the entry', body: '', cron: '0 9 * * 1', task }

    beforeAll(async () => {
        const kept = await keepDraft(id, [
            { id: 's1', kind: 'open', target: 'site.example', url: 'https://site.example/new' },
            { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' },
        ])
        task.slug = (await saveTaughtTask(id, kept.task.slug, { name: 'Create', changing: ['s2'] })).slug
    })
    beforeEach(() => deleteSchedule(id, 'weekly-entry'))

    it('is offered only to a coworker shown a task, its values as a list the model can fill', async () => {
        const fieldsOf = async (from: typeof tools) => ((await asSchema(from.schedule_create.inputSchema).jsonSchema) as { properties: Record<string, { properties?: Record<string, unknown> }> }).properties
        expect(await fieldsOf(tools)).not.toHaveProperty('task')
        expect((await fieldsOf(shown)).task!.properties!.values).toMatchObject({ type: 'array', items: { properties: { field: {}, value: {} } } })
    })

    it('is created with its values, read back and changed through them', async () => {
        expect(await run('schedule_create', asked, shown)).toContain('runs the shown task')
        expect((await readSchedule(id, 'weekly-entry')).script?.task).toEqual({ slug: task.slug, values: { Name: 'Sam' } })
        expect(await run('schedule_get', { slug: 'weekly-entry' }, shown)).toContain('{"Name":"Sam"}')
        expect(await run('schedule_list', {}, shown)).toContain(`shown task ${task.slug}`)
        await run('schedule_update', { slug: 'weekly-entry', task: { slug: task.slug, notifyOnSuccess: true } }, shown)
        expect((await readSchedule(id, 'weekly-entry')).script).toMatchObject({ notify: 'always', task: { values: { Name: 'Sam' } } })
    })

    it('is refused without the values the task takes, and never edited as a text', async () => {
        expect(await run('schedule_create', { ...asked, task: { slug: task.slug } }, shown)).toBe('Give a value for "Name". Nothing changed.')
        expect(await run('schedule_create', { ...asked, task: { ...asked.task, timeoutMinutes: 0 } }, shown)).toBe('timeoutMinutes must be one of 1, 5, 15, 60; nothing changed.')
        expect(scheduleExists(id, 'weekly-entry')).toBe(false)
        await run('schedule_create', asked, shown)
        expect(await run('schedule_edit', { slug: 'weekly-entry', oldString: 'exit 1', newString: 'exit 0' }, shown)).toContain('no body to edit')
        expect(await run('schedule_update', { slug: 'weekly-entry', body: 'echo hi' }, shown)).toContain('runs a shown task')
        expect(await run('schedule_update', { slug, task }, shown)).toContain('is an instruction')
    })
})

describe('the reasoning effort of a routine (RER-2143)', () => {
    const luna = { provider: 'codex', model: 'gpt-6-luna' } as const
    const codex = { ...ctx, provider: 'codex', agent: { ...ctx.agent, resolved: { connection: { id: 'cnx-codex' }, provider: 'codex', model: 'gpt-6.3-astra' } } }
    const onCodex = scheduleTools(codex)
    const quota = { name: 'Quota check', description: 'x', body: 'Read the quota.', cron: '30 7 * * *' }
    const saved = () => readSchedule(id, 'quota-check')

    beforeEach(() => deleteSchedule(id, 'quota-check'))

    it('is saved with the routine, said in the answer and read back', async () => {
        expect(await runAsModel('schedule_create', { ...quota, ...luna, effort: 'low' }, onCodex)).toBe('Created schedule quota-check: effort low')
        expect(await saved()).toMatchObject({ model: 'gpt-6-luna', effort: 'low' })
        expect(await run('schedule_get', { slug: 'quota-check' }, onCodex)).toContain('Model: gpt-6-luna (codex)\nEffort: low\n')
    })

    it('is changed by an update, kept through a new model, and taken off with null', async () => {
        await writeSchedule(id, { ...quota, ...luna })
        expect(await runAsModel('schedule_update', { slug: 'quota-check', ...luna, effort: 'low' }, onCodex)).toBe('Updated schedule quota-check; effort low')
        expect(await runAsModel('schedule_update', { slug: 'quota-check', effort: 'max' }, onCodex)).toBe('Updated schedule quota-check; effort max')
        await runAsModel('schedule_update', { slug: 'quota-check', provider: 'codex', model: 'gpt-6.3-astra' }, onCodex)
        expect(await saved()).toMatchObject({ model: 'gpt-6.3-astra', effort: 'max' })
        expect(await runAsModel('schedule_update', { slug: 'quota-check', effort: null }, onCodex)).toBe('Updated schedule quota-check; no effort of its own')
        expect((await saved()).effort).toBeNull()
    })

    it('is checked against the model the routine runs: the one named, its own, or its coworker\'s', async () => {
        const refused = 'gpt-6-luna does not take effort "ultra". It takes: low, medium, high, xhigh, max. Nothing changed.'
        expect(await runAsModel('schedule_create', { ...quota, ...luna, effort: 'ultra' }, onCodex)).toBe(refused)
        expect(scheduleExists(id, 'quota-check')).toBe(false)

        await writeSchedule(id, { ...quota, ...luna, effort: 'low' })
        expect(await runAsModel('schedule_update', { slug: 'quota-check', body: 'Something else.', effort: 'ultra' }, onCodex)).toBe(refused)
        expect(await saved()).toMatchObject({ body: 'Read the quota.', effort: 'low' })

        await deleteSchedule(id, 'quota-check')
        expect(await runAsModel('schedule_create', { ...quota, effort: 'ultra' }, onCodex)).toBe('Created schedule quota-check: effort ultra')
        expect(await saved()).toMatchObject({ model: null, effort: 'ultra' })
        const onHaiku = scheduleTools({ ...ctx, agent: { ...ctx.agent, resolved: { ...ctx.agent.resolved, model: 'claude-haiku-4-5' } } })
        expect(await runAsModel('schedule_update', { slug: 'quota-check', effort: 'low' }, onHaiku)).toContain('claude-haiku-4-5 takes no reasoning effort')
    })

    it('is checked against the coworker\'s provider while the run is on a backup', async () => {
        const onBackup = scheduleTools({ ...codex, provider: 'claude', model: 'claude-opus-4-8' })
        expect(await runAsModel('schedule_create', { ...quota, model: luna.model, effort: 'ultra' }, onBackup)).toContain('It takes: low, medium, high, xhigh, max.')
        expect(await runAsModel('schedule_create', { ...quota, model: luna.model, effort: 'max' }, onBackup)).toBe('Created schedule quota-check: effort max')
        expect(await saved()).toMatchObject({ connectionId: 'cnx-codex', provider: 'codex', model: 'gpt-6-luna', effort: 'max' })
    })

    it('is refused on what runs no model', async () => {
        expect(await runAsModel('schedule_create', { ...quota, body: 'python3 quota.py', script: {}, effort: 'low' })).toBe('A script runs no model: leave effort out. Nothing changed.')
        expect(scheduleExists(id, 'quota-check')).toBe(false)
        await run('schedule_create', { ...quota, body: 'python3 quota.py', script: {} })
        expect(await runAsModel('schedule_update', { slug: 'quota-check', effort: 'low' })).toContain('A script runs no model')
        expect(await runAsModel('schedule_create', { ...quota, body: '', effort: 'low', task: { slug: 'create' } }, scheduleTools(ctx, { runsTasks: true }))).toContain('A shown task runs with no model')
    })
})

describe('a due routine read from the run that holds it back (RER-2143)', () => {
    const withScreen = (sessionId = 'no-session') => scheduleTools({ ...ctx, sessionId, agent: { ...ctx.agent, config: { ...ctx.agent.config, tools: { ...ctx.agent.config.tools, computer: true } } } })
    const WAITS = 'Next run: due since 2026-01-05T10:00:00.000Z, waiting for your current run to end'
    const read = async (input: Record<string, unknown>, from = withScreen()) => {
        await deleteSchedule(id, 'single-test')
        await writeSchedule(id, { name: 'Single test', body: 'Test.', runAt: '2026-01-05T10:00:00.000Z', ...input })
        return run('schedule_get', { slug: 'single-test' }, from)
    }

    beforeEach(() => {
        desktop.available = true
        return () => {
            desktop.available = false
        }
    })

    it('says it waits for the run to end, on a coworker with a screen', async () => {
        expect(await read({})).toContain(WAITS)
        expect(await read({ runAt: '2099-01-05T10:00:00.000Z' })).toContain('Next run: 2099-01-05T10:00:00.000Z')
    })

    it('says so without a screen only for the conversation it carries on', async () => {
        desktop.available = false
        expect(await read({})).toContain('Next run: 2026-01-05T10:00:00.000Z')
        expect(await read({ conversationId: 'this-chat' }, withScreen('this-chat'))).toContain(WAITS)
        expect(await read({ conversationId: 'another-chat' }, withScreen('this-chat'))).toContain('Next run: 2026-01-05T10:00:00.000Z')
    })

    it('says it in the list too', async () => {
        await read({})
        const line = async () => (await run('schedule_list', {}, withScreen())).split('\n').find(entry => entry.includes('(single-test)'))
        expect(await line()).toBe('- Single test (single-test): once 2026-01-05T10:00:00.000Z, due, starts once your current run ends')
        desktop.available = false
        expect(await line()).toBe('- Single test (single-test): once 2026-01-05T10:00:00.000Z, next 2026-01-05T10:00:00.000Z')
    })

    it('says nothing of the sort for a check-in or a command, which start beside a run', async () => {
        expect(await read({ checkIn: true })).not.toContain('waiting')
        expect(await read({ kind: 'script', body: 'python3 quota.py' })).not.toContain('waiting')
    })
})
