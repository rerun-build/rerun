// Connections whose provider turned the credential away: a refresh token it no longer honours, or a
// run answered with a 401. The token is still on disk, so `connected` alone keeps reading "Ready"
// while every run fails. Kept in memory like plan-limits.ts: after a restart, the next run that
// fails raises it again, so nothing here is worth a file a restored data-dir would have to carry.
// `at`: when it was last turned away. `announced`: the hub already heard a backup took over from it.
// `suspended`: the provider turned the account off, until a new sign-in or a run that goes through.
// `planEnded`: the sign-in works, the plan behind it ended or is unpaid.
// `renewalRefused`: the sign-in is over, while the access token it last gave still works for hours.
type Rejection = { at: number; announced: boolean; suspended: boolean; planEnded: boolean; renewalRefused: boolean }
const rejected = new Map<string, Rejection>()

// A backup serves a signed-out account's runs: one of them tries the account again this often, since
// nothing else would bring it back when it signs in again outside Rerun (a key turned on again).
export const SIGNED_OUT_RETRY_MS = 30 * 60_000

export function recordCredentialRejected(connectionId: string, now = Date.now(), { suspended = false, planEnded = false, renewalRefused = false } = {}): void {
    const known = rejected.get(connectionId)
    rejected.set(connectionId, { at: now, announced: known?.announced ?? false, suspended: suspended || (known?.suspended ?? false), planEnded, renewalRefused: renewalRefused || (known?.renewalRefused ?? false) })
}

export function isCredentialRejected(connectionId: string): boolean {
    return rejected.has(connectionId)
}

export function isAccountSuspended(connectionId: string): boolean {
    return rejected.get(connectionId)?.suspended ?? false
}

export function isPlanEnded(connectionId: string): boolean {
    return rejected.get(connectionId)?.planEnded ?? false
}

export function forgetCredentialRejected(connectionId: string): void {
    rejected.delete(connectionId)
}

// A run that goes through clears what a run was refused for, never a sign-in its provider no longer
// renews: that run went out on the last access token, and the next ones fail once it lapses.
export function forgetRejectionAfterRun(connectionId: string): void {
    if (!rejected.get(connectionId)?.renewalRefused) rejected.delete(connectionId)
}

// Whether this run tries the account again: the first to ask once the delay is over, alone. Never a
// suspended one while a backup serves its runs. With no backup, every run still goes to it.
export function claimCredentialRetry(connectionId: string, now = Date.now()): boolean {
    const entry = rejected.get(connectionId)
    if (!entry || entry.suspended || now - entry.at < SIGNED_OUT_RETRY_MS) return false
    entry.at = now
    return true
}

// Whether the hub still has to hear of it: once per sign-out.
export function claimSignedOutAnnouncement(connectionId: string): boolean {
    const entry = rejected.get(connectionId)
    if (!entry || entry.announced) return false
    entry.announced = true
    return true
}
