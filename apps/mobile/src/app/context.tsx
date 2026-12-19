import { contextTone } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocalSearchParams } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import { readContextFigures, useContextColor } from '@/components/chat/ContextRing'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Card, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { spacing } from '@/theme/tokens'

// The context gauge of the composer, opened: how full the model's window is, what the last call
// read and wrote, and what the whole conversation spent.
export default function ContextSheet() {
    const figures = readContextFigures(useLocalSearchParams())
    const t = useTranslations('mobileChat.context')
    const locale = useLocale()
    const insets = useSafeAreaInsets()
    const ratio = figures ? figures.used / figures.max : 0
    const color = useContextColor(contextTone(ratio))
    if (!figures) return null
    const number = (value: number) => formatNumber(value, locale)
    const lastCall = [
        { label: t('input'), value: figures.input },
        { label: t('cached'), value: figures.cached },
        { label: t('reasoning'), value: figures.reasoning },
        { label: t('output'), value: figures.output },
    ].filter(row => row.value > 0)

    return (
        <>
            <ScrollView contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) }}>
                <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl, paddingHorizontal: 20 }}>
                    <View style={{ alignItems: 'center', gap: 6 }}>
                        <AppText accessibilityRole="header" medium style={{ fontSize: 34, lineHeight: 40, letterSpacing: -0.5, color, fontVariant: ['tabular-nums'] }}>
                            {t('percent', { percent: Math.round(ratio * 100) })}
                        </AppText>
                        <AppText variant="body" tone="muted">
                            {t('title')}
                        </AppText>
                    </View>
                    <Card>
                        {lastCall.map(row => (
                            <View key={row.label}>
                                <SettingsRow label={row.label} value={number(row.value)} />
                                <Separator />
                            </View>
                        ))}
                        <SettingsRow label={t('total')} value={t('usedOfMax', { used: number(figures.used), max: number(figures.max) })} />
                    </Card>
                    {figures.conversation !== null && (
                        <Card>
                            <SettingsRow label={t('conversation')} value={number(figures.conversation)} testID="context-conversation" />
                        </Card>
                    )}
                </View>
            </ScrollView>
            <SheetChrome />
        </>
    )
}
