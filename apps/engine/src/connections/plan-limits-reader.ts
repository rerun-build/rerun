import type { Provider } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { errorMessageOf } from '../runtime/provider-errors.js'
import type { LoadedConnection } from './types.js'

export const PLAN_LIMITS_READ_TIMEOUT_MS = 8000
export const PLAN_LIMITS_STALE_AFTER_MS = 5 * 60_000

export type PlanLimitsReader = {
    refresh(connection: LoadedConnection | null): Promise<void>
    pending(connectionId: string): Promise<void> | undefined
    refreshStale(connections: LoadedConnection[]): void
    forget(connectionId: string): void
    lastAttemptAt(connectionId: string): number
}

type PlanLimitsReaderOptions = {
    provider: Provider
    // Records the reading itself: a read that throws or finds nothing leaves the last one in place.
    read: (connection: LoadedConnection) => Promise<void>
    // What the connection needs before it is worth a request; no attempt is counted without it.
    canRead?: (connection: LoadedConnection) => boolean
    staleAfterMs?: number
    isStale?: (connection: LoadedConnection, lastAttemptAt: number, staleAfterMs: number) => boolean
}

// One read at a time per connection, whoever asks. The stale refresh is for the paths that answer with
// the reading they have: paced on the last attempt by default, so a connection that cannot be read is
// not asked again on every list.
export function createPlanLimitsReader({ provider, read, canRead = () => true, staleAfterMs = PLAN_LIMITS_STALE_AFTER_MS, isStale = (_connection, lastAttemptAt, window) => Date.now() - lastAttemptAt >= window }: PlanLimitsReaderOptions): PlanLimitsReader {
    const inFlight = new Map<string, Promise<void>>()
    const attemptedAt = new Map<string, number>()

    const refresh = (connection: LoadedConnection | null): Promise<void> => {
        if (!connection || connection.config.provider !== provider || !canRead(connection)) return Promise.resolve()

        const pending = inFlight.get(connection.id)
        if (pending) return pending

        attemptedAt.set(connection.id, Date.now())
        const task = read(connection)
            .catch(err => logger.warn({ connection: connection.id, err: errorMessageOf(err) }, `${provider} plan limits read failed`))
            .finally(() => inFlight.delete(connection.id))

        inFlight.set(connection.id, task)
        return task
    }

    return {
        refresh,
        pending: connectionId => inFlight.get(connectionId),
        refreshStale: connections => {
            for (const connection of connections) {
                if (connection.config.provider !== provider) continue
                if (!isStale(connection, attemptedAt.get(connection.id) ?? 0, staleAfterMs)) continue
                void refresh(connection)
            }
        },
        forget: connectionId => {
            attemptedAt.delete(connectionId)
        },
        lastAttemptAt: connectionId => attemptedAt.get(connectionId) ?? 0,
    }
}
