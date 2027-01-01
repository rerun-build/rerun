import { describe, expect, it } from 'vitest'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { generateText, type LanguageModel, type ModelMessage } from 'ai'
import { DEFAULT_CONNECTION_MODELS, UNKNOWN_MODEL_CONTEXT_WINDOW, modelContextWindow } from '@rerun/contracts'
import { COMPACTION_CLI_MAX_TRIGGER_TOKENS, COMPACTION_MAX_TRIGGER_TOKENS, COMPACTION_TRIGGER_RATIO } from './config.js'
import { estimateTokens } from './estimate.js'
import { tailStartIndex } from './split.js'
import { pruneToolOutputs, withSavedResultsAsPointers } from './prune.js'
import { repairToolPairs, withToolResultsInToolMessages } from './repair.js'
import { withoutReasoning } from '../replayed-reasoning.js'
import { compactionThreshold, runContextWindow, summaryAsk } from './compact.js'

function assistantCall(id: string, name = 'shell_exec'): ModelMessage {
    return { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: name, input: { command: 'ls' } }] } as ModelMessage
}

function toolResult(id: string, value: unknown, name = 'shell_exec'): ModelMessage {
    return { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: name, output: { type: 'json', value } }] } as ModelMessage
}

function userText(text: string): ModelMessage {
    return { role: 'user', content: text } as ModelMessage
}

describe('estimateTokens', () => {
    it('scales with content length', () => {
        const small = estimateTokens([userText('hi')])
        const big = estimateTokens([userText('x'.repeat(4000))])
        expect(big).toBeGreaterThan(small)
        expect(big).toBeGreaterThanOrEqual(1000)
    })

    it('counts the system prompt', () => {
        expect(estimateTokens([], 'x'.repeat(400))).toBe(100)
    })

    it('counts what the request carries besides the transcript, the tool schemas', () => {
        expect(estimateTokens([], 'x'.repeat(400), 800)).toBe(300)
    })
})

