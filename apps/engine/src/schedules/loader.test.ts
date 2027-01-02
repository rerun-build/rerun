import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-schedule-loader-'))
process.env.RERUN_API_KEY = ''

const sent = vi.hoisted(() => [] as unknown[])

vi.mock('../runtime/notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/notify.js')>()),
    sendNotification: async (payload: unknown) => {
        sent.push(payload)
        return { delivered: true }
    },
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { agentDir, scheduleFile, schedulesDir } = await import('../config/paths.js')
const { clearScheduleModel, deleteFiredOneOff, deleteSchedule, listSchedules, markFired, readSchedule, scheduleExists, setScheduleEnabled, skipOccurrence, updateScheduleAt, writeSchedule } = await import('./loader.js')
const { isDue, nextRunAt } = await import('./cron.js')

const id = 'scheduler'

async function rawSchedule(slug: string, frontmatter: string, body = 'Do the thing.') {
    await mkdir(schedulesDir(id), { recursive: true })
    await writeFile(scheduleFile(id, slug), `---\n${frontmatter}\n---\n\n${body}\n`)
}

beforeEach(async () => {
    sent.length = 0
    await rm(agentDir(id), { recursive: true, force: true })
})

describe('reading a schedule file', () => {
    it('fills every field a sparse file leaves out', async () => {
        await rawSchedule('bare', 'cron: 0 9 * * *')
        expect(await readSchedule(id, 'bare')).toEqual({
            slug: 'bare',
            name: 'bare',
            description: '',
            enabled: true,
            cron: '0 9 * * *',
            runAt: null,
            timezone: null,
            everyWeeks: null,
            weeksFrom: null,
            lastRunAt: null,
            countsFrom: null,
            connectionId: null,
            provider: null,
            model: null,
            effort: null,
            smartRoute: null,
            checkIn: false,
            kind: 'instruction',
            script: null,
            conversationId: null,
            body: 'Do the thing.',
            createdAt: '',
        })
    })

    it('stays enabled unless enabled is literally false', async () => {
        await rawSchedule('off', 'enabled: false')
        await rawSchedule('string-false', "enabled: 'false'")
        await rawSchedule('zero', 'enabled: 0')
        await rawSchedule('nulled', 'enabled: null')
        expect((await readSchedule(id, 'off')).enabled).toBe(false)
        expect((await readSchedule(id, 'string-false')).enabled).toBe(true)
        expect((await readSchedule(id, 'zero')).enabled).toBe(true)
        expect((await readSchedule(id, 'nulled')).enabled).toBe(true)
    })

    it('reads empty strings as null and drops a provider it does not know', async () => {
        await rawSchedule('empties', "cron: ''\nrunAt: ''\ntimezone: ''\nlastRunAt: ''\nconnection: ''\nmodel: ''\nprovider: mistral")
        expect(await readSchedule(id, 'empties')).toMatchObject({ cron: null, runAt: null, timezone: null, lastRunAt: null, connectionId: null, provider: null, model: null })
    })

    it('reads a known provider and a non-string name falls back to the slug', async () => {
        await rawSchedule('typed', 'name: 12\ndescription: 3\nprovider: claude\nconnection: cnx1\nmodel: opus')
        expect(await readSchedule(id, 'typed')).toMatchObject({ name: 'typed', description: '', provider: 'claude', connectionId: 'cnx1', model: 'opus' })
    })

    it('lists only the markdown files, skipping directories and other files', async () => {
        await rawSchedule('daily', 'name: Daily')
        await writeFile(resolve(schedulesDir(id), 'notes.txt'), 'x')
        await mkdir(resolve(schedulesDir(id), 'folder.md'), { recursive: true })
        expect((await listSchedules(id)).map(s => s.slug)).toEqual(['daily'])
    })

    it('lists nothing for an agent without a schedules folder', async () => {
        expect(await listSchedules(id)).toEqual([])
    })
})

