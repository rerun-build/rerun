import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { isPathSegment, vaultItemPath, vaultTokenPath, vaultTokensDir } from '../config/paths.js'
import { readSecretFile, sealFileInPlace, writeSecretFile } from '../secrets/files.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'
import { SealedSecretError } from '../secrets/seal.js'
import { assertSecretsOpen } from '../secrets/keyring.js'
import type { StoredToken } from '../tools/mcp-auth.js'
import { writeBackAdoptedToken } from './adopted.js'

// One writer at a time per token: a refresh never lands under the sealing of the token it replaces,
// which would put the spent refresh token back.
const withTokenLock = <T>(itemId: string, server: string, fn: () => Promise<T>): Promise<T> => withKeyedLock(`vault-token:${itemId}/${server}`, fn)

// One token per item and server, whatever the number of coworkers drawing on it: a single refresh
// lineage, so two runs never rotate the same refresh token against each other.
export async function saveVaultToken(itemId: string, server: string, token: StoredToken): Promise<void> {
    // A refresh landing after the item was deleted must not bring its folder back with a live token.
    if (!existsSync(vaultItemPath(itemId))) return
    await mkdir(vaultTokensDir(itemId), { recursive: true, mode: 0o700 })
    await withTokenLock(itemId, server, () => writeSecretFile(vaultTokenPath(itemId, server), JSON.stringify(token, null, 4), { seal: true }))
    await writeBackAdoptedToken(itemId, server, token)
}

export async function loadVaultToken(itemId: string, server: string): Promise<StoredToken | null> {
    if (!isPathSegment(server)) return null
    assertSecretsOpen()
    try {
        const text = await readSecretFile(vaultTokenPath(itemId, server))
        return text === null ? null : (JSON.parse(text) as StoredToken)
    } catch (err) {
        // A token that cannot be opened is not a signed-out account: the sign-in must not be dropped.
        if (err instanceof SealedSecretError) throw err
        return null
    }
}

export async function clearVaultToken(itemId: string, server: string): Promise<void> {
    if (!isPathSegment(server)) return
    await rm(vaultTokenPath(itemId, server), { force: true })
}

// Copied, not moved: until `item.json` names the new servers, the old names are the ones a run reads.
export async function copyVaultTokens(itemId: string, servers: Record<string, string>): Promise<void> {
    for (const [from, to] of Object.entries(servers)) {
        if (!isPathSegment(from) || !isPathSegment(to)) continue
        const token = await readSecretFile(vaultTokenPath(itemId, from))
        if (token === null) continue
        await withTokenLock(itemId, to, () => writeSecretFile(vaultTokenPath(itemId, to), token, { seal: true }))
    }
}

export async function listVaultTokenServers(itemId: string): Promise<string[]> {
    const dir = vaultTokensDir(itemId)
    if (!existsSync(dir)) return []
    const names = await readdir(dir)
    return names
        .filter(name => name.endsWith('.json') && !name.endsWith('.tmp'))
        .map(name => name.slice(0, -'.json'.length))
        .sort()
}

// The tokens of an item written in clear, before the engine sealed them or while it held no key.
export async function sealVaultTokens(itemId: string): Promise<number> {
    let count = 0
    for (const server of await listVaultTokenServers(itemId)) {
        try {
            if (await withTokenLock(itemId, server, () => sealFileInPlace(vaultTokenPath(itemId, server)))) count += 1
        } catch (err) {
            logger.warn({ item: itemId, server, err }, 'vault token left in clear')
        }
    }
    return count
}
