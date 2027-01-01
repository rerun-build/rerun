'use client'

import { track } from '@rerun/analytics/client'
import type { Brand } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { Badge, PanelSection } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { Skeleton } from '@/components/ui/skeleton'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import type { WriteBlock } from '../types'
import { AppsOffer, type AppsOfferProps } from './AppsOffer'
import { AppsRoad } from './AppsRoad'
import { AppsTracking } from './AppsTracking'
import { isDone, type AppsState } from './types'

type AppsViewProps = { state: AppsState; brand: Brand; brandHref: string; block: WriteBlock | null } & Pick<AppsOfferProps, 'asked' | 'pending' | 'onBuy'>

// Without the pack, the page that sells it; with it, where its apps stand.
export function AppsView({ state, brand, brandHref, block, asked, pending, onBuy }: AppsViewProps) {
    const t = useTranslations('organization.apps')
    const held = useHeldBy(block)
    const pack = state.kind === 'owned' ? state.pack : null
    useEffect(() => track('org_apps_viewed', { pack }), [pack])
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            {state.kind === 'owned' ? (
                <OwnedApps state={state} brand={brand} brandHref={brandHref} />
            ) : (
                <>
                    <AppsOffer brand={brand} manual={state.manual} asked={asked} held={held} pending={pending} onBuy={onBuy} />
                    <AppsRoad name={brand.name} />
                </>
            )}
        </ConsolePage>
    )
}

function OwnedApps({ state: { pack, steps, apps, usage, setupEmail, renewsAt, endsAt }, brand, brandHref }: { state: Extract<AppsState, { kind: 'owned' }>; brand: Brand; brandHref: string }) {
    const t = useTranslations('organization.apps')
    const locale = useLocale()
    return (
        <PanelSection
            label={t(steps.every(isDone) ? 'owned.ready' : 'owned.onTheirWay')}
            description={endsAt ? t('ends', { date: longDate(endsAt, locale) }) : renewsAt && t('renews', { date: longDate(renewsAt, locale) })}
            aside={
                <Badge size="sm" tone="brand" glow={false}>
                    {t(`offer.packs.${pack}`)}
                </Badge>
            }
            className="gap-6"
        >
            <AppsTracking brand={brand} brandHref={brandHref} pack={pack} steps={steps} apps={apps} usage={usage} setupEmail={setupEmail} />
        </PanelSection>
    )
}

export function AppsSkeleton() {
    const t = useTranslations('organization.apps')
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            <Skeleton className="h-[42rem] rounded-3xl" />
        </ConsolePage>
    )
}
