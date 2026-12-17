import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

// The Agent Client Protocol as Antigravity's `agy acp` and Kimi Code's `kimi acp` speak it (version 1,
// newline-delimited JSON-RPC 2.0 on stdio). Only what Rerun uses: the session calls, the updates they stream, and the
// requests the agent asks back (permissions), which Rerun answers itself.

export type AcpError = { code: number; message: string; data?: unknown }

export class AcpRequestError extends Error {
    constructor(
        readonly method: string,
        readonly rpc: AcpError,
    ) {
        super(rpc.message)
        this.name = 'AcpRequestError'
    }
}

class AcpClosedError extends Error {
    constructor(
        readonly detail: string,
        label: string,
    ) {
        super(`${label} stopped: ${detail}`)
        this.name = 'AcpClosedError'
    }
}

export type AcpContentBlock = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string } | { type: string; [key: string]: unknown }

// The `session/update` variants `agy` emits (1.5.32), each with the fields Rerun reads.
export type AcpToolCall = {
    sessionUpdate: 'tool_call' | 'tool_call_update'
    toolCallId: string
    name?: string
    title?: string
    kind?: string
    status?: 'pending' | 'in_progress' | 'completed' | 'failed'
    rawInput?: unknown
    rawOutput?: unknown
    content?: Array<{ type: string; content?: AcpContentBlock }>
    locations?: Array<{ path: string }>
    _meta?: Record<string, unknown>
}

export type AcpTurnUsage = { inputTokens?: number; outputTokens?: number; thoughtTokens?: number; cachedReadTokens?: number; cachedWriteTokens?: number; totalTokens?: number }

export type AcpUpdate =
    | { sessionUpdate: 'agent_message_chunk' | 'agent_thought_chunk' | 'user_message_chunk'; content: AcpContentBlock; messageId?: string }
    | AcpToolCall
    | { sessionUpdate: 'usage_update'; used: number; size: number; _meta?: { antigravity?: { turnUsage?: AcpTurnUsage } } }
    | { sessionUpdate: string; [key: string]: unknown }

type AcpPermissionOption = { optionId: string; name?: string; kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string }
export type AcpPermissionRequest = { sessionId: string; toolCall: AcpToolCall; options: AcpPermissionOption[] }
export type AcpPermissionOutcome = { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } }

export type AcpStopReason = 'end_turn' | 'cancelled' | 'refusal' | 'max_tokens' | 'max_turn_requests' | string
export type AcpPromptResult = { stopReason: AcpStopReason; usage?: AcpTurnUsage }

type AcpConfigOption = { id: string; category?: string; type?: string; currentValue?: string; options?: Array<{ value: string; name?: string }> }
type AcpTier = { id: string; name: string; upgradeUri?: string }
export type AcpSession = {
    sessionId: string
    models?: { availableModels?: Array<{ modelId: string; name?: string }>; currentModelId?: string }
    configOptions?: AcpConfigOption[]
    _meta?: { antigravity?: { tier?: AcpTier } }
}

type AcpHttpServer = { type: 'http'; name: string; url: string; headers: Array<{ name: string; value: string }> }
type AcpStdioServer = { name: string; command: string; args: string[]; env: Array<{ name: string; value: string }> }
export type AcpMcpServer = AcpHttpServer | AcpStdioServer

export type AcpSessionMeta = { antigravity: { systemPrompt?: { append: string }; eagerMcpServers?: string[] } }

type Pending = { method: string; resolve: (value: unknown) => void; reject: (error: Error) => void }

type IncomingRequest = { id: number | string; method: string; params: unknown }

export type AcpHandlers = {
    onUpdate: (sessionId: string, update: AcpUpdate) => void
    onPermission: (request: AcpPermissionRequest) => Promise<AcpPermissionOutcome>
}

const MAX_LINE = 32 * 1024 * 1024

export class AcpConnection {
    private nextId = 1
    private readonly pending = new Map<number, Pending>()
    private closedWith: AcpClosedError | null = null

    constructor(
        private readonly child: ChildProcess,
        private readonly handlers: AcpHandlers,
        private readonly label: string,
    ) {
        const lines = createInterface({ input: child.stdout!, crlfDelay: Infinity })
        lines.on('line', line => this.receive(line))
        child.on('exit', (code, signal) => this.fail(`exited with ${signal ?? code}`))
        child.on('error', error => this.fail(error.message))
        child.stdin?.on('error', error => this.fail(error.message))
    }

    get closed(): boolean {
        return this.closedWith !== null
    }

    request<Result>(method: string, params: unknown, signal?: AbortSignal): Promise<Result> {
        if (this.closedWith) return Promise.reject(this.closedWith)
        const id = this.nextId++
        return new Promise<Result>((resolve, reject) => {
            const abort = () => {
                this.pending.delete(id)
                reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted'))
            }
            if (signal?.aborted) return abort()
            signal?.addEventListener('abort', abort, { once: true })
            this.pending.set(id, {
                method,
                resolve: value => {
                    signal?.removeEventListener('abort', abort)
                    resolve(value as Result)
                },
                reject: error => {
                    signal?.removeEventListener('abort', abort)
                    reject(error)
                },
            })
            this.send({ jsonrpc: '2.0', id, method, params })
        })
    }

    notify(method: string, params: unknown): void {
        if (!this.closedWith) this.send({ jsonrpc: '2.0', method, params })
    }

    kill(): void {
        this.fail('closed by the engine')
        this.child.kill('SIGTERM')
        const hard = setTimeout(() => this.child.kill('SIGKILL'), 5_000)
        hard.unref()
        this.child.once('exit', () => clearTimeout(hard))
    }

    private send(message: unknown): void {
        this.child.stdin?.write(`${JSON.stringify(message)}\n`)
    }

    private fail(detail: string): void {
        if (this.closedWith) return
        this.closedWith = new AcpClosedError(detail, this.label)
        for (const pending of this.pending.values()) pending.reject(this.closedWith)
        this.pending.clear()
    }

    private receive(line: string): void {
        if (line.length > MAX_LINE || !line.startsWith('{')) return
        let message: { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: AcpError }
        try {
            message = JSON.parse(line)
        } catch {
            return
        }
        if (message.method && message.id !== undefined) return void this.answer({ id: message.id, method: message.method, params: message.params })
        if (message.method === 'session/update') {
            const params = message.params as { sessionId: string; update: AcpUpdate }
            if (params?.sessionId && params.update) this.handlers.onUpdate(params.sessionId, params.update)
            return
        }
        if (message.method || typeof message.id !== 'number') return
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new AcpRequestError(pending.method, message.error))
        else pending.resolve(message.result)
    }

    // A request the agent asks back. Rerun answers the permissions itself; anything else it does not
    // offer (the client advertises no file system and no terminal) is refused.
    private async answer(request: IncomingRequest): Promise<void> {
        if (request.method === 'session/request_permission') {
            const result = await this.handlers.onPermission(request.params as AcpPermissionRequest).catch((): AcpPermissionOutcome => ({ outcome: { outcome: 'cancelled' } }))
            return this.send({ jsonrpc: '2.0', id: request.id, result })
        }
        this.send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: `${request.method} is not offered by this client` } })
    }
}
