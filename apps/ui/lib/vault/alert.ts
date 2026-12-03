// A connection of the Vault that stopped working: the bell row the hub writes for it, and the link of
// its email, both of which open the Vault on the entry.
export const VAULT_LOST_EVENT = 'vault_lost'
export const VAULT_ENTRY_PARAM = 'vault'

export type LostVaultEntry = { itemId: string; app: string }

export function lostVaultEntryOf(row: { event: string; metadata: unknown }): LostVaultEntry | null {
    if (row.event !== VAULT_LOST_EVENT || !row.metadata || typeof row.metadata !== 'object') return null
    const { vaultItemId, app } = row.metadata as { vaultItemId?: unknown; app?: unknown }
    return typeof vaultItemId === 'string' && typeof app === 'string' ? { itemId: vaultItemId, app } : null
}
