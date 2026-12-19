import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, { FadeOut } from 'react-native-reanimated'

import { RISE_IN } from '@/components/chat/ScrollToEndButton'
import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { MOTION } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

const SHOWN_MS = 1800

export type ToastSignal = { label: string; at: number } | null

// A new signal each time, so the same words shown twice in a row show again.
export const toastOf = (label: string): ToastSignal => ({ label, at: Date.now() })

// "Link copied" above the share row: a glass pill that rises in and goes after a moment.
export function ShareToast({ signal, bottom }: { signal: ToastSignal; bottom: number }) {
    const [goneAt, setGoneAt] = useState<number | null>(null)
    useEffect(() => {
        if (!signal) return
        const timer = setTimeout(() => setGoneAt(signal.at), SHOWN_MS)
        return () => clearTimeout(timer)
    }, [signal])
    const shown = signal && signal.at !== goneAt ? signal : null
    if (!shown) return null
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom, alignItems: 'center' }}>
            <Animated.View key={shown.at} entering={RISE_IN} exiting={FadeOut.duration(MOTION.fast)} accessibilityLiveRegion="polite">
                <GlassSurface glassEffectStyle="regular" isInteractive={false} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: 999 }}>
                    <GlassStatus size="xs" animated replayKey={shown.at} />
                    <AppText variant="footnote" medium>
                        {shown.label}
                    </AppText>
                </GlassSurface>
            </Animated.View>
        </View>
    )
}