describe('writeSchedule', () => {
    it('creates at the slug of its name and notifies the hub once', async () => {
        const created = await writeSchedule(id, { name: 'Daily Report', body: '  Report.  ', cron: '0 9 * * *', timezone: 'Europe/Paris' })
        expect(created).toMatchObject({ slug: 'daily-report', enabled: true, description: '', runAt: null, lastRunAt: null, connectionId: null, provider: null, model: null, body: '  Report.  ' })
        expect(created.createdAt).not.toBe('')
        expect(await readSchedule(id, 'daily-report')).toEqual({ ...created, body: 'Report.' })
        expect(sent).toEqual([{ event: 'agent.schedule.created', kind: 'info', agentId: id, message: 'Daily Report', metadata: { scheduleSlug: 'daily-report' } }])

        await writeSchedule(id, { name: 'Daily Report', body: 'Report again.' })
        expect(sent).toHaveLength(1)
    })

    it('tells the hub which member asked for the schedule', async () => {
        await writeSchedule(id, { name: 'Daily Report', body: 'Report.', cron: '0 9 * * *' }, { id: 'u1', name: 'Marie' })
        expect(sent).toEqual([expect.objectContaining({ event: 'agent.schedule.created', metadata: { scheduleSlug: 'daily-report', authorId: 'u1' } })])
    })

    it('keeps what an update leaves out, including lastRunAt and createdAt', async () => {
        const created = await writeSchedule(id, {
            name: 'Daily',
            description: 'Morning digest',
            body: 'v1',
            cron: '0 9 * * *',
            timezone: 'Europe/Paris',
            enabled: false,
            connectionId: 'cnx1',
            provider: 'claude',
            model: 'opus',
        })
        await markFired(id, 'daily', '2026-09-29T09:00:00.000Z')

        const updated = await writeSchedule(id, { name: 'Daily', body: 'v2' })
        expect(updated).toEqual({ ...created, body: 'v2', lastRunAt: '2026-09-29T09:00:00.000Z' })
    })

    it('clears the pair on an explicit null, where undefined keeps it', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'v1', cron: '0 9 * * *', connectionId: 'cnx1', provider: 'claude', model: 'opus' })

        const kept = await writeSchedule(id, { name: 'Daily', body: 'v2', connectionId: undefined, provider: undefined, model: undefined })
        expect(kept).toMatchObject({ connectionId: 'cnx1', provider: 'claude', model: 'opus' })

        const cleared = await writeSchedule(id, { name: 'Daily', body: 'v3', connectionId: null, provider: null, model: null })
        expect(cleared).toMatchObject({ connectionId: null, provider: null, model: null })
        expect(await readSchedule(id, 'daily')).toMatchObject({ connectionId: null, provider: null, model: null })
    })

    it('keeps an effort of its own across an update that names none, and writes none it was not given', async () => {
        await writeSchedule(id, { name: 'Brief', body: 'v1', cron: '0 8 * * *' })
        expect(await readFile(scheduleFile(id, 'brief'), 'utf8')).not.toContain('effort')

        await updateScheduleAt(id, 'brief', { effort: 'high', model: 'claude-opus-5-5', connectionId: 'cnx1' })
        await updateScheduleAt(id, 'brief', { body: 'v2', model: 'gpt-6-sol', connectionId: 'cnx2' })
        expect(await readSchedule(id, 'brief')).toMatchObject({ effort: 'high', model: 'gpt-6-sol', body: 'v2' })

        await updateScheduleAt(id, 'brief', { effort: null })
        expect(await readSchedule(id, 'brief')).toMatchObject({ effort: null })
        expect(await readFile(scheduleFile(id, 'brief'), 'utf8')).not.toContain('effort')
    })

    it('keeps the route of Smart routing until a pair is picked by hand, and writes none it was not given', async () => {
        await writeSchedule(id, { name: 'Digest', body: 'Daily summary of new leads', cron: '0 8 * * *', connectionId: 'cnx1', model: 'claude-haiku-5-5', smartRoute: { name: 'Routine digests' } })
        expect(await readSchedule(id, 'digest')).toMatchObject({ model: 'claude-haiku-5-5', smartRoute: { name: 'Routine digests' } })

        await updateScheduleAt(id, 'digest', { enabled: false })
        expect((await readSchedule(id, 'digest')).smartRoute).toEqual({ name: 'Routine digests' })

        await updateScheduleAt(id, 'digest', { model: 'claude-opus-5-5', connectionId: 'cnx1' })
        expect((await readSchedule(id, 'digest')).smartRoute).toBeNull()
        expect(await readFile(scheduleFile(id, 'digest'), 'utf8')).not.toContain('smartRoute')

        await updateScheduleAt(id, 'digest', { model: null, connectionId: null, smartRoute: { name: null } })
        expect((await readSchedule(id, 'digest')).smartRoute).toEqual({ name: null })
    })

    it('reads a level it does not know as none', async () => {
        await rawSchedule('odd', 'cron: 0 9 * * *\neffort: enormous')
        expect((await readSchedule(id, 'odd')).effort).toBeNull()
    })

    it('keeps the timezone on null, and a one-off given a cron drops its date', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'v1', runAt: '2026-10-01T00:00:00.000Z', timezone: 'Europe/Paris' })
        const updated = await writeSchedule(id, { name: 'Daily', body: 'v2', cron: '0 9 * * *', runAt: null, timezone: null })
        expect(updated).toMatchObject({ cron: '0 9 * * *', timezone: 'Europe/Paris', runAt: null })
    })

    it('refuses a name whose slug is not a single path segment', async () => {
        await expect(writeSchedule(id, { name: '!!!', body: 'x' })).rejects.toMatchObject({ status: 400 })
        expect(sent).toEqual([])
    })
})

