import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server as McpProtocolServer } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { asSchema, type ToolSet } from 'ai'
import { bestEffort, errorMessage } from '@rerun/contracts'
import { geminiCompatibleSchema } from '../agents/google-tool-schema.js'
import type { ScreenshotLookup } from '../agents/cli-mcp-config.js'
import { BRIDGE_SERVER_NAME } from '../agents/types.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { capToolResult, TOOL_RESULT_READ_TOOL, toolResultText } from './builtin/tool-result-file.js'

// Rerun's tools as Antigravity reaches them: an MCP server over loopback HTTP (the only transport
// `agy` takes from a client), behind a token only this run knows. Two limits of `agy` shape it:
// - a call is cut at 180 s whatever the server says, so a longer one answers at 165 s with an id and
//   goes on; `tool_result_wait` waits for it, as long as the run lasts;
// - a result past 10 KiB, or an image, is saved to a file instead of being read: the text is cut
//   below that here and saved whole in the workspace, for `tool_result_read` to read on.
export const AGY_TOOL_ANSWER_MS = 165_000
export const AGY_RESULT_MAX_BYTES = 9_000
export const AGY_WAIT_TOOL = 'tool_result_wait'
const WAIT_MS = 150_000

type Pending = { name: string; result: Promise<CallToolResult> }

export type AgyBridge = { url: string; bearerToken: string; close: () => Promise<void> }

// How many characters of `text` fit in `bytes` of UTF-8.
export function charsWithinBytes(text: string, bytes: number): number {
    if (Buffer.byteLength(text) <= bytes) return text.length
    let low = 0
    let high = Math.min(text.length, bytes)
    while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (Buffer.byteLength(text.slice(0, mid)) <= bytes) low = mid
        else high = mid - 1
    }
    return low
}

const isZodLike = (schema: unknown) => !!schema && typeof schema === 'object' && ('_def' in schema || '~standard' in schema || 'jsonSchema' in schema)

function listedTools(tools: ToolSet) {
    const listed = Object.entries(tools)
        .filter(([, t]) => typeof t.execute === 'function' && isZodLike(t.inputSchema))
        .map(([name, t]) => ({ name, description: t.description ?? name, inputSchema: geminiCompatibleSchema(asSchema(t.inputSchema).jsonSchema) as { type: 'object'; [key: string]: unknown } }))
    listed.push({
        name: AGY_WAIT_TOOL,
        description: 'Wait for the result of a tool call that answered it was still running, by the id it gave.',
        inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The id the call gave.' } }, required: ['id'] },
    })
    return listed
}

export type AgyBridgeOptions = { agentId: string; screenshots?: ScreenshotLookup; signal?: AbortSignal; answerMs?: number; waitMs?: number }

export async function serveAgyBridge(tools: ToolSet, { agentId, screenshots, signal, answerMs = AGY_TOOL_ANSWER_MS, waitMs = WAIT_MS }: AgyBridgeOptions): Promise<AgyBridge> {
    const bearerToken = randomBytes(32).toString('hex')
    const pending = new Map<string, Pending>()
    const listed = listedTools(tools)

    const text = (value: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) })

    const shown = async (name: string, value: unknown): Promise<CallToolResult> => {
        const whole = toolResultText(value)
        const limit = charsWithinBytes(whole, AGY_RESULT_MAX_BYTES)
        const cut = await capToolResult(agentId, name, whole, undefined, limit)
        const id = (value as { screenshotId?: unknown } | null)?.screenshotId
        const screenshot = typeof id === 'string' ? screenshots?.(id) : undefined
        return { content: [{ type: 'text', text: cut }, ...(screenshot ? [{ type: 'image' as const, data: screenshot.image.toString('base64'), mimeType: screenshot.mediaType }] : [])] }
    }

    const run = async (name: string, args: Record<string, unknown>, abortSignal: AbortSignal | undefined): Promise<CallToolResult> => {
        const t = tools[name]
        if (!t?.execute) return text(`No tool named ${name}.`, true)
        // A page of a saved result is read in pieces that pass whole.
        const input = name === TOOL_RESULT_READ_TOOL ? { ...args, limit: Math.min(Number(args.limit) || AGY_RESULT_MAX_BYTES, AGY_RESULT_MAX_BYTES) } : args
        try {
            return await shown(name, await t.execute(input, { toolCallId: newId(), messages: [], abortSignal }))
        } catch (error) {
            return text(errorMessage(error), true)
        }
    }

    const answerInTime = async (name: string, result: Promise<CallToolResult>, withinMs: number, id = newId()): Promise<CallToolResult> => {
        let timer: NodeJS.Timeout | undefined
        const late = new Promise<'late'>(resolve => {
            timer = setTimeout(() => resolve('late'), withinMs)
        })
        const outcome = await Promise.race([result, late])
        clearTimeout(timer)
        if (outcome !== 'late') {
            pending.delete(id)
            return outcome
        }
        pending.set(id, { name, result })
        return text(`${name} is still running. Call ${AGY_WAIT_TOOL} with id "${id}" to wait for its result; do not call ${name} again.`)
    }

    const call = async (name: string, args: Record<string, unknown>): Promise<CallToolResult> => {
        if (name === AGY_WAIT_TOOL) {
            const id = String(args.id ?? '')
            const held = pending.get(id)
            if (!held) return text(`No call is waiting under id "${id}": its result was already given.`, true)
            return answerInTime(held.name, held.result, waitMs, id)
        }
        // The work belongs to the run, not to Antigravity's request: a call cut at 180 s keeps going.
        return answerInTime(name, run(name, args, signal), answerMs)
    }

    const server: Server = createServer((req, res) => {
        if (req.headers.authorization !== `Bearer ${bearerToken}`) return void res.writeHead(401).end()
        const mcp = new McpProtocolServer({ name: BRIDGE_SERVER_NAME, version: '1.0.0' }, { capabilities: { tools: {} } })
        mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listed }))
        mcp.setRequestHandler(CallToolRequestSchema, async request => call(request.params.name, request.params.arguments ?? {}))
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => bestEffort(Promise.all([transport.close(), mcp.close()]), 'closing an antigravity bridge request', { agent: agentId }))
        mcp.connect(transport)
            .then(() => transport.handleRequest(req, res))
            .catch(error => {
                logger.warn({ err: error, agent: agentId }, 'antigravity bridge: request failed')
                if (!res.headersSent) res.writeHead(500).end()
            })
    })
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => resolve())
    })
    const { port } = server.address() as AddressInfo
    return {
        url: `http://127.0.0.1:${port}/mcp`,
        bearerToken,
        close: () =>
            new Promise(resolve => {
                pending.clear()
                server.close(() => resolve())
                server.closeAllConnections()
            }),
    }
}
