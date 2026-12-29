import { agentKindOfEngineId, ONEDRIVE_TOOLKIT, vaultAccountLabel, type VaultAddResultView, type VaultItemSummary, type VaultEntryState, type VaultEntryView, type VaultListing, type WorkspaceVault, type WorkspaceVaultEntry } from '@rerun/contracts'

import { neverSignedIn } from '@/lib/vault/health'
import type { VaultAddResult } from '@/lib/vault/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'

type StateFields = Pick<VaultEntryView, 'status' | 'oauth' | 'managed' | 'composio' | 'tokens' | 'health'>

// "To fix" is for an entry that worked and lost its sign-in, never for one waiting for its first: an
// app picked at the onboarding, a form left half-way.
function vaultEntryState(entry: StateFields): VaultEntryState {
    if (entry.status === 'active') return 'connected'
    if (entry.status === 'needs_config') return 'toConnect'
    return neverSignedIn(entry) ? 'toConnect' : 'signedOut'
}

const hostOf = (url: string | undefined) => {
    if (!url) return null
    try {
        return new URL(url).host
    } catch {
        return null
    }
}

function detailOf(entry: VaultEntryView): string | null {
    if (entry.api) return hostOf(entry.api.baseUrl)
    if (entry.kind === 'secret') return entry.envKeys.join(', ') || null
    if (entry.kind === 'mcp') return hostOf(entry.oauth?.url ?? entry.mcpServers.find(server => server.url)?.url)
    return null
}

function toVaultEntryView(entry: VaultEntryView, icons: Map<string, string | null>, scopesOneDrive: boolean): WorkspaceVaultEntry {
    return {
        id: entry.id,
        kind: entry.kind,
        slug: entry.slug,
        name: entry.name,
        account: vaultAccountLabel(entry) ?? null,
        icon: entry.slug ? (icons.get(entry.slug) ?? null) : null,
        state: vaultEntryState(entry),
        signsIn: Boolean(entry.oauth || entry.managed || entry.composio),
        sharedWithAll: entry.sharedWithAll,
        coworkerIds: entry.coworkers.map(coworker => coworker.id),
        hiddenCoworkers: entry.hiddenCoworkers,
        canChange: entry.canChange,
        detail: detailOf(entry),
        ...(entry.api ? { api: true } : {}),
        ...askBeforeWritingOf(entry),
        ...(entry.driveFolders === undefined || (!scopesOneDrive && entry.composio?.toolkit === ONEDRIVE_TOOLKIT) ? {} : { driveFolders: entry.driveFolders }),
        ...(entry.kind === 'secret' && !entry.api ? { variables: entry.envKeys } : {}),
    }
}

function askBeforeWritingOf(entry: VaultEntryView): { askBeforeWriting?: boolean } {
    const server = entry.mcpServers.find(candidate => candidate.askBeforeWriting !== undefined)
    return server ? { askBeforeWriting: server.askBeforeWriting === true } : {}
}

// The Vault as the phone reads it: the entries with their app's icon, the coworkers that may hold
// them under the name of their Box. A build that cannot read a OneDrive account's folders
// (`scopesOneDrive` false) does not get them.
export async function toWorkspaceVault(listing: VaultListing, workspaceId: number, { scopesOneDrive }: { scopesOneDrive: boolean }): Promise<WorkspaceVault> {
    const supabase = createServiceRoleClient()
    const slugs = [...new Set(listing.entries.flatMap(entry => (entry.slug ? [entry.slug] : [])))]
    const [{ data: services }, { data: spaces }] = await Promise.all([slugs.length ? selectMany(supabase, 'services', ['slug', 'icon'] as const, { slug: slugs }) : Promise.resolve({ data: [] }), selectAll(supabase, 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId })])
    const icons = new Map((services ?? []).map(row => [row.slug, row.icon]))
    const boxIds = new Set(listing.coworkers.map(coworker => coworker.spaceId))
    return {
        entries: listing.entries.map(entry => toVaultEntryView(entry, icons, scopesOneDrive)),
        coworkers: listing.coworkers.map(coworker => ({ id: coworker.id, name: coworker.name, kind: agentKindOfEngineId(coworker.engineAgentId), boxId: coworker.spaceId || null, canManage: coworker.canManage })),
        boxes: (spaces ?? []).filter(space => boxIds.has(space.id)).map(space => ({ id: space.id, name: space.name ?? '' })),
        canAdd: listing.canAdd,
        isAdmin: listing.isAdmin,
    }
}

export function toVaultAddResultView(result: VaultAddResult) {
    return { status: result.status, itemId: result.item.id, account: vaultAccountLabel(result.item) ?? null }
}

// An entry added outside the catalog (a server, a key): ready, or waiting on its browser sign-in.
export function toVaultItemAddedView(item: VaultItemSummary): VaultAddResultView {
    return { status: item.status === 'needs_auth' ? 'needs_auth' : 'installed', itemId: item.id, account: vaultAccountLabel(item) ?? null }
}
