import { checkinTriageResponseSchema, type CheckinDigest } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubRead } from '../runtime/hub-fetch.js'

const FETCH_TIMEOUT_MS = 10_000

// The hub weighs a digest the rules could not settle. Any failure (an older hub with no such route,
// no model key, a timeout) reads as no: the rules alone decide, and in the grey zone they wait.
export async function askTriage(digest: CheckinDigest): Promise<boolean> {
    try {
        const answer = await hubRead(HUB_ROUTES.checkinTriage, { method: 'POST', body: JSON.stringify({ digest }) }, { timeoutMs: FETCH_TIMEOUT_MS }, async res => {
            if (!res.ok) throw new Error(`hub answered ${res.status}`)
            return checkinTriageResponseSchema.parse(await res.json()).checkin
        })
        return answer?.value ?? false
    } catch (err) {
        logger.warn({ err: String(err) }, 'check-in triage unavailable, the rules decide alone')
        return false
    }
}
