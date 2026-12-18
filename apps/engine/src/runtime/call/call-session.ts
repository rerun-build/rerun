import type { Provider, ReasoningEffort } from '@rerun/contracts'
import type { ToolSet } from 'ai'
import type { Options, Query, SDKMessage, SDKUserMessage } from 'ai-sdk-provider-claude-code'
import { claudeContextCapture, type ClaudeCompaction, type ClaudeContextCapture } from '../../agents/claude-context.js'
import { ensureCliAuth } from '../../connections/cli-auth.js'
import { claudeTokenOf } from '../../connections/claude-token.js'
import { syncCodexAuth } from '../../connections/codex-auth.js'
import type { LoadedConnection } from '../../connections/types.js'
import { logger } from '../../lib/logger.js'
import { sdkQuery } from './call-sdk.js'

// A voice call keeps one CLI for all its turns: a Claude Code or a `codex app-server` started per
// message costs seconds before its first word, one kept open answers in well under one. Claude gets
// only each new message, the CLI holding the conversation in between; Codex resumes its thread on the
// server that already has it loaded. Anything unexpected closes the session, and the next turn runs
// the usual way, with the whole stored history: nothing is lost, it is only slower.

export const CALL_EFFORT = 'low' satisfies ReasoningEffort
const IDLE_MS = 120_000
const MAX_OPEN_CALLS = 3
const DRAIN_WAIT_MS = 5_000
// A Claude Code asked to close gets this long to flush its transcript before it is killed.
const CLOSE_GRACE_MS = 2_000

class Inbox<T> implements AsyncIterable<T> {
    private items: T[] = []
    private waiting: { resolve: (result: IteratorResult<T>) => void; reject: (failure: unknown) => void } | null = null
    private closed = false
    private failure: unknown = undefined

    push(item: T): void {
        if (this.closed) return
        if (this.waiting) {
            const { resolve } = this.waiting
            this.waiting = null
            resolve({ value: item, done: false })
        } else this.items.push(item)
    }

    // A reader already waiting gets the failure too: the turn under way fails instead of ending short.
    end(failure?: unknown): void {
        if (this.closed) return
        this.closed = true
        this.failure = failure
        if (this.waiting) {
            const { resolve, reject } = this.waiting
            this.waiting = null
            if (failure) reject(failure)
            else resolve({ value: undefined as T, done: true })
        }
    }

    [Symbol.asyncIterator](): AsyncIterator<T> {
        return {
            next: async () => {
                if (this.items.length) return { value: this.items.shift()!, done: false }
                if (this.closed) {
                    if (this.failure) throw this.failure
                    return { value: undefined as T, done: true }
                }
                return new Promise<IteratorResult<T>>((resolve, reject) => (this.waiting = { resolve, reject }))
            },
            return: async () => ({ value: undefined as T, done: true }),
        }
    }
}

export type CallTurnTiming = { warm: boolean; turnIndex: number; spawnMs: number | null }

type Binding = { tools: ToolSet; onCompaction?: (compaction: ClaudeCompaction) => void; runId: string; thinkingOff: boolean }

// What makes a kept CLI the right one for a turn: the same conversation, sign-in, model and tools. A
// tool added during the call (an app just connected) is unknown to the CLI, so it starts again.
export type CallFit = { sessionId: string; provider: Provider; connection: LoadedConnection | null; model: string; toolsKey: string }

type Closable = { close(): Promise<void> | void }

export class CallSession {
    readonly key: string
    readonly fit: CallFit
    readonly capture: ClaudeContextCapture
    // The Claude token the CLI was started with: once the connection holds another, the CLI's is revoked.
    readonly spawnToken: string | undefined
    readonly signal: AbortSignal
    dead = false
    turns = 0
    timing: CallTurnTiming | null = null

    private query: Query | undefined
    private readonly input = new Inbox<SDKUserMessage>()
    private readonly callAbort = new AbortController()
    private current: Inbox<SDKMessage> | null = null
    private idle: Promise<void> = Promise.resolve()
    private settleIdle: (() => void) | null = null
    private bound: Binding | null = null
    private routed: ToolSet | null = null
    private releaseLease: (() => void) | null = null
    private idleTimer: ReturnType<typeof setTimeout> | null = null
    private effort: unknown
    private thinkingOff = false
    private codex: Closable | null = null
    private relays: (() => Promise<void>) | null = null
    private retiring = false

