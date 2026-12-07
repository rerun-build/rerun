'use client'

import { AuditLogDialog } from '@/components/audit/AuditLogPanel'
import { ComputersDialog } from '@/components/computers/ComputersDialog'
import { AccountDialog } from '@/components/dialogs/AccountDialog'
import { AiProvidersDialog } from '@/components/dialogs/AiProvidersDialog'
import { ApiKeysDialog } from '@/components/dialogs/ApiKeysDialog'
import { CreateWorkspaceDialog } from '@/components/dialogs/CreateWorkspaceDialog'
import { ExpertProfileDialog } from '@/components/dialogs/ExpertProfileDialog'
import { KnowledgeBaseDialog } from '@/components/dialogs/KnowledgeBaseDialog'
import { ServersDialog } from '@/components/dialogs/ServersDialog'
import { WebhooksDialog } from '@/components/dialogs/webhooks/WebhooksDialog'
import { WorkspaceMembersDialog } from '@/components/dialogs/WorkspaceMembersDialog'
import { WorkspaceSettingsDialog } from '@/components/dialogs/WorkspaceSettingsDialog'
import { WorkspacePowerDialog, type PowerAction } from '@/components/layout/WorkspacePowerControl'
import { UsageDialog } from '@/components/usage/UsageDialog'
import { VaultDialog } from '@/components/vault/VaultDialog'
import type { AppSlug } from '@/lib/apps/types'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { SERVERS_ENABLED } from '@rerun/cloud/servers'
import { PaidAppDialogs } from '@rerun/cloud/apps.client'
import type { WorkspaceFeatures } from '@rerun/contracts'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

// Outside the menu: closing the menu would unmount a dialog it holds before it ever opens.
export function WorkspaceMenuDialogs({
    features,
    workspaceName,
    workspaceAdmin,
    isExpert,
    activeIcon,
    paidApps,
    createOpen,
    onCreateOpenChange,
    serversOpen,
    onServersOpenChange,
    profileOpen,
    onProfileOpenChange,
    powerAction,
    onPowerActionChange,
    onVaultClosed,
}: {
    features: WorkspaceFeatures
    workspaceName: string
    workspaceAdmin: boolean
    isExpert: boolean
    activeIcon: string
    paidApps: AppSlug[]
    createOpen: boolean
    onCreateOpenChange: (open: boolean) => void
    serversOpen: boolean
    onServersOpenChange: (open: boolean) => void
    profileOpen: boolean
    onProfileOpenChange: (open: boolean) => void
    powerAction: PowerAction | null
    onPowerActionChange: (action: PowerAction | null) => void
    onVaultClosed: () => void
}) {
    // Held in a store rather than in the menu: the foreman opens these panels too, from a chat that
    // does not own this menu.
    const panel = useWorkspaceSettingsStore(s => s.panel)
    const setPanel = useWorkspaceSettingsStore(s => s.setPanel)
    // The team invite email links straight to the members dialog. Read rather than mirrored into
    // state, and closing drops the param so a refresh does not reopen it.
    const searchParams = useSearchParams()
    const router = useRouter()
    const pathname = usePathname()
    const membersLinked = searchParams.get('members') === '1'

    return (
        <>
            <AccountDialog />
            <CreateWorkspaceDialog open={createOpen} onOpenChange={onCreateOpenChange} />
            <WorkspaceSettingsDialog open={panel === 'workspace'} onOpenChange={open => setPanel(open ? 'workspace' : null)} fallbackIconUrl={activeIcon} />
            <WorkspaceMembersDialog
                open={panel === 'members' || membersLinked}
                onOpenChange={open => {
                    setPanel(open ? 'members' : null)
                    if (!open && membersLinked) router.replace(pathname, { scroll: false })
                }}
            />
            {features.apiKeys && <ApiKeysDialog open={panel === 'api_keys'} onOpenChange={open => setPanel(open ? 'api_keys' : null)} />}
            {features.webhooks && <WebhooksDialog open={panel === 'webhooks'} onOpenChange={open => setPanel(open ? 'webhooks' : null)} />}
            {SERVERS_ENABLED && <ServersDialog open={serversOpen} onOpenChange={onServersOpenChange} />}
            {features.aiProviders && <AiProvidersDialog open={panel === 'ai_providers'} onOpenChange={open => setPanel(open ? 'ai_providers' : null)} />}
            {features.vault && (
                <VaultDialog
                    open={panel === 'vault'}
                    onOpenChange={open => {
                        setPanel(open ? 'vault' : null)
                        if (!open) onVaultClosed()
                    }}
                />
            )}
            <ComputersDialog open={panel === 'computers'} onOpenChange={open => setPanel(open ? 'computers' : null)} />
            {features.usage && <UsageDialog open={panel === 'usage'} onOpenChange={open => setPanel(open ? 'usage' : null)} />}
            {workspaceAdmin && features.auditLog && <AuditLogDialog open={panel === 'audit_log'} onOpenChange={open => setPanel(open ? 'audit_log' : null)} workspaceName={workspaceName} />}
            {features.brain && <KnowledgeBaseDialog open={panel === 'knowledge_base'} onOpenChange={open => setPanel(open ? 'knowledge_base' : null)} />}
            <PaidAppDialogs apps={paidApps} />
            <WorkspacePowerDialog action={powerAction} onOpenChange={open => onPowerActionChange(open ? powerAction : null)} />
            {isExpert && <ExpertProfileDialog open={profileOpen} onOpenChange={onProfileOpenChange} />}
        </>
    )
}
