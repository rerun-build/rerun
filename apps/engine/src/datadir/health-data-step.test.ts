import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-health-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { dataVersionPath, healthDir, memberHealthPath } = await import('../config/paths.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')

describe('v20 to v21: health-data', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'health-data')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(healthDir(), { recursive: true, force: true })
    })

    it('makes a folder only the engine reads, from v20', async () => {
        await writeDataVersion(20)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect((await stat(healthDir())).mode & 0o777).toBe(0o700)
    })

    it('keeps what people already share and replays without harm', async () => {
        await mkdir(healthDir(), { recursive: true, mode: 0o755 })
        await writeFile(memberHealthPath('u-1'), '{"kept":true}', 'utf8')
        await step.up()
        await step.up()
        expect(await readFile(memberHealthPath('u-1'), 'utf8')).toBe('{"kept":true}')
        expect((await stat(healthDir())).mode & 0o777).toBe(0o700)
    })
})
