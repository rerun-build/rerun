import 'server-only'
import { reportBestEffortFailure } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// One try against every scope at once, counted in `published_gate_attempts`: false once any of them
// has had `max` tries in its window.
export async function claimAttempt(scopes: string[], max: number, windowSeconds: number): Promise<boolean> {
    const { data, error } = await createServiceRoleClient().rpc('claim_published_gate_attempt', { p_scopes: scopes, p_max: max, p_window_seconds: windowSeconds })
    if (error) throw new Error(`Attempt limit check failed: ${error.message}`)
    return data === true
}

// The same try against one scope, answered with the seconds left before the next one: null when it
// is accepted. A window opens on its first try and a refusal does not push it back.
export async function claimOrWait(scope: string, max: number, windowSeconds: number): Promise<number | null> {
    if (await claimAttempt([scope], max, windowSeconds)) return null
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'published_gate_attempts', ['window_started_at'] as const, { scope })
    if (error) {
        reportBestEffortFailure(error, 'attempt window not read back, whole window announced')
        return windowSeconds
    }
    if (!data) return 1
    const elapsedSeconds = (Date.now() - Date.parse(data.window_started_at)) / 1000
    return Math.min(Math.max(Math.ceil(windowSeconds - elapsedSeconds), 1), windowSeconds)
}
