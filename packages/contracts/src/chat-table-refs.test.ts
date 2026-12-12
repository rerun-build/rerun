import { describe, expect, it } from 'vitest'
import { tableRefsByTurn, tableRefsOf, tableRefsOfParts } from './chat-table-refs.js'

const step = (toolName: string, input: unknown, output: unknown = 'OK, 1 statement(s), 1 row(s) affected', state = 'output-available') => ({ type: `tool-${toolName}`, toolName, state, input, output })

describe('tableRefsOf', () => {
    it('names the table a statement creates', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'CREATE TABLE leads (id INTEGER PRIMARY KEY, name TEXT)' }))).toEqual([{ table: 'leads', scope: 'agent', action: 'created' }])
        expect(tableRefsOf(step('db_execute', { sql: 'create temp table if not exists main."deal_notes" (x)' }))).toEqual([{ table: 'deal_notes', scope: 'agent', action: 'created' }])
    })

    it('names the tables statements fill, change or empty', () => {
        for (const sql of ['INSERT INTO leads (name) VALUES (?)', 'INSERT OR REPLACE INTO leads VALUES (1)', 'REPLACE INTO leads VALUES (1)', 'UPDATE leads SET score = 1', 'UPDATE OR IGNORE leads SET score = 1', 'DELETE FROM leads WHERE id = 1', 'ALTER TABLE leads ADD COLUMN stage TEXT']) {
            expect(tableRefsOf(step('db_execute', { sql }))).toEqual([{ table: 'leads', scope: 'agent', action: 'updated' }])
        }
    })

    it('reads names written between quotes, backticks or brackets', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO `leads` VALUES (1)' }))[0]?.table).toBe('leads')
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO [leads] VALUES (1)' }))[0]?.table).toBe('leads')
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO "leads" VALUES (1)' }))[0]?.table).toBe('leads')
    })

    it('names the tables a query reads, joins included', () => {
        expect(tableRefsOf(step('db_query', { sql: 'SELECT l.name, d.stage FROM leads l JOIN deals d ON d.lead_id = l.id' }, { columns: [], rows: [] }))).toEqual([
            { table: 'leads', scope: 'agent', action: 'read' },
            { table: 'deals', scope: 'agent', action: 'read' },
        ])
    })

    it('reads every statement of a transaction, each table once, its first action kept', () => {
        const refs = tableRefsOf(step('db_execute', { statements: [{ sql: 'CREATE TABLE leads (name TEXT)' }, { sql: 'INSERT INTO leads VALUES (?)' }, { sql: 'INSERT INTO Deals VALUES (?)' }] }))
        expect(refs).toEqual([
            { table: 'leads', scope: 'agent', action: 'created' },
            { table: 'Deals', scope: 'agent', action: 'updated' },
        ])
    })

    it('scopes the shared tools to the shared database', () => {
        expect(tableRefsOf(step('shared_db_execute', { sql: 'INSERT INTO deals VALUES (1)' }))).toEqual([{ table: 'deals', scope: 'shared', action: 'updated' }])
        expect(tableRefsOf(step('mcp__rerun__shared_db_query', { sql: 'SELECT * FROM deals' }, { rows: [] }))).toEqual([{ table: 'deals', scope: 'shared', action: 'read' }])
    })

    it('reads neither a text value nor the actions of a foreign key as a statement', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'CREATE TABLE deals (lead_id INTEGER REFERENCES leads(id) ON UPDATE CASCADE ON DELETE SET NULL)' }))).toEqual([{ table: 'deals', scope: 'agent', action: 'created' }])
        expect(tableRefsOf(step('db_execute', { sql: "INSERT INTO notes (body) VALUES ('please update leads from the webinar')" }))).toEqual([{ table: 'notes', scope: 'agent', action: 'updated' }])
    })

    it('reads neither an upsert nor a trigger clause as a table', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO leads (id, score) VALUES (1, 2) ON CONFLICT(id) DO UPDATE SET score = excluded.score' }))).toEqual([{ table: 'leads', scope: 'agent', action: 'updated' }])
        expect(tableRefsOf(step('db_execute', { sql: 'CREATE TRIGGER t AFTER UPDATE OF score ON leads BEGIN UPDATE deals SET x = 1; END' })).map(ref => ref.table)).toEqual(['deals'])
    })

    it('reads neither a named subquery, a table function nor a comment as a table', () => {
        const read = (sql: string) => tableRefsOf(step('db_query', { sql }, { rows: [] })).map(ref => ref.table)
        expect(read('WITH recent AS (SELECT * FROM leads), top(name) AS (SELECT name FROM recent) SELECT * FROM top')).toEqual(['leads'])
        expect(read("SELECT name FROM pragma_table_info('leads')")).toEqual([])
        expect(read('SELECT j.value FROM leads, json_each(leads.tags) j')).toEqual(['leads'])
        expect(read('SELECT * FROM leads -- from webinar\n/* join notes */')).toEqual(['leads'])
    })

    it('names nothing for a failed call reloaded from the history', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'CREATE TABLE leads (name TEXT)' }, { type: 'text', value: 'Execution failed: table leads already exists' }))).toEqual([])
    })

    it('leaves out the tables nobody browses', () => {
        expect(tableRefsOf(step('db_query', { sql: "SELECT name FROM sqlite_master WHERE type = 'table'" }, { rows: [] }))).toEqual([])
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO _table_owners VALUES (1)' }))).toEqual([])
    })

    it('names nothing for a failed call, one still on its way, or another tool', () => {
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO leads VALUES (1)' }, 'Execution failed: no such table: leads'))).toEqual([])
        expect(tableRefsOf(step('db_query', { sql: 'SELECT * FROM leads' }, 'Query failed: no such table: leads'))).toEqual([])
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO leads' }, undefined, 'input-streaming'))).toEqual([])
        expect(tableRefsOf(step('db_execute', { sql: 'INSERT INTO leads' }, undefined, 'output-error'))).toEqual([])
        expect(tableRefsOf(step('bash', { command: 'sqlite3 x "SELECT * FROM leads"' }))).toEqual([])
        expect(tableRefsOf(step('db_schema', {}))).toEqual([])
    })

    it('names nothing without SQL', () => {
        expect(tableRefsOf(step('db_execute', undefined))).toEqual([])
        expect(tableRefsOf(step('db_execute', { statements: [{ params: [] }] }))).toEqual([])
    })
})

