import type { MachineBackup, MachineBackupReading, MachineTransitionReading, MachineTransitionView } from '@rerun/contracts'

// Past this share of the time it took last time, the estimate says nothing any more: "within minutes".
const OVERRUN_SHARE = 1.5
// The bar never fills while the job still runs.
const MAX_PROGRESS = 0.95

export const UNKNOWN_TIME = { minutesLeft: null, progress: null }

// The restart someone asked for, which nothing times.
export const RESTARTING: MachineTransitionReading = { kind: 'restarting', startedAt: null, expectedMs: null }

function timeLeft({ startedAt, expectedMs }: { startedAt: string | null; expectedMs: number | null }, now: Date): Pick<MachineTransitionView, 'minutesLeft' | 'progress'> {
    if (!startedAt || !expectedMs || expectedMs <= 0) return UNKNOWN_TIME
    const elapsedMs = Math.max(0, now.getTime() - new Date(startedAt).getTime())
    if (elapsedMs > expectedMs * OVERRUN_SHARE) return UNKNOWN_TIME
    return { minutesLeft: Math.max(0, expectedMs - elapsedMs) / 60_000, progress: Math.min(MAX_PROGRESS, elapsedMs / expectedMs) }
}

export function transitionView(reading: MachineTransitionReading, now: Date = new Date()): MachineTransitionView {
    return { kind: reading.kind, ...timeLeft(reading, now) }
}

export function backupView(reading: MachineBackupReading, now: Date = new Date()): MachineBackup {
    return { done: reading.done, ...(reading.done ? UNKNOWN_TIME : timeLeft(reading, now)) }
}
