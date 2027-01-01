'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useSwitchAccount } from '@/hooks/useSwitchAccount'
import { useTranslations } from 'next-intl'

// `next`: where the sign-in comes back to, this page when none is given. `beforeSignIn` runs as the
// person leaves for it.
export function InviteMismatch({ inviteEmail, currentEmail, workspaceName, next, beforeSignIn }: { inviteEmail: string; currentEmail: string; workspaceName: string; next?: string; beforeSignIn?: () => Promise<void> }) {
    const t = useTranslations('auth.invite')
    const { switching, switchTo } = useSwitchAccount()

    return (
        <Card className="space-y-4 p-8">
            <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight">{t('mismatch.title')}</h1>
                <p className="text-sm text-muted-foreground">
                    {t.rich('mismatch.message', { workspace: workspaceName, inviteEmail, currentEmail, strong: chunks => <strong>{chunks}</strong> })}
                </p>
            </div>
            <Button className="w-full" onClick={() => void switchTo(inviteEmail, { next, beforeSignIn })} loading={switching}>
                <span className="min-w-0 truncate">{t('mismatch.switch', { email: inviteEmail })}</span>
            </Button>
        </Card>
    )
}
