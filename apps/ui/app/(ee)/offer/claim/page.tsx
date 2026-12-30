import { BILLING_ENABLED } from '@rerun/cloud/billing'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { AuthShell } from '@/components/auth/AuthShell'
import { Button } from '@/components/ui/button'
import { claimPartnerOffer, paidPartnerOfferSession } from '@/ee/services/partner-offer.service'
import { failureOf } from '@/lib/i18n/action-error'
import { routes } from '@/lib/routes'
import { firstValue } from '@/lib/search-params'
import { getServerSession } from '@/supabase/session/getServerSession'
import { OfferSignIn } from './OfferSignIn'

// Back from the Checkout of a partner's offer page: the buyer signs in (or signs up), and the plan
// they paid for lands on their workspace on the spot, like an invitation accepted on arrival.
export default async function OfferClaimPage({ searchParams }: { searchParams: Promise<{ session_id?: string | string[] }> }) {
    if (!BILLING_ENABLED) notFound()
    const sessionId = firstValue((await searchParams).session_id)?.trim() ?? ''
    const t = await getTranslations('auth.offer')
    const tErrors = await getTranslations('errors')

    const checkout = await paidPartnerOfferSession(sessionId)
    if (!checkout) return <OfferMessage title={t('notFound.title')} message={tErrors('offerNotFound')} goHome={t('goHome')} />

    const { session } = await getServerSession()
    if (!session?.email || session.is_anonymous) {
        const email = checkout.customer_details?.email ?? null
        return (
            <AuthShell title={t('paid.title')} subtitle={email ? t('paid.withEmail', { email }) : t('paid.withoutEmail')}>
                <OfferSignIn next={`/offer/claim?session_id=${encodeURIComponent(sessionId)}`} email={email} />
            </AuthShell>
        )
    }

    try {
        await claimPartnerOffer(sessionId)
    } catch (err) {
        const failure = failureOf(err)
        if (!failure.code) console.error('[partner offer] claim failed', err)
        return <OfferMessage title={t('failed.title')} message={failure.code ? tErrors(failure.code, failure.params as never) : tErrors('generic')} goHome={t('goHome')} />
    }
    redirect(routes.home)
}

function OfferMessage({ title, message, goHome }: { title: string; message: string; goHome: string }) {
    return (
        <AuthShell title={title} subtitle={message}>
            <Button asChild className="w-full">
                <Link href={routes.home}>{goHome}</Link>
            </Button>
        </AuthShell>
    )
}
