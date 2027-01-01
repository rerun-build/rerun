import { type ReactNode, type RefObject, useEffect, useState } from 'react'
import { ScrollView, StyleSheet, type ScrollViewInstance } from 'react-native'
import { GestureDetector } from 'react-native-gesture-handler'
import Animated from 'react-native-reanimated'

import { CHAT_COLUMN_MAX_WIDTH } from '@/components/layout/split'
import { MOTION } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import type { usePullForNewThread } from './pull-new-thread/usePullForNewThread'
import type { transcriptScrollProps } from './transcript-scroll'
import { BLUR_ABOVE_FOOTER } from './useThreadScroll'

// A stretch of earlier messages drawn above the one on screen leaves it where it was. Only once the thread
// is taller than the screen: shorter, it sits at the bottom, and a reply that grows lifts what is above it,
// which the anchor took back by pushing the reply down under the composer.
const KEEP_PLACE_ABOVE = { minIndexForVisible: 0 }
// The reply that outgrows the screen also slides the transcript up from the bottom of it (`layoutTransition`).
// The anchor reads that slide as messages leaving above and takes it off the scroll, which then stops short
// of the end: it waits for the slide to be over.
const SLIDE_OVER_MS = MOTION.base + 100

function useHeldFor(value: boolean, ms: number) {
    const [held, setHeld] = useState(false)
    useEffect(() => {
        if (!value) return
        const timer = setTimeout(() => setHeld(true), ms)
        return () => {
            clearTimeout(timer)
            setHeld(false)
        }
    }, [value, ms])
    return value && held
}

type TranscriptScrollViewProps = {
    scrollRef: RefObject<ScrollViewInstance | null>
    handlers: ReturnType<typeof transcriptScrollProps>
    pull: ReturnType<typeof usePullForNewThread>
    // How far the keyboard raises the thread while it rests.
    raisedAtRest: number
    footerHeight: number
    overflows: boolean
    paddingTop: number
    // The empty state sits in the middle of the screen, a transcript at its bottom.
    centered: boolean
    children: ReactNode
}

// The thread of a conversation, lifted on Android by the pull that opens a new one.
export function TranscriptScrollView({ scrollRef, handlers, pull, raisedAtRest, footerHeight, overflows, paddingTop, centered, children }: TranscriptScrollViewProps) {
    const keepsPlace = useHeldFor(overflows && !centered, SLIDE_OVER_MS)
    return (
        <GestureDetector gesture={pull.androidPan}>
            <Animated.View style={[StyleSheet.absoluteFill, pull.liftedStyle]}>
                <ScrollView
                    ref={scrollRef}
                    testID="conversation-thread"
                    style={StyleSheet.absoluteFill}
                    contentInset={{ top: raisedAtRest }}
                    scrollIndicatorInsets={{ top: raisedAtRest, bottom: footerHeight }}
                    keyboardDismissMode="interactive"
                    keyboardShouldPersistTaps="handled"
                    scrollEventThrottle={64}
                    maintainVisibleContentPosition={keepsPlace ? KEEP_PLACE_ABOVE : undefined}
                    {...handlers}
                    contentContainerStyle={{ flexGrow: 1, justifyContent: centered ? 'center' : 'flex-end', width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH, alignSelf: 'center', paddingTop, paddingBottom: footerHeight + BLUR_ABOVE_FOOTER, paddingHorizontal: spacing.xl - 4 }}
                >
                    {children}
                </ScrollView>
            </Animated.View>
        </GestureDetector>
    )
}
