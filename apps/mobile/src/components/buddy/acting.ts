import { type CoworkerAct, type ToolGesture } from '@rerun/contracts'
import { I18nManager } from 'react-native'
import { useAnimatedStyle } from 'react-native-reanimated'

import type { BuddyMood } from './look'
import { useBuddyClock } from './motion'

// How a coworker is seen doing something, the web's keyframes (packages/ui/src/iso-grid/acting.css and
// acting-tools.css) read off the one clock of the buddies: its gaze, its body and the object it holds
// play on one period, so its eyes stay on what its hands do.
//
// Each list holds one value per moment of `at`, the shares of the period. `x` and `y` are shares of what
// moves: the coworker's square for its gaze and its body, the object's for the object.
export type Track = {
    period: number
    at: number[]
    x?: number[]
    y?: number[]
    rotate?: number[]
    scaleX?: number[]
    scaleY?: number[]
    opacity?: number[]
    // `hold` jumps from a value to the next, as a caret does.
    pace?: 'eased' | 'even' | 'hold'
}

type Acting = { gaze?: Track; figure?: Track }

const WRITING_SECONDS = 2.4
const READING_SECONDS = 4.2
const SEARCHING_SECONDS = 3.2
const RUNNING_SECONDS = 2
const CLICKING_SECONDS = 2.2
const SENDING_SECONDS = 2.6
const USING_SECONDS = 2.4

const ACTING: Partial<Record<CoworkerAct, Acting>> = {
    thinking: {
        gaze: { period: 4.6, at: [0, 0.06, 0.18, 0.44, 0.56, 0.86, 1], x: [0, 0, -0.09, -0.09, 0.09, 0.09, 0], y: [0, 0, -0.04, -0.04, -0.04, -0.04, 0] },
        figure: { period: 4, at: [0, 0.25, 0.75, 1], rotate: [0, -3.5, 3.5, 0] },
    },
    working: {
        gaze: { period: 2.8, at: [0, 0.06, 0.16, 0.28, 0.38, 0.5, 0.6, 0.8, 0.96, 1], x: [-0.11, -0.11, -0.04, -0.04, 0.04, 0.04, 0.11, 0.11, -0.11, -0.11] },
        figure: { period: 1.2, at: [0, 0.16, 0.34, 0.52, 0.82, 1], scaleX: [1, 1.05, 0.98, 1.04, 1, 1], scaleY: [1, 0.9, 1.05, 0.93, 1, 1] },
    },
    writing: {
        gaze: { period: WRITING_SECONDS, at: [0, 0.04, 0.6, 0.76, 1], x: [0.02, 0.02, 0.07, 0.05, 0.02], y: [0.04, 0.04, 0.04, 0.01, 0.04] },
        figure: { period: WRITING_SECONDS, at: [0, 0.6, 0.76, 1], y: [0, 0, -0.02, 0], rotate: [2, 4, 2, 2] },
    },
    reading: {
        gaze: { period: READING_SECONDS, at: [0, 0.06, 0.32, 0.36, 0.42, 0.46, 0.72, 0.8, 1], x: [0.01, 0.01, 0.07, 0.07, 0.01, 0.01, 0.07, 0.07, 0.01], y: [0.02, 0.02, 0.02, 0.02, 0.05, 0.05, 0.05, 0.05, 0.02] },
        figure: { period: READING_SECONDS, at: [0, 0.5, 1], y: [0, 0.01, 0], rotate: [1.5, 3, 1.5] },
    },
    searching: {
        gaze: { period: SEARCHING_SECONDS, at: [0, 0.24, 0.42, 0.72, 0.86, 1], x: [-0.05, -0.05, 0.05, 0.05, 0, -0.05], y: [0, 0, 0, 0, 0.02, 0] },
        figure: { period: SEARCHING_SECONDS, at: [0, 0.54, 1], rotate: [-3, 3, -3] },
    },
    running: {
        gaze: { period: RUNNING_SECONDS, at: [0, 0.56, 0.74, 0.84, 1], x: [0.04, 0.07, 0.07, 0.05, 0.04], y: [0.04, 0.04, 0.04, 0, 0.04] },
        figure: { period: RUNNING_SECONDS, at: [0, 0.07, 0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.72, 0.8, 0.9, 1], scaleX: [1, 1.04, 1, 1.04, 1, 1.04, 1, 1.04, 1, 0.99, 1.06, 1, 1], scaleY: [1, 0.93, 1, 0.93, 1, 0.93, 1, 0.93, 1, 1.03, 0.88, 1, 1] },
    },
    clicking: {
        gaze: { period: CLICKING_SECONDS, at: [0, 0.34, 0.7, 1], x: [0.08, 0.05, 0.05, 0.08], y: [0.06, 0, 0, 0.06] },
        figure: { period: CLICKING_SECONDS, at: [0, 0.4, 0.46, 0.54, 1], rotate: [1, 1, 1, 1, 1], scaleX: [1, 1, 1.05, 1, 1], scaleY: [1, 1, 0.92, 1, 1] },
    },
    sending: {
        gaze: { period: SENDING_SECONDS, at: [0, 0.26, 0.38, 0.64, 0.82, 1], x: [0.05, 0.05, 0.04, 0.08, 0.08, 0.05], y: [0.01, 0.01, 0.03, -0.08, -0.08, 0.01] },
        figure: { period: SENDING_SECONDS, at: [0, 0.26, 0.38, 0.54, 0.78, 1], rotate: [0, 0, -5, 6, 1, 0], scaleX: [1, 1, 1.03, 0.99, 1, 1], scaleY: [1, 1, 0.94, 1.04, 1, 1] },
    },
    using: {
        gaze: { period: USING_SECONDS, at: [0, 0.12, 0.34, 0.54, 0.76, 1], x: [0.05, 0.05, 0.07, 0.05, 0.07, 0.05], y: [0.03, 0.03, 0, 0.03, 0, 0.03] },
        figure: { period: USING_SECONDS, at: [0, 0.12, 0.34, 0.54, 0.76, 1], rotate: [0, 0, -3, 0, -3, 0], scaleX: [1, 1, 1.03, 1, 1.03, 1], scaleY: [1, 1, 0.95, 1, 0.95, 1] },
    },
    waiting: {
        figure: { period: 2.8, at: [0, 0.46, 0.54, 0.64, 0.74, 0.82, 0.9, 0.96, 1], y: [0, 0, 0, -0.18, 0, -0.07, 0, 0, 0], scaleX: [1, 1, 1.07, 0.97, 1.05, 0.99, 1.02, 1, 1], scaleY: [1, 1, 0.85, 1.05, 0.89, 1.02, 0.96, 1, 1] },
    },
}

