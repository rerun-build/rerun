import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ScrollViewInstance } from 'react-native'
import { scrollTo, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type AnimatedRef, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { EASE_OUT, MOTION } from '@/theme/motion'

import { threadStateOf, type ThreadItem } from './general-threads'

// `end`: where the thread was scrolled to as a row began to change height. `moved`: by how much rows have since.
type FoldPlace = { end: number; moved: number }

// `endOffset`: where the thread is scrolled to while it follows an end below the screen, null otherwise.
export type RowFold = { scrollRef: AnimatedRef<ScrollViewInstance>; place: SharedValue<FoldPlace | null>; endOffset: () => number | null }

export const RowFoldContext = createContext<RowFold | null>(null)

/**
 * The height of a thread's row, from the card of a running one to the plain row and back. The scroll moves
 * in the same frame: left to the pane, which follows its content once it is laid out, the rows below
 * would jump and slide back.
 */
export function useRowHeight(height: number) {
    const { scrollRef, place, endOffset } = useContext(RowFoldContext) ?? {}
    const shown = useSharedValue(height)
    const drawn = useRef(height)
    const smooth = !useReducedMotion()
    useEffect(() => {
        if (drawn.current === height) return
        drawn.current = height
        const end = endOffset?.() ?? null
        place?.set(end === null ? null : { end, moved: 0 })
        // The frames of the fold cancel the pane's own scroll: what came in below meanwhile (the next
        // conversation, a line of a reply) is brought up once the row has settled.
        const followEnd = () => {
            if (endOffset?.() != null) scrollRef?.current?.scrollToEnd({ animated: smooth })
        }
        shown.set(
            withTiming(height, { duration: MOTION.base, easing: EASE_OUT }, settled => {
                if (settled) scheduleOnRN(followEnd)
            })
        )
    }, [height, shown, place, endOffset, scrollRef, smooth])
    useAnimatedReaction(
        () => shown.get(),
        (now, before) => {
            const from = place?.get()
            if (!scrollRef || !place || !from || before === null || now === before) return
            const moved = from.moved + now - before
            place.set({ end: from.end, moved })
            scrollTo(scrollRef, 0, Math.max(0, from.end + moved), false)
        }
    )
    return useAnimatedStyle(() => ({ height: shown.get() }))
}

const SETTLED_AFTER_MS = MOTION.base + 80

/**
 * Whether a row already on screen is on its way between card and row. A layout transition around it would
 * start again at every frame of that height, and shake the rows below: it is left out meanwhile.
 */
export function useRowsFolding({ leading, after }: { leading: ThreadItem[]; after: Map<number, ThreadItem[]> }): boolean {
    const live = useMemo(() => new Map([leading, ...after.values()].flat().map(thread => [thread.id, threadStateOf(thread.status) === 'live'])), [leading, after])
    const [settled, setSettled] = useState(live)
    useEffect(() => {
        const timer = setTimeout(() => setSettled(live), SETTLED_AFTER_MS)
        return () => clearTimeout(timer)
    }, [live])
    return [...live].some(([id, running]) => settled.has(id) && settled.get(id) !== running)
}
