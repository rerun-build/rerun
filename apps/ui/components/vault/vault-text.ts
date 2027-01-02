import type { VaultEntryView, VaultItemSummary } from '@rerun/contracts'

import { GlobeIcon, KeyIcon, ServerIcon } from '@/lib/icons'

type VaultGroup = 'apps' | 'mcp' | 'secrets'

export function vaultGroupOf(entry: Pick<VaultEntryView, 'kind'>): VaultGroup {
    if (entry.kind === 'mcp') return 'mcp'
    if (entry.kind === 'secret') return 'secrets'
    return 'apps'
}

// The icon of an entry that is not an app of the catalog.
export function customEntryIcon(entry: Pick<VaultItemSummary, 'kind' | 'api'>) {
    if (entry.api) return GlobeIcon
    return entry.kind === 'secret' ? KeyIcon : ServerIcon
}

// The line under an entry that is not an app of the catalog: an API's host or the account a login opens,
// never their variables.
export function customEntryDetail(entry: Pick<VaultItemSummary, 'api' | 'login' | 'label' | 'envKeys'>): string {
    if (entry.login) return [entry.label, entry.login.site].filter(Boolean).join(' · ')
    return entry.api ? new URL(entry.api.baseUrl).host : entry.envKeys.join(', ')
}

const SHOWN_NAMES = 2

export type UsedByText = {
    everyone: string
    unused: string
    usedBy: (names: string) => string
    usedByMore: (names: string, count: number) => string
    hidden: (count: number) => string
}

// Who uses an entry, in as few words as the row has room for: everyone, nobody, or the first names.
export function usedBySummary(entry: Pick<VaultEntryView, 'sharedWithAll' | 'coworkers' | 'hiddenCoworkers'>, text: UsedByText): string {
    if (entry.sharedWithAll) return text.everyone
    const total = entry.coworkers.length + entry.hiddenCoworkers
    if (total === 0) return text.unused
    const names = entry.coworkers.slice(0, SHOWN_NAMES).map(c => c.name)
    const more = total - names.length
    if (names.length === 0) return text.hidden(more)
    return more > 0 ? text.usedByMore(names.join(', '), more) : text.usedBy(names.join(', '))
}

type CoworkerFaces = { everyone: boolean; ids: string[]; more: number }

// The same answer drawn instead of written: the first few coworkers' buddies, and how many more.
export function coworkerFaces(entry: Pick<VaultEntryView, 'sharedWithAll' | 'coworkers' | 'hiddenCoworkers'>, max: number): CoworkerFaces {
    if (entry.sharedWithAll) return { everyone: true, ids: [], more: 0 }
    const ids = entry.coworkers.slice(0, max).map(coworker => coworker.id)
    return { everyone: false, ids, more: entry.coworkers.length - ids.length + entry.hiddenCoworkers }
}

export function matchesVaultQuery(entry: Pick<VaultEntryView, 'name' | 'label' | 'customLabel' | 'slug' | 'envKeys' | 'coworkers' | 'api' | 'login'>, query: string): boolean {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return [entry.name, entry.label ?? '', entry.customLabel ?? '', entry.slug ?? '', entry.api?.baseUrl ?? '', entry.login?.site ?? '', ...entry.envKeys, ...entry.coworkers.map(c => c.name)].some(text => text.toLowerCase().includes(q))
}
