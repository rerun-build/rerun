import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-published-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { agentsDir, dataVersionPath, publishedDir, workspaceDir } = await import('../config/paths.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')

describe('v21 to v22: published-files', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'published-files')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(agentsDir(), { recursive: true, force: true })
    })

    it('gives every coworker of a v21 data-dir its folder, outside its workspace', async () => {
        await mkdir(workspaceDir('alpha'), { recursive: true })
        await mkdir(workspaceDir('foreman'), { recursive: true })
        await writeDataVersion(21)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect((await stat(publishedDir('alpha'))).isDirectory()).toBe(true)
        expect((await stat(publishedDir('foreman'))).isDirectory()).toBe(true)
        expect(publishedDir('alpha').startsWith(workspaceDir('alpha'))).toBe(false)
    })

    it('keeps what is already published and replays without harm', async () => {
        await mkdir(resolve(publishedDir('alpha'), 'site-1/100'), { recursive: true })
        await writeFile(resolve(publishedDir('alpha'), 'site-1/100/0'), 'online', 'utf8')
        await step.up()
        await step.up()
        expect(await readFile(resolve(publishedDir('alpha'), 'site-1/100/0'), 'utf8')).toBe('online')
    })

    it('has nothing to do on a data-dir without a coworker', async () => {
        await expect(step.up()).resolves.toBeUndefined()
    })
})
