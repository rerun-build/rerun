import 'server-only'
import { isLive, type ComputerAdmin, type RemoteAdminAnswer, type RemoteAdminChange, type RemoteAdminReport } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { computerOfToken, liveRow, workspaceEngine, type RemoteComputerRow } from '@/app/api/_services/remote-computers.service'
import { syncRemoteAdmin } from '@/lib/engine/remote-client'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// Admin commands (sudo) of a linked computer, steered by the person who linked it from another device.
// The order is a numbered row of the hub the computer reads with its own token. The engine only tells it
// to read: nothing an engine, a coworker, an API key or another member says ever turns sudo on.

type ComputerUpdate = Database['public']['Tables']['remote_computers']['Update']

// An order and a report may cross: the one that lost reads the row again.
const MAX_TRIES = 5

// False when an order came in since `row` was read.
async function writeUnlessOrdered(row: RemoteComputerRow, patch: ComputerUpdate): Promise<boolean> {
    const { data, error } = await createServiceRoleClient()
        .from('remote_computers')
        .update<ComputerUpdate>({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('admin_change', row.admin_change)
        .select('id')
    if (error) throw new Error(error.message)
    return data.length > 0
}

const sameInstant = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Date.parse(a) === Date.parse(b))

// What the computer reports stands once it has dealt with the last order; until then the order does.
export async function syncComputerAdmin(token: string, report: RemoteAdminReport): Promise<RemoteAdminAnswer> {
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const row = await computerOfToken(token)
        if (report.applied < row.admin_change) {
            if (row.admin_ready !== report.ready && !(await writeUnlessOrdered(row, { admin_ready: report.ready }))) continue
            const ageMs = row.admin_changed_at ? Math.max(0, Date.now() - Date.parse(row.admin_changed_at)) : 0
            return { order: { change: row.admin_change, on: row.admin_on, until: row.admin_until && new Date(row.admin_until).toISOString(), ageMs } }
        }
        const known = row.admin_ready === report.ready && row.admin_on === report.on && sameInstant(row.admin_until, report.until) && row.admin_applied === report.applied && row.admin_change === report.applied
        // A hub restored from a backup may have lost the last orders: it counts on from the computer's number.
        if (known || (await writeUnlessOrdered(row, { admin_ready: report.ready, admin_on: report.on, admin_until: report.until, admin_applied: report.applied, admin_change: report.applied }))) return { order: null }
    }
    throw new Error('The Admin commands of this computer kept changing')
}

// Only the person who linked the computer, signed in themselves. Turning it off needs nothing more;
// turning it on needs the password kept on the computer, and their yes there to their other devices.
export async function setComputerAdmin(ctx: Pick<WorkspaceContext, 'workspace' | 'userId'>, computerId: string, change: RemoteAdminChange): Promise<RemoteComputerRow> {
    if (change.on && !isLive(change.until)) throw new AppError('generic')
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const row = await liveRow(ctx.workspace.id, computerId)
        if (row.linked_by !== ctx.userId) throw new AppError('computerAdminOwnerOnly')
        if (row.admin_ready === null || (change.on && !row.admin_ready)) throw new AppError('computerAdminNotReady')
        const order = { admin_on: change.on, admin_until: change.on ? change.until : null, admin_change: row.admin_change + 1, admin_changed_at: new Date().toISOString() }
        if (!(await writeUnlessOrdered(row, order))) continue
        await tellComputer(ctx.workspace.id, computerId)
        return liveRow(ctx.workspace.id, computerId)
    }
    throw new Error('The Admin commands of this computer kept changing')
}

// An offline computer, or an engine too old to pass this on, costs nothing: the computer reads the order
// when it connects and before it runs sudo.
async function tellComputer(workspaceId: number, computerId: string): Promise<void> {
    const engine = await workspaceEngine(workspaceId)
    if (!engine) return
    await syncRemoteAdmin(engine.conn, computerId).catch(err => console.warn('[computers] a change of Admin commands waits for the computer', err))
}

// Left out for a computer that cannot be steered from elsewhere.
export function computerAdminOf(row: RemoteComputerRow, userId: string, ownerName: string): ComputerAdmin | undefined {
    if (row.admin_ready === null) return undefined
    const on = row.admin_on && isLive(row.admin_until)
    return { on, until: on && row.admin_until ? new Date(row.admin_until).toISOString() : null, mine: row.linked_by === userId, ready: row.admin_ready, pending: row.admin_applied < row.admin_change, ownerName }
}
