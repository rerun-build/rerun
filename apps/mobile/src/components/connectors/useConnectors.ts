import { bestEffort, SERVICE_BROWSE_MAX, type WorkspaceVault, type WorkspaceVaultEntry } from '@rerun/contracts'
import { useCallback, useMemo } from 'react'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { browseServices } from '@/api/services'
import { readVaultCatalog, readWorkspaceVault } from '@/api/vault'
import { useAuth } from '@/auth/AuthProvider'
import { useVaultHealth, type VaultHealth } from '@/components/health/useVaultHealth'
import { loadHub, useHub } from '@/data/hub-store'

import { coworkerRowState, fromSearchResult, fromVaultCatalog, vaultRowState, type Connector, type RowState } from './connectors-model'

// One door of "Vault and connectors": the workspace's Vault (`agentId` null) or a coworker's apps. The
// screen, its "See all" pages and its sheets read the same copy of the catalog and of the Vault.
const catalogKey = (workspaceId: number, agentId: string | null) => `connectors:${workspaceId}:${agentId ?? 'vault'}`
const vaultKey = (workspaceId: number) => `vault:${workspaceId}`

// A coworker's catalog comes in pages. A short page is not the end (the hub leaves out the paid apps the
// workspace is not offered): only an empty one is.
async function readCoworkerCatalog(caller: Caller, agentId: string): Promise<Connector[]> {
    const found: Connector[] = []
    for (let offset = 0; ; offset += SERVICE_BROWSE_MAX) {
        const page = await browseServices(caller, agentId, { offset, limit: SERVICE_BROWSE_MAX })
        if (page.length === 0) return found
        found.push(...page.map(fromSearchResult))
    }
}

// A change made outside the Vault's screen (a key typed in a form of the Chief of Staff) reads it again,
// so the screen shows it the next time it opens.
export function reloadWorkspaceVault(caller: Caller): void {
    bestEffort(loadHub(vaultKey(caller.workspaceId), () => readWorkspaceVault(caller), undefined, { again: true }), 'mobile.connectors.reloadVault')
}

function readCatalog(caller: Caller, agentId: string | null): Promise<Connector[]> {
    if (agentId) return readCoworkerCatalog(caller, agentId)
    return readVaultCatalog(caller).then(found => found.map(fromVaultCatalog))
}

export type ConnectorsDoor = {
    caller: Caller | null
    connectors: Connector[] | null
    failed: boolean
    // The workspace's Vault, from its own door only.
    vault: WorkspaceVault | null
    entriesOf: (slug: string) => WorkspaceVaultEntry[]
    rowStateOf: (connector: Connector) => RowState
    // The phone's own health data, where it was asked for and can be shared.
    health: VaultHealth | null
    // Read again after a change: the catalog marks, the Vault's entries.
    reload: () => void
}

// `vault: false` reads the catalog alone: the onboarding's apps question, before the workspace has a machine.
// `health: true` lists the phone's health data with the apps, in the pages of the Vault.
export function useConnectors(agentId: string | null, { vault: withVault = true, health: withHealth = false }: { vault?: boolean; health?: boolean } = {}): ConnectorsDoor {
    const t = useTranslations('mobileConnectors.row')
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = useMemo(() => (accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null), [accessToken, workspaceId])
    const catalog = useHub(caller ? catalogKey(caller.workspaceId, agentId) : null, () => readCatalog(caller!, agentId))
    const readsVault = !agentId && withVault
    const vault = useHub(caller && readsVault ? vaultKey(caller.workspaceId) : null, () => readWorkspaceVault(caller!))

    const entriesOf = useCallback((slug: string) => (vault.value?.entries ?? []).filter(entry => entry.slug === slug), [vault.value])
    const vaultHealth = useVaultHealth()
    const health = withHealth && !agentId ? vaultHealth : null
    const connectors = useMemo(() => (health && catalog.value ? [health.connector, ...catalog.value] : catalog.value), [health, catalog.value])
    const words = useMemo(() => ({ disconnected: t('disconnected'), toConnect: t('toConnect') }), [t])
    const rowStateOf = useCallback((connector: Connector): RowState => (connector.slug === health?.connector.slug ? { action: health.shared ? 'open' : 'add', detail: null } : agentId ? coworkerRowState(connector, words) : vaultRowState(entriesOf(connector.slug), words)), [agentId, entriesOf, health, words])

    const reload = useCallback(() => {
        if (!caller) return
        bestEffort(loadHub(catalogKey(caller.workspaceId, agentId), () => readCatalog(caller, agentId), undefined, { again: true }), 'mobile.connectors.reloadCatalog')
        if (readsVault) reloadWorkspaceVault(caller)
    }, [caller, agentId, readsVault])

    return { caller, connectors, health, failed: catalog.failed && !catalog.value, vault: vault.value, entriesOf, rowStateOf, reload }
}
