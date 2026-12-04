import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-mcp-scope-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { createServer: createHttpServer } = await import('node:http')
const { createServer } = await import('../http/server.js')
const { getVaultItem } = await import('../vault/store.js')
const { saveVaultToken } = await import('../vault/tokens.js')
const { getAgent, unloadAgent } = await import('../agents/registry.js')
const { closeAllMcp, pooledMcpServers } = await import('./mcp-pool.js')
const { migrate } = await import('../db/migrate.js')

type Server = import('node:http').Server

const app = createServer()
const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

// PlutusDoc's way (RER-710): the sign-in grants reads, a write answers 403 insufficient_scope naming
// the scope it needs, or, from a server that names none, a bare 403.
// The scope each write names in its challenge. `rename_document` names one no scope may be (RFC 6749).
const NEEDS: Record<string, string> = { create_document: 'documents:write', create_contact: 'contacts:write', rename_document: 'documents:\u00e9crire' }
let mcp: Server
let mcpUrl: string
beforeAll(async () => {
    await migrate()
    mcp = createHttpServer((req, res) => {
        let raw = ''
        req.on('data', chunk => (raw += chunk))
        req.on('end', () => {
            const message = JSON.parse(raw || '{}') as { id?: number; method?: string; params?: { name?: string } }
            const reply = (result: unknown) => {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
            }
            if (message.method === 'initialize') return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'plutus-like', version: '1' } })
            if (message.method === 'notifications/initialized') return void res.writeHead(202).end()
            if (message.method === 'tools/list') return reply({ tools: [...Object.keys(NEEDS), 'read_document', 'delete_document'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })) })
            if (message.params?.name === 'read_document') return reply({ content: [{ type: 'text', text: 'a document' }] })
            const scope = NEEDS[message.params?.name ?? '']
            const challenge = scope ? `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${mcpUrl}/.well-known/oauth-protected-resource"` : undefined
            res.writeHead(403, { 'content-type': 'application/json', ...(challenge ? { 'www-authenticate': challenge } : {}) })
            res.end(JSON.stringify({ error: 'insufficient_scope', error_description: 'This request needs more permissions.' }))
        })
    })
    await new Promise<void>(done => mcp.listen(0, '127.0.0.1', done))
    mcpUrl = `http://127.0.0.1:${(mcp.address() as import('node:net').AddressInfo).port}`
})
afterAll(async () => {
    await closeAllMcp()
    mcp.close()
})

async function signedInItem(): Promise<{ agentId: string; itemId: string }> {
    const agent = await send('POST', '/agents', { config: { name: 'Contracts' } })
    const agentId = ((await agent.json()) as { id: string }).id
    const item = await send('POST', '/vault', {
        kind: 'mcp',
        name: 'PlutusDoc',
        mcpServers: [{ name: 'plutusdoc', transport: 'http', url: `${mcpUrl}/api/mcp` }],
        oauth: { serverName: 'plutusdoc', url: `${mcpUrl}/api/mcp` },
        agentIds: [agentId],
    })
    expect(item.status, await item.clone().text()).toBe(201)
    const itemId = ((await item.json()) as { id: string }).id
    await saveVaultToken(itemId, 'plutusdoc', { accessToken: 'read-only', scope: 'documents:read', obtainedAt: Date.now() })
    return { agentId, itemId }
}

async function callTools(agentId: string, names: string[]): Promise<string[]> {
    unloadAgent(agentId)
    const [server] = await pooledMcpServers(await getAgent(agentId))
    return Promise.all(
        names.map(name =>
            server.call(name, {}).then(
                result => JSON.stringify(result.content),
                (error: Error) => error.message
            )
        )
    )
}

const callTool = async (agentId: string, name: string) => (await callTools(agentId, [name]))[0]

