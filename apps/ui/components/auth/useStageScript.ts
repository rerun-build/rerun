'use client'

import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useEffect, useState } from 'react'

import type { StageFrame, StageScript, StageStatus } from './auth-stage-board'

// The auth backdrop player. It decides nothing: auth-stage-board already compiled the scenario into
// timestamped frames, this hook replays them and loops. That is what sets this backdrop apart from
// the previous version, where each agent drew its next status at random: tiles did change, but
// nothing was followable, an agent lit up for no reason while its neighbour went dark. A written
// scenario reads like a team at work.
//
// Two rules hold the playback, and both come from the background tab.
//
// The player never advances by accumulating delays: it reads the scenario clock and deduces the
// whole frame from it. A stretched setTimeout therefore shifts nothing, and a late frame does not
// replay the previous ones one by one: that catch-up is what made the whole board blink at once
// when returning to the tab.
//
// And the scenario clock is not the wall clock: it stops with the tab and resumes where it was. A
// backdrop exists to be watched; one that ran in the void for ten minutes has nothing to tell about
// the time nobody was there, and resuming it in place avoids the frame jump a resync on real time
// would force.

export type StagePlayback = {
    statuses: Record<string, StageStatus>
    // The links lit by each agent, empty when it is not working. Indexed per agent and not global:
    // several exchanges happen at once, and an agent in full collaboration holds both the call to
    // its tool and the beam to its partner.
    hotLinks: Record<string, string[]>
}

const RESTING: StagePlayback = { statuses: {}, hotLinks: {} }

// The backdrop frame at a given instant of the scenario, counted from its first beat. A frame is
// only a delta: an agent's status is the one the last frame touching it gave it. Past the first
// round, the previous cycle therefore counts too, hence the full pass before the prefix: the cycle
// being replayed identically, a single round is enough to carry the whole past.
export function stagePlaybackAt(script: StageScript, time: number): StagePlayback {
    if (script.frames.length === 0 || time < 0) return RESTING

    const statuses: Record<string, StageStatus> = {}
    const hotLinks: Record<string, string[]> = {}

    const apply = (frame: StageFrame) => {
        for (const change of frame.changes) {
            if (change.status !== undefined) statuses[change.agent] = change.status
            if (change.links !== undefined) hotLinks[change.agent] = change.links
        }
    }

    const phase = time % script.period
    if (time >= script.period) for (const frame of script.frames) apply(frame)
    for (const frame of script.frames) {
        if (frame.at > phase) break
        apply(frame)
    }

    return { statuses, hotLinks }
}

// The time left before the next frame, so the only wake-up worth setting.
export function msToNextFrame(script: StageScript, time: number): number {
    const first = script.frames[0]
    if (!first) return script.period
    if (time < 0) return first.at - time

    const phase = time % script.period
    const next = script.frames.find(frame => frame.at > phase)
    return next ? next.at - phase : script.period - phase + first.at
}

function sameLinks(a: string[] | undefined, b: string[] | undefined) {
    if (a === b) return true
    if (!a || !b || a.length !== b.length) return false
    return a.every((link, index) => link === b[index])
}

// Two identical frames are worth one render: a tab returning on the same second of the scenario
// must not rebuild the board's links for nothing.
function samePlayback(a: StagePlayback, b: StagePlayback) {
    const agents = new Set([...Object.keys(a.statuses), ...Object.keys(b.statuses), ...Object.keys(a.hotLinks), ...Object.keys(b.hotLinks)])
    for (const agent of agents) {
        if (a.statuses[agent] !== b.statuses[agent]) return false
        if (!sameLinks(a.hotLinks[agent], b.hotLinks[agent])) return false
    }
    return true
}

export function useStageScript({ script, enabled }: { script: StageScript; enabled: boolean }): StagePlayback {
    const [playback, setPlayback] = useState<StagePlayback>(RESTING)
    const reducedMotion = usePrefersReducedMotion()

    const running = enabled && !reducedMotion && script.frames.length > 0

    useEffect(() => {
        if (!running) return

        // The backdrop finishes landing before the scenario starts: the clock starts negative.
        let played = -script.startAt
        let resumedAt = Date.now()
        let paused = document.visibilityState === 'hidden'
        let timer: ReturnType<typeof setTimeout> | undefined

        const scriptTime = () => (paused ? played : played + (Date.now() - resumedAt))

        const play = () => {
            const time = scriptTime()
            const next = stagePlaybackAt(script, time)
            setPlayback(previous => (samePlayback(previous, next) ? previous : next))
            timer = setTimeout(play, Math.max(16, msToNextFrame(script, time)))
        }

        const onVisibility = () => {
            const hidden = document.visibilityState === 'hidden'
            if (hidden === paused) return
            if (hidden) {
                played = played + (Date.now() - resumedAt)
                paused = true
                clearTimeout(timer)
                return
            }
            paused = false
            resumedAt = Date.now()
            play()
        }

        if (!paused) play()
        document.addEventListener('visibilitychange', onVisibility)

        return () => {
            clearTimeout(timer)
            document.removeEventListener('visibilitychange', onVisibility)
        }
    }, [running, script])

    // The resting backdrop is rendered without a setState: the state kept here is only the last
    // frame played, it need not be reset to be ignored.
    return running ? playback : RESTING
}
