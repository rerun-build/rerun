import { errorMessage } from '@rerun/contracts'
import { agyHost } from '../agents/acp/host.js'
import { logger } from '../lib/logger.js'
import { ensureAgyAuth } from './agy-auth.js'
import { recordAgySession } from './agy-account.js'
import { onAgyHomeReplaced, onConnectionDeleting } from './connection-hooks.js'
import type { LoadedConnection } from './types.js'

const STALE_AFTER_MS = 24 * 60 * 60_000

const inFlight = new Map<string, Promise<void>>()
const attemptedAt = new Map<string, number>()

// Read when a connection arrives, before it adopts a default, then once a day: a session opened and
// closed at once, which calls no model. A failed read keeps the last one.
export function refreshAgyModels(connection: LoadedConnection | null): Promise<void> {
    if (!connection || connection.config.provider !== 'antigravity') return Promise.resolve()
    const pending = inFlight.get(connection.id)
    if (pending) return pending
    attemptedAt.set(connection.id, Date.now())
    const task = (async () => {
        await ensureAgyAuth(connection)
        const host = agyHost(connection.id, 'rerun-readonly')
        const session = await host.newSession([], { antigravity: {} })
        recordAgySession(connection.id, session)
        await host.closeSession(session.sessionId)
    })()
        .catch(err => logger.warn({ connection: connection.id, err: errorMessage(err) }, 'antigravity model list read failed'))
        .finally(() => inFlight.delete(connection.id))
    inFlight.set(connection.id, task)
    return task
}

export function refreshStaleAgyModels(connections: LoadedConnection[]): void {
    for (const connection of connections) {
        if (connection.config.provider !== 'antigravity') continue
        if (Date.now() - (attemptedAt.get(connection.id) ?? 0) < STALE_AFTER_MS) continue
        void refreshAgyModels(connection)
    }
}

// A connection removed or signed in again on another account has its models read afresh.
async function forgetAgyModelsAttempt(connectionId: string): Promise<void> {
    attemptedAt.delete(connectionId)
}

onConnectionDeleting(forgetAgyModelsAttempt)
onAgyHomeReplaced(forgetAgyModelsAttempt)
