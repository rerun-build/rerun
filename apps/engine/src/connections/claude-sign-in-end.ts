import { CLAUDE_SIGN_IN_ENDS_KEY, isSignInEnding } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { sendNotification } from '../runtime/notify.js'
import { toSummary } from './loader.js'
import { listConnections } from './registry.js'

const CHECK_INTERVAL_MS = 60 * 60_000
// Said again every day until the new sign-in, in case the hub missed one: it emails its admins once.
const ANNOUNCE_AGAIN_MS = 24 * 60 * 60_000

let lastCheckAt = 0
const announcedAt = new Map<string, number>()

export async function announceEndingSignInsIfDue(now = Date.now()): Promise<void> {
    if (now - lastCheckAt < CHECK_INTERVAL_MS) return
    lastCheckAt = now
    try {
        for (const connection of await listConnections()) {
            if (!connection.env[CLAUDE_SIGN_IN_ENDS_KEY] || !isSignInEnding(toSummary(connection), now)) continue
            if (now - (announcedAt.get(connection.id) ?? 0) < ANNOUNCE_AGAIN_MS) continue
            announcedAt.set(connection.id, now)
            void sendNotification({ event: 'box.connection.sign_in_ending', kind: 'info', agentId: null, message: connection.config.provider, metadata: { connectionId: connection.id } })
        }
    } catch (err) {
        logger.warn({ err }, 'checking the sign-ins about to end failed')
    }
}
