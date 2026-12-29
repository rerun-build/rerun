import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { RISE_IN_BLOCK, ROLL_IN, ROLL_OUT, SINK_OUT_BLOCK } from '@/theme/motion'
import { ctaRelief } from '@/theme/relief'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const HEIGHT = 46
const COUNT = 24

export function AttachButton({ count, onPress }: { count: number; onPress: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.composer')
    return (
        <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ alignSelf: 'center' }}>
            <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('attachCount', { count })} style={({ pressed }) => ({ height: HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: spacing.lg + 2, paddingEnd: (HEIGHT - COUNT) / 2, borderRadius: radius.pill, backgroundColor: theme.primary, boxShadow: ctaRelief[theme.scheme][pressed ? 'pressed' : 'rest'] })}>
                <AppText variant="headline" maxFontSizeMultiplier={1.2} style={{ color: theme.primaryForeground }}>
                    {t('attachSelected')}
                </AppText>
                <View style={{ minWidth: COUNT, height: COUNT, borderRadius: COUNT / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: theme.primaryForeground }}>
                    <Animated.View key={count} entering={ROLL_IN} exiting={ROLL_OUT}>
                        <AppText variant="footnote" medium maxFontSizeMultiplier={1} style={{ color: theme.primary, fontVariant: ['tabular-nums'] }}>
                            {count}
                        </AppText>
                    </Animated.View>
                </View>
            </Pressable>
        </Animated.View>
    )
}
