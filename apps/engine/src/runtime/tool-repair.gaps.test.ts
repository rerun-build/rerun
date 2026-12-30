import { requestSpendSchema } from '@rerun/contracts'
import { InvalidToolInputError, NoSuchToolError, simulateReadableStream, stepCountIs, streamText, tool } from 'ai'
import { MockLanguageModelV3 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { repairToolCall } from './tool-repair.js'

const toolCall = { type: 'tool-call' as const, toolCallId: 'call-1', toolName: 'fs_read', input: JSON.stringify({ path: 'notes.md', encoding: null }) }

async function repair(error: unknown, input = toolCall.input, call: Partial<typeof toolCall> = {}, tools: Record<string, unknown> = {}) {
    return repairToolCall({ toolCall: { ...toolCall, input, ...call }, error, tools, inputSchema: () => ({}), messages: [], system: undefined } as any)
}

const loopTools = { schedule_list: {}, fs_read: {}, github_pull_request_read: {} }

describe('repairToolCall', () => {
    it('rewrites the input of a call rejected for its nulls, keeping the rest of the call', async () => {
        const error = new InvalidToolInputError({ toolName: 'fs_read', toolInput: toolCall.input, cause: new Error('Expected string, received null') })
        expect(await repair(error)).toEqual({ ...toolCall, input: JSON.stringify({ path: 'notes.md' }) })
    })

    it('gives up on an invalid input that has no null to strip', async () => {
        const input = JSON.stringify({ path: 42 })
        const error = new InvalidToolInputError({ toolName: 'fs_read', toolInput: input, cause: new Error('Expected string') })
        expect(await repair(error, input)).toBeNull()
    })

    it('leaves a call to an unknown tool alone', async () => {
        expect(await repair(new NoSuchToolError({ toolName: 'fs_read' }))).toBeNull()
    })

    it('calls the Rerun tool a model named the way Claude does', async () => {
        const call = { toolName: 'mcp__rerun__schedule_list', input: '{}' }
        expect(await repair(new NoSuchToolError({ toolName: call.toolName }), call.input, call, loopTools)).toEqual({ ...toolCall, ...call, toolName: 'schedule_list' })
    })

    it('calls the Rerun tool a model named the way Codex does', async () => {
        const call = { toolName: 'rerun__schedule_list', input: '{}' }
        expect(await repair(new NoSuchToolError({ toolName: call.toolName }), call.input, call, loopTools)).toMatchObject({ toolName: 'schedule_list' })
    })

    it('calls the connector tool a model named the way Claude does', async () => {
        const call = { toolName: 'mcp__github__pull_request_read', input: '{"pullNumber":174}' }
        expect(await repair(new NoSuchToolError({ toolName: call.toolName }), call.input, call, loopTools)).toMatchObject({ toolName: 'github_pull_request_read', input: call.input })
    })

    it('drops the nulls of a renamed call in the same repair', async () => {
        const call = { toolName: 'mcp__rerun__fs_read' }
        expect(await repair(new NoSuchToolError({ toolName: call.toolName }), toolCall.input, call, loopTools)).toEqual({ ...toolCall, toolName: 'fs_read', input: JSON.stringify({ path: 'notes.md' }) })
    })

    it('gives up on a prefixed name whose tool does not exist in this run', async () => {
        const call = { toolName: 'mcp__rerun__schedule_delete', input: '{}' }
        expect(await repair(new NoSuchToolError({ toolName: call.toolName }), call.input, call, loopTools)).toBeNull()
    })
})

describe('a request_spend whose numbers are written as text', () => {
    const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }

    async function received(input: unknown): Promise<unknown[]> {
        const inputs: unknown[] = []
        const chunks = [
            { type: 'stream-start', warnings: [] },
            { type: 'tool-call', toolCallId: 'call-1', toolName: 'request_spend', input: JSON.stringify(input) },
            { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
        ]
        const result = streamText({
            model: new MockLanguageModelV3({ doStream: async () => ({ stream: simulateReadableStream({ chunks: chunks as never }) }) }),
            prompt: 'Find the schools',
            stopWhen: stepCountIs(1),
            experimental_repairToolCall: repairToolCall,
            tools: { request_spend: tool({ inputSchema: requestSpendSchema, execute: async args => { inputs.push(args); return 'ok' } }) },
        })
        await result.consumeStream()
        return inputs
    }

    const spend = (count: unknown, rest: Record<string, unknown> = {}) => ({ purpose: 'List of schools', calls: [{ capability: 'people.search', count, ...rest }] })

    it('reaches the tool with its numbers (MiniMax-M4)', async () => {
        const written = { purpose: 'List of schools', calls: [{ capability: 'google.serp.maps', count: '10' }, { capability: 'people.search', count: '6', limit: '5' }] }
        expect(await received(written)).toEqual([{ purpose: 'List of schools', calls: [{ capability: 'google.serp.maps', count: 10 }, { capability: 'people.search', count: 6, limit: 5 }] }])
    })

    it('is repaired together with the nulls of the same call', async () => {
        expect(await received({ ...spend('6', { limit: null }), soFar: null })).toEqual([spend(6)])
    })

    it('keeps a text field made of digits as text', async () => {
        expect(await received({ ...spend('6'), purpose: '2026' })).toEqual([{ ...spend(6), purpose: '2026' }])
    })

    it.each(['abc', '', '0', '3.5', '1e3', ' 6'])('is still refused when the count is %j', async count => {
        expect(await received(spend(count))).toEqual([])
    })
})
