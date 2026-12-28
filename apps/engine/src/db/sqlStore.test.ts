import { existsSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-sqlstore-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it } = await import('vitest')
const { createClient } = await import('@libsql/client')
const { openStore, listTables, readTableRows, groupTableRows, deleteTableRows, dropTable, executeStore, queryStore, assertNoAttach, assertNoSqlFileAccess, assertReadOnlySql, withBusyRetry, formatSchema } = await import('./sqlStore.js')
const { getAgentDb, readAgentDbSchema } = await import('./agentDb.js')
const { dropVectorIndex } = await import('./frozen/vector-index.js')

const AGENT = 'agent-data-test'

async function seed() {
    const client = await getAgentDb(AGENT)
    await client.executeMultiple(`
CREATE TABLE contacts (name TEXT, email TEXT);
INSERT INTO contacts (name, email) VALUES ('Alice', 'a@x.com'), ('Bob', 'b@x.com'), ('Carol', 'c@x.com');
CREATE TABLE tags (id TEXT PRIMARY KEY, label TEXT) WITHOUT ROWID;
INSERT INTO tags (id, label) VALUES ('t1', 'urgent');
`)
    return client
}

describe('sqlStore row deletion', () => {
    it('exposes __rowid on rowid tables but not as a visible column', async () => {
        const client = await seed()
        const result = await readTableRows(client, 'contacts', { limit: 50, offset: 0 })
        expect(result.columns).toEqual(['name', 'email'])
        expect(result.rows).toHaveLength(3)
        for (const row of result.rows) expect(row.__rowid).toBeDefined()
    })

    it('deletes a single row by rowid', async () => {
        const client = await getAgentDb(AGENT)
        const before = await readTableRows(client, 'contacts', { limit: 50, offset: 0 })
        const target = before.rows.find(r => r.name === 'Bob')!
        const res = await deleteTableRows(client, 'contacts', [target.__rowid as number])
        expect(res.deleted).toBe(1)
        const after = await readTableRows(client, 'contacts', { limit: 50, offset: 0 })
        expect(after.total).toBe(2)
        expect(after.rows.map(r => r.name)).not.toContain('Bob')
    })

    it('deletes multiple rows in one call', async () => {
        const client = await getAgentDb(AGENT)
        const rows = (await readTableRows(client, 'contacts', { limit: 50, offset: 0 })).rows
        const ids = rows.map(r => r.__rowid as number)
        const res = await deleteTableRows(client, 'contacts', ids)
        expect(res.deleted).toBe(rows.length)
        expect((await readTableRows(client, 'contacts', { limit: 50, offset: 0 })).total).toBe(0)
    })

    it('does not expose __rowid and refuses deletion on WITHOUT ROWID tables', async () => {
        const client = await getAgentDb(AGENT)
        const result = await readTableRows(client, 'tags', { limit: 50, offset: 0 })
        expect(result.rows[0].__rowid).toBeUndefined()
        await expect(deleteTableRows(client, 'tags', ['t1'])).rejects.toThrow(/no rowid/i)
    })

    it('drops an entire table', async () => {
        const client = await getAgentDb(AGENT)
        await dropTable(client, 'tags')
        const names = (await listTables(client)).map(t => t.name)
        expect(names).not.toContain('tags')
    })

    it('rejects operations on unknown tables', async () => {
        const client = await getAgentDb(AGENT)
        await expect(deleteTableRows(client, 'nope', [1])).rejects.toThrow(/not found/i)
        await expect(dropTable(client, 'nope')).rejects.toThrow(/not found/i)
    })

    it('hides the tables it is told to hide, including from reads', async () => {
        const client = await getAgentDb(AGENT)
        await client.execute('CREATE TABLE IF NOT EXISTS _internal (k TEXT)')
        expect((await listTables(client, ['_internal'])).map(t => t.name)).not.toContain('_internal')
        await expect(readTableRows(client, '_internal', { limit: 10, offset: 0, hidden: ['_internal'] })).rejects.toThrow(/not found/i)
    })
})

