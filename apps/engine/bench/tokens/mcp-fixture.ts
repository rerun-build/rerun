// A small MCP server made for one scenario: its tools, what they answer, and the calls it received.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

type Schema = { type: 'object'; properties: Record<string, unknown>; required?: string[] }
type FakeTool = { name: string; description: string; inputSchema: Schema } & ({ answer: string } | { key: string; records: Record<string, string> })
export type FakeServerSpec = { name: string; tools: FakeTool[] }
export type McpCall = { tool: string; args: Record<string, unknown> }
type FakeServer = { config: { name: string; command: string; args: string[] }; calls: () => McpCall[] }

// The calls a fixture server wrote down, one JSON a line.
export function readMcpCalls(file: string): McpCall[] {
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as McpCall)
}

export function fakeServer(spec: FakeServerSpec): FakeServer {
    const dir = mkdtempSync(resolve(tmpdir(), 'tokens-bench-mcp-'))
    const toolsFile = resolve(dir, 'tools.json')
    const callsFile = resolve(dir, 'calls.jsonl')
    writeFileSync(toolsFile, JSON.stringify(spec))
    return {
        config: { name: spec.name, command: process.execPath, args: [resolve(import.meta.dirname, 'fixtures/table-mcp.mjs'), toolsFile, callsFile] },
        calls: () => readMcpCalls(callsFile),
    }
}

// The list a tool takes in one argument: the ids a bulk tool was given over all its calls.
export function idsSent(calls: McpCall[], tool: string, argument: string): string[] {
    return [...new Set(calls.filter(call => call.tool === tool).flatMap(call => (Array.isArray(call.args[argument]) ? (call.args[argument] as unknown[]) : [call.args[argument]])).map(id => String(id).trim().toUpperCase()))]
}
