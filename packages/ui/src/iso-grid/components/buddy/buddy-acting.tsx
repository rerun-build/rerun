'use client'

import { TOOL_GESTURES, type CoworkerAct } from '@rerun/contracts'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { cssBezier, DURATION, EASE, usePrefersReducedMotion } from '../../../motion'
import { hashUnit } from '../../iso'
import type { BuddyEyes, BuddyMood, BuddyMouth } from '../../types'
import { keepsFrame } from './BuddyFace'

export type BuddyAct = CoworkerAct

const ACT_OF_MOOD: Record<BuddyMood, BuddyAct> = { idle: 'rest', working: 'working', waiting: 'waiting', error: 'error', asleep: 'asleep' }

export function buddyActOfMood(mood: BuddyMood): BuddyAct {
    return ACT_OF_MOOD[mood]
}

const BUSY: ReadonlySet<BuddyAct> = new Set(['thinking', 'working', ...TOOL_GESTURES])

export function buddyMoodOfAct(act: BuddyAct): BuddyMood {
    if (BUSY.has(act)) return 'working'
    return act === 'waiting' || act === 'error' || act === 'asleep' ? act : 'idle'
}

const DONE_MS = 1800

// What makes a coworker seen finishing: a status going straight from work to rest (`after-work`), or
// only `done` asked for outright (`asked`), by a chat that knows whether the run ended on an answer.
export type BuddyCheers = 'after-work' | 'asked'

// `done` plays once, then the coworker rests.
export function usePlayedAct(act: BuddyAct, cheers: BuddyCheers = 'after-work'): BuddyAct {
    const [last, setLast] = useState(act)
    const [finishing, setFinishing] = useState(act === 'done')
    if (act !== last) {
        setLast(act)
        setFinishing(act === 'done' || (cheers === 'after-work' && BUSY.has(last) && act === 'rest'))
    }
    useEffect(() => {
        if (!finishing) return
        const timer = setTimeout(() => setFinishing(false), DONE_MS)
        return () => clearTimeout(timer)
    }, [finishing])
    return finishing ? 'done' : act === 'done' ? 'rest' : act
}

export type ActedFace = { eyes: BuddyEyes; mouth: BuddyMouth; mood: BuddyMood }

export function faceOfAct(act: BuddyAct, eyes: BuddyEyes, mouth: BuddyMouth): ActedFace {
    if (act === 'error' || act === 'asleep' || act === 'waiting') return { eyes, mouth, mood: act }
    if (act === 'done') return { eyes: keepsFrame(eyes) ? eyes : 'happy', mouth: mouth === 'none' ? 'smile' : mouth, mood: 'idle' }
    return { eyes, mouth, mood: 'idle' }
}

// When its acts start in its cycle, so its hand and what it holds keep time with its body.
export function buddyActDelay(id: string): string {
    return `${(hashUnit(id, 13) * 0.9).toFixed(2)}s`
}

const LIDS_MS = DURATION.micro * 1000

// The eyes change shape behind a blink: the lids fall on the old ones and rise on the new.
export function useFaceBehindBlink(face: ActedFace): { face: ActedFace; shut: boolean } {
    const [shown, setShown] = useState(face)
    const { eyes, mouth, mood } = face
    const shut = shown.eyes !== eyes || shown.mouth !== mouth || shown.mood !== mood
    useEffect(() => {
        if (!shut) return
        const timer = setTimeout(() => setShown({ eyes, mouth, mood }), LIDS_MS)
        return () => clearTimeout(timer)
    }, [shut, eyes, mouth, mood])
    return { face: shown, shut }
}

const SETTLE_TIMING: KeyframeAnimationOptions = { duration: DURATION.base * 1000, easing: cssBezier(EASE.standard) }

// A CSS animation starts from its own first frame, wherever the last one left the buddy. The act is
// written here, out of React's hands, so each moving part is carried from the pose it held to the first
// one of what it plays next.
export function useActAttribute(ref: RefObject<HTMLElement | null>, act: BuddyAct | null) {
    const reducedMotion = usePrefersReducedMotion()
    const first = useRef(true)
    useLayoutEffect(() => {
        const stage = ref.current
        if (!stage) return
        const parts = first.current || reducedMotion ? [] : [...stage.querySelectorAll('[data-buddy-part]')]
        first.current = false
        const held = parts.map(part => getComputedStyle(part).transform)
        if (act) stage.dataset.buddyAct = act
        else delete stage.dataset.buddyAct
        parts.forEach((part, i) => {
            const next = getComputedStyle(part).transform
            if (held[i] !== next) part.animate([{ transform: held[i] }, { transform: next }], SETTLE_TIMING)
        })
    }, [ref, act, reducedMotion])
}
