import 'server-only'

import { driveFolderScopeSchema, type DriveFolderScope, type VaultDriveFolders } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import type { Actor } from '@/app/api/_auth/access'
import { executeTool } from '@/lib/composio/client'
import { driveProviderOf } from '@/lib/composio/drive-providers'
import { actingAccount } from '@/lib/composio/project'
import { composioVaultUserId } from '@/lib/vault/composio'
import { forgetVaultDriveScope, isDriveEntry } from '@/lib/vault/drive-scope'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { assertCanChangeItem, readItem, vaultContext } from './vault.service'

// Whoever may change a drive entry chooses its folders, and only they browse its drive to do so.
async function changeableDriveEntry(itemId: string, actor?: Actor) {
    const ctx = await vaultContext(actor)
    const item = await readItem(ctx, itemId)
    await assertCanChangeItem(ctx.actor, item, ctx)
    if (!isDriveEntry(item)) throw new Error('Only a Google Drive or OneDrive account is held to folders')
    return { ctx, item }
}

export async function setVaultDriveScope(itemId: string, folders: DriveFolderScope, actor?: Actor): Promise<DriveFolderScope> {
    const scope = driveFolderScopeSchema.parse(folders)
    const { ctx } = await changeableDriveEntry(itemId, actor)
    const workspaceId = ctx.actor.workspaceId
    if (scope === null) {
        await forgetVaultDriveScope(workspaceId, itemId)
        return null
    }
    const row = {
        workspace_id: workspaceId,
        vault_item_id: itemId,
        folders: scope.map(pick => ({ folderId: pick.folderId, path: pick.path.map(step => ({ id: step.id, name: step.name })) })),
        updated_by: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
        updated_at: new Date().toISOString(),
    }
    const { error } = await createServiceRoleClient().from('vault_drive_scopes').upsert<Database['public']['Tables']['vault_drive_scopes']['Insert']>(row, { onConflict: 'workspace_id,vault_item_id' })
    if (error) throw new Error(error.message)
    return scope
}

// The drive of the entry's own account, read to choose its folders: one level of the tree, or a search.
export async function browseVaultDriveFolders(itemId: string, ask: { parent?: string; q?: string }, actor?: Actor): Promise<VaultDriveFolders> {
    const { ctx, item } = await changeableDriveEntry(itemId, actor)
    const provider = driveProviderOf(item.composio?.toolkit)
    if (!provider) throw new Error('Only a Google Drive or OneDrive account is held to folders')
    const workspaceId = ctx.actor.workspaceId
    const userId = await composioVaultUserId(workspaceId, item)
    const acting = await actingAccount(workspaceId, userId, item.composio?.connectedAccountId)
    if (!acting) throw new Error(`Connect this ${provider.scope.name} account first`)
    const execute = (tool: string, args: Record<string, unknown>) => executeTool(acting.project, tool, acting.account, args)
    if (ask.q) return { hits: await provider.search(execute, ask.q) }
    return { folders: await provider.list(execute, ask.parent ?? null) }
}
