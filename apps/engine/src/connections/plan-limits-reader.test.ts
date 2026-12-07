import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../lib/logger.js'
import { forgetPlanLimits, readPlanLimits, recordPlanLimits } from './plan-limits.js'
import { createPlanLimitsReader, PLAN_LIMITS_STALE_AFTER_MS } from './plan-limits-reader.js'
import type { LoadedConnection } from './types.js'

const WINDOWS = [{ kind: 'session' as const, label: null, usedPercent: 30, resetsAt: null }]

function connection(id = 'cnx-1', provider: LoadedConnection['config']['provider'] = 'custom'): LoadedConnection {
    return { id, config: { name: 'Plan', provider, models: [], extraModels: [], createdAt: '' }, env: {} } as unknown as LoadedConnection
}

let reads: string[]

function reader(read: (connection: LoadedConnection) => Promise<void> = async ({ id }) => recordPlanLimits(id, WINDOWS)) {
    return createPlanLimitsReader({
        provider: 'custom',
        read: async cnx => {
            reads.push(cnx.id)
            await read(cnx)
        },
    })
}

beforeEach(() => {
    reads = []
    forgetPlanLimits('cnx-1')
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('createPlanLimitsReader', () => {
    it('sends one read for two asks while the first is in flight', async () => {
        let finish!: () => void
        const plan = reader(() => new Promise<void>(resolve => (finish = resolve)))
        const first = plan.refresh(connection())
        const second = plan.refresh(connection())
        expect(plan.pending('cnx-1')).toBe(first)
        expect(second).toBe(first)
        finish()
        await first
        expect(reads).toEqual(['cnx-1'])
        expect(plan.pending('cnx-1')).toBeUndefined()
    })

    it('reads only its own provider, and nothing for no connection', async () => {
        const plan = reader()
        await plan.refresh(connection('cnx-1', 'claude'))
        await plan.refresh(null)
        plan.refreshStale([connection('cnx-1', 'claude')])
        expect(reads).toEqual([])
    })

    it('reads a stale connection again only once the window since the last attempt is over', async () => {
        vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] })
        const plan = reader()
        plan.refreshStale([connection()])
        await plan.pending('cnx-1')
        plan.refreshStale([connection()])
        expect(reads).toHaveLength(1)

        vi.setSystemTime(Date.now() + PLAN_LIMITS_STALE_AFTER_MS)
        plan.refreshStale([connection()])
        await plan.pending('cnx-1')
        expect(reads).toHaveLength(2)
    })

    it('reads again at once once the attempt is forgotten', async () => {
        const plan = reader()
        await plan.refresh(connection())
        expect(plan.lastAttemptAt('cnx-1')).toBeGreaterThan(0)
        plan.forget('cnx-1')
        expect(plan.lastAttemptAt('cnx-1')).toBe(0)
        plan.refreshStale([connection()])
        await plan.pending('cnx-1')
        expect(reads).toHaveLength(2)
    })

    it('logs a read that fails, whatever it throws, and keeps the previous reading', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never)
        recordPlanLimits('cnx-1', WINDOWS)
        const plan = reader(() => Promise.reject({ error: { message: 'usage endpoint down' } }))
        await expect(plan.refresh(connection())).resolves.toBeUndefined()
        expect(warn).toHaveBeenCalledWith({ connection: 'cnx-1', err: 'usage endpoint down' }, 'custom plan limits read failed')
        expect(readPlanLimits('cnx-1')?.windows).toEqual(WINDOWS)
        expect(plan.pending('cnx-1')).toBeUndefined()
    })

    it('counts no attempt for a connection it cannot read yet', async () => {
        const plan = createPlanLimitsReader({ provider: 'custom', canRead: cnx => !!cnx.env.KEY, read: async cnx => void reads.push(cnx.id) })
        await plan.refresh(connection())
        expect(reads).toEqual([])
        expect(plan.lastAttemptAt('cnx-1')).toBe(0)
    })
})
