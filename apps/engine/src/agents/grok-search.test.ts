import { readFileSync } from 'node:fs'
import type { ModelMessage } from 'ai'
import { vi } from 'vitest'

vi.mock('../connections/grok-token.js', () => ({
    grokAccessToken: (connection: { env: Record<string, string> }) => connection.env.GROK_OAUTH_TOKEN,
    ensureGrokToken: async () => {},
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { stepCountIs, streamText, tool, wrapLanguageModel } = await import('ai')
const { z } = await import('zod')
const { grokLanguageModel } = await import('./grok.js')
const { grokWebSearchRefused, resetGrokSearchRefusalsForTests } = await import('./grok-search.js')
const { repairToolPairs, withToolResultsInToolMessages } = await import('../runtime/compaction/repair.js')

// A real answer of the subscription's proxy (grok-4.7, 2026-12-28), its encrypted reasoning cut short:
// three X searches (`custom_tool_call`), a web search and a reply with its links.
const SEARCHES = readFileSync(new URL('./__fixtures__/grok/x-and-web-search.sse', import.meta.url), 'utf8')
const PLAIN = readFileSync(new URL('./__fixtures__/grok/step-3.sse', import.meta.url), 'utf8')
// A function call of the model (`call-…`), here to a tool of the X app it was not sent.
const X_APP_CALL = readFileSync(new URL('./__fixtures__/grok/step-1.sse', import.meta.url), 'utf8').replaceAll('"name":"get_weather"', '"name":"x_create_post"')

type Sent = { body: Record<string, unknown> }

function grokConnection(id = 'grokcnx') {
    return { id, config: { name: 'Grok', provider: 'grok' as const, models: ['grok-4.7'], extraModels: [], createdAt: '' }, env: { GROK_OAUTH_TOKEN: 'access-1' } }
}

function proxy(answers: (() => Response)[]) {
    const sent: Sent[] = []
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
        sent.push({ body: JSON.parse(String(init?.body)) as Record<string, unknown> })
        const answer = answers.shift()
        if (!answer) throw new Error('no answer left')
        return answer()
    }) as typeof fetch
    return sent
}

const sse = (text: string) => () => new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } })
const refused = (message: string) => () => new Response(JSON.stringify({ code: 'invalid-argument', error: message }), { status: 400, headers: { 'content-type': 'application/json' } })
const toolTypes = (request: Sent) => ((request.body.tools ?? []) as { type: string; name?: string }[]).map(entry => entry.name ?? entry.type)

const readFile = tool({ description: 'Read a file', inputSchema: z.object({ path: z.string() }), execute: async () => 'never called' })

function run(connection: ReturnType<typeof grokConnection>, search: boolean, messages: Parameters<typeof streamText>[0]['messages'] = [{ role: 'user', content: 'The latest posts of @xai, and how many replies the last one got.' }]) {
    const grok = grokLanguageModel(connection, 'grok-4.7', 'session-1', { search })
    return streamText({ model: wrapLanguageModel({ model: grok.model, middleware: grok.middleware }), messages, tools: { fs_read: readFile }, stopWhen: stepCountIs(4) })
}

const realFetch = globalThis.fetch

beforeEach(() => resetGrokSearchRefusalsForTests())
afterEach(() => {
    globalThis.fetch = realFetch
})

