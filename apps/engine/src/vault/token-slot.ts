import type { StoredToken, TokenSlot } from '../tools/mcp-auth.js'
import { logger } from '../lib/logger.js'
import { sendNotification } from '../runtime/notify.js'
import { findVaultItem, updateVaultItem } from './store.js'
import { loadVaultToken, saveVaultToken } from './tokens.js'

// The OAuth app a person registered at the provider for the item, when the token was signed in with it.
function ownClientOf(itemId: string, token: StoredToken) {
    const item = findVaultItem(itemId)
    const client = item?.config.oauth?.client
    return item && client && token.clientId === client.clientId ? { item, client } : null
}

// The secret of that app stays among the item's variables, never in its token: a refresh reads it
// there, so a secret changed in the Vault is the one sent.
function withOwnClientSecret(itemId: string, token: StoredToken | null): StoredToken | null {
    const own = token && ownClientOf(itemId, token)
    if (!token || !own) return token
    const clientSecret = own.client.secretVar ? own.item.env[own.client.secretVar] : undefined
    return { ...token, clientSecret, tokenAuthMethod: own.client.tokenAuthMethod }
}

function withoutOwnClientSecret(itemId: string, token: StoredToken): StoredToken {
    if (!ownClientOf(itemId, token)) return token
    const { clientSecret: _secret, ...rest } = token
    return rest
}

// The token of a Vault item, refreshed once for every coworker drawing on it.
export function vaultTokenSlot(itemId: string, name: string): TokenSlot {
    return {
        key: `vault:${itemId}/${name}`,
        load: async () => withOwnClientSecret(itemId, await loadVaultToken(itemId, name)),
        save: token => saveVaultToken(itemId, name, withoutOwnClientSecret(itemId, token)),
        refused: () => markVaultItemSignedOut(itemId),
        restored: () => markVaultItemSignedIn(itemId),
    }
}

async function markVaultItemSignedIn(itemId: string): Promise<void> {
    if (findVaultItem(itemId)?.config.status !== 'needs_auth') return
    try {
        await updateVaultItem(itemId, { status: 'active' })
        logger.info({ item: itemId }, 'vault item signed in again: the hub refreshed its token')
    } catch (err) {
        logger.warn({ item: itemId, err }, 'vault item could not be marked signed in')
    }
}

// A refresh refused for good leaves the account unusable until someone signs in again: the item says
// so, which is what the Vault and every coworker using it show, and the hub hears about it at once.
async function markVaultItemSignedOut(itemId: string): Promise<void> {
    const item = findVaultItem(itemId)
    if (!item || item.config.status === 'needs_auth') return
    try {
        await updateVaultItem(itemId, { status: 'needs_auth' })
    } catch (err) {
        logger.warn({ item: itemId, err }, 'vault item could not be marked signed out')
        return
    }
    logger.warn({ item: itemId }, 'vault item signed out: its token can no longer be refreshed')
    void sendNotification({ event: 'box.vault.signed_out', kind: 'connector', agentId: null, message: item.config.name, metadata: { itemId, slug: item.config.slug } })
}
