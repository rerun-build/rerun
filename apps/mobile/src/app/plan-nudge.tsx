import type { AddableProvider } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { Fragment, useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { LOGO_TILE, ProviderRow, SheetFrame } from '@/components/providers/bits'
import { connectHref, leave } from '@/components/providers/routes'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Section, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { useAiConnections } from '@/data/useAiConnections'
import { useCreditsOpen } from '@/data/useCreditsOpen'
import { track } from '@/lib/analytics'
import { spacing } from '@/theme/tokens'

// The web's PlanNudgeDialog: the plans the workspace may connect, each opening its sign-in, a key, and
// "Later". Swiped away or closed, it counts as "Later".
export default function PlanNudgeSheet() {
    const t = useTranslations('mobileProviders.nudge')
    const { show } = useLocalSearchParams<{ show?: string }>()
    const credits = useCreditsOpen()
    const { view } = useAiConnections()
    const picked = useRef(false)
    const plans = view?.addable.filter(entry => entry.kind === 'plan') ?? []

    useEffect(
        () => () => {
            if (!picked.current) track('plan_nudge_later', { show: Number(show) || 1 })
        },
        [show]
    )

    const pick = (provider: AddableProvider) => {
        picked.current = true
        track('connection_cta_clicked', { source: `ios_plan_nudge_${provider}` })
        router.replace(connectHref(provider))
    }
    const pickKey = () => {
        picked.current = true
        track('connection_cta_clicked', { source: 'ios_plan_nudge_key' })
        router.replace({ pathname: '/providers/add', params: { only: 'key' } })
    }

    return (
        <SheetFrame title="" onClose={leave}>
            <View style={{ alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md }}>
                <ForemanOrb size={48} />
                <AppText variant="title" style={{ textAlign: 'center' }}>
                    {t('heading')}
                </AppText>
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {t(credits ? 'description' : 'descriptionNoCredits')}
                </AppText>
            </View>
            <Section>
                {plans.map((entry, index) => (
                    <Fragment key={entry.provider}>
                        {index > 0 && <Separator inset={spacing.lg + LOGO_TILE + spacing.md} />}
                        <ProviderRow id={`nudge-${entry.provider}`} provider={entry.provider} title={entry.title} subtitle={entry.hint} onPress={() => pick(entry.provider)} />
                    </Fragment>
                ))}
            </Section>
            <Section>
                <SettingsRow label={t('apiKey')} accessory="chevron" onPress={pickKey} testID="nudge-key" />
            </Section>
            <Button label={t('later')} variant="ghost" onPress={leave} />
        </SheetFrame>
    )
}