describe('compactionThreshold', () => {
    it('caps an API model well under its window, and a CLI at the ratio of its plan window up to 200K', () => {
        expect(compactionThreshold(922_000, 'rerun')).toBe(COMPACTION_MAX_TRIGGER_TOKENS)
        expect(compactionThreshold(1_000_000, 'anthropic')).toBe(COMPACTION_MAX_TRIGGER_TOKENS)
        expect(compactionThreshold(128_000, 'openai')).toBe(96_000)
        expect(compactionThreshold(200_000, 'claude')).toBe(150_000)
    })

    // A million-token Claude compacted at 750,000, and every turn up to there carried the whole of it.
    it('compacts a million-token CLI model and Codex at 200K', () => {
        expect(compactionThreshold(1_000_000, 'claude', 'claude-sonnet-5-5[1m]')).toBe(COMPACTION_CLI_MAX_TRIGGER_TOKENS)
        expect(compactionThreshold(272_000, 'codex')).toBe(COMPACTION_CLI_MAX_TRIGGER_TOKENS)
        expect(COMPACTION_CLI_MAX_TRIGGER_TOKENS).toBe(200_000)
    })

    // A model added to the picker without its window would be summarised at 150K without a word (RER-2116).
    it('compacts every Claude model of the picker at 200K, but those a plan serves 200K', () => {
        const servedAt200K = ['claude-sonnet-4-6', 'claude-haiku-4-5']
        const compactedEarlier = DEFAULT_CONNECTION_MODELS.claude.filter(model => compactionThreshold(runContextWindow(model, 'claude'), 'claude', model) < COMPACTION_CLI_MAX_TRIGGER_TOKENS)
        expect(compactedEarlier).toEqual(servedAt200K)
    })

    // Kimi serves 256K on the tiers below Pro and cannot say which tier an account is on: every Kimi
    // model runs in Rerun's 240K window, compacted well before Kimi refuses it ("exceeded model token limit").
    it('compacts a Kimi model under the smallest window a Kimi tier serves', () => {
        for (const model of ['kimi/kimi-for-coding', 'kimi/k3.1-pro', 'kimi/kimi-for-coding-highspeed']) {
            expect(runContextWindow(model, 'kimi')).toBe(240_000)
            expect(compactionThreshold(runContextWindow(model, 'kimi')!, 'kimi', model)).toBe(180_000)
        }
    })

    // A model released after this build: the window the hub read off the catalogues, else a cautious
    // one, never none (RER-1465). A model the build knows keeps its own figure.
    it('gives a model the build has never heard of the window the hub wrote on its connection, else a cautious one', () => {
        const connection = { id: 'openai', config: { provider: 'openai', modelWindows: { 'gpt-7-nova': 400_000, 'gpt-6-sol': 1 } } } as unknown as Parameters<typeof runContextWindow>[2]
        expect(runContextWindow('gpt-7-nova', 'openai', connection)).toBe(400_000)
        expect(runContextWindow('gpt-6-sol', 'openai', connection)).toBe(modelContextWindow('gpt-6-sol', 'openai'))
        expect(runContextWindow('gpt-7-nova', 'openai')).toBe(UNKNOWN_MODEL_CONTEXT_WINDOW)
    })

    // Haiku 5.5 bills every token of a call five times over past 100K of prompt.
    it('holds a model paid by the token under its price step, never a subscription', () => {
        expect(compactionThreshold(922_000, 'rerun', 'rerun-max')).toBe(90_000)
        expect(compactionThreshold(1_000_000, 'openrouter', 'anthropic/claude-haiku-5.5')).toBe(90_000)
        expect(compactionThreshold(1_000_000, 'anthropic', 'claude-haiku-5-5')).toBe(90_000)
        expect(compactionThreshold(1_000_000, 'claude', 'claude-haiku-5-5')).toBe(COMPACTION_CLI_MAX_TRIGGER_TOKENS)
        expect(compactionThreshold(1_000_000, 'openrouter', 'anthropic/claude-sonnet-5.5')).toBe(COMPACTION_MAX_TRIGGER_TOKENS)
        // A box provisioned before the alias names the id it had then: the hub serves it as Balanced.
        expect(compactionThreshold(922_000, 'rerun', 'qwen/qwen3.7-max')).toBe(90_000)
    })
})

describe('tailStartIndex', () => {
    it('keeps the most recent messages within budget', () => {
        const messages = Array.from({ length: 10 }, (_, i) => userText('x'.repeat(400) + i))
        const start = tailStartIndex(messages, 250)
        expect(start).toBeGreaterThan(0)
        expect(start).toBeLessThan(messages.length)
    })

    it('returns 0 when everything fits in the budget', () => {
        const messages = [userText('a'), userText('b')]
        expect(tailStartIndex(messages, 1_000_000)).toBe(0)
    })
})

