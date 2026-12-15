import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { deserializeMessage, serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { bestEffort, errorMessage } from '@rerun/contracts'
import { productName } from '../brand/brand.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import type { RemoteConnection } from '../remote/connection.js'
import { listComputerViews, liveConnection } from '../remote/registry.js'
import { computerRefusal, coworkerView } from '../remote/policy.js'

export type RemoteStdioServer = { name: string; command: string; args: string[]; env: Record<string, string>; runsOn: string }

const START_TIMEOUT_MS = 30_000

// A word a POSIX shell reads back as it is, for the policy that reads the command line.
const shellWord = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`)

export function remoteCommandLine(server: Pick<RemoteStdioServer, 'command' | 'args'>): string {
    return [server.command, ...server.args].map(shellWord).join(' ')
}

// A stdio MCP server started on a linked computer: the JSON-RPC lines the client writes go over the
// computer's link (`mcp.send`), and what the server prints comes back as `mcp.output` events. Nobody
// is in a chat to say yes to a server the pool keeps for every run, so it starts only where the
// computer's owner already lets work through without anyone there, as a scheduled script does.
export class RemoteStdioTransport implements Transport {
    onclose?: () => void
    onerror?: (error: Error) => void
    onmessage?: (message: JSONRPCMessage) => void

    private readonly procId = newId()
    private connection: RemoteConnection | null = null
    private unsubscribe: (() => void) | null = null
    private pending = ''
    private closed = false
    // Why the server stopped (its exit code and stderr, the link dropping): the SDK client only says
    // "Connection closed".
    stopReason: Error | null = null

    constructor(private readonly server: RemoteStdioServer) {}

    async start(): Promise<void> {
        const command = remoteCommandLine(this.server)
        const view = (await listComputerViews()).find(computer => computer.id === this.server.runsOn)
        if (!view) throw new Error(`${this.server.name} runs on a computer that is no longer linked to this workspace.`)
        // Named by where it sits, never by its value: the rest of that value may hold a secret already resolved.
        const asFile = (value: string) => value.includes('${file:')
        const unreadable = this.server.args.some(asFile) ? 'one of its arguments' : Object.entries(this.server.env).find(([, value]) => asFile(value))?.[0]
        if (unreadable) throw new Error(`${this.server.name} reads a secret as a file (${unreadable}), which a server on #${view.handle} cannot: pass it as a variable instead.`)
        // Every coworker shares the server: it follows the computer, with nothing of "Always asks".
        const refusal = computerRefusal(coworkerView(view, null), command)
        if (refusal) throw new Error(refusal)
        const connection = liveConnection(view.id)
        if (!connection) throw new Error(`#${view.handle} was offline: the ${productName()} app is not running on it, or it is asleep.`)
        if (!connection.offers('mcp')) throw new Error(`#${view.handle} does not run MCP servers: update ${productName()} on it.`)
        this.connection = connection
        this.unsubscribe = connection.onEvent(event => {
            if (event.event === 'mcp.output' && event.procId === this.procId) this.receive(event.data)
            if (event.event === 'mcp.exited' && event.procId === this.procId) this.ended(new Error(`${this.server.name} stopped on #${view.handle}${event.code !== null ? ` (exit code ${event.code})` : ''}${event.stderr ? `: ${event.stderr.trim().slice(-500)}` : ''}`))
        })
        connection.onClose(() => this.ended(new Error(`#${view.handle} went offline.`)))
        try {
            await connection.call('mcp.start', { procId: this.procId, command: this.server.command, args: this.server.args, env: this.server.env, author: `MCP server ${this.server.name}` }, { timeoutMs: START_TIMEOUT_MS })
        } catch (err) {
            this.ended()
            // A start that timed out may still have spawned the server there.
            bestEffort(connection.call('mcp.stop', { procId: this.procId }), 'stopping an MCP server after its failed start failed', { server: this.server.name })
            throw new Error(`${this.server.name} could not start on #${view.handle}: ${(err as Error).message}`)
        }
    }

    async send(message: JSONRPCMessage): Promise<void> {
        if (!this.connection || this.closed) throw new Error(`${this.server.name} is not running.`)
        await this.connection.call('mcp.send', { procId: this.procId, data: serializeMessage(message) })
    }

    async close(): Promise<void> {
        const connection = this.connection
        if (this.closed) return
        this.ended()
        await connection?.call('mcp.stop', { procId: this.procId }).catch(err => logger.warn({ server: this.server.name, err: errorMessage(err) }, 'mcp: remote server not stopped'))
    }

    private receive(data: string): void {
        this.pending += data
        let index = this.pending.indexOf('\n')
        while (index !== -1) {
            const line = this.pending.slice(0, index).replace(/\r$/, '')
            this.pending = this.pending.slice(index + 1)
            index = this.pending.indexOf('\n')
            if (!line.trim()) continue
            try {
                this.onmessage?.(deserializeMessage(line))
            } catch (err) {
                this.onerror?.(err as Error)
            }
        }
    }

    private ended(reason?: Error): void {
        if (this.closed) return
        this.closed = true
        this.stopReason = reason ?? null
        this.unsubscribe?.()
        if (reason) this.onerror?.(reason)
        this.onclose?.()
    }
}