describe('sqlStore filters and groups', () => {
    async function seedTasks() {
        const client = await openStore('tasks', resolve(dataDir, 'tasks.db'), dataDir)
        await client.executeMultiple(`
CREATE TABLE tasks (title TEXT, status TEXT, points INTEGER);
INSERT INTO tasks VALUES ('a', 'todo', 1), ('b', 'todo', 2), ('c', 'done', 3), ('d', NULL, 5), ('e', 'todo', 8);
`)
        return client
    }

    it('filters on equalities, null included, and counts only what matches', async () => {
        const client = await seedTasks()
        const todo = await readTableRows(client, 'tasks', { limit: 1, offset: 0, where: [{ column: 'status', equals: 'todo' }] })
        expect(todo.total).toBe(3)
        expect(todo.rows).toHaveLength(1)
        const unset = await readTableRows(client, 'tasks', { limit: 10, offset: 0, where: [{ column: 'status', equals: null }] })
        expect(unset.rows.map(r => r.title)).toEqual(['d'])
        const both = await readTableRows(client, 'tasks', { limit: 10, offset: 0, where: [{ column: 'status', equals: 'todo' }, { column: 'points', equals: 8 }] })
        expect(both.rows.map(r => r.title)).toEqual(['e'])
    })

    it('refuses to filter on a column the table does not have', async () => {
        const client = await openStore('tasks', resolve(dataDir, 'tasks.db'), dataDir)
        await expect(readTableRows(client, 'tasks', { limit: 10, offset: 0, where: [{ column: 'owner', equals: 'x' }] })).rejects.toThrow(/Column not found/)
    })

    it('counts and sums every group over the whole table, largest first', async () => {
        const client = await openStore('tasks', resolve(dataDir, 'tasks.db'), dataDir)
        const groups = await groupTableRows(client, 'tasks', { groupBy: 'status', sumColumn: 'points', limit: 10 })
        expect(groups).toEqual([
            { value: 'todo', total: 3, sum: 11 },
            { value: 'done', total: 1, sum: 3 },
            { value: null, total: 1, sum: 5 },
        ])
        expect(await groupTableRows(client, 'tasks', { groupBy: 'status', limit: 1 })).toEqual([{ value: 'todo', total: 3 }])
        const filtered = await groupTableRows(client, 'tasks', { groupBy: 'status', where: [{ column: 'points', equals: 8 }], limit: 10 })
        expect(filtered).toEqual([{ value: 'todo', total: 1 }])
    })
})