export const actingOf = (act: CoworkerAct | undefined): Acting => (act && ACTING[act]) || {}

// By gesture, then by the layer of its object (`COWORKER_TOOLS`).
export const TOOL_TRACKS: Record<ToolGesture, Record<string, Track>> = {
    writing: {
        pencil: { period: WRITING_SECONDS, at: [0, 0.04, 0.12, 0.2, 0.28, 0.36, 0.44, 0.52, 0.6, 0.72, 0.9, 1], x: [0, 0, 0.05, 0.1, 0.16, 0.21, 0.27, 0.33, 0.4, 0.34, 0.04, 0], y: [0, 0, -0.04, 0, -0.04, 0.01, -0.04, 0, 0, -0.14, -0.12, 0], pace: 'even' },
        line: { period: WRITING_SECONDS, at: [0, 0.04, 0.2, 0.36, 0.52, 0.6, 0.8, 0.92, 1], scaleX: [0, 0, 0.25, 0.52, 0.82, 1, 1, 1, 0], opacity: [1, 1, 1, 1, 1, 1, 1, 0, 0], pace: 'even' },
    },
    reading: { leaf: { period: READING_SECONDS, at: [0, 0.78, 0.79, 0.95, 0.96, 1], scaleX: [1, 1, 1, -1, -1, -1], opacity: [0, 0, 1, 1, 0, 0] } },
    searching: { lens: { period: SEARCHING_SECONDS, at: [0, 0.12, 0.24, 0.42, 0.57, 0.72, 0.86, 1], x: [-0.3, -0.27, -0.3, 0.3, 0.27, 0.3, 0, -0.3], y: [0, -0.04, 0, 0, -0.04, 0, 0.1, 0], rotate: [-6, -3, -6, 6, 3, 6, 0, -6] } },
    running: { typed: { period: RUNNING_SECONDS, at: [0, 0.14, 0.28, 0.42, 0.56, 0.82, 1], scaleX: [0.12, 0.3, 0.52, 0.7, 1, 0.12, 0.12], opacity: [1, 1, 1, 1, 1, 0, 0], pace: 'hold' } },
    clicking: {
        cursor: { period: CLICKING_SECONDS, at: [0, 0.34, 0.4, 0.46, 0.54, 0.7, 1], x: [0.18, 0, 0, 0, 0, 0, 0.18], y: [0.16, 0, 0, 0, 0, 0, 0.16], scaleX: [1, 1, 1, 0.84, 1, 1, 1], scaleY: [1, 1, 1, 0.84, 1, 1, 1] },
        ring: { period: CLICKING_SECONDS, at: [0, 0.45, 0.47, 0.68, 1], scaleX: [0.2, 0.2, 0.3, 1.25, 1.25], scaleY: [0.2, 0.2, 0.3, 1.25, 1.25], opacity: [0, 0, 1, 0, 0] },
    },
    sending: { plane: { period: SENDING_SECONDS, at: [0, 0.14, 0.26, 0.38, 0.62, 0.72, 1], x: [-0.14, 0, 0, -0.1, 0.46, 0.66, 0.66], y: [0.14, 0, 0, 0.08, -0.44, -0.62, -0.62], rotate: [0, 0, 0, 4, -4, -6, -6], scaleX: [0.7, 1, 1, 1, 1, 0.8, 0.8], scaleY: [0.7, 1, 1, 1, 1, 0.8, 0.8], opacity: [0, 1, 1, 1, 1, 0, 0] } },
    using: { wrench: { period: USING_SECONDS, at: [0, 0.12, 0.34, 0.4, 0.54, 0.76, 0.84, 1], rotate: [0, 0, -32, -32, 0, -32, -32, 0] } },
}