describe('withSavedResultsAsPointers', () => {
    const page = (path: string, body = 'p'.repeat(5_000)) => `[200] https://example.com\nSaved whole: ${path} (read or grep it)\n\n${body}`
    const fetched = (id: string, value: string, name = 'web_fetch'): ModelMessage[] => [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: name, input: {} }] } as ModelMessage,
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: name, output: { type: 'text', value } }] } as ModelMessage,
    ]
    const sent = (messages: ModelMessage[]) => JSON.stringify(messages)
    const everyCopy = { exists: () => true }

    it('keeps whole a result whose copy is gone, and the browser answer with its links and screenshot', () => {
        const history = [userText('read'), ...fetched('c1', page('.rerun/pages/gone.md')), ...fetched('c2', page('.rerun/pages/b.html'), 'browser_navigate'), userText('next')]
        expect(sent(withSavedResultsAsPointers(history, { exists: path => path !== '.rerun/pages/gone.md' }).messages)).toBe(sent(history))
    })

    // A page is saved once per address: its copy is the later read, which the earlier result cannot stand for.
    it('keeps whole the earlier read of a page read again since', () => {
        const history = [userText('read'), ...fetched('c1', page('.rerun/pages/a.md', 'old '.repeat(1_000))), userText('again'), ...fetched('c2', page('.rerun/pages/a.md', 'new '.repeat(1_000))), userText('compare')]
        const out = sent(withSavedResultsAsPointers(history, everyCopy).messages)
        expect(out).toContain('old old')
        expect(out).not.toContain('new new')
    })

    // A result the history would prune is kept whole under the id of its call (capToolSet).
    it('sends an old result with no copy of its own as a stub of the copy of its call', () => {
        const rows = Array.from({ length: 120 }, (_, i) => ({ id: i, name: `lead ${i}` }))
        const history: ModelMessage[] = [
            userText('read'),
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'r1', toolName: 'fs_read', input: { path: 'notes/prices.md' } }] } as ModelMessage,
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'r1', toolName: 'fs_read', output: { type: 'text', value: `# Prices\n${'- item\n'.repeat(500)}- Rye loaf: 4.20 €` } }] } as ModelMessage,
            assistantCall('q1', 'db_query'),
            toolResult('q1', `120 row(s)\n${JSON.stringify(rows)}`, 'db_query'),
            userText('next'),
            assistantCall('s1'),
            toolResult('s1', 'x'.repeat(3_000)),
        ]
        const copies = { exists: (path: string) => path.includes('--') }
        const out = withSavedResultsAsPointers(history, copies).messages
        const read = JSON.stringify(out[2])
        expect(read).toContain('of notes/prices.md; 502 lines; first: # Prices; last: - Rye loaf: 4.20 €')
        expect(read).toMatch(/saved at \.rerun\/tool-results\/fs_read--[0-9a-f]{24}\.txt: read it with tool_result_read, and call fs_read again only for a fresher answer/)
        expect(JSON.stringify(out[4])).toContain('first: 120 row(s)')
        expect(sent(withSavedResultsAsPointers(history, { ...copies, keepLastTurn: true }).messages.slice(5))).toBe(sent(history.slice(5)))
        expect(sent(withSavedResultsAsPointers(history, copies).messages)).toBe(sent(out))
        expect(sent(withSavedResultsAsPointers(history, { exists: () => false }).messages)).toBe(sent(history))
    })

    it('leaves the turn a run carries on whole, and counts what the last turn gave up', () => {
        const history = [userText('read'), ...fetched('c1', page('.rerun/pages/a.md'))]
        expect(sent(withSavedResultsAsPointers(history, { ...everyCopy, keepLastTurn: true }).messages)).toBe(sent(history))
        expect(withSavedResultsAsPointers(history, everyCopy).lastTurnChars).toBeGreaterThan(5_000)
    })
})

