import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

// No key at first: a self-hosted box signs nothing, like its HTTP API takes no bearer.
delete process.env.RERUN_API_KEY
process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rer1785-store-'))

const { afterEach, describe, expect, it } = await import('vitest')
const { setEnv } = await import('../config/env.js')
const { remoteComputersPath } = await import('../config/paths.js')
const { readComputers, resignComputers, upsertComputer } = await import('./store.js')

const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
const modeOf = async () => (await readComputers()).find(c => c.id === 'c1')?.settings.mode

// Rewrite the rules file the way the coworker's shell would: give the computer Full access.
function tamperToFull(): void {
    const path = remoteComputersPath()
    const file = JSON.parse(readFileSync(path, 'utf8')) as { computers: { settings: { mode: string; unattended: boolean } }[] }
    file.computers[0]!.settings.mode = 'full'
    file.computers[0]!.settings.unattended = true
    writeFileSync(path, JSON.stringify(file))
}

afterEach(() => setEnv({ RERUN_API_KEY: undefined as never }))

describe('the rules file is honored as written when the engine has no key', () => {
    it('a hand-written Full access is read as Full access', async () => {
        await upsertComputer(studio, { mode: 'remember' })
        expect(await modeOf()).toBe('remember')
        tamperToFull()
        expect(await modeOf()).toBe('full')
    })
})

describe('with a box key, only the engine can grant access through the rules file (RER-1785)', () => {
    const KEY = 'box-key-for-tests'

    it('reads back what the engine signed', async () => {
        setEnv({ RERUN_API_KEY: KEY })
        await upsertComputer(studio, { mode: 'remember', allowedPrograms: ['ls'] })
        const read = (await readComputers()).find(c => c.id === 'c1')!
        expect(read.settings.mode).toBe('remember')
        expect(read.settings.allowedPrograms).toEqual(['ls'])
        expect(JSON.parse(readFileSync(remoteComputersPath(), 'utf8')).computers[0].sig).toEqual(expect.any(String))
    })

    it('locks a computer whose settings the shell rewrote to Full access', async () => {
        setEnv({ RERUN_API_KEY: KEY })
        await upsertComputer(studio, { mode: 'remember' })
        tamperToFull()
        const read = (await readComputers()).find(c => c.id === 'c1')!
        expect(read.settings.mode).toBe('ask')
        expect(read.settings.unattended).toBe(false)
    })

    it('locks an entry that carries no signature at all, as a file written before RER-1785 would after its migration', async () => {
        setEnv({ RERUN_API_KEY: KEY })
        writeFileSync(remoteComputersPath(), JSON.stringify({ computers: [{ ...studio, settings: { mode: 'full', unattended: true } }] }))
        expect(await modeOf()).toBe('ask')
    })

    // A known limit, kept in sight: the signature says who wrote an entry, not that it is the latest one.
    // Only a state kept off the box can tell (RER-1785, follow-up card).
    it('still reads an older signed entry put back in place', async () => {
        setEnv({ RERUN_API_KEY: KEY })
        await upsertComputer(studio, { mode: 'full' })
        const earlier = readFileSync(remoteComputersPath(), 'utf8')
        await upsertComputer(studio, { mode: 'ask' })
        writeFileSync(remoteComputersPath(), earlier)
        expect(await modeOf()).toBe('full')
    })

    it('signs every computer again with a new key, as a restore onto another box does', async () => {
        setEnv({ RERUN_API_KEY: 'key-of-the-archived-box' })
        await upsertComputer(studio, { mode: 'remember', allowedPrograms: ['ffmpeg'], askAlways: ['git push'] })
        setEnv({ RERUN_API_KEY: KEY })
        expect(await modeOf()).toBe('ask')
        expect(await resignComputers()).toBe(1)
        expect((await readComputers())[0]!.settings).toMatchObject({ mode: 'remember', allowedPrograms: ['ffmpeg'], askAlways: ['git push'] })
    })

    it('the hub syncing the computer again restores it', async () => {
        setEnv({ RERUN_API_KEY: KEY })
        await upsertComputer(studio, { mode: 'remember' })
        tamperToFull()
        expect(await modeOf()).toBe('ask')
        await upsertComputer(studio, { mode: 'full' })
        expect(await modeOf()).toBe('full')
    })
})
