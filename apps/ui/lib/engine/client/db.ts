import {
    engineDbGroupsSchema,
    engineRowFileSchema,
    engineRowFilesSchema,
    engineRowUpdateResultSchema,
    engineTableViewSchema,
    engineTableViewsSchema,
    tableSourcesResultSchema,
    type EngineDbGroup,
    type RowFile,
    type RowFileCreate,
    type RowFileUpdate,
    type RowFilter,
    type TableSourcesRequest,
    type TableSourcesResult,
    type TableView,
    type TableViewInput,
    type ViewColumnWidth,
} from '@rerun/contracts'

import {
    dbExecuteResultSchema,
    dbQueryResultSchema,
    engineDbRowsSchema,
    engineDbTablesListSchema,
    engineDeleteRowsResultSchema,
    type DbExecuteInput,
    type DbExecuteResult,
    type DbQueryInput,
    type DbQueryResult,
    type EngineConnection,
    type EngineDbRows,
    type EngineDbTable,
} from '../types'
import { authHeaders, fetchEngine, request } from './http'

// A SQLite database the engine exposes: table list with columns, a paginated window of one
// table's rows, and raw SQL. The engine refuses a write on /query, so the read path can't
// be turned into a write by a crafted statement. `base` picks which database is addressed,
// exactly like the files router: an agent's private one, or the one shared by the whole Box.
export const agentDataBase = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/data`
export const SPACE_DATA_BASE = '/shared/data'

// `counts` asks for the rows of every table, which the engine counts one by one: only for a screen
// that shows them. An engine that predates it answers without.
export async function listDbTables(conn: EngineConnection, base: string, { counts = false }: { counts?: boolean } = {}): Promise<EngineDbTable[]> {
    return request(conn, `${base}/tables${counts ? '?counts=1' : ''}`, { method: 'GET' }, d => engineDbTablesListSchema.parse(d).tables)
}

export async function queryDb(conn: EngineConnection, base: string, params: DbQueryInput): Promise<DbQueryResult> {
    return request(conn, `${base}/query`, { method: 'POST', body: JSON.stringify(params) }, d => dbQueryResultSchema.parse(d))
}

export async function executeDb(conn: EngineConnection, base: string, params: DbExecuteInput): Promise<DbExecuteResult> {
    return request(conn, `${base}/execute`, { method: 'POST', body: JSON.stringify(params) }, d => dbExecuteResultSchema.parse(d))
}

const tablePath = (base: string, table: string) => `${base}/tables/${encodeURIComponent(table)}`

function withFilters(qs: URLSearchParams, { sort, dir, q, where }: { sort?: string; dir?: 'asc' | 'desc'; q?: string; where?: RowFilter[] }): URLSearchParams {
    if (sort) qs.set('sort', sort)
    if (dir) qs.set('dir', dir)
    if (q) qs.set('q', q)
    if (where && where.length > 0) qs.set('where', JSON.stringify(where))
    return qs
}

export type ReadDbTableRowsParams = { limit: number; offset: number; sort?: string; dir?: 'asc' | 'desc'; q?: string; columns?: string[]; where?: RowFilter[] }

export async function readDbTableRows(conn: EngineConnection, base: string, table: string, params: ReadDbTableRowsParams): Promise<EngineDbRows> {
    const qs = new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) })
    if (params.sort) qs.set('sort', params.sort)
    if (params.dir) qs.set('dir', params.dir)
    if (params.q) qs.set('q', params.q)
    if (params.columns && params.columns.length > 0) qs.set('columns', params.columns.join(','))
    if (params.where && params.where.length > 0) qs.set('where', JSON.stringify(params.where))
    return request(conn, `${tablePath(base, table)}/rows?${qs.toString()}`, { method: 'GET' }, d => engineDbRowsSchema.parse(d))
}

export type ReadDbTableGroupsParams = { groupBy: string; sum?: string; q?: string; where?: RowFilter[] }

export async function readDbTableGroups(conn: EngineConnection, base: string, table: string, params: ReadDbTableGroupsParams): Promise<EngineDbGroup[]> {
    const qs = new URLSearchParams({ groupBy: params.groupBy })
    if (params.sum) qs.set('sum', params.sum)
    withFilters(qs, { q: params.q, where: params.where })
    return request(conn, `${tablePath(base, table)}/groups?${qs.toString()}`, { method: 'GET' }, d => engineDbGroupsSchema.parse(d).groups)
}

export async function updateDbTableRow(conn: EngineConnection, base: string, table: string, rowid: number | string, values: Record<string, string | number | boolean | null>): Promise<Record<string, unknown>> {
    return request(conn, `${tablePath(base, table)}/rows/${encodeURIComponent(String(rowid))}`, { method: 'PATCH', body: JSON.stringify({ values }) }, d => engineRowUpdateResultSchema.parse(d).row)
}

export async function insertDbTableRow(conn: EngineConnection, base: string, table: string, values: Record<string, string | number | boolean | null>): Promise<Record<string, unknown>> {
    return request(conn, `${tablePath(base, table)}/rows`, { method: 'POST', body: JSON.stringify({ values }) }, d => engineRowUpdateResultSchema.parse(d).row)
}

// The files members attach to a row: pieces asked for by name, filled with a file of the folder next
// to the database, then verified. Removing one deletes its file on the machine.
export async function listRowFiles(conn: EngineConnection, base: string, table: string, rowid: number | string): Promise<RowFile[]> {
    return request(conn, `${tablePath(base, table)}/rows/${encodeURIComponent(String(rowid))}/files`, { method: 'GET' }, d => engineRowFilesSchema.parse(d).files)
}

export async function createRowFile(conn: EngineConnection, base: string, table: string, rowid: number | string, input: RowFileCreate): Promise<RowFile> {
    return request(conn, `${tablePath(base, table)}/rows/${encodeURIComponent(String(rowid))}/files`, { method: 'POST', body: JSON.stringify(input) }, d => engineRowFileSchema.parse(d).file)
}

export async function updateRowFile(conn: EngineConnection, base: string, table: string, id: string, input: RowFileUpdate): Promise<RowFile> {
    return request(conn, `${tablePath(base, table)}/files/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }, d => engineRowFileSchema.parse(d).file)
}

