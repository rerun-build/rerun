import 'server-only'

import { memberActor, workspaceActor, type Actor } from '@/app/api/_auth/access'
import { withAuditCall } from '@/app/api/_services/audit.service'
import { dispatchAccountTool } from '@/app/api/_services/mcp-account.service'
import { wakeIfAsleep, WORKSPACE_WAKING } from '@/app/api/_services/workspace-sleep.service'
import { brandText, brandTools } from '@/lib/brand/text'
import { workspaceBrand } from '@/lib/brand/workspace'
import { deleteAgent } from '@/app/api/_services/agent.service'
import { ACCOUNT_TOOL_DEFS } from '@/lib/mcp/account-tools'
import { authenticateApiKey, bindImportKey, type AuthenticatedApiKey } from '@/lib/mcp/api-keys'
import { mcpServerName } from '@/lib/mcp/connect'
import { assertImportCall, importToolDefs, isImportKey } from '@/lib/mcp/import-scope'
import { scopeRefusal, scopedToolDefs, withAnnotations, withoutCredentialUrls } from '@/lib/mcp/key-access'
import { resourceMetadataChallenge } from '@/lib/mcp/oauth-server'
import { minuteWindow, tooManyCalls } from '@/lib/rate-limit/window'
import { responseTooLarge, tooLargeMessage } from '@/lib/mcp/truncate'
import { requestOrigin } from '@/lib/request-host'
import { toolAllowed } from '@/lib/workspace/feature-tools'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

// The "Rerun" MCP server: it lets an external AI agent (Claude Code and friends) shape a
// Rerun account — agents, their prompt, their skills, their scheduled tasks, their
// connectors. A tiny stateless JSON-RPC 2.0 handler rather than the MCP SDK, which
// sidesteps session management, SSE keep-alives and cold starts. Callers authenticate with an account API key.

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07']
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

function rpcResult(id: unknown, result: unknown): Response {
    return Response.json({ jsonrpc: '2.0', id, result })
}

function rpcError(id: unknown, code: number, message: string): Response {
    return Response.json({ jsonrpc: '2.0', id, error: { code, message } })
}

const CREATOR_LEFT = 'The member who created this key has left the workspace'
const OUT_OF_SCOPE = -32002

// A key acts with the access of the member who created it, so a hidden Box stays hidden to it. A
// key from before creators were recorded, or one the back-office made, acts as the workspace.
async function keyActor(key: AuthenticatedApiKey): Promise<Actor | null> {
    return key.createdByUserId ? memberActor(key.workspaceId, key.createdByUserId) : workspaceActor(key.workspaceId)
}

// An import key creates one coworker and stays on it. Losing the race to a second create_agent on
// the same key means another coworker already holds it, so the one just made is taken back.
async function bindCreatedAgent(key: AuthenticatedApiKey, out: unknown): Promise<void> {
    const agentId = (out as { agentId?: unknown }).agentId
    if (typeof agentId !== 'string') return
    if (await bindImportKey(key.keyId, agentId)) return
    await deleteAgent(agentId)
    throw new Error('This import key already created its coworker. Keep writing to that one.')
}

// A script that provisions a workspace calls a few tools a second at most: past this, it is a loop.
const workspaceCalls = minuteWindow(600, key => console.warn('[mcp-account] a workspace is over its tool calls of the minute', { workspaceId: key }))

type AccountMcpDoor = {
    // The URL-borne door, for clients that take nothing but a connector URL: a key in a URL ends up
    // in histories and logs, so that door refuses the long-lived account keys.
    importOnly?: boolean
    // A server at its own address with a fixed list of the tools (the ChatGPT app): any other name is
    // out of its reach, whatever the key may do on the account server.
    tools?: readonly string[]
    resourcePath?: string
}

