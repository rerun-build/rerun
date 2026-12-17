import { errorMessage, type Provider } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { onCliHomeReplaced, onConnectionDeleting } from './connection-hooks.js'
import type { LoadedConnection } from './types.js'

const STALE_AFTER_MS = 24 * 60 * 60_000

export type AcpModelsReader = {
    refresh: (connection: LoadedConnection | null) => Promise<void>
    refreshStale: (connections: LoadedConnection[]) => void
}

// The models of an account a CLI over ACP lists in the session it opens (Antigravity, Kimi Code): read
// when a connection arrives, before it adopts a default, then once a day, through a session opened and
// closed at once, which calls no model. A failed read keeps the last one.
export function acpModelsReader(provider: Provider, read: (connection: LoadedConnection) => Promise<void>): AcpModelsReader {
    const inFlight = new Map<string, Promise<void>>()
    const attemptedAt = new Map<string, number>()

    const refresh = (connection: LoadedConnection | null): Promise<void> => {
        if (!connection || connection.config.provider !== provider) return Promise.resolve()
        const pending = inFlight.get(connection.id)
        if (pending) return pending
        attemptedAt.set(connection.id, Date.now())
        const task = read(connection)
            .catch(err => logger.warn({ connection: connection.id, err: errorMessage(err) }, `${provider} model list read failed`))
            .finally(() => inFlight.delete(connection.id))
        inFlight.set(connection.id, task)
        return task
    }

    // A connection removed or signed in again on another account has its models read afresh.
    const forget = async (connectionId: string): Promise<void> => {
        attemptedAt.delete(connectionId)
    }
    onConnectionDeleting(forget)
    onCliHomeReplaced(forget)

    return {
        refresh,
        refreshStale: connections => {
            for (const connection of connections) {
                if (connection.config.provider !== provider) continue
                if (Date.now() - (attemptedAt.get(connection.id) ?? 0) < STALE_AFTER_MS) continue
                void refresh(connection)
            }
        },
    }
}