describe('sqlStore hardening', () => {
    it('opens every database in WAL with a busy timeout', async () => {
        const client = await getAgentDb(AGENT)
        const journal = await client.execute('PRAGMA journal_mode')
        expect(String(journal.rows[0].journal_mode).toLowerCase()).toBe('wal')
        const timeout = await client.execute('PRAGMA busy_timeout')
        expect(Number(timeout.rows[0].timeout)).toBe(5000)
    })

    it('returns the same client for the same key', async () => {
        expect(await getAgentDb(AGENT)).toBe(await getAgentDb(AGENT))
    })

    it('refuses ATTACH so no database can be reached by path', async () => {
        expect(() => assertNoAttach("ATTACH DATABASE '/tmp/other.db' AS other")).toThrow(/ATTACH/i)
        expect(() => assertNoAttach("SELECT 'attach' AS note")).not.toThrow()
        const client = await getAgentDb(AGENT)
        await expect(executeStore(client, { sql: "ATTACH DATABASE '/tmp/other.db' AS other", params: [] })).rejects.toThrow(/ATTACH/i)
        await expect(
            executeStore(client, { params: [], statements: [{ sql: 'SELECT 1', params: [] }, { sql: "ATTACH DATABASE '/tmp/other.db' AS other", params: [] }] })
        ).rejects.toThrow(/ATTACH/i)
    })

    it('refuses the file functions libsql ships, whatever the quoting', () => {
        for (const sql of [
            "SELECT readfile('/etc/passwd')",
            "SELECT writefile('/tmp/x', 'y')",
            "SELECT name FROM fsdir('/etc')",
            "SELECT load_extension('/tmp/evil.so')",
            "SELECT \"readfile\"('/etc/passwd')",
            "SELECT [readfile]('/etc/passwd')",
            "SELECT `readfile`('/etc/passwd')",
            "SELECT ReadFile('/etc/passwd')",
            "select /* nothing */ readfile ('/etc/passwd')",
            "VACUUM INTO '/tmp/copy.db'",
            'vacuum main into \'/tmp/copy.db\'',
            "SELECT 'a -- b', readfile('/etc/passwd')",
            "SELECT '/*', readfile('/etc/passwd'), '*/'",
            "SELECT '-- x', writefile('/tmp/p', 'y')",
        ]) {
            expect(() => assertNoSqlFileAccess(sql), sql).toThrow(/File access/)
            expect(() => assertNoAttach(sql), sql).toThrow(/File access/)
        }
        expect(() => assertNoSqlFileAccess("SELECT 'readfile' AS note, 1 AS writefile_count")).not.toThrow()
        expect(() => assertNoSqlFileAccess("SELECT * FROM files WHERE path = 'fsdir(x)'")).not.toThrow()
        expect(() => assertNoSqlFileAccess("SELECT 'it''s -- fine' AS s")).not.toThrow()
    })

    it('does not let a comment marker inside a string hide a write from the read-only check', () => {
        expect(() => assertReadOnlySql("WITH x AS (SELECT '--') DELETE FROM t")).toThrow(/writes/)
        expect(() => assertReadOnlySql("SELECT '/*' AS a, 1 AS b; DELETE FROM t; SELECT '*/'")).toThrow(/writes/)
        expect(() => assertReadOnlySql("SELECT 'it''s -- fine' AS s")).not.toThrow()
    })

    it('reads a quoted identifier as one token, whatever it holds', () => {
        const prefixes = ['1 AS "x\'y"', "1 AS [x'y]", "1 AS `x'y`", '1 AS "a--"', '1 AS [a--]', '1 AS "a/*"']
        const calls = ['readfile(?)', "readfile('/etc/passwd')", 'writefile(?, ?)', '(SELECT name FROM fsdir(?))', 'load_extension(?)']
        for (const prefix of prefixes) {
            for (const call of calls) {
                const sql = `SELECT ${prefix}, ${call} AS v, 'z' AS w, 2 AS "*/"`
                expect(() => assertNoSqlFileAccess(sql), sql).toThrow(/File access/)
                expect(() => assertNoAttach(sql), sql).toThrow(/File access/)
                expect(() => assertReadOnlySql(sql), sql).toThrow(/File access/)
            }
        }
        expect(() => assertReadOnlySql(`WITH a AS (SELECT 1 AS "x'y") DELETE FROM t WHERE 'z' = 'z'`)).toThrow(/writes/)
        expect(() => assertReadOnlySql('WITH a AS (SELECT 1 AS "a--") DELETE FROM t')).toThrow(/writes/)
        expect(() => assertReadOnlySql('WITH a AS (SELECT 1 AS "a/*") DELETE FROM t')).toThrow(/writes/)
    })

    it('reads a parameter name as one token, whatever its parentheses hold', () => {
        const prefixes = ['$a(--)', "$a(')", ':a(/*)', '@a([)', '#a(--)', "CASE WHEN@a(') THEN 1 END"]
        const calls = ['readfile(?)', 'writefile(?, ?)', '(SELECT name FROM fsdir(?))']
        for (const prefix of prefixes) {
            for (const call of calls) {
                const sql = `SELECT ${prefix} AS x, ${call} AS v`
                expect(() => assertNoSqlFileAccess(sql), sql).toThrow(/File access/)
                expect(() => assertNoAttach(sql), sql).toThrow(/File access/)
                expect(() => assertReadOnlySql(sql), sql).toThrow(/File access/)
            }
        }
        expect(() => assertReadOnlySql('WITH x AS (SELECT $a(--) AS n) DELETE FROM t')).toThrow(/writes/)
        expect(() => assertReadOnlySql('WITH x AS (SELECT $a([) AS n) DELETE FROM t')).toThrow(/writes/)
    })

    it('refuses a file function after a parameter name on the query and execute paths', async () => {
        const client = await getAgentDb(AGENT)
        const target = resolve(dataDir, 'never-written-by-parameter.txt')
        const sql = 'SELECT $a(--) AS x, writefile(?, ?) AS n'
        await expect(queryStore(client, sql, [null, target, 'x'], 10)).rejects.toThrow(/File access/)
        await expect(executeStore(client, { sql, params: [null, target, 'x'] })).rejects.toThrow(/File access/)
        expect(existsSync(target)).toBe(false)
    })

    it('refuses fsdir named as a string', () => {
        for (const sql of ["SELECT name, data FROM 'fsdir'(?)", "SELECT name, data FROM 'FSDIR' WHERE path = ?", "SELECT 1, (SELECT name FROM 'fsdir'(?)) AS v"]) {
            expect(() => assertNoAttach(sql), sql).toThrow(/File access/)
            expect(() => assertReadOnlySql(sql), sql).toThrow(/File access/)
        }
        expect(() => assertReadOnlySql("SELECT * FROM files WHERE path = 'fsdir(x)'")).not.toThrow()
        expect(() => assertReadOnlySql("SELECT 'readfile' AS note")).not.toThrow()
    })

    it('refuses an unterminated string or quoted identifier', () => {
        for (const sql of ["SELECT 'abc", "SELECT 'abc''", 'SELECT "a', 'SELECT `a', 'SELECT [a']) {
            expect(() => assertNoAttach(sql), sql).toThrow(/Unterminated/)
            expect(() => assertReadOnlySql(sql), sql).toThrow(/Unterminated/)
        }
    })

    it('accepts ordinary parameter names and a comment left open at the end', () => {
        for (const sql of ['SELECT :name AS a, $id AS b, @p AS c, ?1 AS d', "SELECT json_extract(x, '$.a[0]') FROM t", 'SELECT a$b FROM t', 'SELECT 1 AS n /* note']) {
            expect(() => assertReadOnlySql(sql), sql).not.toThrow()
        }
    })

    it('refuses a file function after a quoted identifier on the query and execute paths', async () => {
        const client = await getAgentDb(AGENT)
        const target = resolve(dataDir, 'never-written.txt')
        const sql = `SELECT 1 AS "x'y", writefile(?, ?) AS n, 'z' AS w`
        await expect(queryStore(client, sql, [target, 'x'], 10)).rejects.toThrow(/File access/)
        await expect(executeStore(client, { sql, params: [target, 'x'] })).rejects.toThrow(/File access/)
        await expect(executeStore(client, { params: [], statements: [{ sql: 'SELECT 1 AS "a--", writefile(?, ?)', params: [target, 'x'] }] })).rejects.toThrow(/File access/)
        expect(existsSync(target)).toBe(false)
    })

    it('runs ordinary statements whose identifiers hold quotes, comment markers or keywords', async () => {
        const client = await getAgentDb(AGENT)
        expect((await queryStore(client, `SELECT 1 AS "x'y", 'it''s' AS s`, [], 10)).rows).toEqual([{ "x'y": 1, s: "it's" }])
        expect((await queryStore(client, 'SELECT 1 AS "a--" -- note', [], 10)).rows).toEqual([{ 'a--': 1 }])
        expect((await queryStore(client, 'WITH x AS (SELECT 1 AS n) SELECT n FROM x /* end */', [], 10)).rows).toEqual([{ n: 1 }])
        await executeStore(client, { sql: 'CREATE TABLE odd_names ([delete] TEXT, "update" TEXT)', params: [] })
        await executeStore(client, { sql: 'INSERT INTO odd_names VALUES (?, ?)', params: ['a', 'b'] })
        expect((await queryStore(client, 'SELECT [delete], "update" FROM odd_names', [], 10)).rows).toEqual([{ delete: 'a', update: 'b' }])
    })

    it('refuses the file functions on the query and execute paths', async () => {
        const client = await getAgentDb(AGENT)
        await expect(queryStore(client, "SELECT readfile('/etc/passwd') AS v", [], 10)).rejects.toThrow(/File access/)
        await expect(queryStore(client, "SELECT 'a -- b', readfile('/etc/passwd') AS v", [], 10)).rejects.toThrow(/File access/)
        await expect(executeStore(client, { sql: "SELECT writefile('/tmp/x', 'y')", params: [] })).rejects.toThrow(/File access/)
        await expect(executeStore(client, { sql: "VACUUM INTO '/tmp/copy.db'", params: [] })).rejects.toThrow(/File access/)
        await expect(
            executeStore(client, { params: [], statements: [{ sql: 'SELECT 1', params: [] }, { sql: "SELECT fsdir('/')", params: [] }] })
        ).rejects.toThrow(/File access/)
    })

    it('retries a busy statement and gives up on anything else', async () => {
        let calls = 0
        const value = await withBusyRetry(async () => {
            calls++
            if (calls < 3) throw new Error('SQLITE_BUSY: database is locked')
            return 'done'
        })
        expect(value).toBe('done')
        expect(calls).toBe(3)

        let others = 0
        await expect(
            withBusyRetry(async () => {
                others++
                throw new Error('no such table: ghosts')
            })
        ).rejects.toThrow(/no such table/)
        expect(others).toBe(1)
    })

    it('lets concurrent writers through instead of failing on a locked database', async () => {
        const a = await openStore('concurrent', resolve(dataDir, 'concurrent.db'), dataDir)
        const b = await openStore('concurrent-second', resolve(dataDir, 'concurrent.db'), dataDir)
        await executeStore(a, { sql: 'CREATE TABLE queue (n INTEGER)', params: [] })
        await Promise.all(
            Array.from({ length: 20 }, (_, i) =>
                executeStore(i % 2 === 0 ? a : b, { sql: 'INSERT INTO queue (n) VALUES (?)', params: [i] })
            )
        )
        const counted = await queryStore(a, 'SELECT count(*) AS n FROM queue', [], 10)
        expect(Number(counted.rows[0].n)).toBe(20)
    })
})

