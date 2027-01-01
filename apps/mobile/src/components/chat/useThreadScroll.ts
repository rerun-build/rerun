import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NativeScrollEvent, ScrollViewInstance, ViewInstance } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

import type { HistoryState } from '@/chat/useCoworkerChat'
import { spacing } from '@/theme/tokens'

import { FOLDED_HEADER_HEIGHT } from './ChatHeader'
import { useKeyboardShown } from './useKeyboardShown'

// The transcript scrolls under the suggestions and the composer, going out of focus this far above
// them; scrolled to the end, the last message rests just above that band, sharp.
export const BLUR_ABOVE_FOOTER = 32
// How far above the end the thread still counts as at the bottom, and keeps following what comes.
export const AT_BOTTOM = 24
// The transcript a conversation opens on settles at its end first; the scroll to a message comes after.
const FOCUS_AFTER_MS = 350

type ThreadScrollOptions = {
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
 * itself. A conversation opens at its end, and one opened on a mention comes to that message.
 */
export function useThreadScroll({ history, messageCount, focusMessageId, topInset, footerHeight }: ThreadScrollOptions) {
    const scroll = useRef<ScrollViewInstance>(null)
    // The transcript a conversation opens on is shown already at its end; only what comes after scrolls.
    const shownTranscript = useRef(false)
    // Where the end of the thread stands below the screen, kept as the two answers the cue reads: every
    // scroll event would otherwise draw the pane again.
    const belowFold = useRef(0)
    const [fold, setFold] = useState({ nearEnd: true, pastBlock: false })
    const stuck = useRef(true)
    // The block that waits on an answer, and the one held by its top while the layout around it settles.
    const blockRef = useRef<ViewInstance>(null)
    const heldBlock = useRef<string | null>(null)
    const [following, setFollowing] = useState(true)
    const stick = (value: boolean) => {
        if (value) heldBlock.current = null
        if (stuck.current === value) return
        stuck.current = value
        setFollowing(value)
    }
    const touching = useRef(false)
    const metrics = useRef({ content: 0, viewport: 0 })
    const [overflows, setOverflows] = useState(false)
    const measure = (next: { content: number; viewport: number }) => {
        metrics.current = next
        const taller = next.viewport > 0 && next.content > next.viewport + 1
        if (taller !== overflows) setOverflows(taller)
    }
    const endOffset = useCallback(() => {
        const { content, viewport } = metrics.current
        return stuck.current && viewport > 0 && content > viewport ? content - viewport : null
    }, [])
    const scrollOffset = useRef(0)
    const focusRef = useRef<ViewInstance>(null)
    const focusedOnce = useRef(false)
    // The height of the block that waits on an answer, for the cue that points down to it.
    const [blockHeight, setBlockHeight] = useState(0)
    const smooth = !useReducedMotion()
    // Read when a frame runs, not when it was asked for: a block that replaces the composer shrinks the
    // footer in the same commit, and the frame asked for by that commit would see the old one.
    const layout = useRef({ topInset, footerHeight })
    useLayoutEffect(() => {
        layout.current = { topInset, footerHeight }
    }, [topInset, footerHeight])
    const placeFold = (below: number, block: number) => {
        belowFold.current = below
        const nearEnd = below <= AT_BOTTOM
        const pastBlock = block > 0 && below > block
        if (nearEnd !== fold.nearEnd || pastBlock !== fold.pastBlock) setFold({ nearEnd, pastBlock })
    }

    // A send grows the bubble, shrinks the footer and brings the run's status in within a few frames, and
    // a reply grows on every chunk: each restarted scroll broke the one before, so the thread jerked.
    // What changes within a frame is followed by a single scroll, and a block that just came in takes it.
    const followFrame = useRef<number | null>(null)
    const followAnimated = useRef(true)
    const arrivingBlock = useRef<{ height: number; key: string } | null>(null)
    const arrivedKey = useRef<string | null>(null)
    useEffect(() => () => {
        if (followFrame.current !== null) cancelAnimationFrame(followFrame.current)
    }, [])
    const followNextFrame = (animated: boolean) => {
        followAnimated.current = followFrame.current === null ? animated : followAnimated.current && animated
        if (followFrame.current !== null) return
        followFrame.current = requestAnimationFrame(() => {
            followFrame.current = null
            const arriving = arrivingBlock.current
            arrivingBlock.current = null
            const animated = smooth && followAnimated.current
            if (heldBlock.current !== null) {
                placeBlockTop(animated)
                return
            }
            if (!stuck.current) return
            if (arriving !== null) bringBlockIn(arriving.height, animated, arriving.key)
            else scroll.current?.scrollToEnd({ animated })
        })
    }

    // As on the web (`useArriveByTop`), a block that comes in while the thread follows its end is followed
    // while it fits, and brought in by its top once, the first time it is taller than the room: a block
    // that fills in after it mounts only outgrows the room later.
    const measureBlock = (height: number, key: string) => {
        setBlockHeight(height)
        placeFold(belowFold.current, height)
        if (heldBlock.current !== null && heldBlock.current !== key) heldBlock.current = null
        if (height === 0 || arrivedKey.current === key || !stuck.current) return
        arrivingBlock.current = { height, key }
        followNextFrame(true)
    }

    // A field in a waiting block sits above the composer: once the keyboard is up, the block's own
    // buttons are scrolled back into view.
    useKeyboardShown(() => stuck.current && scroll.current?.scrollToEnd({ animated: smooth }))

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
                scroll.current?.scrollTo({ y: Math.max(0, y - topInset - FOLDED_HEADER_HEIGHT - spacing.lg), animated: smooth })
            })
        }, FOCUS_AFTER_MS)
        return () => clearTimeout(timer)
    }, [focusMessageId, history, messageCount, topInset, smooth])

    function followEnd(animated = smooth) {
        stick(true)
        scroll.current?.scrollToEnd({ animated })
    }

    // The block that waits on an answer, measured where it really stands: the composer leaving, the keyboard
    // going down and the run's status going away all move it after it came in. Brought in by its top, it is
    // held there through those moves until the person scrolls or the thread follows its end again.
    function placeBlockTop(animated: boolean) {
        const block = blockRef.current
        const content = scroll.current?.getInnerViewRef()
        if (!block || !content) return false
        block.measureLayout(content, (_x: number, y: number) => {
            const top = layout.current.topInset + FOLDED_HEADER_HEIGHT + spacing.sm
            scroll.current?.scrollTo({ y: Math.max(0, y - top), animated })
        })
        return true
    }

    // The web's `bringBlockIn`: a block taller than the room left between the header and the footer
    // comes in by its top, so its first line is read before its buttons. A block shown with the transcript
    // a conversation opens on is already there: it comes in without a moving scroll.
    function bringBlockIn(height: number, animated: boolean, key?: string) {
        const { topInset: inset, footerHeight: footer } = layout.current
        const top = inset + FOLDED_HEADER_HEIGHT + spacing.sm
        const room = metrics.current.viewport - top - footer
        if (height <= room) return followEnd(animated)
        if (key) arrivedKey.current = key
        stick(false)
        if (placeBlockTop(animated)) {
            if (key) heldBlock.current = key
            return
        }
        const blockBottom = metrics.current.content - footer - BLUR_ABOVE_FOOTER
        scroll.current?.scrollTo({ y: Math.max(0, blockBottom - height - top), animated })
    }

    const onScroll = ({ contentSize, contentOffset, layoutMeasurement }: NativeScrollEvent) => {
        scrollOffset.current = contentOffset.y
        const below = Math.max(0, contentSize.height - contentOffset.y - layoutMeasurement.height - BLUR_ABOVE_FOOTER)
        measure({ content: contentSize.height, viewport: layoutMeasurement.height })
        placeFold(below, blockHeight)
        if (touching.current) stick(below <= AT_BOTTOM)
    }

    const onViewport = (height: number) => {
        measure({ ...metrics.current, viewport: height })
    }

    const onContentHeight = (height: number) => {
        measure({ ...metrics.current, content: height })
        if (stuck.current || heldBlock.current !== null) followNextFrame(shownTranscript.current)
        if (history === 'ready') shownTranscript.current = true
    }

    return {
        scroll,
        scrollOffset,
        endOffset,
        focusRef,
        // Following the end counts as being there, as on the web: the stream outruns the scroll for a
        // moment on every chunk, and the arrow must not blink through it.
        atBottom: following || fold.nearEnd,
        pastBlock: fold.pastBlock,
        // Taller than the screen: only then does a stretch drawn above keep the place of what is on screen.
        overflows,
        blockHeight,
        stick,
        followEnd: () => followEnd(),
        jumpToBlock: () => bringBlockIn(blockHeight, smooth),
        measureBlock,
        blockRef,
        onScroll,
        onDragStart: () => {
            touching.current = true
            heldBlock.current = null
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
