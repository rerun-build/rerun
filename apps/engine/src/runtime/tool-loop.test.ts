import { TOOL_LOOP } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { TOOL_LOOP_LIMIT, ToolLoopError, toolLoopGuard } from './tool-loop.js'

const result = (output: unknown, input: unknown = { limit: 10 }, toolName = 'mcp_search') => ({ type: 'tool-result', toolName, input, output })

// Feeds the chunks one by one and says after which one (1-based) each stop came.
function stopsOn(chunks: Array<Record<string, unknown>>) {
    const stops: Array<{ at: number; loop: ToolLoopError }> = []
    let at = 0
    const guard = toolLoopGuard(loop => stops.push({ at, loop }))
    for (const chunk of chunks) {
        at += 1
        guard.seen(chunk as never)
    }
    return stops
}

describe('toolLoopGuard', () => {
    it('stops on the 20th identical result in a row, not the 19th', () => {
        const stops = stopsOn(Array.from({ length: TOOL_LOOP_LIMIT }, () => result({ note: 'Give a query' })))
        expect(stops).toHaveLength(1)
        expect(stops[0].at).toBe(TOOL_LOOP_LIMIT)
        expect(stops[0].loop.toolName).toBe('mcp_search')
    })

    it('stops once: a 21st identical result is not a second stop', () => {
        expect(stopsOn(Array.from({ length: TOOL_LOOP_LIMIT + 5 }, () => result('same')))).toHaveLength(1)
    })

    it('starts over when the answer changes, as a poll that moves on does', () => {
        const polls = Array.from({ length: TOOL_LOOP_LIMIT * 2 }, (_, i) => result({ status: i % 2 ? 'running' : 'queued' }, { id: 'job' }, 'job_status'))
        expect(stopsOn(polls)).toEqual([])
    })

    it('starts over when the input changes', () => {
        expect(stopsOn(Array.from({ length: TOOL_LOOP_LIMIT * 2 }, (_, i) => result('none', { page: i })))).toEqual([])
    })

    it('starts over when another tool comes in between', () => {
        const chunks = Array.from({ length: TOOL_LOOP_LIMIT * 2 }, (_, i) => (i % 10 === 9 ? result('ok', {}, 'fs_read') : result('same')))
        expect(stopsOn(chunks)).toEqual([])
    })

    it('ignores a preliminary result and every other chunk', () => {
        const noise = [{ type: 'text-delta', text: 'x' }, { type: 'tool-call', toolName: 'mcp_search', input: {} }, { ...result('same'), preliminary: true }]
        expect(stopsOn(Array.from({ length: TOOL_LOOP_LIMIT * 3 }, (_, i) => noise[i % noise.length]))).toEqual([])
    })

    it('counts a tool that throws the same error each time, told by the finish of its call', () => {
        const stops: ToolLoopError[] = []
        const guard = toolLoopGuard(loop => stops.push(loop))
        const failed = { success: false, toolCall: { toolName: 'skill_propose', input: { slug: {} } }, error: new Error('slug must be a string') }
        for (let i = 0; i < TOOL_LOOP_LIMIT; i++) guard.onToolCallFinish(failed)
        guard.onToolCallFinish({ success: true, toolCall: { toolName: 'skill_propose', input: { slug: {} } } })
        expect(stops.map(loop => loop.toolName)).toEqual(['skill_propose'])
    })

    it('counts a call its schema refuses, which never runs', () => {
        const invalid = { type: 'tool-call', invalid: true, toolName: 'mcp_search', input: { limit: 10 }, error: new Error('Invalid input for tool mcp_search: query is required') }
        const stops = stopsOn(Array.from({ length: TOOL_LOOP_LIMIT + 5 }, () => invalid))
        expect(stops.map(({ at, loop }) => [at, loop.toolName])).toEqual([[TOOL_LOOP_LIMIT, 'mcp_search']])
    })

    it('reads the input of a call the provider ran on the call itself, its result comes without one', () => {
        const ran = (count: number, inputOf: (i: number) => unknown) =>
            Array.from({ length: count }, (_, i) => [
                { type: 'tool-call', toolCallId: `c${i}`, toolName: 'x_search', input: inputOf(i), providerExecuted: true },
                { type: 'tool-result', toolCallId: `c${i}`, toolName: 'x_search', input: undefined, output: 'same' },
            ]).flat()
        expect(stopsOn(ran(TOOL_LOOP_LIMIT * 2, i => ({ query: i })))).toEqual([])
        expect(stopsOn(ran(TOOL_LOOP_LIMIT, () => ({ query: 'rerun' }))).map(stop => stop.at)).toEqual([TOOL_LOOP_LIMIT * 2])
    })

    it('words its stop the way the chat recognises it', () => {
        expect(TOOL_LOOP.test(new ToolLoopError('mcp_search').message)).toBe(true)
    })
})
