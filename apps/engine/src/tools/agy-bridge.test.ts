import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-agy-bridge-'))

const { afterEach, describe, expect, it } = await import('vitest')
const { tool } = await import('ai')
const { z } = await import('zod')
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { AGY_RESULT_MAX_BYTES, AGY_WAIT_TOOL, charsWithinBytes, serveAgyBridge } = await import('./agy-bridge.js')
const { mkdir } = await import('node:fs/promises')
const { workspaceDir } = await import('../config/paths.js')

const AGENT = 'bridge-agent'
await mkdir(workspaceDir(AGENT), { recursive: true })

let gate: () => void = () => {}
const tools = {
    echo: tool({ description: 'Echo the text.', inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => ({ echoed: text }) }),
    long: tool({ description: 'A long answer.', inputSchema: z.object({}), execute: async () => `${'é'.repeat(20_000)}END` }),
    slow: tool({ description: 'Waits for the test.', inputSchema: z.object({ reason: z.string().optional() }), execute: (): Promise<string> => new Promise<string>(resolve => (gate = () => resolve('slow done'))) }),
    failing: tool({ description: 'Throws.', inputSchema: z.object({ reason: z.string().optional() }), execute: async (): Promise<string> => {
        throw new Error('it broke')
    } }),
    shot: tool({ description: 'A screenshot.', inputSchema: z.object({}), execute: async () => ({ screenshotId: 'shot-1' }) }),
}

const closers: Array<() => Promise<void>> = []
afterEach(async () => {
    for (const close of closers.splice(0)) await close()
})

async function connect(answerMs = 10_000) {
    const screenshot = { image: Buffer.from('png'), mediaType: 'image/png' }
    const bridge = await serveAgyBridge(tools, { agentId: AGENT, answerMs, waitMs: 2_000, screenshots: id => (id === 'shot-1' ? (screenshot as never) : undefined) })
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
        expect(listed.map(t => t.name)).toEqual(['echo', 'long', 'slow', 'failing', 'shot', AGY_WAIT_TOOL])
        expect(listed[0]!.inputSchema).toMatchObject({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'] })
    })

    it('runs a tool and answers its result', async () => {
        const { client } = await connect()
        expect(JSON.parse(textOf(await client.callTool({ name: 'echo', arguments: { text: 'hi' } })))).toEqual({ echoed: 'hi' })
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
        expect(first).toContain(`slow is still running. Call ${AGY_WAIT_TOOL}`)
        gate()
        expect(textOf(await client.callTool({ name: AGY_WAIT_TOOL, arguments: { id } }))).toBe('slow done')
        expect(textOf(await client.callTool({ name: AGY_WAIT_TOOL, arguments: { id } }))).toContain('No call is waiting')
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
