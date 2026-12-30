import { AppError } from '@/lib/i18n/action-error'
import { describe, expect, it } from 'vitest'

import { readOrNothing } from './read-or-nothing'

const failing = (error: Error) => () => Promise.reject(error)

describe('readOrNothing', () => {
    it.each(['noMachineYet', 'featureUnavailable'] as const)('answers nothing where there is nothing to read (%s)', async code => {
        await expect(readOrNothing(failing(new AppError(code)), [])).resolves.toEqual([])
    })

    it('throws a read that failed or was refused, rather than passing for an empty one', async () => {
        await expect(readOrNothing(failing(new Error('engine unreachable')), [])).rejects.toThrow('engine unreachable')
        await expect(readOrNothing(failing(new AppError('boxManagerOnly')), [])).rejects.toMatchObject({ code: 'boxManagerOnly' })
    })
})
