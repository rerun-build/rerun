import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-bridge-'))

const { afterEach, describe, expect, it, vi } = await import('vitest')
const { tool } = await import('ai')
const { z } = await import('zod')
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { AjvJsonSchemaValidator } = await import('@modelcontextprotocol/sdk/validation/ajv-provider.js')
const { TOOL_CALL_TOOL, bridgedToolCallTool } = await import('./tool-search.js')
const { AGY_RESULT_MAX_BYTES, serveAgyBridge } = await import('./agy-bridge.js')
const { ACP_WAIT_TOOL, charsWithinBytes } = await import('./acp-bridge.js')
const { mkdir } = await import('node:fs/promises')
const { workspaceDir } = await import('../config/paths.js')
const { saveToolResult, toolResultReadTool, TOOL_RESULT_READ_TOOL } = await import('./builtin/tool-result-file.js')

const AGENT = 'bridge-agent'
await mkdir(workspaceDir(AGENT), { recursive: true })

let gate: () => void = () => {}
let aborted: unknown = null
const tools = {
    ...toolResultReadTool(AGENT),
    echo: tool({ description: 'Echo the text.', inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => ({ echoed: text }) }),
    long: tool({ description: 'A long answer.', inputSchema: z.object({}), execute: async () => `${'é'.repeat(20_000)}END` }),
    slow: tool({ description: 'Waits for the test.', inputSchema: z.object({ reason: z.string().optional() }), execute: (): Promise<string> => new Promise<string>(resolve => (gate = () => resolve('slow done'))) }),
    failing: tool({ description: 'Throws.', inputSchema: z.object({ reason: z.string().optional() }), execute: async (): Promise<string> => {
        throw new Error('it broke')
    } }),
    list: tool({ description: 'Lists a folder.', inputSchema: z.object({ path: z.string().default('.') }), execute: async ({ path }) => ({ listed: path }) }),
    shot: tool({ description: 'A screenshot.', inputSchema: z.object({}), execute: async () => ({ screenshotId: 'shot-1' }) }),
    stuck: tool({
        description: 'Runs until it is stopped.',
        inputSchema: z.object({}),
        execute: (_input, { abortSignal }): Promise<string> =>
            new Promise<string>(resolve =>
                abortSignal?.addEventListener('abort', () => {
                    aborted = abortSignal.reason
                    resolve('stopped')
                }),
            ),
    }),
}

const closers: Array<() => Promise<void>> = []
afterEach(async () => {
    for (const close of closers.splice(0)) await close()
})

async function connect(answerMs = 10_000, served: Parameters<typeof serveAgyBridge>[0] = tools) {
    const screenshot = { image: Buffer.from('png'), mediaType: 'image/png' }
    const bridge = await serveAgyBridge(served, { agentId: AGENT, answerMs, waitMs: 2_000, screenshots: id => (id === 'shot-1' ? (screenshot as never) : undefined) })
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(bridge.url), { requestInit: { headers: { Authorization: `Bearer ${bridge.bearerToken}` } } }))
    closers.push(async () => {
        await client.close()
        await bridge.close()
    })
    return { bridge, client }
}

const textOf = (result: Awaited<ReturnType<InstanceType<typeof Client>['callTool']>>) => (result.content as Array<{ type: string; text?: string }>).filter(part => part.type === 'text').map(part => part.text).join('')

