'use client'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { clearSearchParams } from '@/lib/clear-search-params'
import { AI_PROVIDER_PARAM, RECONNECT_PARAM } from '@/lib/engine/ai-sources'
import { readSettingsLink } from '@/lib/settings/settings-link'
import { VAULT_ENTRY_PARAM } from '@/lib/vault/alert'
import { useSettingsStore } from '@/stores/settings.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'

export function usePanelLinks() {
    const searchParams = useSearchParams()
    const { loading } = useSession()
    const features = useWorkspaceFeatures()

    // The email about a connection of the Vault that stopped links here: the Vault opens on it.
    useEffect(() => {
        const entryId = searchParams.get(VAULT_ENTRY_PARAM)
        if (!entryId || loading || !features.vault) return
        useWorkspaceSettingsStore.getState().openVault(entryId)
        clearSearchParams(VAULT_ENTRY_PARAM)
    }, [searchParams, loading, features.vault])

    // The email about an AI account that stopped links here: its sign-in opens straight away.
    useEffect(() => {
        const connectionId = searchParams.get(RECONNECT_PARAM)
        if (!connectionId || loading || !features.aiProviders) return
        useWorkspaceSettingsStore.getState().reconnectAiProvider(connectionId)
        clearSearchParams(RECONNECT_PARAM)
    }, [searchParams, loading, features.aiProviders])

    // The email about an AI account whose sign-in ends soon links here: the account opens as it stands.
    useEffect(() => {
        const connectionId = searchParams.get(AI_PROVIDER_PARAM)
        if (!connectionId || loading || !features.aiProviders) return
        useWorkspaceSettingsStore.getState().openAiProvider(connectionId)
        clearSearchParams(AI_PROVIDER_PARAM)
    }, [searchParams, loading, features.aiProviders])

    // A page of Settings in the address (a link, a reload, Forward): it opens there and stays in the
    // address while it is open.
    useEffect(() => {
        const link = readSettingsLink(searchParams)
        if (!link || loading || useSettingsStore.getState().open) return
        if ('page' in link) useSettingsStore.getState().openSettings(link.page, link.addon ? { addon: link.addon } : undefined)
        else useSettingsStore.getState().openSettings(null, undefined, link.scope)
    }, [searchParams, loading])
}
