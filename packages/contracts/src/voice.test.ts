import { describe, expect, it } from 'vitest'
import { MAX_RECORDING_MS, RECORDING_WARNING_MS, recordingCountdownMs } from './voice.js'

describe('the countdown of a recording', () => {
    it('stays quiet until the last stretch', () => {
        expect(recordingCountdownMs(0)).toBeNull()
        expect(recordingCountdownMs(MAX_RECORDING_MS - RECORDING_WARNING_MS - 1)).toBeNull()
    })

    it('counts what is left in the last stretch', () => {
        expect(recordingCountdownMs(MAX_RECORDING_MS - RECORDING_WARNING_MS)).toBe(RECORDING_WARNING_MS)
        expect(recordingCountdownMs(MAX_RECORDING_MS - 1000)).toBe(1000)
    })

    it('ends on zero at the cap and past it', () => {
        expect(recordingCountdownMs(MAX_RECORDING_MS)).toBe(0)
        expect(recordingCountdownMs(MAX_RECORDING_MS + 49)).toBe(0)
    })
})
