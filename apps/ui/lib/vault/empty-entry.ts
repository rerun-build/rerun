import 'server-only'

import { parseServiceRegistryKey, reportBestEffortFailure, type VaultItemSummary } from '@rerun/contracts'

import type { EngineConnection } from '@/lib/engine/types'
import { patchVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { defaultMethod, oauthServer, serviceManifestSchema } from '@/lib/services/manifest'
import type { RegistryEntry, ServiceRegistry } from '@/lib/services/registry'
import { vaultRegistryEntry } from '@/lib/vault/registry-view'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

// An entry sent back to its install form: no variables, servers, skills nor sign-in left on it.
export async function emptyVaultEntry(conn: EngineConnection, item: Pick<VaultItemSummary, 'id' | 'envKeys'>, authMethodId?: string): Promise<VaultItemSummary> {
    if (item.envKeys.length > 0) await updateVaultItemEnv(conn, item.id, { remove: item.envKeys })
    return patchVaultItem(conn, item.id, { status: 'needs_config', mcpServers: [], skills: [], oauth: null, ...(authMethodId ? { authMethodId } : {}) })
}

type WaitingAccount = { id: string; slug: string; envKeys: string[] }

// An app whose catalog no longer signs in by OAuth leaves its accounts waiting on a sign-in that can
// only be refused: Pipedrive, which lets in only the clients of its own list (RER-1523). They go back
// to the install form of the way the app connects now. Best effort: an entry not emptied stays as it was.
async function emptyRetired(conn: EngineConnection, waiting: WaitingAccount[]): Promise<Map<string, VaultItemSummary>> {
    const emptied = new Map<string, VaultItemSummary>()
    if (waiting.length === 0) return emptied
    try {
        const { data } = await selectMany(createServiceRoleClient(), 'services', ['slug', 'manifest'] as const, { slug: [...new Set(waiting.map(account => account.slug))] })
        const retired = new Map(
            (data ?? []).flatMap(row => {
                const parsed = serviceManifestSchema.safeParse(row.manifest)
                return parsed.success && !parsed.data.authMethods.some(method => oauthServer(method)) ? [[row.slug, defaultMethod(parsed.data).id] as const] : []
            }),
        )
        for (const account of waiting) {
            const methodId = retired.get(account.slug)
            if (!methodId) continue
            await emptyVaultEntry(conn, account, methodId).then(
                patched => emptied.set(account.id, patched),
                err => reportBestEffortFailure(err, 'retired sign-in not emptied', { item: account.id }),
            )
        }
    } catch (err) {
        reportBestEffortFailure(err, 'retired sign-ins not read')
    }
    return emptied
}

// The Vault as its page reads it.
export async function emptyRetiredSignIns(conn: EngineConnection, items: VaultItemSummary[]): Promise<VaultItemSummary[]> {
    const waiting = items.flatMap(item => (item.kind === 'service' && item.slug && item.status === 'needs_auth' && item.oauth ? [{ id: item.id, slug: item.slug, envKeys: item.envKeys }] : []))
    const emptied = await emptyRetired(conn, waiting)
    return emptied.size === 0 ? items : items.map(item => emptied.get(item.id) ?? item)
}

// A coworker's connectors as its Apps tab and the Chief of Staff read them, for the entries the Vault lends it.
export async function emptyRetiredRegistrySignIns(conn: EngineConnection, reg: ServiceRegistry): Promise<ServiceRegistry> {
    const waiting = Object.entries(reg.services).flatMap(([key, entry]) =>
        entry.vaultItemId && entry.status === 'needs_auth' && entry.oauth ? [{ id: entry.vaultItemId, slug: parseServiceRegistryKey(key).slug, envKeys: entry.envKeys ?? [] }] : [],
    )
    const emptied = await emptyRetired(conn, waiting)
    if (emptied.size === 0) return reg
    const current = (entry: RegistryEntry) => {
        const item = entry.vaultItemId ? emptied.get(entry.vaultItemId) : undefined
        return item ? vaultRegistryEntry(item) : entry
    }
    return { services: Object.fromEntries(Object.entries(reg.services).map(([key, entry]) => [key, current(entry)])) }
}