const DOT_PERIOD = 1.4
const DOT_LAG = 0.18
const DOT: Track = { period: DOT_PERIOD, at: [0, 0.3, 0.6, 1], opacity: [0.25, 1, 0.25, 0.25] }
export const DOTS = [0, 1, 2].map(index => ({ track: DOT, offset: DOT_PERIOD - index * DOT_LAG }))

// The mood its face wears while it acts: only a wait, an error and sleep change its eyes.
export function moodOfAct(act: CoworkerAct): BuddyMood {
    return act === 'waiting' || act === 'error' || act === 'asleep' ? act : 'idle'
}

export function valueAt(track: Pick<Track, 'at' | 'pace'>, values: number[], phase: number): number {
    'worklet'
    const { at, pace = 'eased' } = track
    let next = 1
    while (next < at.length - 1 && phase >= at[next]!) next++
    const from = values[next - 1]!
    if (pace === 'hold') return phase >= at[next]! ? values[next]! : from
    const span = at[next]! - at[next - 1]!
    const share = span === 0 ? 1 : Math.min(1, Math.max(0, (phase - at[next - 1]!) / span))
    return from + (values[next]! - from) * (pace === 'even' ? share : share * share * (3 - 2 * share))
}

const READS = I18nManager.isRTL ? -1 : 1

// The style of a view that plays `track`, `side` being the points its shares are counted on. `offset`: the
// seconds it is ahead, `phase` the share of its period. `mirrored`:
// its sideways moves follow the way the person reads. Without a clock (reduced motion), it stands still.
export function useTrack(track: Track | undefined, side: number, { offset = 0, phase: ahead = 0, mirrored = false }: { offset?: number; phase?: number; mirrored?: boolean } = {}) {
    const ticking = useBuddyClock(track !== undefined)
    const reads = mirrored ? READS : 1
    return useAnimatedStyle(() => {
        if (!ticking || !track) return { opacity: 1, transform: [] }
        const phase = ((ticking.value + offset) / track.period + ahead) % 1
        const read = (values: number[] | undefined, still: number) => {
            'worklet'
            return values ? valueAt(track, values, phase) : still
        }
        return {
            opacity: read(track.opacity, 1),
            transform: [{ translateX: read(track.x, 0) * side * reads }, { translateY: read(track.y, 0) * side }, { rotate: `${read(track.rotate, 0)}deg` }, { scaleX: read(track.scaleX, 1) }, { scaleY: read(track.scaleY, 1) }],
        }
    })
}
