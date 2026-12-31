import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { vi } from 'vitest'

const commands = vi.hoisted(() => [] as { command: string; args: string[] }[])

vi.mock('node:child_process', () => ({
    execFile: (command: string, args: string[], ...rest: unknown[]) => {
        commands.push({ command, args })
        const done = rest.at(-1) as (err: Error | null, out: { stdout: string; stderr: string }) => void
        done(null, { stdout: '', stderr: '' })
    },
}))

const HOME = mkdtempSync(resolve(tmpdir(), 'rerun-storage-home-'))
const RELEASES = mkdtempSync(resolve(tmpdir(), 'rerun-storage-opt-'))
// The data-dir of a Rerun Cloud machine sits in the home of the service's account.
const DATA = resolve(HOME, 'rerun')
const CHROMIUM = resolve(HOME, '.cache/ms-playwright/chromium-1248')
// Written by hand, it may end with a slash.
process.env.RERUN_DATA_DIR = `${DATA}/`

const { describe, expect, it } = await import('vitest')
const { clearStorage, measureStorage, parseJournalDiskUsage, STORAGE_CACHES } = await import('./storage.js')

const MIB = 1024 ** 2
const GIB = 1024 ** 3

function file(path: string, mib: number, ageDays = 0) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, randomBytes(mib * MIB))
    if (ageDays) {
        const when = new Date(Date.now() - ageDays * 24 * 60 * 60_000)
        utimesSync(path, when, when)
    }
}

const agent = (id: string, name: string) => {
    mkdirSync(resolve(DATA, 'agents', id), { recursive: true })
    writeFileSync(resolve(DATA, 'agents', id, 'config.json'), JSON.stringify({ name }))
}

agent('ada', 'Sales Scout')
agent('foreman', 'Chief of Staff')
for (const name of ['a.csv', 'b.csv', 'c.csv']) file(resolve(DATA, 'agents/ada/workspace/scrapes/leads', name), 2)
file(resolve(DATA, 'agents/ada/workspace/old-export.zip'), 3, 30)
file(resolve(DATA, 'agents/ada/workspace/chat-uploads/photo.png'), 2)
file(resolve(DATA, 'agents/ada/data/agent.db'), 2)
file(resolve(DATA, 'agents/foreman/workspace/notes.md'), 1)
file(resolve(DATA, 'shared/clients/report.zip'), 3)
file(resolve(DATA, 'brain-db/brain.db'), 1)
file(resolve(HOME, '.cache/pip/wheel.whl'), 2)
file(resolve(HOME, '.npm/_cacache/blob'), 2)
file(resolve(HOME, '.cache/huggingface/token'), 0)
file(resolve(HOME, '.local/lib/python3.13/site-packages/torch/lib.so'), 4)
file(resolve(HOME, 'scraper/run-1/page.html'), 2, 30)
file(resolve(HOME, 'scraper/run-2/page.html'), 2, 30)
file(resolve(HOME, '.cache/ms-playwright/chromium-1194/chrome'), 3)
file(resolve(CHROMIUM, 'chrome-linux/chrome'), 5)
file(resolve(RELEASES, 'releases/abc/dist.js'), 2)
file(resolve(DATA, 'rerun.db'), 1)
file(resolve(DATA, 'tools/meet/1/browsers/chrome'), 3)
file(resolve(DATA, 'agents/half-deleted/workspace/left.bin'), 2)

const sources = {
    home: HOME,
    now: () => Date.now(),
    statfs: () => ({ totalBytes: 100 * GIB, freeBytes: 60 * GIB }),
    journal: async () => ({ bytes: 5 * MIB, canVacuum: true }),
    rerunDirs: async () => [RELEASES, CHROMIUM],
}

function near(bytes: number, mib: number) {
    expect(bytes).toBeGreaterThanOrEqual(mib * MIB)
    expect(bytes).toBeLessThan((mib + 1) * MIB)
}