export async function deleteRowFile(conn: EngineConnection, base: string, table: string, id: string): Promise<void> {
    await request(conn, `${tablePath(base, table)}/files/${encodeURIComponent(id)}`, { method: 'DELETE' }, () => undefined)
}

// Where each row's paid data came from. The engine matches the values themselves, so the table the
// rows were read from does not travel.
export async function readTableSources(conn: EngineConnection, base: string, rows: TableSourcesRequest['rows']): Promise<TableSourcesResult> {
    return request(conn, `${base}/sources`, { method: 'POST', body: JSON.stringify({ rows }) }, d => tableSourcesResultSchema.parse(d))
}

// A view is how the app draws a table: a layout over chosen columns, shared by everyone who opens
// it and by the agent, which saves its own through a tool.
export async function listTableViews(conn: EngineConnection, base: string, table: string): Promise<TableView[]> {
    return request(conn, `${tablePath(base, table)}/views`, { method: 'GET' }, d => engineTableViewsSchema.parse(d).views)
}

export async function saveTableView(conn: EngineConnection, base: string, table: string, input: TableViewInput, id?: string): Promise<TableView> {
    const path = `${tablePath(base, table)}/views${id ? `/${encodeURIComponent(id)}` : ''}`
    return request(conn, path, { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) }, d => engineTableViewSchema.parse(d).view)
}

export async function setTableViewWidth(conn: EngineConnection, base: string, table: string, id: string, body: ViewColumnWidth): Promise<TableView> {
    return request(conn, `${tablePath(base, table)}/views/${encodeURIComponent(id)}/widths`, { method: 'PATCH', body: JSON.stringify(body) }, d => engineTableViewSchema.parse(d).view)
}

export async function deleteTableView(conn: EngineConnection, base: string, table: string, id: string): Promise<void> {
    await request(conn, `${tablePath(base, table)}/views/${encodeURIComponent(id)}`, { method: 'DELETE' }, () => null)
}

export type ExportDbTableParams = { format: 'csv' | 'json'; sort?: string; dir?: 'asc' | 'desc'; q?: string; where?: RowFilter[] }

export async function exportDbTable(conn: EngineConnection, base: string, table: string, params: ExportDbTableParams): Promise<Response> {
    const qs = withFilters(new URLSearchParams({ format: params.format }), params)
    return fetchEngine(`${conn.baseUrl}${tablePath(base, table)}/export?${qs.toString()}`, { method: 'GET', headers: authHeaders(conn) })
}

export async function deleteDbTableRows(conn: EngineConnection, base: string, table: string, rowids: (number | string)[]): Promise<{ deleted: number }> {
    return request(conn, `${tablePath(base, table)}/rows`, { method: 'DELETE', body: JSON.stringify({ rowids }) }, d => engineDeleteRowsResultSchema.parse(d))
}

export async function dropDbTable(conn: EngineConnection, base: string, table: string): Promise<void> {
    await request(conn, tablePath(base, table), { method: 'DELETE' }, () => null)
}

export async function purgeDbTable(conn: EngineConnection, base: string, table: string): Promise<{ deleted: number }> {
    return request(conn, `${tablePath(base, table)}/purge`, { method: 'POST' }, d => engineDeleteRowsResultSchema.parse(d))
}
