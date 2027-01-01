import { router } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { Gesture } from 'react-native-gesture-handler'
import { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import * as Haptics from '@/lib/haptics'
import { MOTION } from '@/theme/motion'

import { NEW_THREAD, threadHref } from '../threads/thread-navigation'
import { AT_BOTTOM, BLUR_ABOVE_FOOTER } from '../useThreadScroll'

// How far the thread is pulled past its last message, in points, for the cue to be full. iOS's rubber
// band gives this much only to a finger moved about twice as far: a bounce never comes close.
export const PULL_TO_OPEN = 110
// Scrolled this close to its last message, the thread is at its end and a pull may start.
const END_REACH = AT_BOTTOM + BLUR_ABOVE_FOOTER
// The scroll events come every 64 ms: the cue slides between two of them instead of jumping.
const BETWEEN_EVENTS = { duration: 64, easing: Easing.linear }
const SETTLE = { duration: MOTION.base }
// Android has no rubber band: the finger's distance is damped the way iOS damps it.
const RUBBER = 0.55
const RUBBER_SPAN = 800
// Under Android's own touch slop (8 dp): past it, a thread long enough to scroll takes the drag for
// itself, and a slow pull would never reach the pan.
const ANDROID_SLOP = 4
const IOS = Platform.OS === 'ios'

function rubberBand(distance: number) {
    'worklet'
    if (distance <= 0) return 0
    return (1 - 1 / ((distance * RUBBER) / RUBBER_SPAN + 1)) * RUBBER_SPAN
}

function fullHaptic() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
}

type PullOptions = {
    // False on a new empty conversation, while its history loads, during a run and while a card waits.
    enabled: boolean
    agentId: string
    // Over General the new conversation is pushed, as New does in the Conversations panel; over a
    // thread it takes the thread's place.
    overGeneral: boolean
}

/**
 * Pulling the thread up past its last message opens a new conversation, once the cue under it is full.
 * Only a finger counts: a drag that started at the end of the thread. A fling that lands on the end
 * never arms it. iOS reads how far its own bounce went (`overscroll`, from the scroll events); Android,
 * which has no bounce, follows the finger and lifts the thread itself (`lift`).
 */
export function usePullForNewThread({ enabled, agentId, overGeneral }: PullOptions) {
    const progress = useSharedValue(0)
    const lift = useSharedValue(0)
    const atEnd = useSharedValue(true)
    const allowed = useSharedValue(enabled)
    const full = useSharedValue(false)
    const touchStart = useSharedValue({ x: 0, y: 0 })
    // How far iOS was pulled, and whether a finger is pulling, kept on the JS thread: a shared value written
    // there still reads its former value until the UI thread has taken the write. The release would play
    // the haptic of a full pull twice, and the bounce after it would fill the cue again and leave it shown.
    const pulled = useRef(0)
    const armed = useRef(false)

    useEffect(() => {
        allowed.set(enabled)
    }, [allowed, enabled])

    const onOpen = () => {
        const href = threadHref(agentId, NEW_THREAD)
        if (overGeneral) router.push(href)
        else router.replace(href)
    }

    const reach = (value: number) => {
        'worklet'
        const isFull = value >= 1
        if (full.value === isFull) return
        full.value = isFull
        if (isFull) runOnJS(fullHaptic)()
    }
    const letGo = (open: boolean) => {
        'worklet'
        full.value = false
        lift.set(withTiming(0, SETTLE))
        progress.set(withTiming(0, SETTLE))
        if (open) runOnJS(onOpen)()
    }

    // The ScrollView's own events, given how far it stands past its last message.
    const scroll = {
        onScroll: (overscroll: number) => {
            atEnd.value = overscroll >= -END_REACH
            if (!armed.current) return
            const value = Math.max(0, overscroll) / PULL_TO_OPEN
            pulled.current = value
            progress.set(withTiming(value, BETWEEN_EVENTS))
            reach(value)
        },
        onDragStart: (overscroll: number) => {
            pulled.current = 0
            armed.current = IOS && allowed.value && overscroll >= -END_REACH
        },
        // Judged where the finger lets go: the last scroll event may be 64 ms old, and a quick pull still had
        // some way to go.
        onDragEnd: (overscroll: number) => {
            if (!armed.current) return
            armed.current = false
            const opens = overscroll >= PULL_TO_OPEN
            if (opens && pulled.current < 1) fullHaptic()
            letGo(opens)
            pulled.current = 0
        },
    }

    const androidPan = Gesture.Pan()
        .enabled(!IOS)
        .manualActivation(true)
        .onTouchesDown((event, manager) => {
            const touch = event.allTouches[0]
            if (!allowed.value || !atEnd.value || !touch) return manager.fail()
            touchStart.value = { x: touch.absoluteX, y: touch.absoluteY }
        })
        // The first moves decide: up at the end of the thread is a pull, anything else stays the scroll's
        // or a swipe to reply.
        .onTouchesMove((event, manager) => {
            const touch = event.allTouches[0]
            if (!touch) return
            const up = touchStart.value.y - touch.absoluteY
            const across = Math.abs(touch.absoluteX - touchStart.value.x)
            if (up < -ANDROID_SLOP || (across > ANDROID_SLOP && across > Math.abs(up))) manager.fail()
            else if (up > ANDROID_SLOP && up > across) manager.activate()
        })
        .onUpdate(event => {
            const pulled = rubberBand(-event.translationY)
            lift.set(pulled)
            progress.set(pulled / PULL_TO_OPEN)
            reach(pulled / PULL_TO_OPEN)
        })
        .onFinalize(() => letGo(full.value))

    const liftedStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }))

    return { progress, scroll, androidPan, liftedStyle }
}
