import { setTimeout as sleep } from 'node:timers/promises'
import { humanDriving } from './session.js'

// One screen per agent and runs of one agent can overlap (a chat, a schedule, a call from another
// coworker): the first to touch the screen keeps it until it ends, and the others wait their turn.
const screenOwners = new Map<string, object>()
const screenWaiters = new Map<string, Set<() => void>>()
// Covers a whole scheduled run (one to three minutes), well inside the CLIs' one-hour tool timeout.
const SCREEN_WAIT_MS = 5 * 60_000
// A person who clicks once in the screen pauses the agent; only one who stays on it sends it away.
const HANDS_OFF_WAIT_MS = 30_000
const HANDS_OFF_POLL_MS = 500

export const SCREEN_TAKEN = 'Another run of this coworker is using the screen right now. Carry on without it, or tell the user to retry once that run is over.'
export const RUN_OVER = 'This run is over: its hands are off the screen.'
export const HUMAN_DRIVING = 'The user is driving your screen right now, so your hands are off it. Wait for them: say what you were about to do and end your turn, or carry on with work that needs no screen.'

function freeScreen(agentId: string): void {
    screenOwners.delete(agentId)
    for (const wake of screenWaiters.get(agentId) ?? []) wake()
}

// True when the screen was released, false when the wait ran out first.
async function waitForScreen(agentId: string, remainingMs: number, signal: AbortSignal | undefined): Promise<boolean> {
    const released = new AbortController()
    const wake = () => released.abort()
    const waiters = screenWaiters.get(agentId) ?? new Set()
    waiters.add(wake)
    screenWaiters.set(agentId, waiters)
    try {
        await sleep(remainingMs, undefined, { signal: signal ? AbortSignal.any([signal, released.signal]) : released.signal })
        return false
    } catch (err) {
        if (signal?.aborted || !released.signal.aborted) throw err
        return true
    } finally {
        waiters.delete(wake)
        if (!waiters.size) screenWaiters.delete(agentId)
    }
}

// The screens a person has for themselves, to show their coworker a task.
const lent = new Map<string, object>()
export const screenIsLent = (agentId: string): boolean => lent.has(agentId)

// Null while a run has its hands on the screen: it is not taken from it halfway.
export function lendScreen(agentId: string): (() => void) | null {
    if (screenOwners.has(agentId)) return null
    const person = {}
    screenOwners.set(agentId, person)
    lent.set(agentId, person)
    return () => {
        if (lent.get(agentId) !== person) return
        lent.delete(agentId)
        freeScreen(agentId)
    }
}

export const screenInUse = (agentId: string): boolean => screenOwners.has(agentId)
export const agentsOnScreen = (): string[] => [...screenOwners.keys()].filter(agentId => !screenIsLent(agentId))

type ScreenTurn = { signal?: AbortSignal; isOver?: () => boolean; onTaken: (free: () => void) => void }

// The check and the claim run with no await between them, so two runs woken by the same release cannot both
// take the screen. `onTaken` hears it once per owner, with what gives the screen back.
export async function takeScreen(agentId: string, owner: object, { signal, isOver = () => false, onTaken }: ScreenTurn): Promise<boolean> {
    const deadline = Date.now() + SCREEN_WAIT_MS
    for (;;) {
        if (isOver()) return false
        const current = screenOwners.get(agentId)
        if (current === owner) return true
        if (!current) {
            screenOwners.set(agentId, owner)
            onTaken(() => {
                if (screenOwners.get(agentId) === owner) freeScreen(agentId)
            })
            return true
        }
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 0 || !(await waitForScreen(agentId, remainingMs, signal))) return false
    }
}

// What a holder takes goes back when it lets go. Nothing calls its `release` a second time: what a call still
// in flight takes after it goes back at once.
export const holdUntilOver =
    (releases: Array<() => void>, isOver: () => boolean) =>
    (...holds: Array<() => void>): void => {
        if (isOver()) for (const release of holds) release()
        else releases.push(...holds)
    }

export async function handsFree(agentId: string, signal: AbortSignal | undefined): Promise<boolean> {
    for (let waited = 0; screenIsLent(agentId) || humanDriving(agentId); waited += HANDS_OFF_POLL_MS) {
        if (waited >= HANDS_OFF_WAIT_MS || screenIsLent(agentId)) return false
        await sleep(HANDS_OFF_POLL_MS, undefined, { signal })
    }
    return true
}
