import { describe, expect, it } from 'vitest'
import { cacheWriteSplit, notePrefix, prefixBreakOf, prefixPiecesOf } from './cache-telemetry.js'

const system = (text: string) => ({ role: 'system', content: [{ type: 'text', text, cache_control: { type: 'ephemeral', ttl: '1h' } }] })
const user = (text: string, marked = false) => ({ role: 'user', content: [{ type: 'text', text, ...(marked ? { cache_control: { type: 'ephemeral', ttl: '1h' } } : {}) }] })
const assistant = (text: string) => ({ role: 'assistant', content: text })
const chatBody = (messages: unknown[], tools: unknown[] = [{ type: 'function', function: { name: 'fs_read' } }]) => ({ model: 'anthropic/claude-haiku-5.5', tools, messages: [system('stable'), system('volatile'), ...messages], prompt_cache_key: 'session-1' })

describe('the cache writes of a call, by TTL', () => {
    it('reads the split Anthropic sends, from the API and from the Claude CLI alike', () => {
        const raw = { input_tokens: 4, cache_read_input_tokens: 9000, cache_creation_input_tokens: 1200, cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 1000 } }
        expect(cacheWriteSplit({ raw }, undefined)).toEqual({ fiveMinutes: 200, hour: 1000 })
    })

    it('falls back on the usage the Anthropic provider keeps in its metadata', () => {
        expect(cacheWriteSplit({}, { anthropic: { usage: { cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 700 } } } })).toEqual({ fiveMinutes: 0, hour: 700 })
    })

    it('knows no split where OpenRouter and the hub only count the whole', () => {
        const raw = { prompt_tokens: 11431, prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 11427 } }
        expect(cacheWriteSplit({ raw }, { openai: {} })).toEqual({ fiveMinutes: null, hour: null })
        expect(cacheWriteSplit(undefined, undefined)).toEqual({ fiveMinutes: null, hour: null })
    })
})

describe('the pieces of a request', () => {
    it('reads the OpenAI chat format: its system messages, then its messages', () => {
        expect(prefixPiecesOf(JSON.stringify(chatBody([user('hi')]))).map(p => p.label)).toEqual(['model', 'tools', 'system:0', 'system:1', 'message:0'])
    })

    it('reads the Anthropic format the same way, its system apart', () => {
        const body = { model: 'claude-haiku-5-5', tools: [{ name: 'fs_read' }], tool_choice: { type: 'auto' }, system: [{ type: 'text', text: 'stable' }, { type: 'text', text: 'volatile' }], messages: [user('hi'), assistant('hello')] }
        expect(prefixPiecesOf(body).map(p => p.label)).toEqual(['model', 'tools', 'tool_choice', 'system:0', 'system:1', 'message:0', 'message:1'])
    })

    it('leaves out the markers that move from one step to the next', () => {
        const [, , , , marked] = prefixPiecesOf(chatBody([user('hi', true)]))
        const [, , , , unmarked] = prefixPiecesOf({ ...chatBody([user('hi')]), prompt_cache_key: 'another' })
        expect(marked).toEqual(unmarked)
    })

    it('reads nothing in what is no request', () => {
        expect(prefixPiecesOf(undefined)).toEqual([])
        expect(prefixPiecesOf('not json')).toEqual([])
    })
})

describe('what broke the cached prefix', () => {
    const first = prefixPiecesOf(chatBody([user('Read the page', true)]))
    const before = { pieces: first, inputTokens: 10_000 }

    it('says nothing when the step read what the step before it left', () => {
        const next = prefixPiecesOf(chatBody([user('Read the page'), assistant('Done'), user('Thanks', true)]))
        expect(prefixBreakOf(before, next, 9_600)).toBeNull()
    })

    it('names the first piece that changed when the read fell short', () => {
        const edited = prefixPiecesOf(chatBody([user('Read the other page'), assistant('Done'), user('Thanks', true)]))
        expect(prefixBreakOf(before, edited, 3_000)).toBe('message:0')
        const tools = prefixPiecesOf(chatBody([user('Read the page'), assistant('Done')], [{ type: 'function', function: { name: 'web_fetch' } }]))
        expect(prefixBreakOf(before, tools, 0)).toBe('tools')
    })

    it('says the provider dropped the cache itself when nothing changed', () => {
        const next = prefixPiecesOf(chatBody([user('Read the page'), assistant('Done'), user('Thanks')]))
        expect(prefixBreakOf(before, next, 0)).toBe('unchanged')
    })

    it('expects nothing of a prompt too short to be cached, nor of a first step', () => {
        expect(prefixBreakOf({ pieces: first, inputTokens: 900 }, first, 0)).toBeNull()
        expect(prefixBreakOf(undefined, first, 0)).toBeNull()
    })

    it('compares each step with the step before it in the same conversation only', () => {
        expect(notePrefix('a:s1', chatBody([user('one')]), { inputTokens: 10_000, cachedInputTokens: 0 })).toBeNull()
        expect(notePrefix('a:s2', chatBody([user('two')]), { inputTokens: 10_000, cachedInputTokens: 0 })).toBeNull()
        expect(notePrefix('a:s1', chatBody([user('one changed'), assistant('ok'), user('next')]), { inputTokens: 10_500, cachedInputTokens: 0 })).toBe('message:0')
        expect(notePrefix('a:s1', chatBody([user('one changed'), assistant('ok'), user('next'), assistant('ok'), user('again')]), { inputTokens: 11_000, cachedInputTokens: 10_400 })).toBeNull()
    })

    it('compares a summary with the step before it without standing for the conversation', () => {
        notePrefix('a:s4', chatBody([user('one')]), { inputTokens: 10_000, cachedInputTokens: 0 })
        expect(notePrefix('a:s4', { model: 'm', messages: [user('summarise')] }, { inputTokens: 10_000, cachedInputTokens: 0 }, { keep: false })).toBe('model')
        expect(notePrefix('a:s4', chatBody([user('one'), assistant('ok'), user('two')]), { inputTokens: 10_500, cachedInputTokens: 9_900 })).toBeNull()
    })

    it('says nothing for a provider that does not count its cache', () => {
        notePrefix('a:s5', chatBody([user('one')]), { inputTokens: 10_000 })
        expect(notePrefix('a:s5', chatBody([user('changed')]), { inputTokens: 10_000 })).toBeNull()
    })

    it('starts the chain again after a request it cannot read', () => {
        notePrefix('a:s3', chatBody([user('one')]), { inputTokens: 10_000, cachedInputTokens: 0 })
        expect(notePrefix('a:s3', undefined, { inputTokens: 10_000, cachedInputTokens: 0 })).toBeNull()
        expect(notePrefix('a:s3', chatBody([user('two')]), { inputTokens: 10_000, cachedInputTokens: 0 })).toBeNull()
    })
})