    constructor(key: string, fit: CallFit) {
        this.key = key
        this.fit = fit
        this.spawnToken = claudeTokenOf(fit.connection)
        this.signal = this.callAbort.signal
        this.capture = claudeContextCapture(fit.connection?.id, compaction => {
            this.bound?.onCompaction?.(compaction)
            // The CLI summed up the conversation in its own words: the next turn starts again from the stored one.
            if (compaction.status === 'done') this.retiring = true
        })
    }

    // True once the CLI holds the conversation, so a turn sends it only the new message.
    get opened(): boolean {
        return this.fit.provider === 'codex' ? this.codex !== null : this.query !== undefined
    }

    async lease(): Promise<void> {
        if (!this.releaseLease) this.releaseLease = await ensureCliAuth(this.fit.provider, this.fit.connection)
    }

    // The CLI is handed its bridge once, when it starts: every later call finds the tool of the turn
    // that is running by its name.
    routedTools(sent: ToolSet): ToolSet {
        if (this.routed) return this.routed
        this.routed = Object.fromEntries(
            Object.entries(sent).map(([name, tool]) => [
                name,
                {
                    ...tool,
                    execute: async (args: unknown, options: unknown) => {
                        const live = this.bound?.tools[name]
                        if (!live?.execute) throw new Error(`no live turn for ${name}`)
                        return (live.execute as (a: unknown, o: unknown) => unknown)(args, options)
                    },
                },
            ]),
        ) as ToolSet
        return this.routed
    }

    // Codex's server is opened by the first turn and kept for the others, with the relays it reaches
    // the apps' servers through: their addresses are written in its configuration.
    keepCodex<T extends Closable>(open: () => T): T {
        this.codex ??= open()
        return this.codex as T
    }

    adoptRelays(close: () => Promise<void>): boolean {
        if (this.relays) return false
        this.relays = close
        return true
    }

    bind(binding: Binding): void {
        this.bound = binding
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.idleTimer = null
    }

    unbind(runId: string): void {
        if (this.bound?.runId !== runId) return
        this.bound = null
        if (this.dead) return
        if (this.retiring) return closeCall(this.key, 'compacted by the CLI')
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.idleTimer = setTimeout(() => closeCall(this.key, 'idle'), IDLE_MS)
        this.idleTimer.unref?.()
    }

    liveTurn = (turn: { message: SDKUserMessage; options: Options; signal?: AbortSignal }): AsyncIterable<SDKMessage> => this.runTurn(turn)

    private async *runTurn({ message, options, signal }: { message: SDKUserMessage; options: Options; signal?: AbortSignal }): AsyncGenerator<SDKMessage> {
        if (this.dead) throw new Error('the call session is closed')
        const drained = await Promise.race([this.idle.then(() => true), new Promise<boolean>(resolve => setTimeout(() => resolve(false), DRAIN_WAIT_MS))])
        if (!drained) {
            closeCall(this.key, 'previous turn never ended')
            throw new Error('the previous turn of the call never ended')
        }
        const warm = !!this.query
        let spawnMs: number | null = null
        if (!this.query) {
            const query = await sdkQuery()
            const opened = Date.now()
            this.thinkingOff = !!this.bound?.thinkingOff
            this.query = query({ prompt: this.input, options: { ...options, abortController: this.callAbort, ...(this.thinkingOff ? { thinking: { type: 'disabled' as const } } : {}) } })
            this.effort = (options as { effort?: unknown }).effort
            this.capture.settings.onQueryCreated?.(this.query)
            void this.read()
            spawnMs = Date.now() - opened
        } else {
            const thinkingOff = !!this.bound?.thinkingOff
            if (thinkingOff !== this.thinkingOff) {
                this.thinkingOff = thinkingOff
                await this.query.setMaxThinkingTokens(thinkingOff ? 0 : null).catch(err => logger.warn({ err, call: this.key }, 'changing the thinking of the call failed'))
            }
            const effort = (options as { effort?: unknown }).effort
            if (effort !== this.effort) {
                this.effort = effort
                await this.query.applyFlagSettings({ effortLevel: (effort ?? null) as never }).catch(err => logger.warn({ err, call: this.key }, 'changing the effort of the call failed'))
            }
        }
        this.turns += 1
        this.timing = { warm, turnIndex: this.turns, spawnMs }
        const turn = new Inbox<SDKMessage>()
        this.current = turn
        this.idle = new Promise<void>(resolve => (this.settleIdle = resolve))
        // Stop interrupts the turn, not the call: the CLI stays up for the next one.
        const interrupt = () => void this.query?.interrupt().catch(err => logger.warn({ err, call: this.key }, 'interrupting the call failed'))
        signal?.addEventListener('abort', interrupt, { once: true })
        this.input.push(message)
        try {
            for await (const item of turn) {
                yield item
                if (item.type === 'result') return
            }
        } finally {
            signal?.removeEventListener('abort', interrupt)
        }
    }

