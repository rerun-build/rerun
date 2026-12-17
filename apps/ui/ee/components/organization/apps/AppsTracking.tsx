'use client'

import { MOBILE_APP_PLATFORMS, PACK_PLATFORMS, type Brand } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

import { PanelList } from '@/components/ui/panel-list'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { Progress } from '@/components/ui/progress'

import { Section } from '../parts'
import { AppRow, BrandLine, Stat, SetupStepRow } from './AppsParts'
import { isDone, type AppsPack, type AppsSetupStep, type AppsUsage, type OrganizationApp } from './types'

type AppsTrackingProps = { brand: Brand; brandHref: string; pack: AppsPack; steps: AppsSetupStep[]; apps: OrganizationApp[]; usage: AppsUsage; setupEmail: string | null }

// The agency's turn first, then ours, the done ones last.
function ordered(steps: AppsSetupStep[]): AppsSetupStep[] {
    const rank = (step: AppsSetupStep) => (isDone(step) ? 2 : step.owner === 'you' ? 0 : 1)
    return [...steps].sort((a, b) => rank(a) - rank(b))
}

export function AppsTracking({ brand, brandHref, pack, steps, apps, usage, setupEmail }: AppsTrackingProps) {
    const t = useTranslations('organization.apps')
    const locale = useLocale()
    const done = steps.filter(isDone).length
    const mobile = PACK_PLATFORMS[pack].some(platform => MOBILE_APP_PLATFORMS.includes(platform))
    return (
        <div className="space-y-10">
            <div className="grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <Section title={t('sections.setup')} meta={t('progress', { done, total: steps.length })}>
                    <Progress value={steps.length ? (done / steps.length) * 100 : 0} className="mt-3" />
                    <PanelList>
                        {ordered(steps).map(step => (
                            <SetupStepRow key={step.id} step={step} email={setupEmail} />
                        ))}
                    </PanelList>
                </Section>
                <div className="space-y-10">
                    {mobile && (
                        <Section title={t('sections.usage')} meta={t('usage.mobileOnly')}>
                            <div className="grid grid-cols-2 gap-4 pt-4">
                                <Stat label={t('usage.installs')} value={formatNumber(usage.installs, locale)} />
                                <Stat label={t('usage.active')} value={formatNumber(usage.active7d, locale)} />
                            </div>
                        </Section>
                    )}
                    <Section title={t('sections.apps')}>
                        <PanelList>
                            {apps.map(app => (
                                <AppRow key={app.platform} app={app} />
                            ))}
                        </PanelList>
                        <BrandLine brand={brand} brandHref={brandHref} className={`mt-3 p-3 ${PANEL_CARD}`} />
                    </Section>
                </div>
            </div>
        </div>
    )
}
