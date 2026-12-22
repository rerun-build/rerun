'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { dropWebPush } from '@/lib/notifications/web-push'
import { createClient } from '@/supabase/client'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// `next`: where the sign-in comes back to, this page when none is given. `beforeSignIn` runs as the
// person leaves for it.
export function InviteMismatch({ inviteEmail, currentEmail, workspaceName, next, beforeSignIn }: { inviteEmail: string; currentEmail: string; workspaceName: string; next?: string; beforeSignIn?: () => Promise<void> }) {
    const t = useTranslations('auth.invite')
    const [loading, setLoading] = useState(false)
    const supabase = createClient()

    const switchAccount = async () => {
        setLoading(true)
        await beforeSignIn?.().catch(error => console.warn('[invite] remembering the sign-in failed', error))
        await dropWebPush()
        await supabase.auth.signOut({ scope: 'local' })
        window.location.href = `/auth?email=${encodeURIComponent(inviteEmail)}&next=${encodeURIComponent(next ?? window.location.pathname)}`
    }

    return (
        <Card className="space-y-4 p-8">
            <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight">{t('mismatch.title')}</h1>
                <p className="text-sm text-muted-foreground">
                    {t.rich('mismatch.message', { workspace: workspaceName, inviteEmail, currentEmail, strong: chunks => <strong>{chunks}</strong> })}
                </p>
            </div>
            <Button className="w-full" onClick={switchAccount} loading={loading}>
                <span className="min-w-0 truncate">{t('mismatch.switch', { email: inviteEmail })}</span>
            </Button>
        </Card>
    )
}
