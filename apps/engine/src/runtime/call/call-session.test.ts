import type { ToolSet } from 'ai'
import type { Options, SDKMessage, SDKUserMessage } from 'ai-sdk-provider-claude-code'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeCompaction } from '../../agents/claude-context.js'
import type { LoadedConnection } from '../../connections/types.js'

// `silent`: the next messages get no answer, as from a process about to die.
type FakeQuery = AsyncIterable<SDKMessage> & { pushed: SDKUserMessage[]; interrupt: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; setMaxThinkingTokens: ReturnType<typeof vi.fn>; applyFlagSettings: ReturnType<typeof vi.fn>; exit: () => void; options: Options; silent: boolean }

const queries: FakeQuery[] = []
let compactionHandler: ((compaction: ClaudeCompaction) => void) | undefined

// Stands in for Claude Code: every message pushed gets a text and a result, until the process exits.
function fakeQuery({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): FakeQuery {
    let exit!: () => void
    const exited = new Promise<IteratorResult<SDKUserMessage>>(resolve => (exit = () => resolve({ value: undefined as never, done: true })))
    const pushed: SDKUserMessage[] = []
    const query: FakeQuery = {
        pushed,
        options,
        exit,
        silent: false,
        interrupt: vi.fn(async () => {}),
        close: vi.fn(),
        setMaxThinkingTokens: vi.fn(async () => {}),
        applyFlagSettings: vi.fn(async () => {}),
        async *[Symbol.asyncIterator]() {
            const input = prompt[Symbol.asyncIterator]()
            for (;;) {
                const next = await Promise.race([input.next(), exited])
                if (next.done) return
                pushed.push(next.value)
                if (query.silent) continue
                yield { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } } } as unknown as SDKMessage
                yield { type: 'result' } as unknown as SDKMessage
            }
        },
    }
    queries.push(query)
    return query
}

const release = vi.fn()
const syncCodexAuth = vi.fn(async () => {})
const tokens = new Map<string, string>()

vi.mock('./call-sdk.js', () => ({ sdkQuery: async () => fakeQuery }))
vi.mock('../../connections/cli-auth.js', () => ({ ensureCliAuth: vi.fn(async () => release) }))
vi.mock('../../connections/claude-token.js', () => ({ claudeTokenOf: (connection: LoadedConnection | null) => (connection ? tokens.get(connection.id) : undefined) }))
vi.mock('../../connections/codex-auth.js', () => ({ syncCodexAuth: (...args: unknown[]) => syncCodexAuth(...(args as [])) }))
vi.mock('../../agents/claude-context.js', () => ({
    claudeContextCapture: (_connectionId: string | undefined, onCompaction: (compaction: ClaudeCompaction) => void) => {
        compactionHandler = onCompaction
        return { settings: {}, read: () => undefined }
    },
}))

const { callSessionFor, callToolsKey, closeAllCalls, closeCallsOfSession, endCall, openCallCount } = await import('./call-session.js')

const connection = { id: 'conn-1' } as LoadedConnection
const tools = { search: { execute: vi.fn(async () => 'turn one') } } as unknown as ToolSet
const fit = (overrides: Partial<Parameters<typeof callSessionFor>[2]> = {}) => ({ sessionId: 'session-1', provider: 'claude' as const, connection, model: 'claude-opus-5-5', toolsKey: callToolsKey(tools, []), ...overrides })
const message = (text: string): SDKUserMessage => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, parent_tool_use_id: null, session_id: '' })

async function turn(session: NonNullable<ReturnType<typeof callSessionFor>>, text: string, runId = text, signal?: AbortSignal): Promise<SDKMessage[]> {
    session.bind({ tools, runId, thinkingOff: true })
    const seen: SDKMessage[] = []
    for await (const item of session.liveTurn({ message: message(text), options: { effort: 'low' } as Options, signal })) seen.push(item)
    session.unbind(runId)
    return seen
}

beforeEach(() => {
    queries.length = 0
    tokens.set('conn-1', 'token-a')
    release.mockClear()
    syncCodexAuth.mockClear()
})

afterEach(() => {
    closeAllCalls()
    vi.useRealTimers()
})

