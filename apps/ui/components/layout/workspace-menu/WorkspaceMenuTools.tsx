'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { HIDDEN_WHEN_EMPTY, MENU_GROUP_TITLE, MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuGroup, DropdownMenuIcon, DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { BrainIcon, LayoutGridIcon, LockKeyholeIcon, MonitorIcon } from '@/lib/icons'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import type { WorkspaceFeatures } from '@rerun/contracts'
import { CountPip } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

// What runs on the workspace's machine: what the coworkers use every day first, what is set up once after.
// `servers` and `addOns` close the group when this install offers them.
export function WorkspaceMenuTools({
    features,
    whiteLabel,
    needsPlan,
    needsPlanReason,
    brainProposals,
    servers,
    addOns,
}: {
    features: WorkspaceFeatures
    whiteLabel: boolean
    needsPlan: boolean
    needsPlanReason: string
    brainProposals: number
    servers: ReactNode
    addOns: ReactNode
}) {
    const t = useTranslations('layout.workspaceMenu')
    const openWorkspacePanel = useWorkspaceSettingsStore(s => s.openWorkspacePanel)
    return (
        <div className={HIDDEN_WHEN_EMPTY}>
            <DropdownMenuLabel className={MENU_GROUP_TITLE}>{t('tools')}</DropdownMenuLabel>
            <DropdownMenuGroup glide>
                {features.brain && (
                    <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                        <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('knowledge_base')} className={MENU_ROW}>
                            <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                                <BrainIcon />
                            </DropdownMenuIcon>
                            {t('brain')}
                            {brainProposals > 0 && (
                                <span className="ms-auto flex" aria-label={t('brainProposals', { count: brainProposals })}>
                                    <CountPip count={brainProposals} tone="error" />
                                </span>
                            )}
                        </DropdownMenuItem>
                    </DisabledWithReason>
                )}
                {features.vault && (
                    <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                        <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('vault')} className={MENU_ROW}>
                            <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                                <LayoutGridIcon />
                            </DropdownMenuIcon>
                            {t('vaultAndApps')}
                        </DropdownMenuItem>
                    </DisabledWithReason>
                )}
                {features.aiProviders && (
                    <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                        <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('ai_providers')} className={MENU_ROW}>
                            <DropdownMenuIcon pose="lean" className={MENU_ICON}>
                                <LockKeyholeIcon />
                            </DropdownMenuIcon>
                            {t('aiProviders')}
                        </DropdownMenuItem>
                    </DisabledWithReason>
                )}
                {!whiteLabel && (
                    <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
                        <DropdownMenuItem disabled={needsPlan} onSelect={() => openWorkspacePanel('computers')} className={MENU_ROW}>
                            <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                                <MonitorIcon />
                            </DropdownMenuIcon>
                            {t('computers')}
                        </DropdownMenuItem>
                    </DisabledWithReason>
                )}
                {servers}
                {addOns}
            </DropdownMenuGroup>
        </div>
    )
}
