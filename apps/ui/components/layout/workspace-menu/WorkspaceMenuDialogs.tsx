'use client'

import { ComputersDialog } from '@/components/computers/ComputersDialog'
import { AiProvidersDialog } from '@/components/dialogs/AiProvidersDialog'
import { CreateWorkspaceDialog } from '@/components/dialogs/CreateWorkspaceDialog'
import { ServersDialog } from '@/components/dialogs/ServersDialog'
import { VaultDialog } from '@/components/vault/VaultDialog'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useLazyMount } from '@/hooks/useLazyMount'
import { LazyKnowledgeBaseDialog, LazySettingsHost, loadKnowledgeBaseDialog, loadSettingsHost } from './lazy-menu-dialogs'
import { SERVERS_ENABLED } from '@rerun/cloud/servers'
import { PaidAppDialogs } from '@rerun/cloud/apps.client'
import type { WorkspaceFeatures } from '@rerun/contracts'
import { clearSearchParams } from '@/lib/clear-search-params'
import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'

// Outside the menu: closing the menu would unmount a dialog it holds before it ever opens.
export function WorkspaceMenuDialogs({
    features,
    workspaceName,
    activeIcon,
    createOpen,
    onCreateOpenChange,
    serversOpen,
    onServersOpenChange,
}: {
    features: WorkspaceFeatures
    workspaceName: string
    activeIcon: string
    createOpen: boolean
    onCreateOpenChange: (open: boolean) => void
    serversOpen: boolean
    onServersOpenChange: (open: boolean) => void
}) {
    // Held in a store rather than in the menu: the foreman opens these panels too, from a chat that
    // does not own this menu.
    const panel = useWorkspaceSettingsStore(s => s.panel)
    const paidApps = useEnabledPaidApps()
    const setPanel = useWorkspaceSettingsStore(s => s.setPanel)
    // The team invite email links straight to the members page (`?members=1`), the trial's WhatsApp
    // messages to the panel of their action (`?panel=`), and the param is dropped at once so a refresh
    // does not reopen it.
    const searchParams = useSearchParams()
    const linkedPanel = searchParams.get('members') === '1' ? 'members' : linkablePanel(searchParams.get('panel'))
    const settingsMounted = useLazyMount(useSettingsStore(s => s.open), loadSettingsHost)
    const knowledgeBaseMounted = useLazyMount(panel === 'knowledge_base', loadKnowledgeBaseDialog)
    useEffect(() => {
        if (!linkedPanel) return
        setPanel(linkedPanel)
        clearSearchParams('members', 'panel')
    }, [linkedPanel, setPanel])

    return (
        <>
            {settingsMounted && <LazySettingsHost workspaceName={workspaceName} fallbackIconUrl={activeIcon} />}
            <CreateWorkspaceDialog open={createOpen} onOpenChange={onCreateOpenChange} />
            {SERVERS_ENABLED && <ServersDialog open={serversOpen} onOpenChange={onServersOpenChange} />}
            {features.aiProviders && <AiProvidersDialog open={panel === 'ai_providers'} onOpenChange={open => setPanel(open ? 'ai_providers' : null)} />}
            {features.vault && <VaultDialog open={panel === 'vault'} onOpenChange={open => setPanel(open ? 'vault' : null)} />}
            <ComputersDialog open={panel === 'computers'} onOpenChange={open => setPanel(open ? 'computers' : null)} />
            {features.brain && knowledgeBaseMounted && <LazyKnowledgeBaseDialog open={panel === 'knowledge_base'} onOpenChange={open => setPanel(open ? 'knowledge_base' : null)} />}
            <PaidAppDialogs apps={paidApps} />
        </>
    )
}

// The panels a link of a message may open on arrival.
const LINKABLE_PANELS = ['members', 'ai_providers', 'vault'] as const

function linkablePanel(value: string | null): (typeof LINKABLE_PANELS)[number] | null {
    return (LINKABLE_PANELS as readonly string[]).includes(value ?? '') ? (value as (typeof LINKABLE_PANELS)[number]) : null
}