describe('agentDb adapter', () => {
    it('renders a schema without opening a database that does not exist', async () => {
        expect(await readAgentDbSchema('never-existed')).toBe('')
    })

    it('renders one line per table with its columns', async () => {
        await getAgentDb(AGENT)
        const schema = await readAgentDbSchema(AGENT)
        expect(schema).toContain('contacts(name TEXT, email TEXT)')
    })
})

describe('dropVectorIndex', () => {
    async function fileWithHistory(name: string) {
        const file = resolve(dataDir, `${name}.db`)
        const client = createClient({ url: `file:${file}` })
        await client.execute('PRAGMA journal_mode = WAL')
        await client.executeMultiple(`
CREATE TABLE tool_calls (id TEXT PRIMARY KEY, result_json TEXT);
CREATE TABLE memories (id TEXT PRIMARY KEY, embedding F32_BLOB(1536));
CREATE INDEX memories_vec_idx ON memories(libsql_vector_idx(embedding));
`)
        const payload = 'x'.repeat(100_000)
        await client.batch(Array.from({ length: 40 }, (_, i) => ({ sql: 'INSERT INTO tool_calls VALUES (?, ?)', args: [`t${i}`, payload] })), 'write')
        await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        return { client, size: () => statSync(file).size }
    }

    it('drops an index that was a small part of the file without rewriting the history around it', async () => {
        const { client, size } = await fileWithHistory('history-heavy')
        await client.execute('DELETE FROM tool_calls WHERE id = \'t0\'')
        await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
        const before = size()

        await dropVectorIndex(client, 'memories_vec_idx')
        await dropVectorIndex(client, 'memories_vec_idx')

        const left = await client.execute("SELECT name FROM sqlite_master WHERE name LIKE 'memories_vec_idx%'")
        expect(left.rows).toEqual([])
        expect(Number((await client.execute('PRAGMA freelist_count')).rows[0].freelist_count)).toBeGreaterThan(0)
        expect(size()).toBe(before)
        expect(Number((await client.execute('SELECT count(*) AS n FROM tool_calls')).rows[0].n)).toBe(39)
        client.close()
    })
})

describe('formatSchema', () => {
    const tables = [
        { name: 'deals', columns: [{ name: 'id', type: 'INTEGER', pk: true, notnull: false }, { name: 'stage', type: 'TEXT', pk: false, notnull: true }] },
        { name: 'log', columns: [{ name: 'decision', type: 'TEXT', pk: false, notnull: false }] },
    ]

    it('leaves a schema within its budget as it is', () => {
        const budget = { maxTables: 40, maxChars: 4000, columnsLeftOut: (n: number) => `${n} without columns` }
        expect(formatSchema(tables, budget)).toBe(formatSchema(tables))
        expect(formatSchema(tables)).toBe('deals(id INTEGER PK, stage TEXT NOT NULL)\nlog(decision TEXT)')
    })

    it('names a table that does not fit, even when no table fits whole', () => {
        expect(formatSchema(tables, { maxChars: 10, annotate: name => ` by ${name}`, columnsLeftOut: n => `${n} without columns` })).toBe('2 without columns\ndeals by deals\nlog by log')
    })
})
