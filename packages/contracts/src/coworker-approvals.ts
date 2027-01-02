import type { RemoteAccessMode, RemoteComputerSettings, RemoteCoworkerApproval } from './remote-computer.js'
import { DAY_MS } from './durations.js'

export const APPROVAL_DURATIONS = ['none', 'hour', 'tonight', 'week'] as const
export type ApprovalDuration = (typeof APPROVAL_DURATIONS)[number]

// The same for Admin commands, from the shortest loan to the one that lasts until it is taken back.
export const ADMIN_DURATIONS: readonly ApprovalDuration[] = ['hour', 'tonight', 'week', 'none']

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
// "Until tonight" ends at 23:59 in the time zone of whoever picks it.
export function expiryOf(duration: ApprovalDuration, now: Date = new Date()): string | null {
    if (duration === 'none') return null
    if (duration === 'hour') return new Date(now.getTime() + HOUR_MS).toISOString()
    if (duration === 'week') return new Date(now.getTime() + 7 * DAY_MS).toISOString()
    const tonight = new Date(now)
    tonight.setHours(23, 59, 59, 999)
    return tonight.toISOString()
}

export function isLive(expiresAt: string | null, now: Date = new Date()): boolean {
    return expiresAt === null || new Date(expiresAt).getTime() > now.getTime()
}

// The mode a coworker has of its own on a computer right now, null when it follows the computer's.
export function liveApproval(settings: Pick<RemoteComputerSettings, 'coworkers'>, agentId: string, now: Date = new Date()): RemoteCoworkerApproval | null {
    const approval = settings.coworkers.find(entry => entry.agentId === agentId)
    return approval && isLive(approval.expiresAt, now) ? approval : null
}

// A coworker just listed gets the other end of the computer's mode: Full access, or Ask every time
// on a computer already in Full access. Until changed.
export function newApproval(agentId: string, computerMode: RemoteAccessMode): RemoteCoworkerApproval {
    return { agentId, mode: computerMode === 'full' ? 'ask' : 'full', expiresAt: null }
}

// An entry of "Always asks" is a folder when it reads like a path, a program by its name otherwise.
export const isFolderRule = (entry: string) => entry.includes('/') || entry.includes('\\') || entry.startsWith('~')

// What is left before an end, rounded up so "For 1 hour" reads 1h at once, for an app with no
// Intl.RelativeTimeFormat (Hermes).
export function timeLeft(expiresAt: string, now: Date = new Date()): { unit: 'minute' | 'hour' | 'day'; count: number } {
    const diff = Math.max(0, new Date(expiresAt).getTime() - now.getTime())
    const minutes = Math.max(1, Math.ceil(diff / MINUTE_MS))
    if (minutes < 60) return { unit: 'minute', count: minutes }
    const hours = Math.ceil(diff / HOUR_MS)
    if (hours < 24) return { unit: 'hour', count: hours }
    return { unit: 'day', count: Math.ceil(diff / DAY_MS) }
}