describe('updating a schedule in place', () => {
    it('disables a one-off once it fired, but not a cron', async () => {
        await writeSchedule(id, { name: 'Once', body: 'x', runAt: '2026-10-01T00:00:00.000Z' })
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })

        await markFired(id, 'once', '2026-10-01T00:00:01.000Z')
        await markFired(id, 'daily', '2026-10-01T09:00:00.000Z')

        expect(await readSchedule(id, 'once')).toMatchObject({ enabled: false, lastRunAt: '2026-10-01T00:00:01.000Z' })
        expect(await readSchedule(id, 'daily')).toMatchObject({ enabled: true, lastRunAt: '2026-10-01T09:00:00.000Z' })
    })

    it('toggles enabled and moves the baseline only when one is given', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })
        await markFired(id, 'daily', '2026-09-01T09:00:00.000Z')

        await setScheduleEnabled(id, 'daily', false)
        expect(await readSchedule(id, 'daily')).toMatchObject({ enabled: false, lastRunAt: '2026-09-01T09:00:00.000Z' })

        await setScheduleEnabled(id, 'daily', true, '2026-09-30T12:00:00.000Z')
        expect(await readSchedule(id, 'daily')).toMatchObject({ enabled: true, lastRunAt: '2026-09-01T09:00:00.000Z', countsFrom: '2026-09-30T12:00:00.000Z' })
    })

    // Kept off at install (RER-1713) and switched on weeks later from the panel: no run of a slot long past.
    it('counts a cron switched back on from now, and only then', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })
        await writeSchedule(id, { name: 'Running', body: 'x', cron: '0 9 * * *' })
        await markFired(id, 'daily', '2026-09-01T09:00:00.000Z')
        await markFired(id, 'running', '2026-09-01T09:00:00.000Z')
        await setScheduleEnabled(id, 'daily', false)

        const switchedOn = await updateScheduleAt(id, 'daily', { enabled: true })
        expect(switchedOn.lastRunAt).toBe('2026-09-01T09:00:00.000Z')
        expect(isDue(switchedOn, new Date())).toBe(false)

        expect(await updateScheduleAt(id, 'running', { enabled: true })).toMatchObject({ lastRunAt: '2026-09-01T09:00:00.000Z' })
        expect(await updateScheduleAt(id, 'running', { body: 'y' })).toMatchObject({ lastRunAt: '2026-09-01T09:00:00.000Z' })
    })

    it('writes at the file slug even after a rename', async () => {
        await rawSchedule('old-slug', 'name: Renamed\ncron: 0 9 * * *')
        await setScheduleEnabled(id, 'old-slug', false)
        expect(scheduleExists(id, 'renamed')).toBe(false)
        expect(await readSchedule(id, 'old-slug')).toMatchObject({ name: 'Renamed', enabled: false })
    })

    it('patches the file at its own slug, the name included', async () => {
        await rawSchedule('old-slug', 'name: Renamed\ncron: 0 9 * * *\nconnection: cnx1')
        expect(await updateScheduleAt(id, 'old-slug', { name: 'Renamed again', enabled: false, body: undefined })).toMatchObject({ slug: 'old-slug', name: 'Renamed again', enabled: false, body: 'Do the thing.', connectionId: 'cnx1' })
        expect(await readdir(schedulesDir(id))).toEqual(['old-slug.md'])
        expect(sent).toEqual([])
    })

    it('clears the pair back to following the agent', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *', connectionId: 'cnx1', provider: 'codex', model: 'gpt' })
        await clearScheduleModel(id, 'daily')
        expect(await readSchedule(id, 'daily')).toMatchObject({ connectionId: null, provider: null, model: null, cron: '0 9 * * *' })
    })

    it('does nothing for a slug that does not exist', async () => {
        await markFired(id, 'ghost', '2026-10-01T00:00:00.000Z')
        await setScheduleEnabled(id, 'ghost', true)
        await clearScheduleModel(id, 'ghost')
        expect(scheduleExists(id, 'ghost')).toBe(false)
        expect(await listSchedules(id)).toEqual([])
    })

    it('deletes a one-off the scheduler stamped, and only that one', async () => {
        const firedAt = '2026-10-01T00:00:01.000Z'
        const once = await writeSchedule(id, { name: 'Once', body: 'x', runAt: '2026-10-01T00:00:00.000Z' })
        const daily = await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })
        await markFired(id, 'once', firedAt)
        await markFired(id, 'daily', firedAt)

        expect(await deleteFiredOneOff(id, daily, firedAt)).toBe(false)
        expect(await deleteFiredOneOff(id, once, '2026-10-01T00:00:02.000Z')).toBe(false)
        expect(await deleteFiredOneOff(id, once, firedAt)).toBe(true)

        expect(scheduleExists(id, 'once')).toBe(false)
        expect(scheduleExists(id, 'daily')).toBe(true)
        expect(await deleteFiredOneOff(id, once, firedAt)).toBe(false)
    })

    it('keeps a one-off edited while its run was going, even left switched off', async () => {
        const firedAt = '2026-10-01T00:00:01.000Z'
        const fired = await Promise.all(['Redated', 'Rewritten', 'Rearmed', 'Now a cron'].map(name => writeSchedule(id, { name, body: 'x', runAt: '2026-10-01T00:00:00.000Z' })))
        for (const { slug } of fired) await markFired(id, slug, firedAt)

        await updateScheduleAt(id, 'redated', { runAt: '2026-10-02T00:00:00.000Z', enabled: false })
        await updateScheduleAt(id, 'rewritten', { body: 'y', enabled: false })
        await updateScheduleAt(id, 'rearmed', { enabled: true })
        await updateScheduleAt(id, 'now-a-cron', { cron: '0 9 * * *' })

        for (const schedule of fired) expect(await deleteFiredOneOff(id, schedule, firedAt)).toBe(false)
        expect(await listSchedules(id)).toHaveLength(4)
    })

    it('deletes, and deleting twice is fine', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })
        await deleteSchedule(id, 'daily')
        await deleteSchedule(id, 'daily')
        expect(scheduleExists(id, 'daily')).toBe(false)
    })
})

