import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-remote-computers-signed-'))
delete process.env.RERUN_API_KEY

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { dataVersionPath, remoteComputersPath, remoteDir } = await import('../config/paths.js')
const { setEnv } = await import('../config/env.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')
const { readComputers } = await import('../remote/store.js')

// A computer as the engine wrote it before RER-1785: no signature, the settings its owner chose.
const STUDIO = { id: 'c1', handle: 'studio-pc', name: 'Studio PC', settings: { mode: 'remember', unattended: true, allowedPrograms: ['ffmpeg'], askAlways: ['git push'] }, lastSeenAt: null, appVersion: '1.4.0', protocol: 3, capabilities: ['shell'], facts: null }

async function writeFile18(computers: unknown[]): Promise<string> {
    await mkdir(remoteDir(), { recursive: true })
    const text = `${JSON.stringify({ computers }, null, 4)}\n`
    await writeFile(remoteComputersPath(), text, { encoding: 'utf8', mode: 0o600 })
    return text
}

describe('v18 to v19: remote-computers-signed', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'remote-computers-signed')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(remoteDir(), { recursive: true, force: true })
        setEnv({ RERUN_API_KEY: 'box-key' })
    })

    afterEach(() => setEnv({ RERUN_API_KEY: '' }))

    it('signs the computers of a v18 file so they are read with the settings their owners set', async () => {
        await writeFile18([STUDIO])
        await writeDataVersion(18)
        await migrateDataDir()

        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        const [studio] = await readComputers()
        expect(studio!.settings).toMatchObject({ mode: 'remember', unattended: true, allowedPrograms: ['ffmpeg'], askAlways: ['git push'] })
    })

    it('leaves a computer already signed as it is, and replays without harm', async () => {
        await writeFile18([STUDIO, { ...STUDIO, id: 'c2', handle: 'laptop', sig: 'kept-as-it-is' }])
        await step.up()
        const once = await readFile(remoteComputersPath(), 'utf8')
        await step.up()

        expect(await readFile(remoteComputersPath(), 'utf8')).toBe(once)
        const file = JSON.parse(once) as { computers: { id: string; sig: string }[] }
        expect(file.computers.find(c => c.id === 'c2')!.sig).toBe('kept-as-it-is')
        expect(file.computers.find(c => c.id === 'c1')!.sig).toEqual(expect.any(String))
    })

    it('signs nothing on an engine with no key, and leaves a file that does not read', async () => {
        setEnv({ RERUN_API_KEY: '' })
        const text = await writeFile18([STUDIO])
        await step.up()
        expect(await readFile(remoteComputersPath(), 'utf8')).toBe(text)

        setEnv({ RERUN_API_KEY: 'box-key' })
        await writeFile(remoteComputersPath(), '{ not json', 'utf8')
        await step.up()
        expect(await readFile(remoteComputersPath(), 'utf8')).toBe('{ not json')
    })
})
