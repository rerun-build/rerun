import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-datadir-box-routes-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { boxRoutesPath, connectionsDir, dataVersionPath } = await import('../config/paths.js')
const { DATA_DIR_MIGRATIONS, DATA_DIR_VERSION } = await import('./migrations.js')
const { migrateDataDir } = await import('./ladder.js')
const { readDataVersion, writeDataVersion } = await import('./version.js')

describe('v11 to v12: box-routes', () => {
    const step = DATA_DIR_MIGRATIONS.find(s => s.id === 'box-routes')!

    beforeEach(async () => {
        await rm(dataVersionPath(), { force: true })
        await rm(boxRoutesPath(), { force: true })
    })

    it('writes Smart routing switched off with no route, from v11', async () => {
        await writeDataVersion(11)
        await migrateDataDir()
        expect(readDataVersion()).toBe(DATA_DIR_VERSION)
        expect(JSON.parse(await readFile(boxRoutesPath(), 'utf8'))).toEqual({ enabled: false, routes: [] })
    })

    it('keeps the routes already there and replays without harm', async () => {
        const routes = JSON.stringify({ enabled: true, routes: [{ id: 'r1', name: 'Code', description: 'asks for code', examples: [], pick: null, effort: null, template: 'code' }] })
        await mkdir(connectionsDir(), { recursive: true })
        await writeFile(boxRoutesPath(), routes, 'utf8')
        await step.up()
        await step.up()
        expect(await readFile(boxRoutesPath(), 'utf8')).toBe(routes)
    })
})
