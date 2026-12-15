'use client'

import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { ViewMenuRow } from '@/components/workspace-view/ViewMenuRow'
import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { accountLabel } from '@/lib/auth/placeholder-email'
import { readProfile } from '@/lib/auth/user-profile'
import { LogOutIcon } from '@/lib/icons'
import { useAccountStore } from '@/stores/account.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { CardAvatar } from '@rerun/ui/chat'
import { useTranslations } from 'next-intl'

// The person at the foot of the menu: one row opens their side of the settings, where the theme, the
// language and the notifications now live.
export function WorkspaceMenuAccount({ onSignOut }: { onSignOut: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    const openAccount = useAccountStore(s => s.openAccount)
    const { session } = useSession()
    const authUser = session?.user
    const profile = authUser ? readProfile(authUser) : null
    const email = accountLabel(authUser?.email)
    const name = profile?.name || email || t('account')
    const canSwitchView = useWorkspaceView().canSwitch
    return (
        <>
            {canSwitchView && (
                <>
                    <ViewMenuRow />
                    <DropdownMenuSeparator />
                </>
            )}
            {/* Signing out sits on the person's row, as at the foot of the settings. */}
            <div className="flex items-center gap-1">
                <DropdownMenuItem onSelect={() => openAccount()} className="min-w-0 flex-1 gap-2.5 p-1.5">
                    <CardAvatar src={profile?.avatarUrl ?? undefined} name={name} className="size-7 shrink-0 rounded-full text-xs" />
                    <span className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate text-sm font-medium text-foreground">
                            {name}
                        </span>
                        {email && email !== name && <span className="block truncate text-xs text-muted-foreground">{email}</span>}
                    </span>
                </DropdownMenuItem>
                <TooltipLabeled label={t('signOut')}>
                    <DropdownMenuItem onSelect={onSignOut} aria-label={t('signOut')} className="size-8 shrink-0 justify-center p-0 text-muted-foreground">
                        <LogOutIcon className="size-4" />
                    </DropdownMenuItem>
                </TooltipLabeled>
            </div>
        </>
    )
}
