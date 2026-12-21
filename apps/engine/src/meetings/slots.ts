import { meetingSlotsSchema } from '@rerun/contracts'
import { HUB_ROUTES, hubLinked, hubRead } from '../runtime/hub-fetch.js'

// How many calls this machine may sit in at once, as the hub says: the engine does not know the size of
// the machine it runs on. `null` for no limit (a self-hosted install, an engine linked to no hub);
// `unknown` when the hub did not answer.
type MeetingSlotsAnswer = number | null | 'unknown'

const FRESH_MS = 60_000

let cached: { at: number; slots: number | null } | null = null

export async function meetingSlots(now: () => number = Date.now): Promise<MeetingSlotsAnswer> {
    if (!hubLinked()) return null
    if (cached && now() - cached.at < FRESH_MS) return cached.slots
    try {
        const read = await hubRead(HUB_ROUTES.meetings, { method: 'GET' }, { timeoutMs: 10_000 }, async res => (res.ok ? meetingSlotsSchema.parse(await res.json()).slots : 'unknown' as const))
        if (!read || read.value === 'unknown') return 'unknown'
        cached = { at: now(), slots: read.value }
        return read.value
    } catch {
        return 'unknown'
    }
}

