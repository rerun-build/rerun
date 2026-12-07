import { bestEffort, reportBestEffortFailure, setBestEffortReporter } from '@rerun/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

const settled = () => new Promise(resolve => setImmediate(resolve))

afterEach(() => {
    setBestEffortReporter(null)
    vi.restoreAllMocks()
})

describe('bestEffort', () => {
    it('logs a failure under its label, with the error and the context', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const failure = new Error('socket hang up')

        expect(bestEffort(Promise.reject(failure), 'embedding not stored', { workspaceId: 7 })).toBeUndefined()
        await settled()

        expect(warn).toHaveBeenCalledWith('[embedding not stored]', { workspaceId: 7 }, failure)
    })

    it('says nothing when the work succeeds, and never awaits it', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        let finish!: () => void
        const work = new Promise<void>(resolve => (finish = resolve))

        bestEffort(work, 'never awaited')
        finish()
        await settled()

        expect(warn).not.toHaveBeenCalled()
    })

    it('hands the failure to the reporter instead of the console once one is set', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const reporter = vi.fn()
        setBestEffortReporter(reporter)
        const failure = new Error('timeout')

        bestEffort(Promise.reject(failure), 'notification failed', { agent: 'a1' })
        await settled()

        expect(reporter).toHaveBeenCalledWith(failure, 'notification failed', { agent: 'a1' })
        expect(warn).not.toHaveBeenCalled()
    })

    it('falls back to the console when the reporter itself throws, and never rejects', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)
        setBestEffortReporter(() => {
            throw new Error('reporter down')
        })

        bestEffort(Promise.reject('refused'), 'cleanup failed')
        await settled()
        process.off('unhandledRejection', unhandled)

        expect(warn).toHaveBeenCalledWith('[cleanup failed]', 'refused')
        expect(unhandled).not.toHaveBeenCalled()
    })

    it('reports a failure caught by hand the same way', () => {
        const reporter = vi.fn()
        setBestEffortReporter(reporter)

        reportBestEffortFailure('boom', 'revoke failed')

        expect(reporter).toHaveBeenCalledWith('boom', 'revoke failed', undefined)
    })
})
