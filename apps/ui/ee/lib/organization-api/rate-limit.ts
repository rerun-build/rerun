import 'server-only'

import { minuteWindow } from '@/lib/rate-limit/window'

// Calls a key may make per minute: enough for a script that provisions its clients one after the
// other, not for a loop gone wrong.
export const CALLS_PER_MINUTE = 120

const calls = minuteWindow(CALLS_PER_MINUTE)

// Null while the key may call, else the seconds until it may again.
export function retryAfterSeconds(keyId: string, now = Date.now()): number | null {
    return calls.retryAfterSeconds(keyId, now)
}

export function forgetRateWindows(): void {
    calls.forget()
}
