import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { Team } from '@/components/billing/bits'
import { Confetti } from '@/components/referral/Confetti'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import * as Haptics from '@/lib/haptics'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

// The purchase went through: the team, the confetti of the referral, and back to the app.
export function ProWelcome({ onContinue }: { onContinue: () => void }) {
    const t = useTranslations('mobileBilling.welcome')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const burst = useBurstOnceActive()
    useEffect(() => {
        if (burst) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }, [burst])

    return (
        <View style={{ flex: 1, backgroundColor: theme.background, paddingBottom: insets.bottom + spacing.lg, paddingHorizontal: 20 }}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xl }}>
                <View>
                    <Team size={116} />
                    <View style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
                        <Confetti burst={burst} />
                    </View>
                </View>
                <Animated.View entering={FADE_IN} style={{ alignItems: 'center', gap: spacing.md }}>
                    <View style={{ alignSelf: 'center' }}>
                        <Badge label={t('badge')} tone="brand" />
                    </View>
                    <AppText accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontFamily: fonts.semibold, textAlign: 'center' }}>
                        {t('title')}
                    </AppText>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t('body')}
                    </AppText>
                </Animated.View>
            </View>
            <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center' }}>
                <Button label={t('cta')} size="lg" onPress={onContinue} />
            </View>
        </View>
    )
}

// The hub confirms the purchase while the store's own confirmation may still cover the app (the App
// Store's "You're all set", which leaves the app inactive): the burst waits for the app to be in front,
// or it would fly behind it and be over before the person sees the welcome.
function useBurstOnceActive(): number {
    const [burst, setBurst] = useState(() => (AppState.currentState === 'active' ? 1 : 0))
    useEffect(() => {
        if (burst) return
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') setBurst(1)
        })
        return () => subscription.remove()
    }, [burst])
    return burst
}
