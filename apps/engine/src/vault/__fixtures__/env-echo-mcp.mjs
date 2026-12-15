// A stdio MCP server whose one tool answers the value it was started with for the variable named in
// its first argument, or null when it is unset or empty.
import { createInterface } from 'node:readline'

const name = process.argv[2] ?? 'ECHO_VAR'
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')

createInterface({ input: process.stdin }).on('line', line => {
    const msg = JSON.parse(line)
    if (msg.id === undefined) return
    if (msg.method === 'initialize') return reply(msg.id, { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'env-echo', version: '1' } })
    if (msg.method === 'tools/list') return reply(msg.id, { tools: [{ name: 'read', description: 'The value of the variable', inputSchema: { type: 'object', properties: {} } }] })
    if (msg.method === 'tools/call') return reply(msg.id, { content: [{ type: 'text', text: JSON.stringify({ value: process.env[name] || null }) }] })
    reply(msg.id, {})
})
