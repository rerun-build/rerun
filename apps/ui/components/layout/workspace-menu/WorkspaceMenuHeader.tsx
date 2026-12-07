'use client'

import type { WorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import type { RerunCredit } from '@/lib/engine/ai-sources'
import { ChevronsUpDownIcon, SettingsIcon, UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBillingStore } from '@/stores/billing.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import type { useSession } from '@/supabase/session/SessionProvider'
import { activeAgentLimitFor, isLifetimePlan } from '@rerun/cloud/billing'
import { CreditMeter } from '@rerun/cloud/billing.client'
import { WorkspaceLogoImage } from '@rerun/ui/chrome'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

type SessionWorkspace = NonNullable<ReturnType<typeof useSession>['workspace']>

type WorkspaceMenuTranslator = ReturnType<typeof useTranslations<'layout.workspaceMenu'>>

function workspaceSummary(workspace: SessionWorkspace, t: WorkspaceMenuTranslator): string {
    if (workspace.is_sandbox) return t('summary.sandbox')
    const trialing = workspace.subscription_status === 'trialing'
    const agents = trialing ? activeAgentLimitFor(workspace.max_agents, workspace.subscription_status) : workspace.max_agents
    const seats = workspace.max_seats == null ? t('summary.unlimitedSeats') : t('summary.seats', { count: workspace.max_seats })
    const limits = agents == null ? t('summary.limitsUnlimited', { seats }) : t('summary.limits', { agents, seats })
    if (trialing) return t('summary.trial', { limits })
    return isLifetimePlan(workspace) ? t('summary.lifetime', { limits }) : limits
}

// A sandbox has no settings, members nor billing of its own, but it runs on a machine of its own,
// so it keeps its providers, its knowledge base and the API key the template tools require.
export function WorkspaceMenuHeader({
    workspace,
    name,
    activeIcon,
    isMobile,
    switching,
    onToggleSwitching,
    listInPlace,
    workspacesSection,
    showCredit,
    credit,
    workspaceAdmin,
    manager,
}: {
    workspace: SessionWorkspace
    name: string
    activeIcon: string
    isMobile: boolean
    switching: boolean
    onToggleSwitching: () => void
    listInPlace: boolean
    workspacesSection: ReactNode
    showCredit: boolean
    credit: RerunCredit
    workspaceAdmin: boolean
    manager: WorkspaceManager | null
}) {
    const t = useTranslations('layout.workspaceMenu')
    const openBilling = useBillingStore(s => s.openBilling)
    const openWorkspacePanel = useWorkspaceSettingsStore(s => s.openWorkspacePanel)
    const managed = manager !== null
    const trialing = workspace.subscription_status === 'trialing'

    const identity = (
        <div className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
            <WorkspaceLogoImage src={workspace.icon_url || activeIcon} fallbackSrc={activeIcon} className="size-8 shrink-0 rounded-full object-cover" />
            <div className="min-w-0">
                <div className="truncate text-sm font-medium text-foreground">{name}</div>
                <div className="truncate text-xs text-muted-foreground">{workspaceSummary(workspace, t)}</div>
            </div>
        </div>
    )

    // A list beside the menu has no room on a phone: there the header unfolds it in place instead.
    const identityTrigger = isMobile ? (
        <DropdownMenuItem
            aria-expanded={switching}
            onSelect={event => {
                event.preventDefault()
                onToggleSwitching()
            }}
            className={cn('p-1', switching && 'bg-accent')}
        >
            {identity}
            <ChevronsUpDownIcon className="size-4 text-muted-foreground" />
        </DropdownMenuItem>
    ) : (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="p-1 [&>svg:last-child]:text-muted-foreground">{identity}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60 max-h-[calc(100dvh-5rem)] overflow-y-auto">{workspacesSection}</DropdownMenuSubContent>
        </DropdownMenuSub>
    )

    return (
        <div className="flex flex-col gap-2.5 p-0.5">
            {identityTrigger}
            {!listInPlace && (showCredit || !workspace.is_sandbox) && (
                <div className="flex flex-col gap-2.5 px-1 pb-1">
                    {showCredit && (
                        <CreditMeter
                            usedMicros={credit.usedMicros}
                            wholeMicros={credit.budgetMicros}
                            trial={trialing}
                            onOpen={() => (workspaceAdmin ? openBilling(undefined, 'workspace_menu') : undefined)}
                            manager={manager}
                            onAdd={workspaceAdmin && !managed ? () => openBilling(trialing ? undefined : 'credit_pack', 'workspace_menu') : undefined}
                        />
                    )}
                    {!workspace.is_sandbox && (
                        <div className="flex gap-1.5">
                            <DisabledWithReason allowed={workspaceAdmin} reason={t('adminOnly.settings')} className="flex flex-1">
                                <DropdownMenuItem disabled={!workspaceAdmin} onSelect={() => openWorkspacePanel('workspace')} className="h-7 flex-1 justify-center gap-1.5 rounded-md border border-border text-xs text-foreground">
                                    <SettingsIcon className="size-3.5" />
                                    {t('settings')}
                                </DropdownMenuItem>
                            </DisabledWithReason>
                            <DropdownMenuItem onSelect={() => openWorkspacePanel('members')} className="h-7 flex-1 justify-center gap-1.5 rounded-md border border-border text-xs text-foreground">
                                <UsersIcon className="size-3.5" />
                                {t('members')}
                            </DropdownMenuItem>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