describe('what fills the disk', async () => {
    const storage = await measureStorage(sources)
    const place = (id: string) => storage.places.find(item => item.id === id)!

    it('reads the disk and leaves to the system what no place holds', () => {
        expect(storage.diskBytes).toBe(100 * GIB)
        expect(storage.usedBytes).toBe(40 * GIB)
        const counted = storage.places.filter(item => item.kind !== 'system').reduce((sum, item) => sum + item.bytes, 0)
        expect(place('system').bytes).toBe(40 * GIB - counted)
    })

    it('gives each coworker, the Chief of Staff too, its parts, without the chat uploads', () => {
        const ada = place('coworker:ada')
        expect(ada.coworker).toEqual({ id: 'ada', name: 'Sales Scout' })
        near(ada.bytes, 11)
        near(ada.parts!.find(part => part.part === 'files')!.bytes, 9)
        near(ada.parts!.find(part => part.part === 'database')!.bytes, 2)
        expect(place('coworker:foreman').coworker?.name).toBe('Chief of Staff')
    })

    it('lists a folder whose weight is spread out as one item, freed through the files of the coworker', () => {
        const leads = place('coworker:ada').largest.find(item => item.path === 'workspace/scrapes/leads/')!
        expect(leads).toMatchObject({ folder: true, action: 'delete', ref: { root: 'agent', agentId: 'ada', path: 'scrapes/leads' } })
        near(leads.bytes, 6)
        expect(place('coworker:ada').largest.find(item => item.path === 'data/')).toMatchObject({ action: null, ref: null })
    })

    it('counts as grown only what was written this week', () => {
        near(place('coworker:ada').grewBytes, 8)
    })

    it('puts the chat uploads in their own place, with the coworker they were sent to', () => {
        expect(place('uploads').largest).toEqual([expect.objectContaining({ path: 'Sales Scout/chat-uploads/photo.png', action: 'delete', ref: { root: 'agent', agentId: 'ada', path: 'chat-uploads/photo.png' } })])
    })

    it('frees a shared file through the shared folder, never a database', () => {
        expect(place('shared').largest).toEqual([expect.objectContaining({ path: 'shared/clients/report.zip', ref: { root: 'shared', path: 'clients/report.zip' } })])
        expect(place('brain').largest.every(item => item.action === null)).toBe(true)
    })

    it('lists each cache once, clearable, and the logs', () => {
        expect(STORAGE_CACHES).not.toContain('.npm/_cacache')
        expect(place('caches').largest.map(item => item.ref)).toEqual(expect.arrayContaining([{ root: 'caches', cache: '.cache/pip' }, { root: 'caches', cache: '.npm' }]))
        expect(place('caches').clearable).toBe(true)
        expect(place('logs')).toMatchObject({ bytes: 5 * MIB, clearable: false })
    })

    it('counts what the coworkers left in the home once, without the data-dir, the caches nor the browser of Rerun', () => {
        const home = place('home')
        near(home.bytes, 11)
        near(home.grewBytes, 7)
        expect(home.clearable).toBe(false)
        expect(home.largest.map(item => item.path).sort()).toEqual(['~/.cache/ms-playwright/chromium-1194/chrome', '~/.local/lib/python3.13/site-packages/torch/lib.so', '~/scraper/'])
        expect(home.largest.every(item => item.action === null && item.ref === null)).toBe(true)
    })

    it('says what Rerun weighs in the system, what it keeps in the data-dir included, never more than the system', async () => {
        near(place('system').rerunBytes!, 13)
        const full = await measureStorage({ ...sources, statfs: () => ({ totalBytes: 100 * GIB, freeBytes: 100 * GIB }) })
        expect(full.places.find(item => item.id === 'system')).toBeUndefined()
    })

    it('leaves the home in the system where it may be someone’s own', async () => {
        const { places } = await measureStorage({ ...sources, rerunDirs: async () => null })
        expect(places.find(item => item.id === 'home')).toBeUndefined()
        expect(places.find(item => item.id === 'system')).not.toHaveProperty('rerunBytes')
    })

    it('offers to clear the journal only past what a clearing keeps', async () => {
        const logs = async (mib: number) => (await measureStorage({ ...sources, journal: async () => ({ bytes: mib * MIB, canVacuum: true }) })).places.find(item => item.id === 'logs')!
        expect((await logs(16)).clearable).toBe(false)
        expect((await logs(40)).clearable).toBe(true)
    })
})

describe('clearing', () => {
    it('empties one cache of the list and nothing else', async () => {
        await clearStorage('caches', '.cache/pip', sources)
        expect(existsSync(resolve(HOME, '.cache/pip'))).toBe(false)
        expect(existsSync(resolve(HOME, '.npm/_cacache/blob'))).toBe(true)
    })

    it('refuses a path that is not one of the caches', async () => {
        await expect(clearStorage('caches', '../../etc', sources)).rejects.toThrow('Unknown cache')
    })

    it('keeps the Hugging Face sign-in when every cache goes', async () => {
        await clearStorage('caches', undefined, sources)
        expect(existsSync(resolve(HOME, '.npm'))).toBe(false)
        expect(existsSync(resolve(HOME, '.cache/huggingface/token'))).toBe(true)
    })

    it('rotates the journal before vacuuming it, so the logs really go', async () => {
        commands.length = 0
        await clearStorage('logs', undefined, sources)
        const journal = commands.find(({ args }) => args.includes('journalctl'))
        expect(journal).toEqual({ command: 'sudo', args: ['-n', 'journalctl', '--rotate', '--vacuum-size=16M'] })
    })
})

describe('the size of the journal', () => {
    it('reads what journalctl says it takes', () => {
        expect(parseJournalDiskUsage('Archived and active journals take up 1.5G in the file system.')).toBe(Math.round(1.5 * GIB))
        expect(parseJournalDiskUsage('Archived and active journals take up 24.0M in the file system.')).toBe(24 * MIB)
        expect(parseJournalDiskUsage('No journal files were found.')).toBeNull()
    })
})
