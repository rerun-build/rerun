import { hexContrast, normalizeHex, QUOTE_FROM_USER, quotePreview, type MessageQuote } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Pressable, StyleSheet, View, type DimensionValue, type ScrollViewInstance, type ViewInstance } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { FadeIn, FadeOut, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'


import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useBubbleInk } from '@/lib/chat-look'
import * as Haptics from '@/lib/haptics'
import { READING_SIGN } from '@/lib/reading-direction'
import { useStableCallback } from '@/lib/use-stable-callback'
import { EASE_OUT, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { brand, radius, spacing, withAlpha } from '@/theme/tokens'


// The web's thresholds (components/chat/quote/QuotableBubble.tsx): armed at 56, resisting past 72.
const SWIPE_ARMED = 56
const SWIPE_FREE = 72
const SWIPE_RESISTANCE = 0.2
const SWIPE_ACTIVATE = 10
const SOURCE_FLASH_MS = 1600

export type QuoteSide = 'user' | 'assistant'

/** A bubble on screen, as a sent quote looks for its source. */
export type QuoteSourceEntry = { messageId: string; text: string; view: ViewInstance | null; flash: () => void }

/** The bubble a finger rests on, so a long press on its message can quote that bubble alone. `read`
 * gives its words as drawn now: a streamed bubble grows between the press and the pick in the sheet. */
type TouchedBubble = { side: QuoteSide; read: () => { messageId: string; text: string } }

type QuoteReply = {
    quote: (side: QuoteSide, messageId: string, text: string) => void
    showSource: (quote: MessageQuote) => void
    register: (key: string, entry: () => QuoteSourceEntry) => () => void
    touch: (bubble: TouchedBubble | null) => void
}

// What the bubbles of a conversation reach to start a reply. Absent in the Chief of Staff's thread:
// the bubbles then do nothing on a swipe.
export const QuoteReplyContext = createContext<QuoteReply | null>(null)

export function useQuoteAuthor(): (quote: MessageQuote) => string {
    const t = useTranslations('mobileChat.quote')
    return quote => (quote.from === QUOTE_FROM_USER ? t('you') : quote.from)
}

const compact = (text: string) => text.replace(/\s+/g, '')

// The bubble a sent quote came from among those drawn: the one of its message holding the passage,
// else any holding it (a message streamed in this launch takes its engine id once read back).
export function findQuoteSource(entries: QuoteSourceEntry[], quote: MessageQuote): QuoteSourceEntry | null {
    const passage = compact(quote.text)
    const holds = (entry: QuoteSourceEntry) => compact(entry.text).includes(passage)
    return entries.find(entry => entry.messageId === quote.messageId && holds(entry)) ?? entries.find(holds) ?? entries.find(entry => entry.messageId === quote.messageId) ?? null
}

type UseQuoteReplyOptions = {
    /** Off in the Chief of Staff's thread: its bubbles offer nothing. */
    enabled: boolean
    /** A quote belongs to the conversation it was taken in: another one drops it. */
    sessionId: string | null
    /** Who wrote the passage, as the coworker reads it: QUOTE_FROM_USER for the person who quotes it. */
    authorOf: (side: QuoteSide, messageId: string) => string
    scroll: RefObject<ScrollViewInstance | null>
    /** Where the thread is scrolled to, its content offset, read at the tap. */
    scrollOffset: RefObject<number>
    /** The thread lets go of its end before it scrolls back to a source. */
    onLeaveEnd: () => void
    focusComposer: () => void
}

// The one passage the next message replies to: swiped from a bubble, replaced by the next one, sent
// at the head of the message. Its sources are the bubbles on screen, registered by SwipeToQuote.
export function useQuoteReply({ enabled, sessionId, authorOf, scroll, scrollOffset, onLeaveEnd, focusComposer }: UseQuoteReplyOptions) {
    const [quote, setQuote] = useState<MessageQuote | null>(null)
    const [quoteSession, setQuoteSession] = useState(sessionId)
    if (quoteSession !== sessionId) {
        setQuoteSession(sessionId)
        setQuote(null)
    }
    const sources = useRef(new Map<string, () => QuoteSourceEntry>())
    const touched = useRef<TouchedBubble | null>(null)

    // Back to the bubble a sent quote came from, centred, then marked for a moment. A bubble outside
    // the stretch of the thread drawn is not found: nothing moves.
    const showSource = useStableCallback((target: MessageQuote) => {
        const source = findQuoteSource([...sources.current.values()].map(entry => entry()), target)
        const thread = scroll.current
        if (!source?.view || !thread) return
        source.view.measureInWindow((_x, y, _width, height) => {
            thread.measureInWindow((_tx, threadY, _threadWidth, threadHeight) => {
                onLeaveEnd()
                thread.scrollTo({ y: Math.max(0, scrollOffset.current + y + height / 2 - (threadY + threadHeight / 2)), animated: true })
                source.flash()
            })
        })
    })
    const take = useStableCallback((side: QuoteSide, messageId: string, text: string) => {
        if (!text.trim()) return
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        setQuote({ from: authorOf(side, messageId), messageId, text })
        focusComposer()
    })
    // Read when a long press opens the actions of a message, before the finger lifts: the bubble pressed
    // is quoted, never the whole answer. A code block, a table or a step quotes nothing, as with a swipe.
    const replyTo = useStableCallback((message: UIMessage): (() => void) | null => {
        const bubble = touched.current
        const pressed = bubble?.read()
        if (!enabled || !bubble || !pressed || pressed.messageId !== message.id || !pressed.text.trim()) return null
        return () => {
            const { messageId, text } = bubble.read()
            take(bubble.side, messageId, text)
        }
    })
    const context = useMemo<QuoteReply | null>(
        () =>
            enabled
                ? {
                      quote: take,
                      showSource,
                      register: (key, entry) => {
                          sources.current.set(key, entry)
                          return () => void sources.current.delete(key)
                      },
                      touch: bubble => {
                          touched.current = bubble
                      },
                  }
                : null,
        [enabled, take, showSource]
    )
    return { quote, setQuote, showSource, replyTo, context }
}

const HINT = 30

// What comes up behind a bubble while it is swiped: a grey disc that grows with the swipe, its arrow
// darkening once letting go quotes it, as in WhatsApp and Telegram.
function SwipeHint({ offset }: { offset: SharedValue<number> }) {
    const theme = useTheme()
    const shownStyle = useAnimatedStyle(() => {
        const shown = Math.min(offset.value / SWIPE_ARMED, 1)
        return { opacity: shown, transform: [{ scale: 0.4 + shown * 0.6 }] }
    })
    const mutedStyle = useAnimatedStyle(() => ({ opacity: interpolate(offset.value, [SWIPE_ARMED - 1, SWIPE_ARMED], [1, 0], 'clamp') }))
    const armedStyle = useAnimatedStyle(() => ({ opacity: interpolate(offset.value, [SWIPE_ARMED - 1, SWIPE_ARMED], [0, 1], 'clamp') }))
    const layer = [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }] as const
    return (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', start: 6, top: 4, width: HINT, height: HINT, borderRadius: HINT / 2, backgroundColor: theme.muted }, shownStyle]}>
            <Animated.View style={[layer, mutedStyle]}>
                <Icon name="reply" size={15} color={theme.mutedForeground} />
            </Animated.View>
            <Animated.View style={[layer, armedStyle]}>
                <Icon name="reply" size={15} bold color={theme.foreground} />
            </Animated.View>
        </Animated.View>
    )
}

