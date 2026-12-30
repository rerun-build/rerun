'use client'

import { StatusDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { ADDON_SLUGS, type AddonSlug } from '@/components/addons/addon'
import { AddonIcon } from '@/components/addons/AddonIcon'
import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ChevronRightIcon, PuzzleIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useAddonsStore } from '@/stores/addons.store'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useSettingsStore } from '@/stores/settings.store'

// Every add-on with its own look once it is connected, grey before that and while they are read.
function useLogos(workspaceId: number): { logos: { slug: AddonSlug; on: boolean }[]; signedOut: boolean } {
    const revision = usePaidAppsStore(s => s.revision)
    const glance = useAddonsStore(s => s.glance)
    const known = useAddonsStore(s => (s.workspaceId === workspaceId ? s.addons : null))
    useEffect(() => void glance(workspaceId), [glance, workspaceId, revision])
    return {
        logos: known ? known.map(addon => ({ slug: addon.slug, on: addon.connected })) : ADDON_SLUGS.map(slug => ({ slug, on: false })),
        signedOut: !!known?.some(addon => addon.accounts.some(account => account.status === 'signedOut')),
    }
}

function AddonLogos({ workspaceId }: { workspaceId: number }) {
    const t = useTranslations('addons.connection')
    const { logos, signedOut } = useLogos(workspaceId)
    return (
        <span className="ms-auto flex items-center gap-2">
            {signedOut && <StatusDot tone="destructive" label={t('signedOut')} />}
            <span aria-hidden className="flex">
                {/* Stacked, they fan out a little while the row is lit. */}
                {logos.map(({ slug, on }, index) => (
                    <span key={slug} className={cn('flex transition-[margin] ease-standard duration-(--motion-fast)', index > 0 && '-ms-1 group-focus/addons:ms-0')}>
                        <AddonIcon slug={slug} on={on} size="xs" className="size-4.5 rounded-[5px] ring-2 ring-popover-raised [&_svg]:size-2.5!" />
                    </span>
                ))}
            </span>
        </span>
    )
}

/** The add-ons of the workspace in one line of its menu, opened on their page of Settings. */
export function WorkspaceMenuAddons({ workspaceId, needsPlan, needsPlanReason }: { workspaceId: number; needsPlan: boolean; needsPlanReason: string }) {
    const t = useTranslations('addons')
    const openSettings = useSettingsStore(s => s.openSettings)
    return (
        <DisabledWithReason allowed={!needsPlan} reason={needsPlanReason}>
            <DropdownMenuItem disabled={needsPlan} onSelect={() => openSettings('addons')} className={cn(MENU_ROW, 'group/addons')}>
                <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                    <PuzzleIcon />
                </DropdownMenuIcon>
                {t('title')}
                <AddonLogos workspaceId={workspaceId} />
                <ChevronRightIcon className="size-3.5! text-muted-foreground rtl:rotate-180" />
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}
