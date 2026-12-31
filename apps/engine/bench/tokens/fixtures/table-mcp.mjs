// A stdio MCP server that answers from a table: `node table-mcp.mjs <tools.json> <calls.jsonl>`. The scenario
// writes the tools and their answers (`fakeServer` in mcp-fixture.ts) and reads back every call it received.
// A tool answers one fixed text, or the text of the record its `key` argument names.
import { appendFileSync, readFileSync } from 'node:fs'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const [, , toolsFile, callsFile] = process.argv
const { name: serverName, tools } = JSON.parse(readFileSync(toolsFile, 'utf8'))

const text = (value, isError = false) => ({ ...(isError ? { isError } : {}), content: [{ type: 'text', text: value }] })
const server = new Server({ name: serverName, version: '1.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }))
server.setRequestHandler(CallToolRequestSchema, async request => {
    const tool = tools.find(candidate => candidate.name === request.params.name)
    const args = request.params.arguments ?? {}
    if (!tool) return text(`Unknown tool ${request.params.name}`, true)
    const missing = (tool.inputSchema.required ?? []).filter(key => args[key] === undefined)
    if (missing.length > 0) return text(`Missing required parameter: ${missing.join(', ')}`, true)
    appendFileSync(callsFile, `${JSON.stringify({ tool: tool.name, args })}\n`)
    if (!tool.records) return text(tool.answer)
    const record = tool.records[String(args[tool.key]).trim().toUpperCase()]
    return record === undefined ? text(`Nothing found for ${String(args[tool.key])}.`, true) : text(record)
})
await server.connect(new StdioServerTransport())