    retire(reason: string): void {
        closeCall(this.key, reason)
    }

    // Codex has no turn of its own to count: the run marks it, so the timing reads the same for both.
    codexTurn(): void {
        const warm = this.turns > 0
        this.turns += 1
        this.timing = { warm, turnIndex: this.turns, spawnMs: null }
    }

    private async read(): Promise<void> {
        const query = this.query!
        let failure: unknown
        try {
            for await (const message of query) {
                this.current?.push(message)
                if (message.type === 'result') {
                    this.current?.end()
                    this.current = null
                    this.settleIdle?.()
                    this.settleIdle = null
                }
            }
        } catch (err) {
            failure = err
        }
        this.dead = true
        this.current?.end(failure ?? new Error('the Claude Code process of the call exited'))
        this.current = null
        this.settleIdle?.()
        closeCall(this.key, failure ? 'process failed' : 'process ended')
    }

    async close(): Promise<void> {
        this.dead = true
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.callAbort.abort()
        this.input.end()
        const query = this.query
        if (query) setTimeout(() => query.close?.(), CLOSE_GRACE_MS).unref?.()
        const codex = this.codex
        this.codex = null
        // Codex writes its refreshed sign-in to auth.json only once it has exited, hence the sync after.
        if (codex) await Promise.resolve(codex.close()).catch(err => logger.warn({ err, call: this.key }, 'closing the codex server of the call failed'))
        if (codex) await syncCodexAuth(this.fit.connection).catch(err => logger.warn({ err, call: this.key }, 'syncing the codex sign-in after the call failed'))
        await this.relays?.().catch(err => logger.warn({ err, call: this.key }, 'closing the relays of the call failed'))
        this.relays = null
        this.releaseLease?.()
        this.releaseLease = null
    }
}

const calls = new Map<string, CallSession>()

const keyOf = (agentId: string, callId: string) => `${agentId}:${callId}`

function fits(call: CallSession, fit: CallFit): boolean {
    const was = call.fit
    if (was.sessionId !== fit.sessionId || was.provider !== fit.provider || was.connection?.id !== fit.connection?.id || was.model !== fit.model || was.toolsKey !== fit.toolsKey) return false
    return fit.provider !== 'claude' || call.spawnToken === claudeTokenOf(fit.connection)
}

// The session of a call, or none: a call over its cap runs the usual way. One that no longer fits
// (another conversation, model, sign-in or set of tools) is closed and a new one opens in its place.
export function callSessionFor(agentId: string, callId: string, fit: CallFit): CallSession | undefined {
    if (fit.provider !== 'claude' && fit.provider !== 'codex') return undefined
    const key = keyOf(agentId, callId)
    const existing = calls.get(key)
    if (existing && !existing.dead && fits(existing, fit)) return existing
    if (existing) closeCall(key, 'no longer fits the turn')
    if (calls.size >= MAX_OPEN_CALLS) {
        logger.warn({ call: key, open: calls.size }, 'too many open calls, this one runs cold')
        return undefined
    }
    const created = new CallSession(key, fit)
    calls.set(key, created)
    logger.info({ call: key, session: fit.sessionId, provider: fit.provider, model: fit.model }, 'call session opened')
    return created
}

// The key of the tools a turn hands its CLI: the bridged ones and the apps' servers.
export function callToolsKey(tools: ToolSet, serverNames: readonly string[]): string {
    return [...Object.keys(tools).sort(), '|', ...[...serverNames].sort()].join(',')
}

function closeCall(key: string, reason: string): void {
    const call = calls.get(key)
    if (!call) return
    calls.delete(key)
    void call.close()
    logger.info({ call: key, reason, turns: call.turns }, 'call session closed')
}

export function endCall(agentId: string, callId: string): boolean {
    const key = keyOf(agentId, callId)
    const had = calls.has(key)
    closeCall(key, 'ended by the caller')
    return had
}

// A message sent outside the call (typed on the web during it) is one the CLI never saw.
export function closeCallsOfSession(agentId: string, sessionId: string, reason = 'message outside the call'): void {
    for (const [key, call] of [...calls]) if (key.startsWith(`${agentId}:`) && call.fit.sessionId === sessionId) closeCall(key, reason)
}

export function closeAllCalls(): void {
    for (const key of [...calls.keys()]) closeCall(key, 'engine stopping')
}

export function openCallCount(): number {
    return calls.size
}
