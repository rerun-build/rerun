import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-sql-guard-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it } = await import('vitest')
const { createClient } = await import('@libsql/client')
const { assertNoAttach, assertReadOnlySql } = await import('./sqlStore.js')

const FILE_FUNCTIONS = /\b(readfile|writefile|load_extension)\b/i

const oracle = createClient({ url: `file:${resolve(dataDir, 'oracle.db')}` })
await oracle.execute('CREATE TABLE t (n INTEGER)')

// SQLite's own compiler is the reference: the program EXPLAIN prints names every function a statement
// calls, and opens a virtual table for each table-valued one (fsdir is the only one these statements use).
async function sqliteCallsFileFunction(sql: string): Promise<boolean | null> {
    try {
        const rs = await oracle.execute(`EXPLAIN ${sql}`)
        return rs.rows.some(row => row.opcode === 'VOpen' || (/Func/.test(String(row.opcode)) && FILE_FUNCTIONS.test(String(row.p4))))
    } catch {
        return null
    }
}

// A statement that writes opens its transaction for writing: the p2 of its Transaction opcode is not 0.
async function sqliteWrites(sql: string): Promise<boolean | null> {
    try {
        const rs = await oracle.execute(`EXPLAIN ${sql}`)
        return rs.rows.some(row => row.opcode === 'Transaction' && Number(row.p2) !== 0)
    } catch {
        return null
    }
}

function accepted(sql: string, guard: (sql: string) => void = assertNoAttach): boolean {
    try {
        guard(sql)
        return true
    } catch {
        return false
    }
}

const PREFIXES = [
    '1',
    "'s'",
    "'it''s'",
    "x'00'",
    '1 /* c */',
    '1 -- c\n',
    `1 AS "x'y"`,
    "1 AS [x'y]",
    "1 AS `x'y`",
    '1 AS "a--"',
    '1 AS [a--]',
    '1 AS `a--`',
    '1 AS "a/*"',
    '1 AS [a/*]',
    `1 AS "q""'"`,
    "1 AS `a``'`",
    '1 AS "]"',
    '1 AS [a"b]',
    `1 AS "a]'"`,
    `1 AS [a'] , 2 AS "b'"`,
    '$a(--)',
    "$a(')",
    ':a(/*)',
    '@a([)',
    '#a(--)',
    "CASE WHEN@a(') THEN 1 END",
]
const NAMES = (fn: string) => [fn, `"${fn}"`, `[${fn}]`, `\`${fn}\``, `'${fn}'`, fn.toUpperCase(), `${fn} /**/`]
const CALLS = [
    ...NAMES('readfile').map(name => `${name}(?)`),
    ...NAMES('writefile').map(name => `${name}(?, ?)`),
    ...NAMES('load_extension').map(name => `${name}(?)`),
    ...NAMES('fsdir').map(name => `(SELECT name FROM ${name}(?))`),
    "(SELECT name FROM 'fsdir' WHERE path = ?)",
]
const SUFFIXES = ['', ", 'z' AS w", ', 2 AS "*/"', ' -- x', ", 'z' AS w -- '", ' /* x */']

describe('the SQL file-access guard against SQLite itself', () => {
    it('sees what SQLite calls, so an empty result below means something', async () => {
        expect(await sqliteCallsFileFunction('SELECT readfile(?) AS v')).toBe(true)
        expect(await sqliteCallsFileFunction('SELECT name FROM fsdir(?)')).toBe(true)
        expect(await sqliteCallsFileFunction(`SELECT 'readfile(?)' AS v`)).toBe(false)
    })

    it('never accepts a statement in which SQLite calls a file function', async () => {
        const leaks: string[] = []
        for (const prefix of PREFIXES) {
            for (const call of CALLS) {
                for (const suffix of SUFFIXES) {
                    const sql = `SELECT ${prefix}, ${call} AS v${suffix}`
                    if (accepted(sql) && (await sqliteCallsFileFunction(sql))) leaks.push(sql)
                }
            }
        }
        expect(leaks).toEqual([])
    })

    it('sees when SQLite writes, so an empty result below means something', async () => {
        expect(await sqliteWrites('WITH a AS (SELECT 1) DELETE FROM t')).toBe(true)
        expect(await sqliteWrites('SELECT 1')).toBe(false)
    })

    it('never lets a statement that writes through the read-only check', async () => {
        const leaks: string[] = []
        for (const prefix of PREFIXES) {
            for (const suffix of SUFFIXES) {
                for (const sql of [`WITH a AS (SELECT ${prefix}) DELETE FROM t${suffix}`, `SELECT ${prefix} FROM t${suffix}`]) {
                    if (accepted(sql, assertReadOnlySql) && (await sqliteWrites(sql))) leaks.push(sql)
                }
            }
        }
        expect(leaks).toEqual([])
    })
})

const SRC = fileURLToPath(new URL('..', import.meta.url))

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sourceFiles(path)
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : []
    })
}

describe('every entry point that takes SQL from outside', () => {
    it('runs it through the guards of sqlStore', () => {
        const takesSql = sourceFiles(SRC).filter(path => /\bsql:\s*z\.|\bdb(Query|Execute)Schema\b/.test(readFileSync(path, 'utf8')))
        expect(takesSql.length).toBeGreaterThanOrEqual(3)
        const unguarded = takesSql.filter(path => !/\b(assertNoAttach|assertReadOnlySql|queryStore|executeStore)\(/.test(readFileSync(path, 'utf8'))).map(path => relative(SRC, path))
        expect(unguarded).toEqual([])
    })
})
