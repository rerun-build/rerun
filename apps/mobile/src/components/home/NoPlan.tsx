import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { NoPlanOffer } from '@/components/billing/NoPlanOffer'
import { PaywallModal, useLegalLinks, usePlanOffers } from '@/components/billing/PaywallScreen'
import { AccountMenu } from '@/components/home/AccountMenu'
import { WorkspaceMenu } from '@/components/home/WorkspaceMenu'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { useStorePurchase } from '@/store/useStorePurchase'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const PLAN_KINDS = ['plan'] as const

// A workspace without a subscription has no machine to run coworkers. Where the store sells the plan
// to this admin, the screen sells it: the trial while the workspace still has one, the plan once it is
// spent, whose paywall rises on its own. Elsewhere (a member, a self-hosted server, a hub older than
// the store's sale) the app points nowhere to buy (App Store guideline 3.1.1): it keeps the account
// and the other workspaces within reach.
export function NoPlan() {
    const pane = usePaneInsets()
    const insets = useSafeAreaInsets()
    const store = useStorePurchase({ surface: 'no_plan', kinds: PLAN_KINDS })
    const legal = useLegalLinks()
    const offer = store.billing?.plan.offer ?? 'none'
    const { offers, unpriced } = usePlanOffers(store, offer)
    const [paywall, setPaywall] = useState<boolean | null>(null)
    // Bought: the hub soon says there is nothing left to sell, but the welcome stays up until Continue,
    // which reads the account again and takes this screen away.
    const [bought, setBought] = useState(false)
    const header = (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right }}>
            <AccountMenu preferences={false} />
            <View style={{ flex: 1 }} />
            <WorkspaceMenu />
        </View>
    )
    if (!bought && (!store.sellable || offer === 'none')) return <NoPlanNotice header={header} topInset={insets.top} />

    // The trial spent, the paywall rises once on its own; closed, it stays down until asked for.
    const open = bought || (paywall ?? offer === 'buy')
    return (
        <>
            <NoPlanOffer offers={offers} unpriced={unpriced} onStart={() => setPaywall(true)} onRestore={store.restore} onTerms={legal.onTerms} onPrivacy={legal.onPrivacy} header={header} />
            <PaywallModal
                open={open}
                context={offer === 'buy' ? 'trial-ended' : 'upgrade'}
                closable
                onClose={() => setPaywall(false)}
                onPurchased={() => setBought(true)}
                onDone={() => {
                    setBought(false)
                    setPaywall(false)
                }}
            />
        </>
    )
}

function NoPlanNotice({ header, topInset }: { header: ReactNode; topInset: number }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileOnboarding')
    return (
        <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: topInset + spacing.xs }}>
            {header}
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + spacing.xxl }}>
                <ForemanOrb size={64} />
                <View style={{ alignItems: 'center', gap: spacing.xs }}>
                    <AppText variant="title" style={{ textAlign: 'center' }}>
                        {t('noPlan.title')}
                    </AppText>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t('noPlan.body')}
                    </AppText>
                </View>
            </View>
        </View>
    )
}