describe("a Grok run with the subscription's own search", () => {
    it('asks for X and web search beside its own tools', async () => {
        const sent = proxy([sse(PLAIN)])
        await run(grokConnection(), true).consumeStream()
        expect(toolTypes(sent[0]!)).toEqual(['fs_read', 'x_search', 'web_search'])
    })

    it('asks for neither without the web', async () => {
        const sent = proxy([sse(PLAIN)])
        await run(grokConnection(), false).consumeStream()
        expect(toolTypes(sent[0]!)).toEqual(['fs_read'])
    })

    it("shows xAI's searches as steps run by the provider, and ends the turn on the reply", async () => {
        proxy([sse(SEARCHES)])
        const result = run(grokConnection(), true)
        const steps = await result.steps

        expect(steps).toHaveLength(1)
        expect(steps[0]!.finishReason).toBe('stop')
        const calls = steps[0]!.toolCalls.map(call => ({ toolName: call.toolName, input: call.input, providerExecuted: call.providerExecuted }))
        expect(calls).toEqual([
            { toolName: 'x_search', input: { query: 'from:xai', search: 'x_keyword_search' }, providerExecuted: true },
            { toolName: 'web_search', input: { query: 'site:x.com/xai/status Grok 2026' }, providerExecuted: true },
            { toolName: 'x_search', input: { url: 'https://x.com/i/status/2072342803787702422', search: 'x_thread_fetch' }, providerExecuted: true },
            { toolName: 'x_search', input: { query: 'from:SpaceXSI', search: 'x_keyword_search' }, providerExecuted: true },
        ])
        expect(steps[0]!.toolResults.map(result => result.toolName)).toEqual(['x_search', 'web_search', 'x_search', 'x_search'])
        expect(await result.text).toContain('https://x.com/SpaceXSI/status/2135486869874081979')
    })

    it('shows the reply after the searches, apart from the words written before them', async () => {
        proxy([sse(SEARCHES)])
        const [answer] = (await run(grokConnection(), true).response).messages
        const parts = (answer!.content as { type: string; text?: string }[]).filter(part => part.type !== 'reasoning')

        expect(parts.map(part => part.type)).toEqual(['text', 'tool-call', 'tool-result', 'tool-call', 'tool-result', 'tool-call', 'tool-result', 'tool-call', 'tool-result', 'text'])
        expect(parts[0]!.text).toMatch(/^I still/)
        expect(parts.at(-1)!.text).toMatch(/^The/)
        expect(parts.at(-1)!.text).toContain('https://x.com/SpaceXSI/status/2135486869874081979')
    })

    // As the run hands them over, and as the next message reads them back from the conversation's history.
    const replays = {
        'as the run hands them over': (messages: ModelMessage[]) => messages,
        'read back from the history': (messages: ModelMessage[]) => repairToolPairs(withToolResultsInToolMessages(messages)),
    }

    it.each(Object.entries(replays))('sends the next turn without the searches it already ran, %s', async (_, replay) => {
        const sent = proxy([sse(SEARCHES), sse(PLAIN)])
        const first = run(grokConnection(), true)
        const answered = (await first.response).messages
        await run(grokConnection(), true, replay([{ role: 'user', content: 'The latest posts of @xai.' }, ...answered, { role: 'user', content: 'Thanks.' }])).consumeStream()

        const input = sent[1]!.body.input as { type?: string; role?: string; call_id?: string; id?: string; content?: { text: string }[] }[]
        const kinds = new Set(input.map(item => item.type ?? item.role))
        expect(kinds).toEqual(new Set(['user', 'reasoning', 'assistant']))
        expect(input.some(item => /^(?:xs|ws)_/.test(item.call_id ?? ''))).toBe(false)
        expect(JSON.stringify(input)).not.toContain('item_reference')

        // The reply the screen shows in two pieces goes back as the one message xAI wrote.
        const written = answered.flatMap(message => (message.role === 'assistant' && Array.isArray(message.content) ? message.content.flatMap(part => (part.type === 'text' ? [part.text] : [])) : [])).join('')
        const replayed = input.filter(item => item.role === 'assistant')
        expect(replayed).toHaveLength(1)
        expect(replayed[0]!.id).toBe('msg_5f6c3f43-0e42-9f54-954a-a143f510da77')
        expect(replayed[0]!.content!.map(part => part.text).join('')).toBe(written)
    })

    it("leaves a call of the model to a tool it was not sent as the model's own", async () => {
        proxy([sse(X_APP_CALL), sse(PLAIN)])
        const steps = await run(grokConnection(), true).steps

        expect(steps[0]!.finishReason).toBe('tool-calls')
        const calls = steps.flatMap(step => step.toolCalls)
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.every(call => call.toolName === 'x_create_post' && !call.providerExecuted)).toBe(true)
    })

    it('keeps the web search of an account refused X search, and stops asking for X', async () => {
        const sent = proxy([refused('X search is not available for this account'), sse(PLAIN), sse(PLAIN)])
        const connection = grokConnection('refused-x')
        expect(await run(connection, true).text).toBeTruthy()
        await run(connection, true).consumeStream()

        expect(sent.map(toolTypes)).toEqual([['fs_read', 'x_search', 'web_search'], ['fs_read', 'web_search'], ['fs_read', 'web_search']])
        expect(grokWebSearchRefused('refused-x')).toBe(false)
    })

    it('goes on without any search when the account is refused both, and says so for its tools', async () => {
        const sent = proxy([refused('X search is not available for this account'), refused('web_search is not enabled for this team'), sse(PLAIN), sse(PLAIN)])
        const connection = grokConnection('refused-all')
        expect(await run(connection, true).text).toBeTruthy()
        await run(connection, true).consumeStream()

        expect(sent.map(toolTypes)).toEqual([['fs_read', 'x_search', 'web_search'], ['fs_read', 'web_search'], ['fs_read'], ['fs_read']])
        expect(grokWebSearchRefused('refused-all')).toBe(true)
        expect(grokWebSearchRefused('grokcnx')).toBe(false)
    })

    it('keeps a refusal that is not about the search as it is', async () => {
        const sent = proxy([refused('The model grok-4.7 does not exist or your team abc does not have access to it.')])
        await expect(run(grokConnection(), true).text).rejects.toThrow()
        expect(sent).toHaveLength(1)
    })
})
