'use server'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import * as engine from '@/lib/engine/client'
import type { DataScope } from '@/lib/data/source'
import type { EngineConnection } from '@/lib/engine/types'
import type { EngineDbGroup, RowFile, RowFileAuthor, RowFileStatus, RowFileUpload, TableSourcesRequest, TableSourcesResult, TableView, TableViewInput } from '@rerun/contracts'
import { refusal, refusalOf, type ActionRefusal, type ErrorCode } from '@/lib/i18n/action-error'

type ActionResult<T = object> = ({ success: true } & T) | ({ success: false } & ActionRefusal)

// The views, groups and row edits of a table, for both databases a workspace has: an agent's private
// one and the one its agents share. Ownership is settled here, in the scope, never by the caller.
async function resolve(scope: DataScope, access: 'read' | 'edit'): Promise<{ conn: EngineConnection; base: string }> {
    if (scope.kind === 'shared') {
        await requirePermission(access === 'edit' ? 'brain.edit' : 'brain.read')
        return { conn: await requireWorkspaceConnection(), base: engine.SPACE_DATA_BASE }
    }
    const { conn, engineAgentId } = await resolveAgentTarget(scope.agentId)
    return { conn, base: engine.agentDataBase(engineAgentId) }
}

// The engine answers `{ error }` with a 400 for a refusal it can explain, and a bare 404 when it
// predates these routes: the machine is fine, it just needs the update.
function describe(err: unknown, fallback: ErrorCode): ActionRefusal {
    if (err instanceof AccessDeniedError) return refusalOf(err)
    const message = err instanceof Error ? err.message : ''
    if (/failed: 404\b/.test(message)) return refusal('dataNeedsEngineUpdate')
    const explained = engine.engineRefusal(err)
    return explained ? { error: explained } : refusal(fallback)
}

export async function listTableViewsAction(scope: DataScope, table: string): Promise<ActionResult<{ views: TableView[] }>> {
    try {
        const { conn, base } = await resolve(scope, 'read')
        return { success: true, views: await engine.listTableViews(conn, base, table) }
    } catch (err) {
        return { success: false, ...describe(err, 'readViewsFailed') }
    }
}

export async function saveTableViewAction(scope: DataScope, table: string, input: TableViewInput, id?: string): Promise<ActionResult<{ view: TableView }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        return { success: true, view: await engine.saveTableView(conn, base, table, input, id) }
    } catch (err) {
        return { success: false, ...describe(err, 'saveViewFailed') }
    }
}

export async function setTableViewWidthAction(scope: DataScope, table: string, id: string, column: string, width: number | null): Promise<ActionResult<{ view: TableView }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        return { success: true, view: await engine.setTableViewWidth(conn, base, table, id, { column, width }) }
    } catch (err) {
        return { success: false, ...describe(err, 'saveViewFailed') }
    }
}

export async function deleteTableViewAction(scope: DataScope, table: string, id: string): Promise<ActionResult> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        await engine.deleteTableView(conn, base, table, id)
        return { success: true }
    } catch (err) {
        return { success: false, ...describe(err, 'deleteViewFailed') }
    }
}

export async function readTableGroupsAction(scope: DataScope, table: string, params: engine.ReadDbTableGroupsParams): Promise<ActionResult<{ groups: EngineDbGroup[] }>> {
    try {
        const { conn, base } = await resolve(scope, 'read')
        return { success: true, groups: await engine.readDbTableGroups(conn, base, table, params) }
    } catch (err) {
        return { success: false, ...describe(err, 'groupRowsFailed') }
    }
}

export async function updateTableRowAction(scope: DataScope, table: string, rowid: number | string, values: Record<string, string | number | boolean | null>): Promise<ActionResult<{ row: Record<string, unknown> }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        return { success: true, row: await engine.updateDbTableRow(conn, base, table, rowid, values) }
    } catch (err) {
        return { success: false, ...describe(err, 'saveRowFailed') }
    }
}

// Null on any failure, a 404 from an engine that predates the route included: the provenance of the
// rows is a hint over the table, never a reason to show an error.
export async function readTableSourcesAction(scope: DataScope, rows: TableSourcesRequest['rows']): Promise<TableSourcesResult | null> {
    try {
        const { conn, base } = await resolve(scope, 'read')
        return await engine.readTableSources(conn, base, rows)
    } catch {
        return null
    }
}

// Who asked for a piece or brought its file is the signed-in member, never what the browser says.
async function currentAuthor(): Promise<RowFileAuthor> {
    const author = await messageAuthorOf(await requireWorkspaceContext())
    return { id: author.id, name: author.name ?? '' }
}

export async function listRowFilesAction(scope: DataScope, table: string, rowid: number | string): Promise<ActionResult<{ files: RowFile[] }>> {
    try {
        const { conn, base } = await resolve(scope, 'read')
        return { success: true, files: await engine.listRowFiles(conn, base, table, rowid) }
    } catch (err) {
        return { success: false, ...describe(err, 'readRowFilesFailed') }
    }
}

export async function requestRowFileAction(scope: DataScope, table: string, rowid: number | string, label: string): Promise<ActionResult<{ file: RowFile }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        return { success: true, file: await engine.createRowFile(conn, base, table, rowid, { label, by: await currentAuthor() }) }
    } catch (err) {
        return { success: false, ...describe(err, 'saveRowFileFailed') }
    }
}

/** Records a file already uploaded to the row's folder: as the file of the piece `requestId`, or as a new piece. */
export async function attachRowFileAction(scope: DataScope, table: string, rowid: number | string, upload: RowFileUpload, requestId?: string): Promise<ActionResult<{ file: RowFile }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        const by = await currentAuthor()
        const file = requestId ? await engine.updateRowFile(conn, base, table, requestId, { file: upload, by }) : await engine.createRowFile(conn, base, table, rowid, { file: upload, by })
        return { success: true, file }
    } catch (err) {
        return { success: false, ...describe(err, 'saveRowFileFailed') }
    }
}

export async function setRowFileStatusAction(scope: DataScope, table: string, id: string, status: RowFileStatus): Promise<ActionResult<{ file: RowFile }>> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        return { success: true, file: await engine.updateRowFile(conn, base, table, id, { status, by: await currentAuthor() }) }
    } catch (err) {
        return { success: false, ...describe(err, 'saveRowFileFailed') }
    }
}

export async function removeRowFileAction(scope: DataScope, table: string, id: string): Promise<ActionResult> {
    try {
        const { conn, base } = await resolve(scope, 'edit')
        await engine.deleteRowFile(conn, base, table, id)
        return { success: true }
    } catch (err) {
        return { success: false, ...describe(err, 'removeRowFileFailed') }
    }
}
