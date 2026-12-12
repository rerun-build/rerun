import type { TableCard } from './chat-card.js'
import type { ToolCallPart } from './chat-tool-cards.js'
import { toolNameOf } from './chat-tool-name.js'
import { unwrapToolOutputEnvelope } from './tool-output.js'

export type TableRefAction = 'created' | 'updated' | 'read'
/** What opening a table needs: which database, which table, and the saved view to land on. */
export type TableTarget = Pick<TableCard, 'table' | 'scope' | 'view'>
export type TableRef = Pick<TableTarget, 'table' | 'scope'> & { action: TableRefAction }

const SQL_TOOLS: Record<string, { scope: TableRef['scope']; writes: boolean }> = {
    db_execute: { scope: 'agent', writes: true },
    db_query: { scope: 'agent', writes: false },
    shared_db_execute: { scope: 'shared', writes: true },
    shared_db_query: { scope: 'shared', writes: false },
}

const IDENT = String.raw`["\`\[]?([A-Za-z_][\w$]*)["\`\]]?`
const CREATED = new RegExp(String.raw`\bcreate\s+(?:temp(?:orary)?\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:main\.)?${IDENT}`, 'gi')
const UPDATED = new RegExp(String.raw`\b(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from|alter\s+table)\s+(?:main\.)?${IDENT}`, 'gi')
// A name followed by `(` is a table-valued function (`pragma_table_info('leads')`, `json_each(...)`).
const READ = new RegExp(String.raw`\b(?:from|join)\s+(?:main\.)?${IDENT}(?![\w$]|\s*\()`, 'gi')
const CTE = new RegExp(String.raw`(?:\bwith(?:\s+recursive)?|,)\s+${IDENT}\s*(?:\([^)]*\)\s*)?as\s*\(`, 'gi')

const HIDDEN = /^(sqlite_|_)/
// What follows `UPDATE` in an upsert (`DO UPDATE SET`) or a trigger (`AFTER UPDATE ON`, `UPDATE OF col`).
const RESERVED = /^(set|on|of|select|values|where|as|with|default|returning)$/i

function statementsOf(input: unknown): string[] {
    if (!input || typeof input !== 'object') return []
    const { sql, statements } = input as { sql?: unknown; statements?: unknown }
    const list = typeof sql === 'string' ? [sql] : []
    if (Array.isArray(statements)) for (const s of statements) if (s && typeof s === 'object' && typeof (s as { sql?: unknown }).sql === 'string') list.push((s as { sql: string }).sql)
    return list
}

// Text values, comments and the `ON UPDATE` / `ON DELETE` of a foreign key would read as statements.
const NOT_STATEMENTS = /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|\bon\s+(?:update|delete)\b/gi

const namesOf = (pattern: RegExp, sql: string) => [...sql.replace(NOT_STATEMENTS, "''").matchAll(pattern)].map(match => match[1]).filter(name => !HIDDEN.test(name) && !RESERVED.test(name))

// The tables a finished SQL step of a coworker created, filled or read, read from the SQL it ran, so the
// chat can open them. A failed call, or one still streaming its input, names none.
export function tableRefsOf(part: ToolCallPart): TableRef[] {
    if (part.state !== 'output-available') return []
    const tool = SQL_TOOLS[toolNameOf(part)]
    if (!tool) return []
    // A reloaded turn holds the output in the AI SDK's `{ type: 'text', value }` envelope.
    const output = unwrapToolOutputEnvelope(part.output)
    if (typeof output === 'string' && /^(Query|Execution) failed:/.test(output)) return []
    const refs = new Map<string, TableRef>()
    const add = (table: string, action: TableRefAction) => {
        const key = table.toLowerCase()
        if (!refs.has(key)) refs.set(key, { table, scope: tool.scope, action })
    }
    for (const sql of statementsOf(part.input)) {
        if (tool.writes) {
            for (const table of namesOf(CREATED, sql)) add(table, 'created')
            for (const table of namesOf(UPDATED, sql)) add(table, 'updated')
        } else {
            const ctes = new Set(namesOf(CTE, sql).map(name => name.toLowerCase()))
            for (const table of namesOf(READ, sql)) if (!ctes.has(table.toLowerCase())) add(table, 'read')
        }
    }
    return [...refs.values()]
}

// Every table the parts of one turn touched, once each, the strongest action kept.
export function tableRefsOfParts(parts: readonly ToolCallPart[]): TableRef[] {
    const rank: Record<TableRefAction, number> = { created: 2, updated: 1, read: 0 }
    const refs = new Map<string, TableRef>()
    for (const part of parts) {
        for (const ref of tableRefsOf(part)) {
            const key = `${ref.scope}:${ref.table.toLowerCase()}`
            const seen = refs.get(key)
            if (!seen || rank[ref.action] > rank[seen.action]) refs.set(key, ref)
        }
    }
    return [...refs.values()]
}

type TurnMessage = { id: string; role: string; parts: readonly ToolCallPart[] }

// The tables of each assistant turn, under every message of it. A reloaded turn comes back as one
// message per step, so the reply's text sits apart from the SQL steps that touched its tables.
export function tableRefsByTurn(messages: readonly TurnMessage[]): Map<string, TableRef[]> {
    const byMessage = new Map<string, TableRef[]>()
    let turn: TurnMessage[] = []
    const close = () => {
        const refs = tableRefsOfParts(turn.flatMap(message => message.parts))
        if (refs.length) for (const message of turn) byMessage.set(message.id, refs)
        turn = []
    }
    for (const message of messages) {
        if (message.role === 'assistant') turn.push(message)
        else if (message.role === 'user') close()
    }
    close()
    return byMessage
}
