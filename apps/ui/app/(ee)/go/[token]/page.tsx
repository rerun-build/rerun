import { BILLING_ENABLED } from '@rerun/cloud/billing'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { AuthShell } from '@/components/auth/AuthShell'
import { Button } from '@/components/ui/button'
import { runActionLinkAction } from '@/ee/actions/action-link.actions'
import { readActionLink } from '@/ee/services/billing/action-link.service'
import { routes } from '@/lib/routes'
import { ActionLinkButton } from './ActionLinkButton'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('billing.actionLink')
    return { title: t('pageTitle'), robots: { index: false } }
}

// The page a billing link of an email opens: what it does, for which workspace, and one button. The
// step only runs on that click, so following the link (or a mail scanner fetching it) changes nothing.
export default async function ActionLinkPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
    if (!BILLING_ENABLED) notFound()
    const { token } = await params
    const { error } = await searchParams
    const t = await getTranslations('billing.actionLink')
    const tErrors = await getTranslations('errors')
    const state = await readActionLink(decodeURIComponent(token))

    const openApp = (
        <Button asChild size="lg" variant={state.kind === 'ready' ? 'ghost' : 'default'} className="w-full">
            <Link href={routes.home}>{t('openApp')}</Link>
        </Button>
    )

    if (state.kind === 'invalid') return <AuthShell title={t('invalid.title')} subtitle={t('invalid.subtitle')}>{openApp}</AuthShell>
    if (state.kind === 'done') return <AuthShell title={t(`${state.action}.doneTitle`)} subtitle={t(`${state.action}.doneSubtitle`)}>{openApp}</AuthShell>

    const workspace = state.workspaceName ?? t('yourWorkspace')
    return (
        <AuthShell title={t(`${state.action}.title`)} subtitle={state.light ? t('more_time.subtitleLight', { workspace }) : t(`${state.action}.subtitle`, { workspace })}>
            <div className="flex flex-col gap-3">
                {error && <p className="text-center text-sm text-destructive">{tErrors.has(error as never) ? tErrors(error as never) : tErrors('generic')}</p>}
                <form action={runActionLinkAction.bind(null, decodeURIComponent(token))}>
                    <ActionLinkButton label={t(`${state.action}.button`)} />
                </form>
                {openApp}
            </div>
        </AuthShell>
    )
}
