'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { useVaultSignedOut } from '@/components/layout/WorkspaceMenuReads'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { BarChart3Icon, BrainIcon, LockIcon, LockKeyholeIcon, MonitorIcon, ScrollTextIcon } from '@/lib/icons'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import type { WorkspaceFeatures } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { Suspense } from 'react'

function VaultSignedOutDot({ readByMenu, label }: { readByMenu: number | null; label: string }) {
    return useVaultSignedOut(readByMenu) > 0 ? <span className="ms-auto size-2 rounded-full bg-attention" aria-label={label} /> : null
}

export function WorkspaceMenuMachine({
    features,
    whiteLabel,
    needsPlan,
    needsPlanReason,
    workspaceAdmin,
    brainProposals,
    vaultSignedOut,
}: {
    features: WorkspaceFeatures
    whiteLabel: boolean
    needsPlan: boolean
    needsPlanReason: string
    workspaceAdmin: boolean
    brainProposals: number
    vaultSignedOut: number | null
}) {
    const t = useTranslations('layout.workspaceMenu')
    const openWorkspacePanel = useWorkspaceSettingsStore(s => s.openWorkspacePanel)
    return (
        <>
            {features.brain && (
                <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                    <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('knowledge_base')} className="gap-2 text-muted-foreground">
                        <BrainIcon className="size-4" />
                        {t('brain')}
                        {brainProposals > 0 && (
                            <span className="ms-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] text-white tabular-nums" aria-label={t('brainProposals', { count: brainProposals })}>
                                {brainProposals}
                            </span>
                        )}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {features.aiProviders && (
                <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                    <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('ai_providers')} className="gap-2 text-muted-foreground">
                        <LockKeyholeIcon className="size-4" />
                        {t('aiProviders')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {features.vault && (
                <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                    <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('vault')} className="gap-2 text-muted-foreground">
                        <LockIcon className="size-4" />
                        {t('vault')}
                        <Suspense fallback={null}>
                            <VaultSignedOutDot readByMenu={vaultSignedOut} label={t('vaultSignedOut')} />
                        </Suspense>
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {!whiteLabel && (
                <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                    <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('computers')} className="gap-2 text-muted-foreground">
                        <MonitorIcon className="size-4" />
                        {t('computers')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {features.usage && (
                <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                    <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('usage')} className="gap-2 text-muted-foreground">
                        <BarChart3Icon className="size-4" />
                        {t('usage')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {features.auditLog && (
                <DisabledWithReason allowed={workspaceAdmin && !needsPlan} reason={workspaceAdmin ? needsPlanReason : t('adminOnly.auditLog')}>
                    <DropdownMenuItem disabled={!workspaceAdmin || needsPlan} onSelect={() => openWorkspacePanel('audit_log')} className="gap-2 text-muted-foreground">
                        <ScrollTextIcon className="size-4" />
                        {t('auditLog')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
        </>
    )
}
