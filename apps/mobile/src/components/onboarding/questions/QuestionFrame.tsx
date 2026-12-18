import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import Animated, { FadeInRight, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GLASS_BUTTON_SIZE, GlassButton } from '@/components/ui/GlassButton'
import { useKeyboardHeight } from '@/lib/keyboard-height'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const QUESTION_GUTTER = 20
const COLUMN = 460

function ProgressBar({ index, count }: { index: number; count: number }) {
    const theme = useTheme()
    const t = useTranslations('mobileOnboarding.questions')
    return (
        <View accessibilityRole="progressbar" accessibilityLabel={t('progress', { current: index + 1, total: count })} accessibilityValue={{ min: 1, max: count, now: index + 1 }} style={{ flex: 1, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: theme.muted }}>
            <View style={{ width: `${((index + 1) / count) * 100}%`, height: '100%', borderRadius: 4, backgroundColor: theme.foreground }} />
        </View>
    )
}

type QuestionFrameProps = { index: number; count: number; title: string; description?: string; onBack?: () => void; foot: ReactNode; children?: ReactNode }

// The frame of every question: the back button and a thin bar, the title on one line, the answers on
// the page's cards, the button at the foot riding up with the keyboard.
export function QuestionFrame({ index, count, title, description, onBack, foot, children }: QuestionFrameProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileOnboarding.questions')
    const { height } = useKeyboardHeight()
    const footStyle = useAnimatedStyle(() => ({ paddingBottom: Math.max(insets.bottom, height.value) + spacing.sm }))
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: insets.top + spacing.sm, paddingHorizontal: spacing.lg }}>
                <View style={{ width: GLASS_BUTTON_SIZE, opacity: onBack ? 1 : 0 }} pointerEvents={onBack ? 'auto' : 'none'}>
                    <GlassButton symbol="chevron-left" label={t('back')} onPress={() => onBack?.()} />
                </View>
                <ProgressBar index={index} count={count} />
                <View style={{ width: GLASS_BUTTON_SIZE }} />
            </View>
            <View style={{ flex: 1 }}>
                <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ paddingHorizontal: QUESTION_GUTTER, paddingTop: spacing.xl, paddingBottom: spacing.xxl + spacing.lg }}>
                    <Animated.View key={title} entering={FadeInRight.duration(220)} style={{ width: '100%', maxWidth: COLUMN, alignSelf: 'center', gap: spacing.xl }}>
                        <View style={{ gap: 6, paddingHorizontal: 2 }}>
                            <AppText accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.7 }} medium>
                                {title}
                            </AppText>
                            {description && (
                                <AppText variant="callout" tone="muted">
                                    {description}
                                </AppText>
                            )}
                        </View>
                        {children}
                    </Animated.View>
                </ScrollView>
                <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
                    <EdgeFade edge="bottom" height={16} />
                </View>
            </View>
            <Animated.View style={[{ width: '100%', maxWidth: 500, alignSelf: 'center', gap: spacing.xs, paddingHorizontal: QUESTION_GUTTER, paddingTop: spacing.sm }, footStyle]}>{foot}</Animated.View>
        </View>
    )
}
