import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-space-routes-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { connectionsDir, dataVersionPath, spaceRoutesPath } = await import('../config/paths.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')

describe('v19 to v20: space-routes', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'space-routes')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(spaceRoutesPath(), { force: true })
    })

    it('writes no route for any Box, from v19', async () => {
        await writeDataVersion(19)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(JSON.parse(await readFile(spaceRoutesPath(), 'utf8'))).toEqual({})
    })

    it('keeps the routes already there and replays without harm', async () => {
        const routes = JSON.stringify({ 'space-1': [{ id: 'r1', name: 'Code', description: 'asks for code', examples: [], pick: null, effort: null, template: 'code' }] })
        await mkdir(connectionsDir(), { recursive: true })
        await writeFile(spaceRoutesPath(), routes, 'utf8')
        await step.up()
        await step.up()
        expect(await readFile(spaceRoutesPath(), 'utf8')).toBe(routes)
    })
})
