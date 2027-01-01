'use client'

import { PACK_PLATFORMS } from '@rerun/contracts'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { PlatformLogo } from '@/components/brand/PlatformLogo'
import { Step } from '@/components/published/domain/PageDomainSetup'
import { ClockIcon } from '@/lib/icons'

import { WHITE_CARD } from '../page/ConsolePage'

const STEPS = ['choose', 'accounts', 'build', 'live'] as const

// What happens once the apps are bought, and what each of them is.
export function AppsRoad({ name }: { name: string }) {
    const t = useTranslations('organization.apps')
    return (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <PanelSection label={t('road.title')} description={t('road.line')}>
                <div className={`${WHITE_CARD} flex flex-col gap-5 p-5`}>
                    <ol>
                        {STEPS.map((step, index) => (
                            <Step key={step} state={index === 0 ? 'current' : 'next'} title={t(`road.${step}.title`, { step: index + 1 })} description={t(`road.${step}.line`, { name })} />
                        ))}
                    </ol>
                    <p className="flex items-start gap-2 rounded-xl bg-muted/60 px-3.5 py-3 text-xs text-pretty text-muted-foreground">
                        <ClockIcon className="mt-px size-3.5 shrink-0" />
                        {t('road.slow')}
                    </p>
                </div>
            </PanelSection>
            <PanelSection label={t('offer.includedTitle')}>
                <PanelList>
                    {PACK_PLATFORMS.pack.map(platform => (
                        <PanelRow key={platform} leading={<PlatformLogo platform={platform} className="size-4 shrink-0" />} title={t(`offer.included.${platform}`)} />
                    ))}
                </PanelList>
            </PanelSection>
        </div>
    )
}
