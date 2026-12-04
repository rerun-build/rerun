import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-shareddb-'))

const { describe, expect, it } = await import('vitest')
const { getSharedDb, readSharedDbSchema, recordTableOwnership, sharedDbExists, SHARED_HIDDEN_TABLES } = await import('./sharedDb.js')
const { executeStore, listTables } = await import('./sqlStore.js')

describe('shared database', () => {
    it('is a single client for the whole process', async () => {
        expect(await getSharedDb()).toBe(await getSharedDb())
        expect(sharedDbExists()).toBe(true)
    })

    it('hides its own bookkeeping table', async () => {
        const client = await getSharedDb()
        const names = (await listTables(client, SHARED_HIDDEN_TABLES)).map(t => t.name)
        expect(names).not.toContain('_rerun_shared_tables')
    })

    it('remembers which agent created a table', async () => {
        const client = await getSharedDb()
        await executeStore(client, { sql: 'CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, email TEXT)', params: [] })
        await recordTableOwnership(client, ['CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY, email TEXT)'], 'alice')
        expect(await readSharedDbSchema()).toContain('leads(id INTEGER PK, email TEXT) created by alice')
    })

    it('keeps the first creator when another agent re-runs the same CREATE', async () => {
        const client = await getSharedDb()
        await recordTableOwnership(client, ['CREATE TABLE IF NOT EXISTS leads (id INTEGER)'], 'bob')
        expect(await readSharedDbSchema()).toContain('created by alice')
    })

    it('reads a quoted table name and follows a rename', async () => {
        const client = await getSharedDb()
        await executeStore(client, { sql: 'CREATE TABLE "odd name" (x TEXT)', params: [] })
        await recordTableOwnership(client, ['CREATE TABLE "odd name" (x TEXT)'], 'carol')
        expect(await readSharedDbSchema()).toContain('odd name(x TEXT) created by carol')

        await executeStore(client, { sql: 'ALTER TABLE "odd name" RENAME TO renamed', params: [] })
        await recordTableOwnership(client, ['ALTER TABLE "odd name" RENAME TO renamed'], 'carol')
        expect(await readSharedDbSchema()).toContain('renamed(x TEXT) created by carol')
    })

    it('forgets a dropped table', async () => {
        const client = await getSharedDb()
        await executeStore(client, { sql: 'DROP TABLE renamed', params: [] })
        await recordTableOwnership(client, ['DROP TABLE renamed'], 'carol')
        expect(await readSharedDbSchema()).not.toContain('renamed')
    })

    it('never lets a bookkeeping failure break the statement that triggered it', async () => {
        const client = await getSharedDb()
        await expect(recordTableOwnership(client, ['CREATE TABLE'], 'dave')).resolves.toBeUndefined()
        await expect(recordTableOwnership(client, ["SELECT 'CREATE TABLE ghosts' AS note"], 'dave')).resolves.toBeUndefined()
    })

    it('keeps the name of every table past the table cap, without its columns', async () => {
        const client = await getSharedDb()
        for (let i = 0; i < 6; i++) await executeStore(client, { sql: `CREATE TABLE IF NOT EXISTS bulk_${i} (x TEXT)`, params: [] })
        const capped = await readSharedDbSchema({ maxTables: 3, columnsLeftOut: n => `${n} tables without columns:` })
        expect(capped.split('\n')).toEqual(['bulk_0(x TEXT)', 'bulk_1(x TEXT)', 'bulk_2(x TEXT)', '4 tables without columns:', 'bulk_3', 'bulk_4', 'bulk_5', 'leads created by alice'])
    })

    // RER-640: a decision log 39th in the alphabet fell past 4,000 characters and the Chief of Staff
    // proposed to create one.
    it('keeps the name and owner of every table past the character budget', async () => {
        const client = await getSharedDb()
        const columns = Array.from({ length: 13 }, (_, i) => `column_${i} TEXT`).join(', ')
        for (let i = 0; i < 60; i++) await executeStore(client, { sql: `CREATE TABLE IF NOT EXISTS a_${String(i).padStart(2, '0')} (${columns})`, params: [] })
        const createLog = `CREATE TABLE IF NOT EXISTS log (${columns})`
        await executeStore(client, { sql: createLog, params: [] })
        await recordTableOwnership(client, [createLog], 'erin')

        const capped = await readSharedDbSchema({ maxTables: 40, maxChars: 4000, columnsLeftOut: n => `${n} tables without columns:` })
        const lines = capped.split('\n')
        const heading = lines.findIndex(line => line.endsWith('tables without columns:'))
        expect(heading).toBeGreaterThan(0)
        expect(lines.slice(0, heading).join('\n').length).toBeLessThanOrEqual(4000)
        expect(lines.slice(heading + 1)).toContain('log created by erin')
        expect(capped).not.toContain('log(')
        const tables = await listTables(client, SHARED_HIDDEN_TABLES)
        for (const { name } of tables) expect(capped).toMatch(new RegExp(`^${name}\\b`, 'm'))
    })
})
