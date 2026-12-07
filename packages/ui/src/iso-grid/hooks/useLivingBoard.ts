'use client'

import { useEffect, useRef, useState } from 'react'
import type { AgentStatus } from '../presets'
import { usePrefersReducedMotion } from '../../motion'

// Makes a read-only board beat. One scheduler PER AGENT, not one for the whole board: a global beat would
// move agents in turn, which reads as a rotation. Here each one draws its own status and its own dwell
// time, so changes overlap and the board looks like several agents working in parallel.

// Error and switched-off are excluded: the board is there to make people want the template, not to
// announce that it breaks down.
type LivingStatus = Extract<AgentStatus, 'working' | 'waiting_human' | 'idle'>

// An agent's first beat comes after it has landed, never during its fall.
const WAKE_AFTER_LANDING = 250
const WAKE_SPREAD = 600

const rand = (min: number, max: number) => min + Math.random() * (max - min)
const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)]

// Weighted draw: the board should mostly show agents at work. `waiting_human` stays rare (it is a call
// for help, not a cruising state) and `idle` is just a breath between two tasks. A `working → working`
// is not a no-op: it redraws the agent's hot cable, which tells that it moved to another tool without
// flashing the tile's colour.
function nextStatus(current: LivingStatus): LivingStatus {
    const roll = Math.random()
    if (current === 'idle') return roll < 0.8 ? 'working' : 'waiting_human'
    if (current === 'waiting_human') return 'working'
    if (roll < 0.45) return 'working'
    return roll < 0.8 ? 'idle' : 'waiting_human'
}

// Drawn at every transition rather than fixed per status: two agents never stay in phase.
function dwell(status: LivingStatus, repeated: boolean) {
    if (status === 'idle') return rand(700, 1_800)
    if (status === 'waiting_human') return rand(1_400, 2_600)
    return repeated ? rand(900, 1_800) : rand(2_200, 4_200)
}

type LivingBoard = {
    statuses: Record<string, LivingStatus>
    // Each agent's current-carrying cable, null when it is not working. Keyed by agent, not global:
    // several currents flow at once.
    hotLinks: Record<string, string | null>
}

const RESTING: LivingBoard = { statuses: {}, hotLinks: {} }

export function useLivingBoard({
    agentKeys,
    linkIdsByAgent,
    startDelays,
    enabled,
    paused,
}: {
    agentKeys: string[]
    linkIdsByAgent: Map<string, string[]>
    // When each agent lands (ms since mount), so it does not animate in mid-air.
    startDelays: Map<string, number>
    enabled: boolean
    // Board nobody sees: beats stop but the state stays, and resuming restarts from the frozen statuses
    // instead of making the board fall again.
    paused: boolean
}): LivingBoard {
    const [board, setBoard] = useState<LivingBoard>(RESTING)
    const boardRef = useRef(board)
    boardRef.current = board
    const reducedMotion = usePrefersReducedMotion()

    // These inputs change identity on every parent render while their content is fixed for the board's
    // lifetime: reading them through refs avoids restarting the schedulers on every beat.
    const agentKeysRef = useRef(agentKeys)
    const linksRef = useRef(linkIdsByAgent)
    const startDelaysRef = useRef(startDelays)
    agentKeysRef.current = agentKeys
    linksRef.current = linkIdsByAgent
    startDelaysRef.current = startDelays

    const running = enabled && !reducedMotion && agentKeys.length > 0
    // Serialized, otherwise the list changes identity on every render and the effect would loop.
    const keys = agentKeys.join(',')

    useEffect(() => {
        if (!running) {
            setBoard(RESTING)
            return
        }
        if (paused) return

        // One pending timer per agent, replaced on every beat.
        const timers = new Map<string, ReturnType<typeof setTimeout>>()

        const beat = (key: string, current: LivingStatus) => {
            const status = nextStatus(current)
            const links = status === 'working' ? (linksRef.current.get(key) ?? []) : []
            setBoard(previous => ({
                statuses: { ...previous.statuses, [key]: status },
                hotLinks: { ...previous.hotLinks, [key]: links.length > 0 ? pick(links) : null },
            }))
            timers.set(key, setTimeout(() => beat(key, status), dwell(status, status === current)))
        }

        for (const key of agentKeysRef.current) {
            const frozen = boardRef.current.statuses[key]
            if (frozen) {
                timers.set(key, setTimeout(() => beat(key, frozen), dwell(frozen, false)))
                continue
            }
            const wake = (startDelaysRef.current.get(key) ?? 0) + WAKE_AFTER_LANDING + Math.random() * WAKE_SPREAD
            timers.set(key, setTimeout(() => beat(key, 'idle'), wake))
        }

        return () => {
            for (const timer of timers.values()) clearTimeout(timer)
        }
    }, [running, paused, keys])

    return running ? board : RESTING
}
