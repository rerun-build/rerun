'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { WhatsNewMenuItem } from '@/components/layout/ToolbarActions'
import { WorkspaceMenuBilling } from '@/components/layout/workspace-menu/WorkspaceMenuBilling'
import { HIDDEN_WHEN_EMPTY, MENU_GROUP_TITLE, MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { MobileAppMenuItem } from '@/components/mobile-app/MobileAppNudge'
import { RewindMenuItem } from '@/components/rewind/RewindEntry'
import { DropdownMenuGroup, DropdownMenuIcon, DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { GraduationCapIcon } from '@/lib/icons'
import { useAcademyStore } from '@/stores/academy.store'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { OrganizationMenuItem } from '@rerun/cloud/organizations.client'
import { isWhiteLabel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

// What there is to find around the workspace. Rewind comes and goes with the season, so it sits last
// and never moves the others.
export function WorkspaceMenuDiscover({ canRefer, offerWhiteLabel, nudgeMobileApp }: { canRefer: boolean; offerWhiteLabel: boolean; nudgeMobileApp: boolean }) {
    const t = useTranslations('layout.workspaceMenu')
    const tMenu = useTranslations('layout.menu')
    const brand = useBrand()
    const openAcademy = useAcademyStore(s => s.openAcademy)
    return (
        <div className={HIDDEN_WHEN_EMPTY}>
            <DropdownMenuLabel className={MENU_GROUP_TITLE}>{t('discover')}</DropdownMenuLabel>
            <DropdownMenuGroup glide>
                <WhatsNewMenuItem />
                {RERUN_CLOUD && !isWhiteLabel(brand) && (
                    <DropdownMenuItem onSelect={() => openAcademy()} className={MENU_ROW}>
                        <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                            <GraduationCapIcon />
                        </DropdownMenuIcon>
                        {tMenu('academy', { brand: brand.name })}
                    </DropdownMenuItem>
                )}
                <WorkspaceMenuBilling canRefer={canRefer} />
                <OrganizationMenuItem offer={offerWhiteLabel} />
                <RewindMenuItem />
                {nudgeMobileApp && <MobileAppMenuItem />}
            </DropdownMenuGroup>
        </div>
    )
}
