'use client'

import type { Brand } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Skeleton } from '@/components/ui/skeleton'

import { Heading, Page } from '../parts'
import type { PreviewPath } from './AppsDevices'
import { AppsOffer, type AppsOfferProps } from './AppsOffer'
import { AppsTracking } from './AppsTracking'
import { APPS_PAGE_WIDTH, type AppsState } from './types'

type AppsViewProps = { state: AppsState; brand: Brand; brandHref: string; previewPath?: PreviewPath } & Pick<AppsOfferProps, 'blockReason' | 'pending' | 'onBuy'>

// Without the pack, the page that sells it; with it, where its apps stand.
export function AppsView({ state, brand, brandHref, previewPath, blockReason, pending, onBuy }: AppsViewProps) {
    const t = useTranslations('organization.apps')
    const locale = useLocale()
    if (state.kind === 'offer') return <AppsOffer brand={brand} previewPath={previewPath} manual={state.manual} blockReason={blockReason} pending={pending} onBuy={onBuy} />
    return (
        <Page width={APPS_PAGE_WIDTH}>
            <div className="space-y-10">
                <Heading
                    title={t('title')}
                    meta={
                        <span className="flex flex-wrap items-center gap-2">
                            <Badge size="xs" tone="brand">
                                {t(`offer.packs.${state.pack}`)}
                            </Badge>
                            {state.endsAt ? t('ends', { date: longDate(state.endsAt, locale) }) : state.renewsAt && t('renews', { date: longDate(state.renewsAt, locale) })}
                        </span>
                    }
                />
                <AppsTracking brand={brand} brandHref={brandHref} pack={state.pack} steps={state.steps} apps={state.apps} usage={state.usage} setupEmail={state.setupEmail} />
            </div>
        </Page>
    )
}

export function AppsSkeleton() {
    const t = useTranslations('organization.apps')
    return (
        <Page width={APPS_PAGE_WIDTH}>
            <div className="space-y-8">
                <Heading title={t('title')} />
                <Skeleton className="h-[480px] rounded-3xl" />
                <Skeleton className="h-72 rounded-3xl" />
            </div>
        </Page>
    )
}
