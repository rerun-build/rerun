import { useEffect, useRef, useState } from 'react'
import type { NativeScrollEvent, ScrollViewInstance, ViewInstance } from 'react-native'

import { placeOf, rememberPlace } from '@/chat/reading-place'
import type { HistoryState } from '@/chat/useCoworkerChat'
import { spacing } from '@/theme/tokens'

import { FOLDED_HEADER_HEIGHT } from './ChatHeader'
import { useKeyboardShown } from './useKeyboardShown'

// The transcript scrolls under the suggestions and the composer, going out of focus this far above
// them; scrolled to the end, the last message rests just above that band, sharp.
export const BLUR_ABOVE_FOOTER = 32
// How far above the end the thread still counts as at the bottom, and keeps following what comes.
const AT_BOTTOM = 24
// The transcript a conversation opens on settles at its end first; the scroll to a message comes after.
const FOCUS_AFTER_MS = 350

type ThreadScrollOptions = {
    initialSessionId: string | null
    sessionId: string | null
    history: HistoryState
    messageCount: number
    // The message a teammate mentioned the person in: the thread opens scrolled to it.
    focusMessageId?: string
    topInset: number
    footerHeight: number
}

/**
 * Where the thread of a conversation stands. The web's stick-to-bottom: the thread follows what
 * arrives only while the person sits at its end. Scrolling up lets go; scrolling back down, sending or
 * the arrow takes it again. Only the person's own scrolling decides, never the scrolls the pane makes
 * itself. A conversation left above its end earlier in this launch opens where it was left, and one
 * opened on a mention comes to that message.
 */
export function useThreadScroll({ initialSessionId, sessionId, history, messageCount, focusMessageId, topInset, footerHeight }: ThreadScrollOptions) {
    const scroll = useRef<ScrollViewInstance>(null)
    // The transcript a conversation opens on is shown already at its end; only what comes after scrolls.
    const shownTranscript = useRef(false)
    // Where the end of the thread stands below the screen, kept as the two answers the cue reads: every
    // scroll event would otherwise draw the pane again.
    const belowFold = useRef(0)
    const [fold, setFold] = useState({ nearEnd: true, pastBlock: false })
    const [returningTo] = useState(() => (initialSessionId ? placeOf(initialSessionId) : null))
    const restoring = useRef(returningTo)
    const stuck = useRef(returningTo === null)
    const [following, setFollowing] = useState(returningTo === null)
    const stick = (value: boolean) => {
        if (stuck.current === value) return
        stuck.current = value
        setFollowing(value)
    }
    const touching = useRef(false)
    const metrics = useRef({ content: 0, viewport: 0 })
    const scrollOffset = useRef(0)
    const focusRef = useRef<ViewInstance>(null)
    const focusedOnce = useRef(false)
    // The height of the block that waits on an answer, for the cue that points down to it.
    const [blockHeight, setBlockHeight] = useState(0)
    const placeFold = (below: number, block: number) => {
        belowFold.current = below
        const nearEnd = below <= AT_BOTTOM
        const pastBlock = block > 0 && below > block
        if (nearEnd !== fold.nearEnd || pastBlock !== fold.pastBlock) setFold({ nearEnd, pastBlock })
    }
    const measureBlock = (height: number) => {
        setBlockHeight(height)
        placeFold(belowFold.current, height)
    }

    // A field in a waiting block sits above the composer: once the keyboard is up, the block's own
    // buttons are scrolled back into view.
    useKeyboardShown(() => stuck.current && scroll.current?.scrollToEnd({ animated: true }))

    // Once the transcript is laid out, the message a mention points to comes under the header, and the
    // thread stops following its end until the person scrolls back down.
    useEffect(() => {
        if (!focusMessageId || focusedOnce.current || history !== 'ready') return
        const timer = setTimeout(() => {
            const target = focusRef.current
            const content = scroll.current?.getInnerViewRef()
            if (!target || !content) return
            focusedOnce.current = true
            target.measureLayout(content, (_x: number, y: number) => {
                stick(false)
                scroll.current?.scrollTo({ y: Math.max(0, y - topInset - FOLDED_HEADER_HEIGHT - spacing.lg), animated: true })
            })
        }, FOCUS_AFTER_MS)
        return () => clearTimeout(timer)
    }, [focusMessageId, history, messageCount, topInset])

    const followEnd = () => {
        stick(true)
        scroll.current?.scrollToEnd({ animated: true })
    }

    // The web's `bringBlockIn`: a block taller than the room left between the header and the footer
    // comes in by its top, so its first line is read before its buttons.
    const jumpToBlock = () => {
        const top = topInset + FOLDED_HEADER_HEIGHT + spacing.sm
        const room = metrics.current.viewport - top - footerHeight
        if (blockHeight <= room) return followEnd()
        stick(false)
        const blockBottom = metrics.current.content - footerHeight - BLUR_ABOVE_FOOTER
        scroll.current?.scrollTo({ y: Math.max(0, blockBottom - blockHeight - top), animated: true })
    }

    const onScroll = ({ contentSize, contentOffset, layoutMeasurement }: NativeScrollEvent) => {
        scrollOffset.current = contentOffset.y
        const below = Math.max(0, contentSize.height - contentOffset.y - layoutMeasurement.height - BLUR_ABOVE_FOOTER)
        metrics.current = { content: contentSize.height, viewport: layoutMeasurement.height }
        placeFold(below, blockHeight)
        if (touching.current) stick(below <= AT_BOTTOM)
        if (sessionId) rememberPlace(sessionId, stuck.current ? null : below)
    }

    const onViewport = (height: number) => {
        metrics.current = { ...metrics.current, viewport: height }
    }

    const onContentHeight = (height: number) => {
        metrics.current = { ...metrics.current, content: height }
        if (stuck.current) scroll.current?.scrollToEnd({ animated: shownTranscript.current })
        else if (restoring.current !== null && history === 'ready' && metrics.current.viewport > 0) {
            scroll.current?.scrollTo({ y: Math.max(0, height - metrics.current.viewport - BLUR_ABOVE_FOOTER - restoring.current), animated: false })
            restoring.current = null
        }
        if (history === 'ready') shownTranscript.current = true
    }

    return {
        scroll,
        scrollOffset,
        focusRef,
        // Following the end counts as being there, as on the web: the stream outruns the scroll for a
        // moment on every chunk, and the arrow must not blink through it.
        atBottom: following || fold.nearEnd,
        pastBlock: fold.pastBlock,
        blockHeight,
        stick,
        followEnd,
        jumpToBlock,
        measureBlock,
        onScroll,
        onDragStart: () => {
            touching.current = true
        },
        onDragEnd: (velocityY: number | undefined) => {
            if (!velocityY) touching.current = false
        },
        onMomentumEnd: () => {
            touching.current = false
        },
        onViewport,
        onContentHeight,
    }
}