// `maxWidth` caps the bubble here, against the full-width row: a percentage set on the bubble itself
// would resolve against this content-sized view and cut a short reply mid-word.
type SwipeToQuoteProps = { side: QuoteSide; messageId: string; text: string; maxWidth?: DimensionValue; children: ReactNode }

// One bubble, quoted on its own with a swipe toward the end of the line (to the right, to the left in
// Arabic or Hebrew): a grey disc comes up behind it, grows with the swipe and its arrow darkens once letting go
// quotes it. A vertical move scrolls the thread.
export function SwipeToQuote({ side, messageId, text, maxWidth = '100%', children }: SwipeToQuoteProps) {
    const reply = useContext(QuoteReplyContext)
    const key = useId()
    const viewRef = useRef<ViewInstance>(null)
    const offset = useSharedValue(0)
    const armed = useSharedValue(false)
    const [flashing, setFlashing] = useState(false)
    const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    const latest = useRef({ messageId, text })
    useEffect(() => {
        latest.current = { messageId, text }
    }, [messageId, text])

    useEffect(() => {
        if (!reply) return
        const flash = () => {
            setFlashing(true)
            if (flashTimer.current) clearTimeout(flashTimer.current)
            flashTimer.current = setTimeout(() => setFlashing(false), SOURCE_FLASH_MS)
        }
        const unregister = reply.register(key, () => ({ ...latest.current, view: viewRef.current, flash }))
        return () => {
            unregister()
            if (flashTimer.current) clearTimeout(flashTimer.current)
        }
    }, [reply, key])

    const quote = () => messageId && reply?.quote(side, messageId, text)
    const touchStart = () => reply?.touch({ side, read: () => latest.current })
    const touchEnd = () => reply?.touch(null)
    const armedTick = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)

    // Started on a bubble, a swipe toward the end of the line quotes it; the other way, it fails at once
    // and leaves the Conversations panel its swipe.
    const pan = Gesture.Pan()
        .enabled(!!reply && !!messageId && !!text.trim())
        .activeOffsetX(READING_SIGN * SWIPE_ACTIVATE)
        .failOffsetX(-READING_SIGN * SWIPE_ACTIVATE)
        .failOffsetY([-SWIPE_ACTIVATE, SWIPE_ACTIVATE])
        .onUpdate(event => {
            const pulled = Math.max(0, READING_SIGN * event.translationX)
            const next = pulled <= SWIPE_FREE ? pulled : SWIPE_FREE + (pulled - SWIPE_FREE) * SWIPE_RESISTANCE
            const nowArmed = next >= SWIPE_ARMED
            if (nowArmed && !armed.value) runOnJS(armedTick)()
            armed.value = nowArmed
            offset.value = next
        })
        .onEnd(() => {
            if (armed.value) runOnJS(quote)()
        })
        .onFinalize(() => {
            armed.value = false
            offset.value = withTiming(0, { duration: 220 })
        })

    const bubbleStyle = useAnimatedStyle(() => ({ transform: [{ translateX: READING_SIGN * offset.value }] }))

    return (
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: side === 'user' ? 'flex-end' : 'flex-start' }}>
            {reply && <SwipeHint offset={offset} />}
            <GestureDetector gesture={pan}>
                <Animated.View ref={viewRef} collapsable={false} onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={touchEnd} style={[{ maxWidth }, bubbleStyle]}>
                    {children}
                    {flashing && <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(400)} pointerEvents="none" style={{ ...StyleSheet.absoluteFill, borderRadius: radius.xl, backgroundColor: withAlpha(brand.base, 0.12) }} />}
                </Animated.View>
            </GestureDetector>
        </View>
    )
}