describe('slug safety', () => {
    it('refuses a slug that climbs out of the schedules folder', async () => {
        expect(() => scheduleExists(id, '../x')).toThrow(expect.objectContaining({ status: 400 }))
        await expect(readSchedule(id, '../x')).rejects.toMatchObject({ status: 400 })
        await expect(markFired(id, '../x', 'now')).rejects.toMatchObject({ status: 400 })
        await expect(deleteSchedule(id, '..')).rejects.toMatchObject({ status: 400 })
    })

    it('serializes a round trip that parses back to the same file', async () => {
        await writeSchedule(id, { name: 'Daily', description: 'Has: a colon', body: 'Line 1\n\nLine 2', cron: '*/5 * * * *' })
        const raw = await readFile(scheduleFile(id, 'daily'), 'utf8')
        expect(raw).toContain("cron: '*/5 * * * *'")
        expect((await readSchedule(id, 'daily')).description).toBe('Has: a colon')
    })
})

// The scheduler marks a schedule fired while the agent may be rewriting it: a read landing in the
// middle of a write used to see an empty file and write back a schedule with no cron and no body.
describe('concurrent writes', () => {
    it('keeps the cron, the body and the last edit while the schedule is marked fired', async () => {
        const created = await writeSchedule(id, { name: 'Daily', body: 'Old.', cron: '0 9 * * *' })
        await Promise.all([
            ...Array.from({ length: 10 }, () => markFired(id, 'daily', '2026-10-16T09:00:00.000Z')),
            writeSchedule(id, { name: 'Daily', body: 'New.' }),
            ...Array.from({ length: 10 }, () => setScheduleEnabled(id, 'daily', true)),
        ])

        const after = await readSchedule(id, 'daily')
        expect(after).toMatchObject({ cron: '0 9 * * *', body: 'New.', lastRunAt: '2026-10-16T09:00:00.000Z', createdAt: created.createdAt })
        expect((await readdir(schedulesDir(id))).filter(name => name.endsWith('.tmp'))).toEqual([])
    })

    it('refuses to rewrite a file that has no front matter', async () => {
        await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *' })
        await writeFile(scheduleFile(id, 'daily'), '')
        await expect(markFired(id, 'daily', '2026-10-16T09:00:00.000Z')).rejects.toThrow(/front matter/)
        expect(await readFile(scheduleFile(id, 'daily'), 'utf8')).toBe('')
    })
})

