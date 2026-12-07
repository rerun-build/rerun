'use client'

import { LanguageMenuRow } from '@/components/layout/LanguageMenuRow'
import { ThemeMenuRow } from '@/components/layout/ThemeMenuRow'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { ViewMenuRow } from '@/components/workspace-view/ViewMenuRow'
import { BellIcon, LogOutIcon, UserRoundIcon } from '@/lib/icons'
import { useAccountStore } from '@/stores/account.store'
import { useNotificationsStore } from '@/stores/notifications.store'
import { useTranslations } from 'next-intl'

export function WorkspaceMenuFooter({ onSignOut }: { onSignOut: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    const openAccount = useAccountStore(s => s.openAccount)
    return (
        <>
            <ThemeMenuRow />
            <ViewMenuRow />
            <LanguageMenuRow />
            <DropdownMenuItem onSelect={() => useNotificationsStore.getState().openNotifications()} className="gap-2 text-muted-foreground">
                <BellIcon className="size-4" />
                {t('notifications')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openAccount()} className="gap-2 text-muted-foreground">
                <UserRoundIcon className="size-4" />
                {t('account')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSignOut} className="gap-2 text-muted-foreground">
                <LogOutIcon className="size-4" />
                {t('signOut')}
            </DropdownMenuItem>
        </>
    )
}