describe('a call session on Claude Code', () => {
    it('keeps one process for every turn and pushes it only the new message', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await session.lease()
        expect(session.opened).toBe(false)
        const first = await turn(session, 'hello')
        expect(first.at(-1)?.type).toBe('result')
        expect(session.opened).toBe(true)

        expect(callSessionFor('agent-1', 'call-1', fit())).toBe(session)
        await turn(session, 'and now?')

        expect(queries).toHaveLength(1)
        expect(queries[0]!.pushed.map(pushed => (pushed.message.content as { text: string }[])[0]!.text)).toEqual(['hello', 'and now?'])
        expect(session.timing).toEqual({ warm: true, turnIndex: 2, spawnMs: null })
    })

    it('starts the process with thinking off', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        expect(queries[0]!.options.thinking).toEqual({ type: 'disabled' })
    })

    it('interrupts the turn on Stop without closing the call', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        const stop = new AbortController()
        session.bind({ tools, runId: 'r2', thinkingOff: true })
        const iterator = session.liveTurn({ message: message('long one'), options: {} as Options, signal: stop.signal })[Symbol.asyncIterator]()
        await iterator.next()
        stop.abort()
        expect(queries[0]!.interrupt).toHaveBeenCalledOnce()
        await iterator.return?.()
        expect(session.dead).toBe(false)
    })

    it('routes a tool of the CLI to the turn running now', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        const routed = session.routedTools(tools)
        const later = { search: { execute: vi.fn(async () => 'turn two') } } as unknown as ToolSet
        session.bind({ tools: later, runId: 'r2', thinkingOff: true })
        await expect((routed.search!.execute as (a: unknown, o: unknown) => Promise<unknown>)({}, {})).resolves.toBe('turn two')
        expect(session.routedTools(later)).toBe(routed)
    })

    it('closes on hang-up and lets go of the token lease', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] })
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await session.lease()
        await turn(session, 'hello')
        expect(endCall('agent-1', 'call-1')).toBe(true)
        expect(session.dead).toBe(true)
        expect(openCallCount()).toBe(0)
        await vi.runAllTimersAsync()
        expect(queries[0]!.close).toHaveBeenCalledOnce()
        expect(release).toHaveBeenCalledOnce()
        expect(endCall('agent-1', 'call-1')).toBe(false)
    })

    it('closes after two minutes without a turn', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] })
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        await vi.advanceTimersByTimeAsync(119_000)
        expect(session.dead).toBe(false)
        await vi.advanceTimersByTimeAsync(2_000)
        expect(session.dead).toBe(true)
    })

    it('closes when the process exits, and the next turn opens a new one', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        queries[0]!.exit()
        await vi.waitFor(() => expect(session.dead).toBe(true))
        const next = callSessionFor('agent-1', 'call-1', fit())!
        expect(next).not.toBe(session)
        expect(next.opened).toBe(false)
    })

    it('fails the turn under way when the process exits in the middle of it', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        queries[0]!.silent = true
        session.bind({ tools, runId: 'r2', thinkingOff: true })
        const iterator = session.liveTurn({ message: message('still there?'), options: {} as Options })[Symbol.asyncIterator]()
        const next = iterator.next()
        await vi.waitFor(() => expect(queries[0]!.pushed).toHaveLength(2))
        queries[0]!.exit()
        await expect(next).rejects.toThrow('process of the call exited')
        expect(session.dead).toBe(true)
    })

    it('closes on a failed turn', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        session.retire('turn failed')
        expect(session.dead).toBe(true)
    })

    it('closes after the turn the CLI compacted its context in', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        session.bind({ tools, runId: 'r1', thinkingOff: true })
        compactionHandler?.({ status: 'done', tokensRecovered: 1000 })
        expect(session.dead).toBe(false)
        session.unbind('r1')
        expect(session.dead).toBe(true)
    })

    it.each([
        ['another conversation', { sessionId: 'session-2' }],
        ['another model', { model: 'claude-sonnet-5-5' }],
        ['a new tool', { toolsKey: callToolsKey({ ...tools, other: {} } as unknown as ToolSet, []) }],
        ['a new app server', { toolsKey: callToolsKey(tools, ['gmail']) }],
    ])('starts again on %s', async (_, change) => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        const next = callSessionFor('agent-1', 'call-1', fit(change))!
        expect(next).not.toBe(session)
        expect(session.dead).toBe(true)
    })

    it('starts again once the Claude token was refreshed, the CLI holding a revoked one', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        await turn(session, 'hello')
        tokens.set('conn-1', 'token-b')
        expect(callSessionFor('agent-1', 'call-1', fit())).not.toBe(session)
    })

    it('closes when a message outside the call reaches the same conversation', async () => {
        const session = callSessionFor('agent-1', 'call-1', fit())!
        closeCallsOfSession('agent-1', 'session-2')
        expect(session.dead).toBe(false)
        closeCallsOfSession('agent-1', 'session-1')
        expect(session.dead).toBe(true)
    })

    it('opens three calls at most, the others run cold', () => {
        expect(callSessionFor('agent-1', 'call-1', fit())).toBeDefined()
        expect(callSessionFor('agent-2', 'call-2', fit())).toBeDefined()
        expect(callSessionFor('agent-3', 'call-3', fit())).toBeDefined()
        expect(callSessionFor('agent-4', 'call-4', fit())).toBeUndefined()
    })

    it('keeps nothing open for a model on an API', () => {
        expect(callSessionFor('agent-1', 'call-1', fit({ provider: 'anthropic' }))).toBeUndefined()
    })
})

describe('a call session on Codex', () => {
    it('keeps the server and its relays for every turn, and closes them on hang-up', async () => {
        const server = { close: vi.fn(async () => {}) }
        const open = vi.fn(() => server)
        const relays = vi.fn(async () => {})
        const session = callSessionFor('agent-1', 'call-1', fit({ provider: 'codex', model: 'gpt-6-sol' }))!
        expect(session.keepCodex(open)).toBe(server)
        expect(session.adoptRelays(relays)).toBe(true)
        session.codexTurn()
        expect(session.opened).toBe(true)

        expect(callSessionFor('agent-1', 'call-1', fit({ provider: 'codex', model: 'gpt-6-sol' }))).toBe(session)
        expect(session.keepCodex(open)).toBe(server)
        expect(session.adoptRelays(async () => {})).toBe(false)
        session.codexTurn()
        expect(open).toHaveBeenCalledOnce()
        expect(session.timing).toEqual({ warm: true, turnIndex: 2, spawnMs: null })

        endCall('agent-1', 'call-1')
        await vi.waitFor(() => expect(relays).toHaveBeenCalledOnce())
        expect(server.close).toHaveBeenCalledOnce()
        expect(syncCodexAuth).toHaveBeenCalledWith(connection)
    })
})