describe('a Vault server that needs a permission its sign-in did not grant', () => {
    it('keeps the scope it names for the next sign-in, and tells the coworker to reconnect from the Vault', async () => {
        const { agentId, itemId } = await signedInItem()
        const message = await callTool(agentId, 'create_document')
        expect(message).toContain('documents:write')
        expect(message).toContain('Vault')
        const { config } = await getVaultItem(itemId)
        expect(config.oauth).toEqual({ serverName: 'plutusdoc', url: `${mcpUrl}/api/mcp`, extraScopes: ['documents:write'], missingScopes: ['documents:write'] })
        expect(config.status).toBe('active')
        expect(await callTool(agentId, 'read_document')).toContain('a document')
    })

    it('lets the next sign-in settle the scopes it granted', async () => {
        const { agentId, itemId } = await signedInItem()
        await callTool(agentId, 'create_document')
        const saveToken = (scope?: string) => send('PUT', `/vault/${itemId}/tokens/plutusdoc`, { accessToken: 'again', ...(scope ? { scope } : {}) })
        expect((await saveToken('documents:read')).status).toBe(200)
        expect((await getVaultItem(itemId)).config.oauth?.missingScopes).toEqual(['documents:write'])
        expect((await saveToken('documents:read documents:write')).status).toBe(200)
        expect((await getVaultItem(itemId)).config.oauth).toEqual({ serverName: 'plutusdoc', url: `${mcpUrl}/api/mcp`, extraScopes: ['documents:write'] })
    })

    it('sends each of two calls refused at once to the Vault for its own scope, and keeps both', async () => {
        const { agentId, itemId } = await signedInItem()
        const [document, contact] = await callTools(agentId, ['create_document', 'create_contact'])
        expect(document).toContain('documents:write')
        expect(document).not.toContain('contacts:write')
        expect(contact).toContain('contacts:write')
        expect(contact).not.toContain('documents:write')
        const { oauth } = (await getVaultItem(itemId)).config
        expect(new Set(oauth?.extraScopes)).toEqual(new Set(['documents:write', 'contacts:write']))
        expect(new Set(oauth?.missingScopes)).toEqual(new Set(['documents:write', 'contacts:write']))
    })

    it('settles the scopes of a sign-in that lists them with commas, as GitHub does', async () => {
        const { agentId, itemId } = await signedInItem()
        await callTool(agentId, 'create_document')
        expect((await send('PUT', `/vault/${itemId}/tokens/plutusdoc`, { accessToken: 'again', scope: 'documents:read,documents:write' })).status).toBe(200)
        expect((await getVaultItem(itemId)).config.oauth?.missingScopes).toBeUndefined()
    })

    it('leaves the error of a server of the coworker\'s own as it is, with nothing to reconnect in the Vault', async () => {
        const agent = await send('POST', '/agents', { config: { name: 'Own server' } })
        const agentId = ((await agent.json()) as { id: string }).id
        expect((await send('PATCH', `/agents/${agentId}/mcp-servers`, { upsert: [{ name: 'plutusdoc', transport: 'http', url: `${mcpUrl}/api/mcp` }] })).status).toBe(200)
        const message = await callTool(agentId, 'create_document')
        expect(message).toContain('This request needs more permissions.')
        expect(message).not.toContain('Vault')
    })

    it('asks for nothing a challenge names outside what a scope may be', async () => {
        const { agentId, itemId } = await signedInItem()
        expect(await callTool(agentId, 'rename_document')).toContain('This request needs more permissions.')
        expect((await getVaultItem(itemId)).config.oauth).toEqual({ serverName: 'plutusdoc', url: `${mcpUrl}/api/mcp` })
    })

    it('leaves the item and the error as they are when the 403 names no scope', async () => {
        const { agentId, itemId } = await signedInItem()
        expect(await callTool(agentId, 'delete_document')).toContain('This request needs more permissions.')
        expect((await getVaultItem(itemId)).config.oauth).toEqual({ serverName: 'plutusdoc', url: `${mcpUrl}/api/mcp` })
    })
})
