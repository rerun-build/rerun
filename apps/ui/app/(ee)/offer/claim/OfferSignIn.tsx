'use client'

import { Button } from '@/components/ui/button'
import { writePendingInviteCookie } from '@/lib/auth/pending-invite'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

// The buyer just paid: the page says so before anything else, and the sign-in starts on their click.
// `next` brings back an email sign-in, the cookie a Google one, whose callback drops the query string.
export function OfferSignIn({ next, email }: { next: string; email: string | null }) {
    const t = useTranslations('auth.offer.paid')
    const authUrl = `/auth?${email ? `email=${encodeURIComponent(email)}&` : ''}next=${encodeURIComponent(next)}`

    useEffect(() => writePendingInviteCookie(encodeURIComponent(next)), [next])

    return (
        <Button className="w-full" onClick={() => (window.location.href = authUrl)}>
            {t('continue')}
        </Button>
    )
}
