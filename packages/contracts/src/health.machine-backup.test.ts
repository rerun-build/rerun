import { describe, expect, it } from 'vitest'

import { settleMachineBackup } from './health.js'

const running = { done: false, minutesLeft: 3, progress: 0.4 }
const shownRunning = { minutesLeft: 3, progress: 0.4 }
const done = { done: true, minutesLeft: null, progress: null }

describe('settleMachineBackup', () => {
    it('shows a running backup at once, whatever was shown', () => {
        for (const shown of [null, shownRunning, 'done'] as const) expect(settleMachineBackup(running, shown)).toEqual(shownRunning)
    })

    it('says it is done only to someone who saw it run', () => {
        expect(settleMachineBackup(done, shownRunning)).toBe('done')
        expect(settleMachineBackup(done, null)).toBeNull()
    })

    it('leaves the moment that says it is done to whoever shows it', () => {
        expect(settleMachineBackup(done, 'done')).toBe('done')
        expect(settleMachineBackup(null, 'done')).toBe('done')
    })

    it('says nothing of a backup that stopped without ending well', () => {
        expect(settleMachineBackup(null, shownRunning)).toBeNull()
    })
})
