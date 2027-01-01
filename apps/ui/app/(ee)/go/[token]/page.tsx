import { BILLING_ENABLED } from '@rerun/cloud/billing'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { AuthShell } from '@/components/auth/AuthShell'
import { Button } from '@/components/ui/button'
import { runActionLinkAction } from '@/ee/actions/action-link.actions'
import { ACTION_LINK_CREDIT_PACKS, readActionLink } from '@/ee/services/billing/action-link.service'
import { routes } from '@/lib/routes'
import { CREDITS_PER_PACK, CREDIT_USD_PER_PACK, DEFAULT_CURRENCY, creditPriceCents, formatAmount } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { ActionLinkButton } from './ActionLinkButton'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('billing.actionLink')
    return { title: t('pageTitle'), robots: { index: false } }
}

// The page a billing link of an email opens: what it does, for which workspace, and one button. The
// step only runs on that click, so following the link (or a mail scanner fetching it) changes nothing.
export default async function ActionLinkPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string; em?: string }> }) {
    if (!BILLING_ENABLED) notFound()
    const { token } = await params
    const { error, em } = await searchParams
    const t = await getTranslations('billing.actionLink')
    const tErrors = await getTranslations('errors')
    const locale = await getLocale()
    const state = await readActionLink(decodeURIComponent(token))

    const openApp = (
        <Button asChild size="lg" variant={state.kind === 'ready' ? 'ghost' : 'default'} className="w-full">
            <Link href={routes.home}>{t('openApp')}</Link>
        </Button>
    )

    if (state.kind === 'invalid') return <AuthShell title={t('invalid.title')} subtitle={t('invalid.subtitle')}>{openApp}</AuthShell>
    if (state.kind === 'done') return <AuthShell title={t(`${state.action}.doneTitle`)} subtitle={t(`${state.action}.doneSubtitle`)}>{openApp}</AuthShell>

    const currency = state.currency ?? DEFAULT_CURRENCY
    const workspace = state.workspaceName ?? t('yourWorkspace')
    return (
        <AuthShell title={t(`${state.action}.title`)} subtitle={state.light ? t('more_time.subtitleLight', { workspace }) : t(`${state.action}.subtitle`, { workspace })}>
            <div className="flex flex-col gap-3">
                {error && <p className="text-center text-sm text-destructive">{tErrors.has(error as never) ? tErrors(error as never) : tErrors('generic')}</p>}
                {state.action === 'credit' ? (
                    // The web's packs, each a button of its own: the person picks the amount, Stripe takes the payment.
                    ACTION_LINK_CREDIT_PACKS.map(packs => (
                        <form key={packs} action={runActionLinkAction.bind(null, decodeURIComponent(token), packs, em)}>
                            <ActionLinkButton label={t('credit.pack', { amount: formatAmount(creditPriceCents(packs * CREDIT_USD_PER_PACK, currency), currency, locale), credits: formatNumber(packs * CREDITS_PER_PACK, locale) })} />
                        </form>
                    ))
                ) : (
                    // Bound to every argument, so the form's own data never lands where one is read.
                    <form action={runActionLinkAction.bind(null, decodeURIComponent(token), undefined, em)}>
                        <ActionLinkButton label={t(`${state.action}.button`)} />
                    </form>
                )}
                {openApp}
            </div>
        </AuthShell>
    )
}
