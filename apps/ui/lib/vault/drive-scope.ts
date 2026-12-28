import 'server-only'

import { driveFolderScopeSchema, isFolderScopedToolkit, type DriveFolderPicks, type DriveFolderScope, type VaultItemSummary } from '@rerun/contracts'

import { EngineRequestError } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { getVaultItem } from '@/lib/engine/vault-client'
import { composioVaultUserId } from '@/lib/vault/composio'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

// The folders a Google Drive (RER-1616) or OneDrive (RER-1800) account of the Vault is held to. Kept by
// the hub, which enforces it in the Composio proxy: no row is the whole drive.

export function isDriveEntry(item: Pick<VaultItemSummary, 'composio'>): boolean {
    return isFolderScopedToolkit(item.composio?.toolkit)
}

// A row the hub cannot read holds the account to nothing rather than to the whole Drive.
function picksOf(folders: unknown): DriveFolderPicks {
    const parsed = driveFolderScopeSchema.safeParse(folders)
    return parsed.success && parsed.data ? parsed.data : []
}

// Throws when the scope cannot be read: the proxy then refuses the call, never falls back on the whole Drive.
export async function readVaultDriveScope(workspaceId: number, itemId: string): Promise<DriveFolderScope> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'vault_drive_scopes', ['folders'] as const, { workspace_id: workspaceId, vault_item_id: itemId })
    if (error) throw new Error(`Drive scope of entry ${itemId} unreadable: ${error.message}`)
    return data ? picksOf(data.folders) : null
}

export async function vaultDriveScopes(workspaceId: number): Promise<Map<string, DriveFolderPicks>> {
    const { data, error } = await selectAll(createServiceRoleClient(), 'vault_drive_scopes', ['vault_item_id', 'folders'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(`Drive scopes of workspace ${workspaceId} unreadable: ${error.message}`)
    return new Map((data ?? []).map(row => [row.vault_item_id, picksOf(row.folders)]))
}

// The scope of a Composio account called without the Vault's header: an entry migrated from a coworker
// keeps that coworker's Composio user, so a server the coworker writes itself reaches the same account.
// Throws when it cannot tell, for the proxy to refuse rather than open the whole Drive. A coworker's
// Google Drive and OneDrive share its Composio user, so the entry is also of the toolkit called.
export async function driveScopeOfAccount(conn: EngineConnection, workspaceId: number, userId: string, toolkit: string): Promise<DriveFolderScope> {
    const scopes = await vaultDriveScopes(workspaceId)
    for (const [itemId, picks] of scopes) {
        const item = await getVaultItem(conn, itemId).catch(err => {
            if (err instanceof EngineRequestError && err.status === 404) return null
            throw err
        })
        if (item && item.composio?.toolkit === toolkit && isDriveEntry(item) && (await composioVaultUserId(workspaceId, item)) === userId) return picks
    }
    return null
}

export async function forgetVaultDriveScope(workspaceId: number, itemId: string): Promise<void> {
    const { error } = await createServiceRoleClient().from('vault_drive_scopes').delete().eq('workspace_id', workspaceId).eq('vault_item_id', itemId)
    if (error) throw new Error(error.message)
}