describe('pruneToolOutputs', () => {
    it('replaces large tool outputs before the tail and preserves the tail', () => {
        const big = 'y'.repeat(5000)
        const messages = [assistantCall('a'), toolResult('a', big), userText('recent')]
        const { messages: out, prunedCount } = pruneToolOutputs(messages, 2)
        expect(prunedCount).toBe(1)
        const pruned = (out[1].content as Array<{ output: { type: string; value: string } }>)[0]
        expect(pruned.output.type).toBe('text')
        expect(pruned.output.value).toContain('[pruned]')
        expect(out[2]).toEqual(messages[2])
    })

    it('keeps where a pruned paid answer is saved, whether the result came as JSON or as text', () => {
        const saved = '.rerun/paid-data/tiktok.video.detail-2026-10-15-call_1.json'
        const result = { saved, status: 'found', result: { output: { video: { desc: 'y'.repeat(5000) } } } }
        const messages = [assistantCall('a', 'paid_data'), toolResult('a', result, 'paid_data'), assistantCall('b', 'mcp__rerun__paid_data'), { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'b', toolName: 'mcp__rerun__paid_data', output: { type: 'text', value: JSON.stringify(result) } }] } as ModelMessage, userText('recent')]

        const { messages: out } = pruneToolOutputs(messages, 4)

        for (const index of [1, 3]) expect((out[index].content as Array<{ output: { value: string } }>)[0].output.value).toContain(`the whole answer is saved at ${saved}, read it with paid_data_read`)
    })

    it('keeps where a pruned page read is saved', () => {
        const saved = '.rerun/pages/acme.com/es.served.html'
        const result = `[200] https://acme.com/es\nSaved whole: ${saved} (read or grep it for anything this result leaves out)\n\n${'y'.repeat(5000)}`
        const messages = [assistantCall('a', 'web_fetch'), toolResult('a', result, 'web_fetch'), userText('recent')]

        const { messages: out } = pruneToolOutputs(messages, 2)

        expect((out[1].content as Array<{ output: { value: string } }>)[0].output.value).toContain(`the whole page is saved at ${saved}, read or grep it`)
    })

    it('keeps where a cut tool result is saved, not a path quoted in its head', () => {
        const saved = '.rerun/tool-results/gmail_fetch-2026-11-19-abc.txt'
        const quoted = 'The whole result of x is saved at .rerun/tool-results/x-2026-11-01-old.txt: read on'
        const result = `${quoted}${'y'.repeat(5000)}\n…\n[Cut at 40000 of 1048000 characters. The whole result of gmail_fetch is saved at ${saved}: read on with tool_result_read from offset 40000.]`
        const messages = [assistantCall('a', 'gmail_fetch'), toolResult('a', result, 'gmail_fetch'), userText('recent')]

        const { messages: out } = pruneToolOutputs(messages, 2)

        expect((out[1].content as Array<{ output: { value: string } }>)[0].output.value).toContain(`the whole result is saved at ${saved}, read it with tool_result_read`)
    })

    it('keeps where a page read back from a cut result is saved, and the tool that reads it', () => {
        const saved = '.rerun/tool-results/gmail_fetch-2026-11-19-abc.txt'
        const quoted = 'The whole result of x is saved at .rerun/tool-results/x-2026-11-01-old.txt: read on'
        const page = `${quoted}${'y'.repeat(5000)}\n[Characters 40000 to 78000 of 1048000 of the result saved at ${saved}: read on with tool_result_read from offset 78000.]`
        const messages = [assistantCall('a', 'tool_result_read'), toolResult('a', page, 'tool_result_read'), userText('recent')]

        const { messages: out } = pruneToolOutputs(messages, 2)

        const value = (out[1].content as Array<{ output: { value: string } }>)[0].output.value
        expect(value).toContain(`the whole result is saved at ${saved}, read it with tool_result_read`)
        expect(value).not.toContain('paid_data_read')
    })

    it('leaves small outputs untouched', () => {
        const messages = [assistantCall('a'), toolResult('a', 'ok'), userText('recent')]
        const { prunedCount } = pruneToolOutputs(messages, 3)
        expect(prunedCount).toBe(0)
    })

    it('does not prune tool outputs inside the tail', () => {
        const big = 'y'.repeat(5000)
        const messages = [assistantCall('a'), toolResult('a', big)]
        const { prunedCount } = pruneToolOutputs(messages, 0)
        expect(prunedCount).toBe(0)
    })
})

describe('repairToolPairs', () => {
    it('adds a stub result for a dangling tool call', () => {
        const out = repairToolPairs([assistantCall('a'), userText('hi')])
        expect(out).toHaveLength(3)
        expect(out[1].role).toBe('tool')
        const stub = (out[1].content as Array<{ toolCallId: string; output: { value: string } }>)[0]
        expect(stub.toolCallId).toBe('a')
        expect(out[2]).toEqual(userText('hi'))
    })

    it('drops an orphan tool result and the now-empty tool message', () => {
        const out = repairToolPairs([toolResult('z', 'orphan'), userText('hi')])
        expect(out).toHaveLength(1)
        expect(out[0]).toEqual(userText('hi'))
    })

    it('keeps an intact tool call/result pair unchanged', () => {
        const input = [assistantCall('b'), toolResult('b', 'ok')]
        const out = repairToolPairs(input)
        expect(out).toHaveLength(2)
        expect(out[0]).toEqual(input[0])
        expect(out[1]).toEqual(input[1])
    })
})

