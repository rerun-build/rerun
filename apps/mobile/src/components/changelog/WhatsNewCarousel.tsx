import type { WhatsNewEntry } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { ScrollView, useWindowDimensions, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { WhatsNewVisual } from '@/components/changelog/WhatsNewVisual'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GLASS_BUTTON_SIZE, GlassButton } from '@/components/ui/GlassButton'
import { offsetFromStart, offsetOfPage, usePagePlacement } from '@/lib/reading-direction'
import { EASE_OUT, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const CARD_MAX = 280
const DOT = 7
const DOT_GAP = 9

type Props = { entries: WhatsNewEntry[]; onDone: () => void }

// The unread announcements in a sheet the height of one announcement, swiped through like an iOS carousel:
// Skip leaves at any time, and once the last page is reached a glass arrow finishes.
export function WhatsNewCarousel({ entries, onDone }: Props) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileHome.whatsNew')
    const pager = useRef<ScrollViewInstance>(null)
    const window = useWindowDimensions()
    // The window's width until the pager is measured: a sheet on an iPad is narrower than its window.
    const [width, setWidth] = useState(window.width)
    const [page, setPage] = useState(0)
    const last = page >= entries.length - 1
    const card = Math.min(width - spacing.xxl * 2, CARD_MAX)

    const measure = (event: LayoutChangeEvent) => {
        const measured = event.nativeEvent.layout.width
        if (measured > 0) setWidth(measured)
    }
    const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(offsetFromStart(event.nativeEvent) / width))
    const placePage = usePagePlacement(width, () => pager.current?.scrollTo({ x: offsetOfPage(page, width, entries.length), animated: false }))

    // A form sheet's content lives in one vertical scroll view: above it, the sheet's scroll view covers it.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: spacing.xxl + spacing.sm, paddingBottom: Math.max(insets.bottom, spacing.lg), gap: spacing.xl }} bounces={false}>
            <ScrollView ref={pager} testID="whats-new-pages" horizontal pagingEnabled showsHorizontalScrollIndicator={false} onLayout={measure} onMomentumScrollEnd={settle} onContentSizeChange={placePage}>
                {entries.map(entry => (
                    <View key={entry.id} style={{ width }}>
                        <Page entry={entry} card={card} />
                    </View>
                ))}
            </ScrollView>
            <View style={{ paddingHorizontal: spacing.xl, gap: spacing.sm }}>
                <View style={{ height: GLASS_BUTTON_SIZE, justifyContent: 'center' }}>
                    {entries.length > 1 && <PageDots count={entries.length} current={page} />}
                    {last && (
                        <Animated.View entering={FadeIn.duration(MOTION.base).easing(EASE_OUT)} style={{ position: 'absolute', right: 0 }}>
                            <GlassButton symbol="arrow-right" label={t('done')} onPress={onDone} />
                        </Animated.View>
                    )}
                </View>
                <View style={{ height: GLASS_BUTTON_SIZE + spacing.sm, alignItems: 'center', justifyContent: 'center' }}>
                    {!last && (
                        <Animated.View exiting={FadeOut.duration(MOTION.fast)}>
                            <Button label={t('skip')} variant="ghost" size="sm" onPress={onDone} />
                        </Animated.View>
                    )}
                </View>
            </View>
        </ScrollView>
    )
}

function Page({ entry, card }: { entry: WhatsNewEntry; card: number }) {
    const theme = useTheme()
    return (
        <View style={{ alignItems: 'center', gap: spacing.xl, paddingHorizontal: spacing.xl }}>
            <View style={{ width: card, borderRadius: radius.xl, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, overflow: 'hidden', boxShadow: theme.scheme === 'dark' ? undefined : '0 10px 30px rgba(0,0,0,0.08)' }}>
                <WhatsNewVisual entry={entry} format="portrait" rounded={false} />
            </View>
            <View style={{ alignItems: 'center', gap: spacing.sm, maxWidth: 340 }}>
                <AppText variant="title" style={{ textAlign: 'center' }}>
                    {entry.title}
                </AppText>
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {entry.body}
                </AppText>
            </View>
        </View>
    )
}

function PageDots({ count, current }: { count: number; current: number }) {
    return (
        <View style={{ alignSelf: 'center', flexDirection: 'row', gap: DOT_GAP }}>
            {Array.from({ length: count }, (_, index) => (
                <Dot key={index} active={index === current} />
            ))}
        </View>
    )
}

function Dot({ active }: { active: boolean }) {
    const theme = useTheme()
    const style = useAnimatedStyle(() => ({ opacity: withTiming(active ? 1 : 0.25, { duration: MOTION.base, easing: EASE_OUT }) }))
    return <Animated.View style={[{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: theme.foreground }, style]} />
}
