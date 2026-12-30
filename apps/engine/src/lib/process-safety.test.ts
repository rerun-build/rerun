import { afterEach, describe, expect, it, vi } from 'vitest'
import { logger } from './logger.js'
import { surviveUncaughtErrors } from './process-safety.js'

const EVENTS = ['uncaughtException', 'unhandledRejection'] as const

const listenersOf = (event: string) => process.listeners(event as 'uncaughtException') as ((...args: unknown[]) => void)[]

describe('surviveUncaughtErrors', () => {
    const before = new Map(EVENTS.map(event => [event, listenersOf(event)]))
    const added = (event: (typeof EVENTS)[number]) => listenersOf(event).filter(listener => !before.get(event)?.includes(listener))

    afterEach(() => {
        for (const event of EVENTS) for (const listener of added(event)) process.off(event, listener)
        vi.restoreAllMocks()
    })

    it.each(EVENTS)('logs an %s and leaves the process running', event => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined as never)
        const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
        surviveUncaughtErrors()
        const listeners = added(event)
        expect(listeners).toHaveLength(1)

        const err = new Error('boom')
        listeners[0]?.(err, event)

        expect(error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ err }), expect.stringContaining('engine kept alive'))
        expect(exit).not.toHaveBeenCalled()
    })
})