describe('a script routine', () => {
    it('keeps its command and settings across a write and a read, and runs no model', async () => {
        await writeSchedule(id, { name: 'Sync prices', body: 'python3 scripts/sync_prices.py', cron: '0 */6 * * *', kind: 'script', script: { runsOn: null, folder: 'shared/scripts', timeoutSec: 900, notify: 'always' }, provider: 'anthropic', model: 'claude-opus-4-8', effort: 'high' })
        const raw = await readFile(scheduleFile(id, 'sync-prices'), 'utf8')
        expect(raw).toContain('kind: script')
        expect(raw).toContain('timeoutSec: 900')
        expect(await readSchedule(id, 'sync-prices')).toMatchObject({
            kind: 'script',
            script: { runsOn: null, folder: 'shared/scripts', timeoutSec: 900, notify: 'always' },
            body: 'python3 scripts/sync_prices.py',
            provider: null,
            model: null,
            connectionId: null,
            effort: null,
        })
    })

    it('fills the defaults a sparse script file leaves out, and drops a timeout it does not offer', async () => {
        await rawSchedule('bare-script', 'kind: script\ncron: 0 9 * * *\ntimeoutSec: 7', 'ls')
        expect((await readSchedule(id, 'bare-script')).script).toEqual({ runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' })
    })

    it('keeps the computer a script runs on when another of its settings is not offered any more', async () => {
        await rawSchedule('nas-backup', 'kind: script\ncron: 0 2 * * *\nrunsOn: pc-1\nfolder: /volume1\ntimeoutSec: 7\nnotify: always', 'rsync -a a b')
        expect((await readSchedule(id, 'nas-backup')).script).toEqual({ runsOn: 'pc-1', folder: '/volume1', timeoutSec: 300, notify: 'always' })
    })

    it('leaves the file of an instruction as it was, without any script key', async () => {
        await writeSchedule(id, { name: 'Brief', body: 'Write the brief.', cron: '0 8 * * *' })
        const raw = await readFile(scheduleFile(id, 'brief'), 'utf8')
        expect(raw).not.toMatch(/kind|runsOn|timeoutSec|notify/)
    })

    it('turns back into an instruction without its script settings', async () => {
        await writeSchedule(id, { name: 'Sync', body: 'ls', cron: '0 9 * * *', kind: 'script' })
        const next = await updateScheduleAt(id, 'sync', { kind: 'instruction', body: 'List the files.' })
        expect(next).toMatchObject({ kind: 'instruction', script: null, body: 'List the files.' })
        expect(await readFile(scheduleFile(id, 'sync'), 'utf8')).not.toContain('kind:')
    })
})

describe('a routine that carries on its chat (RER-1186)', () => {
    it('keeps its conversation across a write, an edit and a read', async () => {
        await writeSchedule(id, { name: 'Retest', body: 'Run the test again.', runAt: '2026-12-15T10:10:00.000Z', conversationId: 'chat-1' })
        expect(await readFile(scheduleFile(id, 'retest'), 'utf8')).toContain('conversation: chat-1')
        await updateScheduleAt(id, 'retest', { body: 'Run both tests again.' })
        await markFired(id, 'retest', '2026-12-15T10:10:01.000Z')
        expect(await readSchedule(id, 'retest')).toMatchObject({ conversationId: 'chat-1', body: 'Run both tests again.' })
    })

    it('leaves the file of every other routine without the key', async () => {
        await writeSchedule(id, { name: 'Brief', body: 'Write the brief.', cron: '0 8 * * *' })
        expect(await readFile(scheduleFile(id, 'brief'), 'utf8')).not.toContain('conversation')
        expect((await readSchedule(id, 'brief')).conversationId).toBeNull()
    })

    it('drops it on a script, which has no conversation', async () => {
        await writeSchedule(id, { name: 'Sync', body: 'ls', cron: '0 9 * * *', kind: 'script', conversationId: 'chat-1' })
        expect((await readSchedule(id, 'sync')).conversationId).toBeNull()
    })
})

describe('a routine every N weeks', () => {
    it('writes the cadence only when it has one, and reads it back', async () => {
        await writeSchedule(id, { name: 'Weekly', body: 'Report.', cron: '0 9 * * 1', timezone: 'Europe/Paris' })
        expect(await readFile(scheduleFile(id, 'weekly'), 'utf8')).not.toMatch(/everyWeeks|weeksFrom/)

        const created = await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 9 * * 1', timezone: 'Europe/Paris', everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect(created).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect(await readSchedule(id, 'fortnightly')).toEqual({ ...created, body: 'Report.' })
    })

    it('starts on the week of its next run when no first week is given', async () => {
        const created = await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 9 * * 1', timezone: 'Europe/Paris', everyWeeks: 2 })
        expect(created.weeksFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(new Date(`${created.weeksFrom}T12:00:00Z`).getUTCDay()).toBe(1)
    })

    it('keeps its first week when the day or the time changes, and takes a new one with a new cadence', async () => {
        await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 9 * * 1', everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect(await updateScheduleAt(id, 'fortnightly', { cron: '0 17 * * 5' })).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect(await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 8 * * 2' })).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect((await updateScheduleAt(id, 'fortnightly', { everyWeeks: 3 })).weeksFrom).not.toBe('2026-12-14')
        expect(await updateScheduleAt(id, 'fortnightly', { everyWeeks: 3, weeksFrom: '2027-01-04' })).toMatchObject({ everyWeeks: 3, weeksFrom: '2027-01-04' })
    })

    it('goes back to every week on 1 or null, and a one-off keeps no cadence', async () => {
        await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 9 * * 1', everyWeeks: 2 })
        expect(await updateScheduleAt(id, 'fortnightly', { everyWeeks: 1 })).toMatchObject({ everyWeeks: null, weeksFrom: null })
        expect(await readFile(scheduleFile(id, 'fortnightly'), 'utf8')).not.toMatch(/everyWeeks/)
        await updateScheduleAt(id, 'fortnightly', { everyWeeks: 2 })
        expect(await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', everyWeeks: null })).toMatchObject({ everyWeeks: null, weeksFrom: null })

        expect(await writeSchedule(id, { name: 'Once', body: 'Do it.', runAt: '2026-12-20T09:00:00.000Z', everyWeeks: 2 })).toMatchObject({ everyWeeks: null, weeksFrom: null })
    })

    it('reads a cadence edited by hand only when it is a whole number of weeks', async () => {
        await rawSchedule('odd', "cron: '0 9 * * 1'\neveryWeeks: 'two'\nweeksFrom: '2026-12-14'")
        await rawSchedule('one', "cron: '0 9 * * 1'\neveryWeeks: 1")
        await rawSchedule('two', "cron: '0 9 * * 1'\neveryWeeks: 2\nweeksFrom: '2026-12-14'")
        expect(await readSchedule(id, 'odd')).toMatchObject({ everyWeeks: null, weeksFrom: null })
        expect(await readSchedule(id, 'one')).toMatchObject({ everyWeeks: null, weeksFrom: null })
        expect(await readSchedule(id, 'two')).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14' })
    })

    it('reads an unquoted first week as its date, and a cadence with no first week as every week', async () => {
        await rawSchedule('unquoted', "cron: '0 9 * * 1'\neveryWeeks: 2\nweeksFrom: 2026-12-14")
        await rawSchedule('unanchored', "cron: '0 9 * * 1'\neveryWeeks: 2")
        await rawSchedule('bad-date', "cron: '0 9 * * 1'\neveryWeeks: 2\nweeksFrom: 'next monday'")
        expect(await readSchedule(id, 'unquoted')).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14' })
        expect(await readSchedule(id, 'unanchored')).toMatchObject({ everyWeeks: null, weeksFrom: null })
        expect(await readSchedule(id, 'bad-date')).toMatchObject({ everyWeeks: null, weeksFrom: null })
    })

    it('keeps the cadence when the scheduler marks it fired', async () => {
        await writeSchedule(id, { name: 'Fortnightly', body: 'Report.', cron: '0 9 * * 1', everyWeeks: 2, weeksFrom: '2026-12-14' })
        await markFired(id, 'fortnightly', '2026-12-14T08:00:05.000Z')
        expect(await readSchedule(id, 'fortnightly')).toMatchObject({ everyWeeks: 2, weeksFrom: '2026-12-14', lastRunAt: '2026-12-14T08:00:05.000Z' })
    })
})

// RER-1654: a one-off that ran, given a new time and switched back on, stayed paused for ever, and a
// routine moved from one mode to the other kept both, the old date winning over the new cron.
describe('changing when a routine runs', () => {
    const firedAt = '2026-12-23T08:56:14.934Z'
    const now = new Date('2026-12-23T09:20:00.000Z')
    // What the web editor sends: the field of the other mode is undefined, so JSON drops it.
    const sent = <T extends object>(patch: T): T => JSON.parse(JSON.stringify(patch))

    async function firedOneOff(name: string) {
        const created = await writeSchedule(id, { name, body: 'Draft the mails.', runAt: '2026-12-23T08:56:00.000Z', timezone: 'Europe/Berlin' })
        await markFired(id, created.slug, firedAt)
        return created.slug
    }

    it('runs a one-off again at the new time it is given after its run', async () => {
        const slug = await firedOneOff('Once')
        const rescheduled = await updateScheduleAt(id, slug, { runAt: '2026-12-23T09:30:00.000Z', enabled: true })
        expect(rescheduled).toMatchObject({ enabled: true, runAt: '2026-12-23T09:30:00.000Z', lastRunAt: null })
        expect(nextRunAt(rescheduled, now)).toBe('2026-12-23T09:30:00.000Z')
        expect(isDue(rescheduled, new Date('2026-12-23T09:30:01.000Z'))).toBe(true)
    })

    it('switches a one-off that ran back on with its new time, unless told to keep it off', async () => {
        const slug = await firedOneOff('Once')
        expect(await updateScheduleAt(id, slug, { runAt: '2026-12-23T09:30:00.000Z', enabled: false })).toMatchObject({ enabled: false, lastRunAt: null })
        await markFired(id, slug, firedAt)
        expect(await updateScheduleAt(id, slug, { runAt: '2026-12-23T09:30:00.000Z' })).toMatchObject({ enabled: true, lastRunAt: null })
    })

    it('keeps a one-off done when it is given a date it already ran past', async () => {
        const slug = await firedOneOff('Once')
        const redated = await updateScheduleAt(id, slug, { runAt: '2026-12-23T08:00:00.000Z' })
        expect(redated).toMatchObject({ lastRunAt: firedAt, enabled: false })
        expect(nextRunAt(await updateScheduleAt(id, slug, { runAt: '2026-12-23T08:00:00.000Z', enabled: true }), now)).toBeNull()
    })

    it('turns a one-off into a recurring routine, and back, keeping only the mode last given', async () => {
        const slug = await firedOneOff('Mails')
        const recurring = await updateScheduleAt(id, slug, sent({ cron: '17 10 * * 3', runAt: undefined, everyWeeks: 1, enabled: true }))
        expect(recurring).toMatchObject({ cron: '17 10 * * 3', runAt: null })
        expect(nextRunAt(recurring, now)).toBe('2026-12-30T09:17:00.000Z')
        // Counted from the one-off's run, the slot of 09:17 this morning would fire at once.
        expect(recurring.lastRunAt).toBe(firedAt)
        expect(isDue(recurring, new Date())).toBe(false)

        const once = await updateScheduleAt(id, slug, sent({ runAt: '2026-12-23T09:30:00.000Z', cron: undefined, enabled: true }))
        expect(once).toMatchObject({ cron: null, runAt: '2026-12-23T09:30:00.000Z', lastRunAt: null, countsFrom: null, everyWeeks: null })
        expect(isDue(once, new Date('2026-12-23T09:30:01.000Z'))).toBe(true)
    })

    it('applies the same rule to a routine written again under its name', async () => {
        await firedOneOff('Once')
        const rewritten = await writeSchedule(id, { name: 'Once', body: 'Draft the mails.', runAt: '2026-12-24T09:30:00.000Z' })
        expect(rewritten).toMatchObject({ runAt: '2026-12-24T09:30:00.000Z', lastRunAt: null, enabled: true })

        expect(await writeSchedule(id, { name: 'Once', body: 'Draft the mails.', cron: '0 9 * * 1' })).toMatchObject({ cron: '0 9 * * 1', runAt: null })
    })
})

// RER-1819: a weekly routine moved from 09:00 to 11:00 the same week ran within a tick of the save, its
// new slot of that week falling after its last run.
describe('a recurring routine given a new time (RER-1819)', () => {
    const minutes = (n: number) => n * 60_000

    async function ranAt(name: string, cron: string, lastRunAt: string, timezone = 'UTC') {
        const created = await writeSchedule(id, { name, body: 'x', cron, timezone })
        await markFired(id, created.slug, lastRunAt)
        return created.slug
    }

    function utcCron(at: Date): string {
        return `${at.getUTCMinutes()} ${at.getUTCHours()} * * *`
    }

    it.each([
        ['Monday Funding Opportunities', '0 9 * * 1', '2026-12-21T01:01:47.000Z', '30 13 * * 1'],
        ['Weekly Public Website Audit', '0 9 * * 2', '2026-12-22T01:02:18.000Z', '0 11 * * 2'],
        ['Weekly Programme Evidence Review', '0 9 * * 3', '2026-12-23T01:00:58.000Z', '0 11 * * 3'],
    ])('waits for the next time of %s instead of the slot already passed', async (name, oldCron, lastRunAt, newCron) => {
        const slug = await ranAt(name, oldCron, lastRunAt, 'Asia/Singapore')
        const retimed = await updateScheduleAt(id, slug, { cron: newCron })
        const now = new Date()
        expect(retimed.lastRunAt).toBe(lastRunAt)
        expect(isDue(retimed, now)).toBe(false)
        expect(new Date(nextRunAt(retimed, now)!).getTime()).toBeGreaterThan(now.getTime())
    })

    it('runs a routine moved the same day at its new time, and not one moved to a time already passed', async () => {
        const now = new Date()
        const slug = await ranAt('Daily', utcCron(new Date(now.getTime() - minutes(120))), new Date(now.getTime() - minutes(120)).toISOString())

        const passed = await updateScheduleAt(id, slug, { cron: utcCron(new Date(now.getTime() - minutes(60))) })
        expect(isDue(passed, new Date())).toBe(false)

        const later = await updateScheduleAt(id, slug, { cron: utcCron(new Date(now.getTime() + minutes(60))) })
        expect(isDue(later, new Date(now.getTime() + minutes(50)))).toBe(false)
        expect(isDue(later, new Date(now.getTime() + minutes(61)))).toBe(true)
    })

    it('counts a new timezone or a new cadence in weeks from now too', async () => {
        const lastRunAt = '2026-12-21T09:00:00.000Z'
        const zoned = await ranAt('Zoned', '0 9 * * 1', lastRunAt)
        const weekly = await ranAt('Fortnightly', '0 9 * * 1', lastRunAt)

        for (const retimed of [await updateScheduleAt(id, zoned, { timezone: 'Asia/Singapore' }), await updateScheduleAt(id, weekly, { everyWeeks: 2 })]) {
            expect(retimed.lastRunAt).toBe(lastRunAt)
            expect(isDue(retimed, new Date())).toBe(false)
        }
    })

    it('keeps the last run when the time it is sent is the one it had', async () => {
        const lastRunAt = '2026-12-21T09:00:00.000Z'
        const slug = await ranAt('Kept', '0 9 * * 1', lastRunAt)

        expect(await updateScheduleAt(id, slug, { cron: '0 9 * * 1', timezone: 'UTC' })).toMatchObject({ lastRunAt })
        expect(await updateScheduleAt(id, slug, { body: 'y', name: 'Kept again' })).toMatchObject({ lastRunAt })
        expect(await writeSchedule(id, { name: 'Kept', body: 'z', cron: '0 9 * * 1' })).toMatchObject({ lastRunAt })
    })

    it('counts a routine written again under its name with a new time from now', async () => {
        await ranAt('Rewritten', '0 9 * * 1', '2026-12-21T09:00:00.000Z')
        const rewritten = await writeSchedule(id, { name: 'Rewritten', body: 'x', cron: '0 11 * * 1' })
        expect(rewritten.lastRunAt).toBe('2026-12-21T09:00:00.000Z')
        expect(isDue(rewritten, new Date())).toBe(false)
    })

    it('leaves a routine that is off as it is, and counts from when it is switched back on', async () => {
        const lastRunAt = '2026-12-21T09:00:00.000Z'
        const slug = await ranAt('Paused', '0 9 * * 1', lastRunAt)
        await setScheduleEnabled(id, slug, false)

        expect(await updateScheduleAt(id, slug, { cron: '0 11 * * 1' })).toMatchObject({ enabled: false, lastRunAt })
        const switchedOn = await updateScheduleAt(id, slug, { enabled: true })
        expect(switchedOn.lastRunAt).toBe(lastRunAt)
        expect(isDue(switchedOn, new Date())).toBe(false)
    })
})

// RER-2191: the save itself was shown as the last run, by the app and to the coworker.
describe('the last run of a routine (RER-2191)', () => {
    it('stays empty until the routine runs, whatever its timing goes through', async () => {
        const { slug } = await writeSchedule(id, { name: 'Never', body: 'x', cron: '0 9 * * 1', timezone: 'UTC' })
        for (const patch of [{ cron: '0 11 * * 1' }, { timezone: 'Asia/Singapore' }, { everyWeeks: 2 }, { enabled: false }, { enabled: true }]) {
            expect(await updateScheduleAt(id, slug, patch)).toMatchObject({ lastRunAt: null })
        }
        expect(await writeSchedule(id, { name: 'Never', body: 'x', cron: '0 12 * * 1' })).toMatchObject({ lastRunAt: null })

        const once = await writeSchedule(id, { name: 'Once', body: 'x', runAt: '2099-01-01T00:00:00.000Z' })
        expect(await updateScheduleAt(id, once.slug, { cron: '0 9 * * 1' })).toMatchObject({ runAt: null, lastRunAt: null })
    })

    it('moves with the next run, which the following one is counted from', async () => {
        const { slug } = await writeSchedule(id, { name: 'Moved', body: 'x', cron: '0 9 * * *', timezone: 'UTC' })
        await updateScheduleAt(id, slug, { cron: '0 11 * * *' })
        await markFired(id, slug, '2099-01-05T11:00:05.000Z')

        const ran = await readSchedule(id, slug)
        expect(ran).toMatchObject({ lastRunAt: '2099-01-05T11:00:05.000Z', countsFrom: null })
        expect(isDue(ran, new Date('2099-01-06T10:59:00.000Z'))).toBe(false)
        expect(isDue(ran, new Date('2099-01-06T11:00:30.000Z'))).toBe(true)
    })

    it('stays what it was when an occurrence is skipped, while a one-off skipped is done', async () => {
        const daily = await writeSchedule(id, { name: 'Daily', body: 'x', cron: '0 9 * * *', timezone: 'UTC' })
        const once = await writeSchedule(id, { name: 'Once', body: 'x', runAt: '2026-10-01T10:00:00.000Z' })
        await markFired(id, daily.slug, '2026-09-01T09:00:00.000Z')
        const at = '2026-10-02T12:00:00.000Z'
        await skipOccurrence(id, daily.slug, at)
        await skipOccurrence(id, once.slug, at)

        const skipped = await readSchedule(id, daily.slug)
        expect(skipped).toMatchObject({ enabled: true, lastRunAt: '2026-09-01T09:00:00.000Z', countsFrom: at })
        expect(isDue(skipped, new Date(at))).toBe(false)
        expect(await readSchedule(id, once.slug)).toMatchObject({ enabled: false, lastRunAt: at })
    })
})
