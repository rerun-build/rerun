process.env.RERUN_LOG_LEVEL = 'error'

const { describe, expect, it, vi } = await import('vitest')
const { bestEffort } = await import('@rerun/contracts')
const { logger } = await import('./logger.js')

describe('logger', () => {
    it('uses the level from the environment', () => {
        expect(logger.level).toBe('error')
        expect(logger.isLevelEnabled('warn')).toBe(false)
        expect(logger.isLevelEnabled('error')).toBe(true)
    })

    it('takes the failures of bestEffort, with the error object and its context', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never)
        const console = vi.spyOn(globalThis.console, 'warn').mockImplementation(() => undefined)
        const failure = new Error('SQLITE_BUSY')

        bestEffort(Promise.reject(failure), 'storing the run context failed', { agent: 'a1', run: 'r1' })
        await new Promise(resolve => setImmediate(resolve))

        expect(warn).toHaveBeenCalledWith({ agent: 'a1', run: 'r1', err: failure }, 'storing the run context failed')
        expect(console).not.toHaveBeenCalled()
        warn.mockRestore()
        console.mockRestore()
    })
})
