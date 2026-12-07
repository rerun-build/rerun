'use client'

import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { clearSearchParams } from '@/lib/clear-search-params'
import { RECONNECT_PARAM } from '@/lib/engine/ai-sources'
import { VAULT_ENTRY_PARAM } from '@/lib/vault/alert'
import { useCreatorStore } from '@/stores/creator.store'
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

    // Stripe Connect sends a creator back to the home page after onboarding: the creator panel
    // reopens on its payouts. `connect=refresh` means the link expired, and the pane mints another.
    useEffect(() => {
        if (searchParams.get('creator') !== 'payouts') return
        const store = useCreatorStore.getState()
        store.openCreator({ kind: 'payouts' })
        if (searchParams.get('connect') === 'refresh') store.setConnectRefresh(true)
        clearSearchParams('creator', 'connect')
    }, [searchParams])
}
