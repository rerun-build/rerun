import { beforeEach, describe, expect, it, vi } from 'vitest'
import { describeSubscriptionLimit, classifyChatError } from '@rerun/contracts'
import type { TurnResult } from './chathub.js'

const sent: string[] = []
let replies: Array<Partial<TurnResult>> = []

vi.mock('./chathub.js', async original => ({
    ...(await original<typeof import('./chathub.js')>()),
    chathubTurn: vi.fn(async (_conversation: unknown, request: { text: string; onText?: (text: string) => void }) => {
        sent.push(request.text)
        const reply = { text: 'OK', contentOrigin: 'DeepLeo', messageType: null, result: { value: 'Success' }, throttling: null, firstTokenMs: 1, totalMs: 2, ...replies.shift() }
        request.onText?.(reply.text)
        return reply
    }),
}))

const { streamText, jsonSchema, tool } = await import('ai')
const { copilotLanguageModel } = await import('./model.js')
const { forgetCopilotThrottle } = await import('./throttle.js')
const { readPlanLimits, forgetPlanLimits } = await import('../../connections/plan-limits.js')

const account = { connectionId: 'ms', agentId: 'title.bot.gpt.default', accessToken: async () => 'token' }
const tools = { fs_read: tool({ description: 'Read a file', inputSchema: jsonSchema<{ path: string }>({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }) }) }

type Messages = NonNullable<Parameters<typeof streamText>[0]['messages']>

async function run(sessionKey: string, messages: Messages) {
    const result = streamText({ model: copilotLanguageModel({ account, model: 'copilot/gpt-5.6-think', sessionKey }), system: 'You are Scout.', messages, tools, maxRetries: 0 })
    let error: unknown = null
    for await (const part of result.fullStream) if (part.type === 'error') error = part.error
    const text = await Promise.resolve(result.text).catch(() => '')
    const calls = await Promise.resolve(result.toolCalls).catch(() => [])
    return { text, calls, error }
}

beforeEach(() => {
    sent.length = 0
    replies = []
    forgetCopilotThrottle('ms')
    forgetPlanLimits('ms')
})

describe('a Copilot conversation', () => {
    it('sends the brief on its own turn, then the tools and the message, and reads a block as a tool call', async () => {
        replies = [{ text: 'OK' }, { text: '```fs_read\npath: notes/todo.md\n```' }]
        const { calls } = await run('s1', [{ role: 'user', content: 'What is in my todo?' }])
        expect(sent[0]).toMatch(/^Your instructions for this conversation\. Read them and reply only: OK\.\n\nYou are Scout\./)
        expect(sent[1]).toContain('```fs_read\npath: <string>')
        expect(sent[1]).toContain('must start with the tool block')
        expect(sent[1]).toContain('## Message from the person\nWhat is in my todo?')
        expect(calls.map((call: { toolName: string; input: unknown }) => [call.toolName, call.input])).toEqual([['fs_read', { path: 'notes/todo.md' }]])
    })

    it('sends only what follows its last request on the next step', async () => {
        replies = [{ text: 'OK' }, { text: '```fs_read\npath: a.md\n```' }, { text: 'It holds three items.' }]
        const first: Messages = [{ role: 'user', content: 'Read a.md' }]
        await run('s2', first)
        sent.length = 0
        const { text } = await run('s2', [
            ...first,
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'fs_read', input: { path: 'a.md' } }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'fs_read', output: { type: 'text', value: '1. a\n2. b\n3. c' } }] },
        ])
        expect(sent).toHaveLength(1)
        expect(sent[0]).not.toContain('Your instructions')
        expect(sent[0]).toContain('<tool_response name="fs_read">\n1. a\n2. b\n3. c\n</tool_response>')
        expect(text).toBe('It holds three items.')
    })

    it('nudges a reply that says it cannot, and keeps only the answer that followed', async () => {
        replies = [{ text: 'OK' }, { text: "I don't have access to your files." }, { text: '```fs_read\npath: a.md\n```' }]
        const { calls, text } = await run('s3', [{ role: 'user', content: 'Read a.md' }])
        expect(sent[2]).toContain('Continue now: write the tool blocks')
        expect(calls).toHaveLength(1)
        expect(text).not.toContain("don't have access")
    })

    it('shows a final answer whole, code blocks included', async () => {
        const answer = 'Here is the script:\n```python\nprint(1)\n```\nRun it with python3.'
        replies = [{ text: 'OK' }, { text: answer }]
        const { text, calls } = await run('s7', [{ role: 'user', content: 'Write me a script' }])
        expect(calls).toEqual([])
        expect(text).toBe(answer)
    })

    it('takes "I could not find" after a tool answered as the result, not a refusal to nudge', async () => {
        replies = [{ text: 'OK' }, { text: '```fs_read\npath: march.md\n```' }, { text: "I couldn't find the March figures in march.md." }]
        const first: Messages = [{ role: 'user', content: 'Read march.md' }]
        await run('s8', first)
        sent.length = 0
        const { text } = await run('s8', [
            ...first,
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'fs_read', input: { path: 'march.md' } }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'fs_read', output: { type: 'text', value: 'April only' } }] },
        ])
        expect(sent).toHaveLength(1)
        expect(text).toBe("I couldn't find the March figures in march.md.")
    })

    it('reads a blocked account as a spent window with its reset, and sends nothing more until it is due', async () => {
        replies = [{ text: 'OK' }, { text: '', result: { value: 'Throttled', errorCode: 'PerUserThrottled' } }]
        const { error } = await run('s4', [{ role: 'user', content: 'Hello' }])
        const message = String((error as Error).message)
        expect(classifyChatError(message)).toBe('usage_limit')
        expect(describeSubscriptionLimit(message)).toMatchObject({ plan: 'microsoft', scope: 'session' })
        expect(readPlanLimits('ms')?.windows[0]).toMatchObject({ kind: 'session', usedPercent: 100 })
        sent.length = 0
        const again = await run('s5', [{ role: 'user', content: 'Hello again' }])
        expect(sent).toEqual([])
        expect(String((again.error as Error).message)).toMatch(/Microsoft 365 Copilot limit reached/)
    })

    it('names a model the tenant keeps off', async () => {
        replies = [{ text: 'OK' }, { text: '', result: { value: 'InternalError', errorCode: 'LlmDependencyForbidden' } }]
        const { error } = await run('s6', [{ role: 'user', content: 'Hello' }])
        expect(describeSubscriptionLimit(String((error as Error).message))).toMatchObject({ plan: 'microsoft', scope: 'not_in_plan' })
    })
})
