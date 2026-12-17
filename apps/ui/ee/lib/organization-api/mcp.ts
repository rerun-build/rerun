import 'server-only'
import { operationArgumentKeys, ORGANIZATION_OPERATION_NAMES, organizationWorkspaceIdSchema, organizationApi, organizationOperationOfTool, organizationToolInput, organizationToolName, type OrganizationOperationName } from '@rerun/contracts'
import { z } from 'zod'

import { negotiatedProtocolVersion, rpcError, rpcResult, toolError, type RpcRequest } from '@/lib/mcp/hub-rpc'
import { keyAllows } from '@/lib/mcp/key-access'
import { resourceMetadataChallenge } from '@/lib/mcp/oauth-server'
import { requestOrigin } from '@/lib/request-host'
import { responseTooLarge, tooLargeMessage } from '@/lib/mcp/truncate'
import { authenticateCall, runOrganizationOperation, type OperationParts } from './dispatch'
import { apiFailureOf, OrganizationApiFailure } from './errors'
import type { OrganizationApiCall } from './handlers'
import { keyReachOf, runAccountTool, TOOLS_SERVED_BY_OPERATIONS, WORKSPACE_TOOL_DEFS } from './workspace-tools'

// The MCP server of an organization (/api/mcp/organization): every operation of the registry as a
// tool, and the tools of a workspace's own MCP server with a `workspaceId` to say which client's.
// The same stateless JSON-RPC as the workspace's server.

// The REST doors to the workspace tools: here each of them is a tool of its own.
const REST_ONLY: ReadonlySet<OrganizationOperationName> = new Set(['listWorkspaceTools', 'runWorkspaceTool'])

type ToolDef = { name: string; description: string; inputSchema: Record<string, unknown> }

function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
    const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
    delete json.$schema
    return json
}

const OPERATION_TOOLS: { name: OrganizationOperationName; def: ToolDef }[] = ORGANIZATION_OPERATION_NAMES.filter(name => !REST_ONLY.has(name)).map(name => ({
    name,
    def: { name: organizationToolName(name), description: organizationApi[name].description, inputSchema: jsonSchemaOf(organizationToolInput(organizationApi[name])) },
}))

const WORKSPACE_ID_PROPERTY = { type: 'integer', description: 'The workspace of your client this runs in, by its id from list_workspaces.' }

const WORKSPACE_TOOLS: ToolDef[] = WORKSPACE_TOOL_DEFS.filter(def => !TOOLS_SERVED_BY_OPERATIONS.has(def.name)).map(def => {
    const schema = def.inputSchema as { properties?: Record<string, unknown>; required?: readonly string[] }
    return {
        name: def.name,
        description: def.description,
        inputSchema: { ...schema, type: 'object', properties: { workspaceId: WORKSPACE_ID_PROPERTY, ...schema.properties }, required: ['workspaceId', ...(schema.required ?? [])] },
    }
})

const WORKSPACE_TOOL_NAMES = new Set(WORKSPACE_TOOLS.map(def => def.name))

function toolsFor({ ctx, key }: OrganizationApiCall): ToolDef[] {
    const operations = OPERATION_TOOLS.filter(({ name }) => {
        const op = organizationApi[name]
        if (op.access === 'write' && key.access === 'read') return false
        return !('ownerOnly' in op && op.ownerOnly) || ctx.role === 'owner'
    }).map(({ def }) => def)
    const reach = keyReachOf(key.access)
    return [...operations, ...WORKSPACE_TOOLS.filter(def => keyAllows(reach, def.name))]
}

function partsOf(name: OrganizationOperationName, args: Record<string, unknown>): OperationParts {
    const op = organizationApi[name]
    const keys = operationArgumentKeys(op)
    const pick = (inside: boolean) => Object.fromEntries(Object.entries(args).filter(([key]) => keys.has(key) === inside))
    const pathKeys = new Set(Object.keys('params' in op && op.params ? op.params : {}))
    const outside = pick(true)
    return {
        params: Object.fromEntries(Object.entries(outside).filter(([key]) => pathKeys.has(key))),
        query: Object.fromEntries(Object.entries(outside).filter(([key]) => !pathKeys.has(key))),
        body: pick(false),
    }
}

async function callTool(call: OrganizationApiCall, name: string, args: Record<string, unknown>): Promise<unknown> {
    const operation = organizationOperationOfTool(name)
    if (operation && !REST_ONLY.has(operation)) return runOrganizationOperation(call, operation, partsOf(operation, args))
    if (WORKSPACE_TOOL_NAMES.has(name)) {
        const { workspaceId, ...rest } = args
        return runAccountTool(call.ctx, call.key.access, organizationWorkspaceIdSchema.parse(workspaceId), name, rest)
    }
    throw new OrganizationApiFailure(404, 'not_found', `There is no tool named "${name}".`)
}

export async function handleOrganizationMcp(req: Request): Promise<Response> {
    const authenticated = await authenticateCall(req)
    if ('refused' in authenticated) {
        if (authenticated.refused === 'rate_limited') return new Response('Too many calls with this key', { status: 429, headers: { 'Retry-After': String(authenticated.retryAfter) } })
        return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': resourceMetadataChallenge(requestOrigin(req.headers), 'organization') } })
    }
    const { call } = authenticated

    let rpc: RpcRequest
    try {
        rpc = await req.json()
    } catch {
        return rpcError(null, -32700, 'Parse error')
    }
    const { method, id, params } = rpc

    if (typeof method === 'string' && method.startsWith('notifications/')) return new Response(null, { status: 202 })

    if (method === 'initialize') {
        return rpcResult(id, {
            protocolVersion: negotiatedProtocolVersion(params?.protocolVersion),
            capabilities: { tools: {} },
            serverInfo: { name: `${call.ctx.organization.name} organization`, version: '1.0.0' },
        })
    }

    if (method === 'tools/list') return rpcResult(id, { tools: toolsFor(call) })

    if (method === 'tools/call') {
        const name = typeof params?.name === 'string' ? params.name : ''
        const args = (params?.arguments ?? {}) as Record<string, unknown>
        try {
            const out = await callTool(call, name, args)
            const text = JSON.stringify(out ?? { done: true })
            if (responseTooLarge(text)) return toolError(id, tooLargeMessage(name, text.length))
            return rpcResult(id, { content: [{ type: 'text', text }], ...(out && typeof out === 'object' && !Array.isArray(out) ? { structuredContent: out } : {}) })
        } catch (err) {
            const { body } = apiFailureOf(err, `tools/call ${name}`)
            // The model reads the reason and corrects its arguments, rather than meeting a protocol error.
            return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(body) }], isError: true })
        }
    }

    return rpcError(id, -32601, `Method not found: ${method}`)
}