describe('the MCP server of Rerun tools for Antigravity', () => {
    it('lists the tools with their schemas and the wait tool', async () => {
        const { client } = await connect()
        const { tools: listed } = await client.listTools()
        expect(listed.map(t => t.name)).toEqual([TOOL_RESULT_READ_TOOL, 'echo', 'long', 'slow', 'failing', 'list', 'shot', 'stuck', ACP_WAIT_TOOL])
        expect(listed[1]!.inputSchema).toMatchObject({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'] })
    })

    it('runs a tool and answers its result', async () => {
        const { client } = await connect()
        expect(JSON.parse(textOf(await client.callTool({ name: 'echo', arguments: { text: 'hi' } })))).toEqual({ echoed: 'hi' })
    })

    it('checks a call against the schema of its tool first, and fills its defaults, as the AI SDK would', async () => {
        const { client } = await connect()
        expect(JSON.parse(textOf(await client.callTool({ name: 'list', arguments: {} })))).toEqual({ listed: '.' })
        const refused = await client.callTool({ name: 'echo', arguments: {} })
        expect(refused).toMatchObject({ isError: true })
        expect(textOf(refused)).toMatch(/^These arguments do not fit echo: .+ Nothing was run\.$/s)
    })

    it('cuts a result to what Antigravity reads inline, and saves it whole', async () => {
        const { client } = await connect()
        const text = textOf(await client.callTool({ name: 'long', arguments: {} }))
        expect(Buffer.byteLength(text)).toBeLessThan(AGY_RESULT_MAX_BYTES + 600)
        expect(text).toMatch(/Cut at \d+ of 20003 characters\. The whole result of long is saved at \.rerun\/tool-results\//)
    })

    it('answers a call still running before Antigravity cuts it, and hands its result to the wait tool', async () => {
        const { client } = await connect(50)
        const first = textOf(await client.callTool({ name: 'slow', arguments: {} }))
        const id = /id "([^"]+)"/.exec(first)?.[1]
        expect(first).toContain(`slow is still running. Call ${ACP_WAIT_TOOL}`)
        gate()
        expect(textOf(await client.callTool({ name: ACP_WAIT_TOOL, arguments: { id } }))).toBe('slow done')
        expect(textOf(await client.callTool({ name: ACP_WAIT_TOOL, arguments: { id } }))).toContain('No call is waiting')
    })

    it('reports an error as an error, and a tool it does not have', async () => {
        const { client } = await connect()
        expect(await client.callTool({ name: 'failing', arguments: {} })).toMatchObject({ isError: true, content: [{ type: 'text', text: 'it broke' }] })
        expect(await client.callTool({ name: 'nope', arguments: {} })).toMatchObject({ isError: true })
    })

    it('attaches the screenshot a result names', async () => {
        const { client } = await connect()
        const result = await client.callTool({ name: 'shot', arguments: {} })
        expect((result.content as Array<{ type: string }>).map(part => part.type)).toEqual(['text', 'image'])
    })

    it('reads a saved result in pages that pass whole, whatever the bytes of a character', async () => {
        const { client } = await connect()
        const saved = await saveToolResult(AGENT, 'web_fetch', `${'é'.repeat(30_000)}END`)
        const page = textOf(await client.callTool({ name: TOOL_RESULT_READ_TOOL, arguments: { saved, offset: 0 } }))
        expect(Buffer.byteLength(page)).toBeLessThanOrEqual(AGY_RESULT_MAX_BYTES)
        expect(page).not.toContain('Cut at')
        expect(page).toMatch(/\[Characters 0 to \d+ of 30003 of the result saved at .*: read on with tool_result_read from offset \d+\.\]$/)
    })

    it('stops a call still running when the turn ends', async () => {
        const { bridge, client } = await connect(50)
        expect(textOf(await client.callTool({ name: 'stuck', arguments: {} }))).toContain('stuck is still running')
        await bridge.close()
        await vi.waitFor(() => expect(aborted).toBeInstanceOf(Error))
    })

    it('runs a tool held back through tool_call with its arguments, as agy checks them against the listed schema', async () => {
        const held = { browser_navigate: tool({ description: 'Open a page.', inputSchema: z.object({ url: z.string() }), execute: async ({ url }) => ({ opened: url }) }) }
        const { client } = await connect(10_000, bridgedToolCallTool(name => (name === 'browser_navigate' ? held.browser_navigate : undefined), () => false))
        const listed = (await client.listTools()).tools.find(t => t.name === TOOL_CALL_TOOL)!
        const call = { tool: 'browser_navigate', arguments: { url: 'https://flow.google.com/' } }
        const validate = new AjvJsonSchemaValidator().getValidator(listed.inputSchema as never)
        expect(validate(call)).toMatchObject({ valid: true })
        expect(validate({ ...call, extra: 1 })).toMatchObject({ valid: false })
        expect(JSON.parse(textOf(await client.callTool({ name: TOOL_CALL_TOOL, arguments: call })))).toEqual({ opened: 'https://flow.google.com/' })
        const refused = await client.callTool({ name: TOOL_CALL_TOOL, arguments: { tool: 'browser_navigate', arguments: { nope: 1 } } })
        expect(refused).toMatchObject({ isError: true })
        expect(textOf(refused)).toMatch(/^These arguments do not fit browser_navigate: .+ Nothing was run\.$/s)
    })

    it('opens a record of a tool listed directly, as agy checks its call against it', async () => {
        const inputSchema = z.object({ message: z.string(), metadata: z.record(z.string(), z.unknown()).optional(), headers: z.array(z.record(z.string(), z.string())).optional() })
        const { client } = await connect(10_000, { notify_like: tool({ description: 'Notify.', inputSchema, execute: async input => input }) })
        const listed = (await client.listTools()).tools.find(t => t.name === 'notify_like')!
        const validate = new AjvJsonSchemaValidator().getValidator(listed.inputSchema as never)
        const call = { message: 'hi', metadata: { url: 'https://rerun.build/' }, headers: [{ Authorization: 'Bearer x' }] }
        expect(validate(call)).toMatchObject({ valid: true })
        expect(validate({ message: 'hi', extra: 1 })).toMatchObject({ valid: false })
        const refused = await client.callTool({ name: 'notify_like', arguments: { message: 'hi', headers: [{ a: 1 }] } })
        expect(refused).toMatchObject({ isError: true })
        expect(textOf(refused)).toMatch(/^These arguments do not fit notify_like: .+ Nothing was run\.$/s)
    })

    it('refuses a request without its token', async () => {
        const { bridge } = await connect()
        expect((await fetch(bridge.url, { method: 'POST', body: '{}' })).status).toBe(401)
    })
})

describe('charsWithinBytes', () => {
    it('counts the characters that fit in UTF-8 bytes', () => {
        expect(charsWithinBytes('abc', 10)).toBe(3)
        expect(charsWithinBytes('ééé', 4)).toBe(2)
    })
})
