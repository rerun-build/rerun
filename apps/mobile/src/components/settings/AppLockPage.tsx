import { useState } from 'react'
import { Linking, ScrollView } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Card, CardFooter, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { useSettingsPageExit } from '@/components/settings/SettingsSheet'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { authenticate, LOCK_DELAYS, setAppLock, useAppLock, useBiometry, useFaceIdRefused, type LockDelay } from '@/lib/app-lock'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

export function AppLockPage() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileSettings.lock')
    const exit = useSettingsPageExit()
    const lock = useAppLock()
    const biometry = useBiometry()
    const refused = useFaceIdRefused()
    const delayLabel = (delay: LockDelay) => (delay === 0 ? t('immediately') : delay === 3600 ? t('afterHour') : t('afterMinutes', { minutes: delay / 60 }))

    // A phone with no screen lock at all (Android): the switch springs back, and the line says why.
    const [noScreenLock, setNoScreenLock] = useState(false)

    // Turning the lock on or off asks for the same unlock as the locked app, so nobody else changes it.
    const toggle = async (on: boolean) => {
        const result = await authenticate(t('prompt'), t('cancel'))
        setNoScreenLock(result === 'refused')
        if (result === 'unlocked') setAppLock({ on })
    }

    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
            <SheetHeader title={t('title')} {...exit} />
            <Card>
                <SwitchRow testID="row-app-lock-switch" label={t('toggle', { biometry })} value={lock.on} onValueChange={on => void toggle(on)} />
            </Card>
            {refused ? (
                <CardFooter>
                    <AppText variant="footnote" tone="destructive">
                        {t('refused')}
                    </AppText>{' '}
                    {`${t('refusedHint')} `}
                    <AppText variant="footnote" style={{ color: theme.primary }} onPress={() => void Linking.openSettings()}>
                        {t('openSettings')}
                    </AppText>
                </CardFooter>
            ) : (
                noScreenLock && <CardFooter>{t('noScreenLock')}</CardFooter>
            )}
            {lock.on && (
                <Animated.View entering={FadeIn.duration(MOTION.base)} exiting={FadeOut.duration(MOTION.fast)}>
                    <Card>
                        <SettingsRow testID="row-app-lock-delay" label={t('after')} menu={{ options: LOCK_DELAYS.map(delay => ({ value: String(delay), label: delayLabel(delay) })), selected: String(lock.delay), onPick: value => setAppLock({ delay: Number(value) as LockDelay }) }} />
                    </Card>
                </Animated.View>
            )}
        </ScrollView>
    )
}
