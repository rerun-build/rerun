import {
    attachRowFileAction,
    deleteTableViewAction,
    removeRowFileAction,
    requestRowFileAction,
    saveTableViewAction,
    setRowFileStatusAction,
    setTableViewWidthAction,
    updateTableRowAction,
} from '@/app/api/_actions/data-views.actions'
import { agentFileRawUrl, sharedFileRawUrl } from '@/lib/files/raw-url'
import { readFromHub } from '@/lib/reads/read-from-hub'
import type { UploadTarget } from '@/lib/files/upload-url'
import type { EngineDbRows, EngineDbTable } from '@/lib/engine/types'
import type { ActionRefusal } from '@/lib/i18n/action-error'
import type { EngineDbGroup, RowFile, RowFileStatus, RowFileUpload, RowFilter, TableSourcesRequest, TableSourcesResult, TableView, TableViewInput } from '@rerun/contracts'

export type DataScope = { kind: 'agent'; agentId: string } | { kind: 'shared' }

type DataReadParams = { limit: number; offset: number; sort?: string; dir?: 'asc' | 'desc'; q?: string; where?: RowFilter[] }
export type DataExportParams = { format: 'csv' | 'json'; sort?: string; dir?: 'asc' | 'desc'; q?: string; where?: RowFilter[] }
export type DataGroupParams = { groupBy: string; sum?: string; q?: string; where?: RowFilter[] }
export type SqlValue = string | number | boolean | null

/** Where a chat card asks the browser to land: a table, and the view it was drawn from. */
export type DataFocus = { table: string; view?: string }

type Result<T = object> = ({ success: true } & T) | ({ success: false } & ActionRefusal)

// Returned rather than thrown: Next.js redacts the message of an error thrown by a Server Action in
// production, and an empty list would read as a database with no tables.
export type TableListResult = Result<{ tables: EngineDbTable[] }>

export function tablesOrThrow(result: TableListResult): EngineDbTable[] {
    if (!result.success) throw new Error(result.error)
    return result.tables
}

/** The files members attach to a row, stored next to its database. */
export type RowFilesSource = {
    list: (table: string, rowid: number | string) => Promise<Result<{ files: RowFile[] }>>
    request: (table: string, rowid: number | string, label: string) => Promise<Result<{ file: RowFile }>>
    attach: (table: string, rowid: number | string, upload: RowFileUpload, requestId?: string) => Promise<Result<{ file: RowFile }>>
    setStatus: (table: string, id: string, status: RowFileStatus) => Promise<Result<{ file: RowFile }>>
    remove: (table: string, id: string) => Promise<Result>
    /** Where the bytes of a new file are sent, before the piece points at them. */
    uploadTarget: UploadTarget
    rawUrl: (path: string) => string
}

// The browser is handed bound server actions rather than an id and a scope flag, so it stays
// unaware of who owns the database it renders: ownership is settled in the actions alone.
export type DataSource = {
    /** Which database this is, for the badge of a preview. */
    scope: DataScope['kind']
    /** Distinguishes this database when the last view opened on each table is remembered. */
    storageKey: string
    listTables: () => Promise<EngineDbTable[]>
    readRows: (table: string, params: DataReadParams) => Promise<EngineDbRows>
    deleteRows: (table: string, rowids: (number | string)[]) => Promise<{ success: boolean; error?: string; deleted?: number }>
    dropTable: (table: string) => Promise<{ success: boolean; error?: string }>
    purgeTable: (table: string) => Promise<{ success: boolean; error?: string; deleted?: number }>
    /** Why emptying or deleting a table, or deleting its rows, is out of reach for this viewer, who may still read and export. */
    tableActionsReason?: string
    /** Why this viewer changes nothing here at all: no cell, no view, no card of a board. */
    readOnlyReason?: string
    exportUrl: (table: string, params: DataExportParams) => string
    listViews: (table: string) => Promise<Result<{ views: TableView[] }>>
    saveView: (table: string, input: TableViewInput, id?: string) => Promise<Result<{ view: TableView }>>
    /** Sets one column's width on a saved view, or gives it back to the column with null. Absent: widths last as long as the browser stays on the table. */
    setViewWidth?: (table: string, id: string, column: string, width: number | null) => Promise<Result<{ view: TableView }>>
    deleteView: (table: string, id: string) => Promise<Result>
    readGroups: (table: string, params: DataGroupParams) => Promise<Result<{ groups: EngineDbGroup[] }>>
    updateRow: (table: string, rowid: number | string, values: Record<string, SqlValue>) => Promise<Result<{ row: Record<string, unknown> }>>
    /** Where each row's paid data came from. Null when the engine cannot tell, absent where it never can. */
    readSources?: (table: string, rows: TableSourcesRequest['rows']) => Promise<TableSourcesResult | null>
    /** Turns a workspace file path stored in a cell into a URL, for images. Agent databases only. */
    fileUrl?: (path: string) => string | null
    rowFiles?: RowFilesSource
    unreachableMessage: string
    emptyTitle: string
    emptyDescription: string
}

export function viewActions(scope: DataScope): Pick<DataSource, 'listViews' | 'saveView' | 'setViewWidth' | 'deleteView' | 'readGroups' | 'updateRow' | 'readSources' | 'rowFiles'> {
    return {
        listViews: table => readFromHub('tableViews', scope, table),
        saveView: (table, input, id) => saveTableViewAction(scope, table, input, id),
        setViewWidth: (table, id, column, width) => setTableViewWidthAction(scope, table, id, column, width),
        deleteView: (table, id) => deleteTableViewAction(scope, table, id),
        readGroups: (table, params) => readFromHub('tableGroups', scope, table, params),
        updateRow: (table, rowid, values) => updateTableRowAction(scope, table, rowid, values),
        readSources: (_table, rows) => readFromHub('tableSources', scope, rows),
        rowFiles: {
            list: (table, rowid) => readFromHub('rowFiles', scope, table, rowid),
            request: (table, rowid, label) => requestRowFileAction(scope, table, rowid, label),
            attach: (table, rowid, upload, requestId) => attachRowFileAction(scope, table, rowid, upload, requestId),
            setStatus: (table, id, status) => setRowFileStatusAction(scope, table, id, status),
            remove: (table, id) => removeRowFileAction(scope, table, id),
            uploadTarget: scope.kind === 'agent' ? { kind: 'agent', agentId: scope.agentId } : { kind: 'shared' },
            rawUrl: path => (scope.kind === 'agent' ? agentFileRawUrl(scope.agentId, path) : sharedFileRawUrl(path)),
        },
    }
}