describe('tableRefsOfParts', () => {
    it('lists each table of the turn once, by database, its strongest action kept', () => {
        const refs = tableRefsOfParts([
            step('db_query', { sql: 'SELECT * FROM leads' }, { rows: [] }),
            step('db_execute', { sql: 'CREATE TABLE leads (name TEXT)' }),
            step('db_execute', { sql: 'INSERT INTO LEADS VALUES (1)' }),
            step('shared_db_execute', { sql: 'INSERT INTO leads VALUES (1)' }),
            { type: 'text' },
        ])
        expect(refs).toEqual([
            { table: 'leads', scope: 'agent', action: 'created' },
            { table: 'leads', scope: 'shared', action: 'updated' },
        ])
    })
})

describe('tableRefsByTurn', () => {
    it('gives the reply of a reloaded turn the tables its separate steps touched, and nothing to the next turn', () => {
        const byMessage = tableRefsByTurn([
            { id: 'u1', role: 'user', parts: [{ type: 'text' }] },
            { id: 'a1', role: 'assistant', parts: [step('db_execute', { sql: 'CREATE TABLE leads (name TEXT)' })] },
            { id: 'a2', role: 'assistant', parts: [step('shared_db_execute', { sql: 'INSERT INTO deals VALUES (1)' })] },
            { id: 'a3', role: 'assistant', parts: [{ type: 'text' }] },
            { id: 'u2', role: 'user', parts: [{ type: 'text' }] },
            { id: 'a4', role: 'assistant', parts: [{ type: 'text' }] },
        ])
        const turn = [
            { table: 'leads', scope: 'agent', action: 'created' },
            { table: 'deals', scope: 'shared', action: 'updated' },
        ]
        expect(byMessage.get('a3')).toEqual(turn)
        expect(byMessage.get('a1')).toBe(byMessage.get('a3'))
        expect(byMessage.has('u1')).toBe(false)
        expect(byMessage.has('a4')).toBe(false)
    })
})