// A turn as a run on Claude Code stores it: the CLI ran the tool, so the call and its result are both
// provider-executed and both sit in the assistant message.
const CLAUDE_CODE_TURN: ModelMessage[] = [
    userText('What is in notes.txt?'),
    {
        role: 'assistant',
        content: [
            { type: 'tool-call', toolCallId: 'toolu_01QwE', toolName: 'mcp__rerun__read_file', input: { path: 'notes.txt' }, providerExecuted: true },
            { type: 'tool-result', toolCallId: 'toolu_01QwE', toolName: 'mcp__rerun__read_file', output: { type: 'text', value: 'hi' } },
            { type: 'text', text: 'notes.txt contains "hi".' },
        ],
    } as ModelMessage,
    userText('thanks'),
]

async function openAiChatBodyOf(messages: ModelMessage[]): Promise<{ messages: Array<{ role: string; content?: unknown; tool_calls?: Array<{ id: string }>; tool_call_id?: string }> }> {
    let body = ''
    const provider = createOpenAI({ apiKey: 'k', baseURL: 'https://api.mistral.ai/v1', fetch: async (_url, init) => {
        body = String(init?.body)
        return new Response(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }] }), { headers: { 'Content-Type': 'application/json' } })
    } })
    await generateText({ model: provider.chat('mistral-large-latest'), messages, maxRetries: 0 })
    return JSON.parse(body)
}

// A turn as a run on Codex stores it, its own web search included.
const CODEX_WEB_SEARCH = { type: 'webSearch', id: 'exec-1', query: 'bridge height', action: { type: 'search', query: null, queries: ['bridge height'] }, results: [{ type: 'text_result', title: 'bridge height', url: 'https://example.com' }] }
const CODEX_TURN: ModelMessage[] = [
    userText('Search, then list the files.'),
    {
        role: 'assistant',
        content: [
            { type: 'tool-call', toolCallId: 'exec-1', toolName: 'web_search', input: { ...CODEX_WEB_SEARCH, query: '', action: null, results: null }, providerExecuted: true },
            { type: 'tool-result', toolCallId: 'exec-1', toolName: 'web_search', output: { type: 'json', value: CODEX_WEB_SEARCH } },
            { type: 'tool-call', toolCallId: 'exec-2', toolName: 'shell_exec', input: { command: 'ls' }, providerExecuted: true },
            { type: 'tool-result', toolCallId: 'exec-2', toolName: 'shell_exec', output: { type: 'text', value: 'a.txt' } },
            { type: 'text', text: 'Done.' },
        ],
    } as ModelMessage,
    userText('thanks'),
]

type WireFetch = typeof globalThis.fetch

async function wireBodyOf(model: (fetch: WireFetch) => LanguageModel, messages: ModelMessage[]): Promise<Record<string, unknown>> {
    let body: string | undefined
    const fetch = (async (_url, init) => {
        body = String(init?.body)
        return new Response('{}', { status: 400 })
    }) as WireFetch
    const refused: unknown = await generateText({ model: model(fetch), messages, maxRetries: 0 }).catch((error: unknown) => error)
    if (body === undefined) throw refused
    return JSON.parse(body)
}

const anthropicModel = (fetch: WireFetch) => createAnthropic({ apiKey: 'k', fetch })('claude-opus-5-5')
const openAiModel = (fetch: WireFetch) => createOpenAI({ apiKey: 'k', fetch })('gpt-6-sol')
const googleModel = (fetch: WireFetch) => createGoogleGenerativeAI({ apiKey: 'k', fetch })('gemini-3-pro')

type AnthropicBlock = { type: string; id?: string; tool_use_id?: string }