export async function handleAccountMcp(req: Request, token: string, { importOnly = false, tools, resourcePath }: AccountMcpDoor = {}): Promise<Response> {
    const key = await authenticateApiKey(token)
    if (!key || (importOnly && !isImportKey(key))) {
        // The URL-borne door takes an import key or nothing: sending its clients off to an OAuth
        // sign-in would only lead them into one this door cannot use.
        const challenge: HeadersInit = importOnly ? {} : { 'WWW-Authenticate': resourceMetadataChallenge(requestOrigin(req.headers), 'account', resourcePath) }
        return new Response('Unauthorized', { status: 401, headers: challenge })
    }

    // An organization that closed the keys of this workspace closes the server they open; an import key
    // only ever creates a coworker.
    const features = await workspaceFeaturesOf(key.workspaceId)
    if (!features[isImportKey(key) ? 'createCoworkers' : 'apiKeys']) return new Response('Forbidden', { status: 403 })

    let rpc: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> }
    try {
        rpc = await req.json()
    } catch {
        return rpcError(null, -32700, 'Parse error')
    }

    const { method, id, params } = rpc

    if (typeof method === 'string' && method.startsWith('notifications/')) {
        return new Response(null, { status: 202 })
    }

    if (method === 'initialize') {
        const requested = params?.protocolVersion
        const protocolVersion = typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL_VERSION
        return rpcResult(id, {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: mcpServerName(await workspaceBrand(key.workspaceId)), version: '1.0.0' },
        })
    }

    if (method === 'tools/list') {
        const keyDefs = isImportKey(key) ? importToolDefs(ACCOUNT_TOOL_DEFS) : scopedToolDefs(key, ACCOUNT_TOOL_DEFS)
        const defs = keyDefs.filter(def => toolAllowed(features, def.name) && (!tools || tools.includes(def.name)))
        return rpcResult(id, { tools: withAnnotations(brandTools(defs, await workspaceBrand(key.workspaceId))) })
    }

    if (method === 'tools/call') {
        const name = typeof params?.name === 'string' ? params.name : ''
        const args = (params?.arguments ?? {}) as Record<string, unknown>
        const actor = await keyActor(key)
        if (!actor) return rpcError(id, -32001, CREATOR_LEFT)
        const refusal = tools && !tools.includes(name) ? `"${name}" is not available on this server.` : scopeRefusal(key, name)
        if (refusal) return rpcError(id, OUT_OF_SCOPE, brandText(refusal, await workspaceBrand(key.workspaceId)))
        // Answered as a tool that failed, like any other refusal the client's model has to read.
        const retryAfter = workspaceCalls.retryAfterSeconds(String(key.workspaceId))
        if (retryAfter !== null) return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: tooManyCalls(retryAfter) }) }], isError: true })
        if (await wakeIfAsleep(key.workspaceId)) return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: WORKSPACE_WAKING }) }], isError: true })
        try {
            if (isImportKey(key)) assertImportCall(key, name, args)
            const out = withoutCredentialUrls(key, name, await withAuditCall({ source: 'api', ...(key.createdByUserId ? {} : { by: { kind: 'apiKey', keyId: key.keyId, name: key.name } }) }, () => dispatchAccountTool(actor, name, args, { actorUserId: key.createdByUserId, apiKeyId: key.keyId })))
            if (isImportKey(key) && name === 'create_agent') await bindCreatedAgent(key, out)
            const text = JSON.stringify(out)
            // Backstop under the per-field limits the handlers apply. A tool result stays in the
            // caller's transcript for good, so an oversized one is refused rather than cut: the
            // model can narrow its request, where it could not recover from truncated JSON.
            if (responseTooLarge(text)) {
                const message = tooLargeMessage(name, text.length)
                console.error(`[mcp-account] tools/call ${name} refused:`, message)
                return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: message }) }], isError: true })
            }
            return rpcResult(id, { content: [{ type: 'text', text }], structuredContent: out })
        } catch (err) {
            const message = brandText(err instanceof Error ? err.message : 'Tool failed', await workspaceBrand(key.workspaceId))
            console.error(`[mcp-account] tools/call ${name} failed:`, message)
            // Surface as a tool execution error (isError) rather than a protocol error, so the
            // client model reads the reason and can correct its arguments.
            return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: message }) }], isError: true })
        }
    }

    return rpcError(id, -32601, `Method not found: ${method}`)
}
