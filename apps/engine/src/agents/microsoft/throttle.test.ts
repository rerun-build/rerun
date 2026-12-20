import { afterEach, describe, expect, it } from 'vitest'
import { copilotBlock, forgetCopilotThrottle, recordCopilotThrottled } from './throttle.js'

const HOUR = 60 * 60_000

afterEach(() => forgetCopilotThrottle('ms'))

describe('a blocked Copilot account', () => {
    it('holds every turn until its reset, then lets one through', () => {
        const start = Date.UTC(2026, 11, 18, 14)
        const { until } = recordCopilotThrottled('ms', start)
        expect(copilotBlock('ms', start + 10 * 60_000)).not.toBeNull()
        // The hourly probe went at 15:10 and was refused again: the block keeps its 16:00 reset.
        expect(copilotBlock('ms', start + HOUR + 10 * 60_000)).toBeNull()
        recordCopilotThrottled('ms', start + HOUR + 10 * 60_000)
        expect(copilotBlock('ms', start + HOUR + 30 * 60_000)).not.toBeNull()
        expect(copilotBlock('ms', until + 5 * 60_000)).toBeNull()
    })
})