function anthropicBlocksOf(body: Record<string, unknown>): string[][] {
    return (body.messages as Array<{ content: AnthropicBlock[] }>).map(message => message.content.map(block => [block.type, block.id ?? block.tool_use_id].filter(Boolean).join(' ')))
}

function openAiItemsOf(body: Record<string, unknown>): Array<string | undefined> {
    return (body.input as Array<{ type?: string; role?: string; call_id?: string }>).map(item => (item.call_id ? `${item.type} ${item.call_id}` : item.role))
}

describe('withToolResultsInToolMessages', () => {
    it('answers every call of a Claude Code turn in the OpenAI chat format', async () => {
        const sent = await openAiChatBodyOf(repairToolPairs(withToolResultsInToolMessages(CLAUDE_CODE_TURN)))

        expect(sent.messages.map(m => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'user'])
        expect(sent.messages[1].tool_calls?.map(call => call.id)).toEqual(['toolu_01QwE'])
        expect(sent.messages[2]).toMatchObject({ tool_call_id: 'toolu_01QwE', content: 'hi' })
        expect(sent.messages[3].content).toBe('notes.txt contains "hi".')
    })

    it('leaves a call without an answer when the turn is sent as it is stored', async () => {
        const sent = await openAiChatBodyOf(repairToolPairs(CLAUDE_CODE_TURN))

        expect(sent.messages.map(m => m.role)).toEqual(['user', 'assistant', 'user'])
        expect(sent.messages[1].tool_calls).toHaveLength(1)
    })

    it('leaves the turns of a tool Rerun ran untouched', () => {
        const turn = [userText('ls'), assistantCall('c1'), toolResult('c1', 'a.txt')]
        expect(withToolResultsInToolMessages(turn)).toEqual(turn)
    })

    // RER-270: the Anthropic SDK takes a provider-executed `web_search` for Anthropic's own.
    it('answers every call of a Codex turn in the Anthropic format', async () => {
        const body = await wireBodyOf(anthropicModel, repairToolPairs(withToolResultsInToolMessages(CODEX_TURN)))

        expect(anthropicBlocksOf(body)).toEqual([['text'], ['tool_use exec-1'], ['tool_result exec-1'], ['tool_use exec-2'], ['tool_result exec-2'], ['text'], ['text']])
        expect(JSON.stringify(body)).toContain('https://example.com')
    })

    it('answers every call of a Codex turn in the OpenAI responses format', async () => {
        const body = await wireBodyOf(openAiModel, repairToolPairs(withToolResultsInToolMessages(CODEX_TURN)))

        expect(openAiItemsOf(body)).toEqual([
            'user',
            'function_call exec-1',
            'function_call_output exec-1',
            'function_call exec-2',
            'function_call_output exec-2',
            'assistant',
            'user',
        ])
    })

    it('answers every call of a Codex turn in the Google format', async () => {
        const body = await wireBodyOf(googleModel, repairToolPairs(withToolResultsInToolMessages(CODEX_TURN)))

        const parts = (body.contents as Array<{ parts: Array<Record<string, unknown>> }>).flatMap(content => content.parts)
        expect(parts.flatMap(part => Object.keys(part)).filter(key => key.startsWith('function'))).toEqual(['functionCall', 'functionResponse', 'functionCall', 'functionResponse'])
    })

    // A plan that runs out during the first tool leaves a call and no result at all.
    it('keeps the call of a turn cut before its first result', async () => {
        const turn = [
            userText('search'),
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'exec-1', toolName: 'web_search', input: { type: 'webSearch', query: '' }, providerExecuted: true }] } as ModelMessage,
            userText('thanks'),
        ]
        const sent = repairToolPairs(withToolResultsInToolMessages(turn))

        expect(anthropicBlocksOf(await wireBodyOf(anthropicModel, sent))).toEqual([['text'], ['tool_use exec-1'], ['tool_result exec-1', 'text']])
        expect(openAiItemsOf(await wireBodyOf(openAiModel, sent))).toEqual(['user', 'function_call exec-1', 'function_call_output exec-1', 'user'])
    })

    // Anthropic refuses a tool_use whose tool_result is not in the very next message.
    it('puts a result that came late right after its call', async () => {
        const turn = [
            userText('both'),
            {
                role: 'assistant',
                content: [
                    { type: 'tool-call', toolCallId: 'a', toolName: 'shell_exec', input: {}, providerExecuted: true },
                    { type: 'tool-call', toolCallId: 'b', toolName: 'shell_exec', input: {}, providerExecuted: true },
                    { type: 'tool-result', toolCallId: 'a', toolName: 'shell_exec', output: { type: 'text', value: '1' } },
                    { type: 'text', text: 'One is back.' },
                    { type: 'tool-result', toolCallId: 'b', toolName: 'shell_exec', output: { type: 'text', value: '2' } },
                    { type: 'text', text: 'Both are.' },
                ],
            } as ModelMessage,
            userText('thanks'),
        ]
        const body = await wireBodyOf(anthropicModel, repairToolPairs(withToolResultsInToolMessages(turn)))

        expect(anthropicBlocksOf(body)).toEqual([['text'], ['tool_use a', 'tool_use b'], ['tool_result a', 'tool_result b'], ['text', 'text'], ['text']])
    })
})

