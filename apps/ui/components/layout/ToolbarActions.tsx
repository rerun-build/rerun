'use client'

import { BillingDialog } from '@rerun/cloud/billing.client'
import { ToolbarAcademyDialog } from '@/components/academy/AcademyDialog'
import { DISCORD_INVITE_URL } from '@/components/community/DiscordCornerCard'
import { NotificationPermissionDialog } from '@/components/dialogs/NotificationPermissionDialog'
import { FoundPlans } from '@/components/connections/found-plans/FoundPlansMount'
import { PlanNudge } from '@/components/dialogs/subscription-offer/PlanNudge'
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog'
import { MobileAppDialog } from '@/components/mobile-app/MobileAppDialog'
import { useOfferMobileApp } from '@/components/mobile-app/MobileAppNudge'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useInstallPrompt } from '@/components/pwa/useInstallPrompt'
import { selectHasEntries, selectUnreadCount, useChangelogStore } from '@/stores/changelog.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useMobileAppStore } from '@/stores/mobile-app.store'
import { useShortcutsStore } from '@/stores/shortcuts.store'
import { useAcademyStore } from '@/stores/academy.store'
import { CountPip, useClientValue } from '@rerun/ui/primitives'
import { cn } from '@/lib/utils'
import { BookOpenIcon, DownloadIcon, GraduationCapIcon, KeyboardIcon, ListTodoIcon, MegaphoneIcon, MonitorIcon, Smartphone, UsersIcon } from '@/lib/icons'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { brandDocsUrl } from '@/lib/brand/links'
import { landingUrl } from '@/lib/site'
import { detectMobileOs, isWhiteLabel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

export function WhatsNewMenuItem() {
    const t = useTranslations('layout.menu')
    const hasChangelog = useChangelogStore(selectHasEntries)
    const changelogUnread = useChangelogStore(selectUnreadCount)
    const openChangelog = useChangelogStore(s => s.openAll)

    if (!hasChangelog) return null

    return (
        <DropdownMenuItem onSelect={openChangelog} className={cn(MENU_ROW, 'whitespace-nowrap')}>
            <DropdownMenuIcon pose="tilt" className={MENU_ICON}>
                <MegaphoneIcon />
            </DropdownMenuIcon>
            {t('whatsNew')}
            {changelogUnread > 0 && <CountPip dot tone="error" label={t('whatsNewUnread')} className="ms-auto" />}
        </DropdownMenuItem>
    )
}

export function HelpMenuItems({ onOpenGettingStarted }: { onOpenGettingStarted: () => void }) {
    const t = useTranslations('layout.menu')
    const brand = useBrand()
    const docs = brandDocsUrl(brand)
    const openShortcuts = useShortcutsStore(s => s.openShortcuts)
    const openAcademy = useAcademyStore(s => s.openAcademy)
    const { canInstall, promptInstall } = useInstallPrompt()
    const gettingStartedAvailable = useForemanStore(s => s.gettingStartedAvailable)
    // Rerun Cloud publishes the desktop app; it is offered on a computer's browser, never inside it.
    const offerDesktopApp = useClientValue(() => RERUN_CLOUD && !isWhiteLabel(brand) && !isDesktopShell() && detectMobileOs(navigator.userAgent) === null, false)
    const offerMobileApp = useOfferMobileApp()
    const openMobileApp = useMobileAppStore(s => s.openMobileApp)

    return (
        <>
            {gettingStartedAvailable && (
                <DropdownMenuItem
                    onSelect={() => {
                        onOpenGettingStarted()
                        useForemanStore.getState().openGettingStarted()
                    }}
                    className="gap-2 text-muted-foreground"
                >
                    <ListTodoIcon className="size-4" />
                    {t('gettingStarted')}
                </DropdownMenuItem>
            )}
            {docs && (
                <DropdownMenuItem asChild className="gap-2 text-muted-foreground">
                    <a href={docs} target="_blank" rel="noopener noreferrer">
                        <BookOpenIcon className="size-4" />
                        {t('docs')}
                    </a>
                </DropdownMenuItem>
            )}
            {RERUN_CLOUD && !isWhiteLabel(brand) && (
                <DropdownMenuItem onSelect={() => openAcademy()} className="gap-2 text-muted-foreground">
                    <GraduationCapIcon className="size-4" />
                    {t('academy', { brand: brand.name })}
                </DropdownMenuItem>
            )}
            {!isWhiteLabel(brand) && (
                <DropdownMenuItem asChild className="gap-2 text-muted-foreground">
                    <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">
                        <UsersIcon className="size-4" />
                        {t('community')}
                    </a>
                </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => openShortcuts()} className="gap-2 text-muted-foreground">
                <KeyboardIcon className="size-4" />
                {t('shortcuts')}
            </DropdownMenuItem>
            {canInstall && (
                <DropdownMenuItem onSelect={promptInstall} className="gap-2 text-muted-foreground">
                    <DownloadIcon className="size-4" />
                    {t('installApp')}
                </DropdownMenuItem>
            )}
            {offerDesktopApp && (
                <DropdownMenuItem asChild className="gap-2 text-muted-foreground">
                    <a href={landingUrl('/download')} target="_blank" rel="noopener noreferrer">
                        <MonitorIcon className="size-4" />
                        {t('desktopApp')}
                    </a>
                </DropdownMenuItem>
            )}
            {offerMobileApp && (
                <DropdownMenuItem onSelect={openMobileApp} className="gap-2 text-muted-foreground">
                    <Smartphone className="size-4" />
                    {t('mobileApp')}
                </DropdownMenuItem>
            )}
        </>
    )
}

export function ToolbarDialogs() {
    const billing = useWorkspaceFeature('billing')
    const offerMobileApp = useOfferMobileApp()
    return (
        <>
            {billing && <BillingDialog />}
            {offerMobileApp && <MobileAppDialog />}
            <NotificationPermissionDialog />
            <FoundPlans />
            <PlanNudge />
            <ShortcutsDialog />
            {RERUN_CLOUD && <ToolbarAcademyDialog />}
        </>
    )
}
