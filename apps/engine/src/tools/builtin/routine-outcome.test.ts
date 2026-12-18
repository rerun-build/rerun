import { describe, expect, it } from 'vitest'
import { routineOutcomeTools, ROUTINE_NOTHING_NEW_TOOL } from './routine-outcome.js'
import type { RunContext } from '../../runtime/context.js'

const ctxOf = (extra: Partial<RunContext>) => ({ agent: { id: 'a1' }, sessionId: 's1', ...extra }) as RunContext

describe('routine_nothing_new', () => {
    it('is only offered to a routine run in its conversation', () => {
        expect(Object.keys(routineOutcomeTools(ctxOf({ runId: 'r0' })))).toEqual([])
        expect(Object.keys(routineOutcomeTools(ctxOf({ runId: 'r0', noteNothingNew: () => {} })))).toEqual([ROUTINE_NOTHING_NEW_TOOL])
    })

    it('tells the attempt that it found nothing new', async () => {
        let noted = 0
        const tool = routineOutcomeTools(ctxOf({ runId: 'r1', noteNothingNew: () => void noted++ }))[ROUTINE_NOTHING_NEW_TOOL]!
        const answer = await tool.execute!({}, { toolCallId: 'c1', messages: [] })
        expect(answer).toContain('without writing anything')
        expect(noted).toBe(1)
    })
})