describe('modelContextWindow', () => {
    it('serves the model API window when no provider is given', () => {
        expect(modelContextWindow('gpt-5.6-sol')).toBe(872_000)
    })

    it('caps a CLI provider to what its client actually allows', () => {
        expect(modelContextWindow('gpt-5.6-sol', 'codex')).toBe(272_000)
        expect(modelContextWindow('gpt-6-sol', 'codex')).toBe(272_000)
    })

    it('never raises a window above the model own limit', () => {
        expect(modelContextWindow('gpt-4o', 'codex')).toBe(128_000)
    })

    it('leaves non-CLI providers alone', () => {
        expect(modelContextWindow('gpt-5.6-sol', 'openai')).toBe(872_000)
    })

    it('gives a claude model the window a subscription serves it, the cautious one when it is unknown', () => {
        expect(modelContextWindow('claude-opus-5-6', 'claude')).toBe(1_000_000)
        expect(modelContextWindow('opus', 'claude')).toBe(1_000_000)
        expect(modelContextWindow('haiku', 'claude')).toBe(1_000_000)
        expect(modelContextWindow('claude-sonnet-4-6', 'claude')).toBe(200_000)
        expect(modelContextWindow('claude-sonnet-4-6', 'anthropic')).toBe(1_000_000)
        expect(modelContextWindow('claude-haiku-4-5', 'claude')).toBe(200_000)
        expect(modelContextWindow('claude-nova-9', 'claude')).toBe(200_000)
    })

    it('keeps the 1M window on the claude ids that ask for it', () => {
        expect(modelContextWindow('claude-sonnet-5[1m]', 'claude')).toBe(1_000_000)
    })

    // The session that could no longer be answered: ~421k tokens on codex/gpt-5.6-sol. The old
    // 1_050_000 window put the trigger at 787_500 and compaction never ran.
    it('would have compacted the session that got stuck', () => {
        const window = modelContextWindow('gpt-5.6-sol', 'codex')!
        expect(421_000).toBeGreaterThan(window * COMPACTION_TRIGGER_RATIO)
    })
})