// Inside the composer while a reply quotes a passage: a grey block with a bar, who wrote it and its first
// line, a tap leads back to it, ✕ drops it.
export function QuoteBanner({ quote, onShowSource, onRemove }: { quote: MessageQuote; onShowSource: () => void; onRemove: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.quote')
    const authorOf = useQuoteAuthor()
    const remove = (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={t('remove')} hitSlop={10} style={({ pressed }) => ({ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.mutedForeground, opacity: pressed ? 0.5 : 0.55 })}>
            <Icon name="x" size={11} bold color={theme.background} />
        </Pressable>
    )
    return (
        <Animated.View entering={FadeIn.duration(MOTION.base).easing(EASE_OUT)} exiting={FadeOut.duration(MOTION.fast).easing(EASE_OUT)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Pressable onPress={onShowSource} accessibilityRole="button" accessibilityLabel={t('showSource')} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', borderRadius: radius.sm + 2, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: pressed ? theme.border : theme.muted })}>
                <View style={{ width: 4, backgroundColor: brand.base }} />
                <View style={{ flex: 1, paddingHorizontal: spacing.sm + 2, paddingVertical: 6 }}>
                    <AppText variant="footnote" medium numberOfLines={1} style={{ color: theme.brandText }}>
                        {authorOf(quote)}
                    </AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {quotePreview(quote.text)}
                    </AppText>
                </View>
            </Pressable>
            {remove}
        </Animated.View>
    )
}

// At the top of the person's bubble: the passage the message answers, a darker block of the bubble's own
// colour with a bar, who wrote it and two lines (WhatsApp). A tap leads back to it. On a bubble nearly
// black already (Ink in light mode), darker would not show: the block takes the bubble's ink instead.
export function QuoteCard({ quote, fill }: { quote: MessageQuote; fill: string }) {
    const reply = useContext(QuoteReplyContext)
    const t = useTranslations('mobileChat.quote')
    const authorOf = useQuoteAuthor()
    const ink = useBubbleInk()
    const shade = hexContrast(normalizeHex(fill) ?? '#ffffff', '#000000') < 1.5 ? ink : '#000000'
    const press = { onPress: () => reply?.showSource(quote), disabled: !reply, accessibilityRole: 'button', accessibilityLabel: t('showSource') } as const

    return (
        <Pressable {...press} style={({ pressed }) => ({ flexDirection: 'row', marginTop: -2, marginHorizontal: -spacing.sm, borderRadius: radius.md, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: withAlpha(shade, pressed ? 0.26 : 0.18) })}>
            <View style={{ width: 4, backgroundColor: withAlpha(ink, 0.9) }} />
            <View style={{ flexShrink: 1, paddingHorizontal: spacing.sm + 2, paddingVertical: 6 }}>
                <AppText variant="footnote" medium numberOfLines={1} style={{ color: ink }}>
                    {authorOf(quote)}
                </AppText>
                <AppText variant="footnote" numberOfLines={2} style={{ color: withAlpha(ink, 0.8) }}>
                    {quotePreview(quote.text)}
                </AppText>
            </View>
        </Pressable>
    )
}
