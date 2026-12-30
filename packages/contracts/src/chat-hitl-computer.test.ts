import { describe, expect, it } from 'vitest'

import { LINEAR_BUDGET_MS, elapsedMs } from '../test/time-budget'
import { pendingFeatureRequest } from './chat-hitl-feature.js'
import { serializeSpendDecision } from './chat-hitl-spend.js'
import { joinLines, parseComputerAccessDecision, serializeComputerAccessDecision } from './chat-hitl-computer.js'

describe('joinLines', () => {
    it('turns each blank run holding a line break into one space and leaves the others', () => {
        expect(joinLines('a  b \n\t c\nd')).toBe('a  b c d')
        expect(joinLines('\n a \r\n')).toBe(' a ')
        expect(joinLines('a\tb')).toBe('a\tb')
    })

    it('reads a long blank run without a line break in one pass', () => {
        expect(elapsedMs(() => joinLines(' '.repeat(100_000) + 'x'))).toBeLessThan(LINEAR_BUDGET_MS)
    })
})

describe('decisions on one line', () => {
    it('writes what is always allowed on one line, and reads it back', () => {
        const text = serializeComputerAccessDecision({ computer: 'mac', decision: 'approved', always: 'ls\n  in Documents' })
        expect(text.split('\n')[1]).toBe('Always allowed: ls in Documents')
        expect(parseComputerAccessDecision(text)).toEqual({ computer: 'mac', decision: 'approved', always: 'ls in Documents' })
    })

    it('writes a purpose and a title on one line', () => {
        expect(serializeSpendDecision({ purpose: 'Find\n leads', decision: 'declined' }).split('\n')[0]).toBe('Spend decision: **DECLINED** — Find leads')
        expect(pendingFeatureRequest({ title: '  Export\n\nto CSV ' }).title).toBe('Export to CSV')
    })

    it('reads a long blank run in a model’s text in one pass', () => {
        const blanks = ' '.repeat(100_000) + 'x'
        expect(elapsedMs(() => serializeComputerAccessDecision({ computer: 'mac', decision: 'approved', always: blanks }))).toBeLessThan(LINEAR_BUDGET_MS)
        expect(elapsedMs(() => serializeSpendDecision({ purpose: blanks, decision: 'approved' }))).toBeLessThan(LINEAR_BUDGET_MS)
        expect(elapsedMs(() => pendingFeatureRequest({ title: blanks }))).toBeLessThan(LINEAR_BUDGET_MS)
    })
})
