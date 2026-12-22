'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { writePendingInviteCookie } from '@/lib/auth/pending-invite'
import { useTranslations } from 'next-intl'
import { useEffect, useEffectEvent } from 'react'
import { InviteAppCard } from './InviteAppCard'

// `appUrl`, on a phone: the app is offered first, and the sign-in in the browser waits for a tap.
// `beforeSignIn` runs as the person leaves for the sign-in, before anything else.
export function InviteRedirect({ next, email, title, message, appUrl, beforeSignIn }: { next: string; email: string; title: string; message: string; appUrl?: string; beforeSignIn?: () => Promise<void> }) {
    const t = useTranslations('auth.invite')
    const authUrl = `/auth?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`

    const signIn = async () => {
        await beforeSignIn?.().catch(error => console.warn('[invite] remembering the sign-in failed', error))
        writePendingInviteCookie(next)
        window.location.href = authUrl
    }
    const signInAtOnce = useEffectEvent(() => void signIn())

    useEffect(() => {
        if (!appUrl) signInAtOnce()
    }, [appUrl])

    if (appUrl) return <InviteAppCard title={title} message={message} appUrl={appUrl} continueHref={authUrl} onContinue={() => void signIn()} />

    return (
        <Card className="space-y-4 p-8">
            <div className="space-y-2">
                <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
                <p className="text-sm text-muted-foreground">{message}</p>
            </div>
            <Button className="w-full" onClick={() => void signIn()}>
                {t('redirect.continue')}
            </Button>
        </Card>
    )
}
