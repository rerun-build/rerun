'use client'

import type { StoreProvider } from '@rerun/contracts'
import { GlassStatus, type GlassStatusTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { CoinsIcon, Smartphone } from '@/lib/icons'

import { billingDate } from './tiles/bits'
import { TilesFrame } from './tiles/TilesFrame'

type StoreBilledWorkspace = { subscription_status: string | null; trial_ends_at: string | null; current_period_end: string | null; subscription_cancel_at: string | null }

type StoreStatus = { key: 'pastDue' | 'ending' | 'trialing' | 'renews'; date: string | null; tone: GlassStatusTone }

function storeStatusOf(workspace: StoreBilledWorkspace): StoreStatus {
    if (workspace.subscription_status === 'past_due') return { key: 'pastDue', date: null, tone: 'warning' }
    if (workspace.subscription_cancel_at) return { key: 'ending', date: workspace.subscription_cancel_at, tone: 'neutral' }
    if (workspace.subscription_status === 'trialing' && workspace.trial_ends_at) return { key: 'trialing', date: workspace.trial_ends_at, tone: 'brand' }
    return { key: 'renews', date: workspace.current_period_end, tone: 'brand' }
}

// A plan bought in the mobile app, through its store: only that store changes or cancels it, so the
// page reads it and sells no plan beside it. Credit is still sold here, on the web.
export function StorePlan({ provider, workspace, onBuyCredit }: { provider: StoreProvider; workspace: StoreBilledWorkspace; onBuyCredit: () => void }) {
    const t = useTranslations('billing')
    const locale = useLocale()
    const status = storeStatusOf(workspace)
    const line = status.key === 'pastDue' ? t('store.pastDue') : status.date ? t(`store.${status.key}`, { date: billingDate(status.date, locale) }) : null

    return (
        <TilesFrame header={{ key: 'store', icon: Smartphone, title: t('dialog.title'), description: t('store.manage') }} stepKey="store" depth={0}>
            <PanelSection label={t('tiles.home.plan.name')}>
                <PanelList>
                    <PanelRow icon={Smartphone} title={t('store.billedBy', { store: provider })} description={line} meta={<GlassStatus size="xs" tone={status.tone} />} />
                    <PanelRow
                        icon={CoinsIcon}
                        title={t('tiles.home.credits.title')}
                        actions={
                            <Button size="sm" variant="outline" onClick={onBuyCredit}>
                                {t('tiles.home.credits.add')}
                            </Button>
                        }
                    />
                </PanelList>
            </PanelSection>
        </TilesFrame>
    )
}
