import { readCompactionData } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('readCompactionData', () => {
    it('reads a compaction the engine wrote, with or without its counts', () => {
        expect(readCompactionData({ status: 'done', messagesCompacted: 12, tokensRecovered: 8400 })).toEqual({ status: 'done', messagesCompacted: 12, tokensRecovered: 8400 })
        expect(readCompactionData({ status: 'done', tokensRecovered: 8400 })).toEqual({ status: 'done', tokensRecovered: 8400 })
        expect(readCompactionData({ status: 'running' })).toEqual({ status: 'running' })
    })

    it('reads nothing without a status, as without data', () => {
        expect(readCompactionData({ messagesCompacted: 12 })).toBeNull()
        expect(readCompactionData(undefined)).toBeNull()
        expect(readCompactionData(null)).toBeNull()
    })

    it('reads nothing from a value of the wrong type', () => {
        expect(readCompactionData({ status: 'compacting' })).toBeNull()
        expect(readCompactionData({ status: 'done', tokensRecovered: '8400' })).toBeNull()
        expect(readCompactionData('done')).toBeNull()
    })
})