describe('withoutReasoning', () => {
    it('drops the thought and keeps everything the turn actually did', () => {
        const message = {
            role: 'assistant',
            content: [
                { type: 'reasoning', text: 'They probably mean the second invoice.', providerOptions: { anthropic: { signature: 'sig-1' } } },
                { type: 'text', text: 'Invoice #2 is overdue.' },
                { type: 'tool-call', toolCallId: 'c1', toolName: 'shell_exec', input: { command: 'ls' } },
            ],
        } as ModelMessage

        expect(withoutReasoning(message)).toEqual({
            role: 'assistant',
            content: [
                { type: 'text', text: 'Invoice #2 is overdue.' },
                { type: 'tool-call', toolCallId: 'c1', toolName: 'shell_exec', input: { command: 'ls' } },
            ],
        })
    })

    it('hands back the very same message when there is nothing to drop', () => {
        const plain = userText('hello')
        const call = assistantCall('c1')
        const referenced = { role: 'assistant', content: [{ type: 'text', text: 'Done.', providerOptions: { openai: { itemId: 'msg_1', phase: 'final_answer' } } }] } as ModelMessage

        expect(withoutReasoning(plain)).toBe(plain)
        expect(withoutReasoning(call)).toBe(call)
        expect(withoutReasoning(referenced)).toBe(referenced)
    })

    // RER-138: a step of an OpenAI reasoning model, as the box stored it. Replayed without its reasoning
    // item, the call still went out as a reference to its stored item, which OpenAI refuses on every
    // later message of the conversation: "Item 'fc_…' of type 'function_call' was provided without its
    // required 'reasoning' item: 'rs_…'".
    const REASONING_ID = 'rs_033c4a0c6a47b33a006afbf3fd0c0c87d29fd7d570d1efe98b'
    const CALL_ID = 'fc_033c4a0c6a47b33a006afbf402050887d289123a4d7a05bdf3'
    const reasonedStep = {
        role: 'assistant',
        content: [
            { type: 'reasoning', text: '', providerOptions: { openai: { itemId: REASONING_ID, reasoningEncryptedContent: 'gAAAAABq-encrypted' } } },
            { type: 'tool-call', toolCallId: 'call_1', toolName: 'brain_search', input: { query: 'invoices' }, providerOptions: { openai: { itemId: CALL_ID } } },
            { type: 'text', text: 'Found them.', providerOptions: { openai: { itemId: 'msg_1', phase: 'final_answer' } } },
        ],
    } as ModelMessage

    it('drops the OpenAI item ids of a step whose reasoning it drops, and keeps the rest', () => {
        expect(withoutReasoning(reasonedStep)).toEqual({
            role: 'assistant',
            content: [
                { type: 'tool-call', toolCallId: 'call_1', toolName: 'brain_search', input: { query: 'invoices' } },
                { type: 'text', text: 'Found them.', providerOptions: { openai: { phase: 'final_answer' } } },
            ],
        })
    })

    it('sends OpenAI the replayed call in full, never as a reference to an item that needs its reasoning', async () => {
        let body: { input: Array<{ type?: string; id?: string; call_id?: string }> } | null = null
        const openai = createOpenAI({
            apiKey: 'sk-test',
            fetch: async (_url, init) => {
                body = JSON.parse(String(init?.body))
                return new Response(JSON.stringify({ error: { message: 'captured' } }), { status: 400 })
            },
        })
        const history: ModelMessage[] = [
            userText('find the invoices'),
            reasonedStep,
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: 'brain_search', output: { type: 'text', value: '2 found' } }] } as ModelMessage,
            userText('and the overdue ones?'),
        ]

        await generateText({ model: openai('gpt-6-luna'), messages: history.map(withoutReasoning), maxRetries: 0 }).catch(() => undefined)

        const input = body!.input
        expect(input.some(item => item.type === 'item_reference')).toBe(false)
        expect(input).toContainEqual(expect.objectContaining({ type: 'function_call', call_id: 'call_1', name: 'brain_search' }))
    })
})

describe('summaryAsk', () => {
    it('asks for a summary of everything, and carries an earlier summary over rather than starting again', () => {
        expect(summaryAsk()).toContain('Summarise everything above.')
        expect(summaryAsk()).not.toContain('start from that summary')
        expect(summaryAsk(true)).toContain('start from that summary, keep every fact of it that still stands')
        expect(summaryAsk(true)).toContain("Leave out its sections of identifiers and of the user's own words")
        expect(summaryAsk(true)).toContain('Write the handoff summary now')
    })
})
