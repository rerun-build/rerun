import { authenticateEngineToken, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { brandTools } from '@/lib/brand/text'
import { workspaceBrand } from '@/lib/brand/workspace'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { APP_LIST_TOOLS, APP_READ_TOOL, APP_RUN_TOOL } from '@/lib/apps/catalog'
import { agentConnections, type AgentConnection, connectionScope, countUsage, pickConnection, updateConnection } from '@/lib/apps/connections'
import { listedTools, readDirectory, resolveReadTool, resolveRunTool, takeAccount } from '@/lib/apps/directory'
import { runAction } from '@/lib/apps/linkup/client'
import { linkupToolFailure } from '@/lib/apps/linkup/tool-failure'
import { slackToolFailure } from '@/lib/apps/slack/tool-failure'
import { teamsToolFailure } from '@/lib/apps/teams/tool-failure'
import { telegramToolFailure } from '@/lib/apps/telegram/tool-failure'
import { appDefinition, type AppDefinition } from '@/lib/apps/registry'
import { AppToolRefusal, missingRequired, toolParams } from '@/lib/apps/tools'
import { isAppSlug, type AppSlug } from '@/lib/apps/types'
import { accessOfRow, CHAT_ACCESS_COLUMNS, chatAccessRefusal, keepsChats, listVisibleConversations, visibleToolResult, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import { negotiatedProtocolVersion, rpcError, rpcResult, toolError, toolResult, type RpcRequest } from '@/lib/mcp/hub-rpc'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'

// A paid app's MCP server, hosted by the hub. Same trust model as /api/mcp/composio/<slug>: the
// engine proves its workspace with `x-rerun-key`, names its coworker with `x-rerun-agent`, and the
// account the call acts with is one this coworker holds, looked up here: the call names which when
// there are several, and can reach no other. The Linkup key stays on this server. Only the everyday tools are listed: the others are read from the
// app's directory (lib/apps/directory.ts) and run by name.
export const dynamic = 'force-dynamic'
export const maxDuration = 90

async function callingAgent(supabase: ReturnType<typeof createServiceRoleClient>, engineAgentId: string, workspaceId: number): Promise<{ id: string } | null> {
    if (!engineAgentId) return null
    const { data } = await selectMaybeSingle(supabase, 'agents', ['id'] as const, { engine_agent_id: engineAgentId, workspace_id: workspaceId })
    return data
}

async function heldAccounts(engineAgentId: string, workspaceId: number, slug: AppSlug): Promise<AgentConnection[]> {
    const supabase = createServiceRoleClient()
    const agent = await callingAgent(supabase, engineAgentId, workspaceId)
    return agent ? agentConnections(supabase, agent.id, slug) : []
}

// Null when it cannot be read: the call is then refused rather than run with no limit.
async function chatAccessOf(supabase: ReturnType<typeof createServiceRoleClient>, agentId: string, connectionId: string): Promise<WhatsappChatAccess | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'app_connection_agents', CHAT_ACCESS_COLUMNS, { agent_id: agentId, connection_id: connectionId })
    return error || !data ? null : accessOfRow(data)
}

async function toolFailure(supabase: ReturnType<typeof createServiceRoleClient>, err: unknown, app: AppDefinition, call: { toolName: string; reads?: boolean; connection: AgentConnection }): Promise<string> {
    switch (app.provider) {
        case 'linkup':
            return linkupToolFailure(supabase, err, { slug: app.slug, ...call })
        case 'slack':
            return slackToolFailure(supabase, err, call)
        case 'teams':
            return teamsToolFailure(err, call.toolName)
        case 'telegram':
            return telegramToolFailure(supabase, err, call)
    }
}

const ACCESS_UNCHECKED = 'Your access to this account could not be checked. Nothing was read or sent. Try again in a minute.'

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
    const { slug } = await params
    if (!isAppSlug(slug)) return new Response('Unknown app', { status: 404 })
    const app = appDefinition(slug)

    const engine = await authenticateEngineToken(req.headers.get('x-rerun-key') ?? '')
    if (!engine) return new Response('Unauthorized', { status: 401 })

    let rpc: RpcRequest
    try {
        rpc = await req.json()
    } catch {
        return rpcError(null, -32700, 'Parse error')
    }
    const { method, id, params: rpcParams } = rpc

    if (typeof method === 'string' && method.startsWith('notifications/')) return new Response(null, { status: 202 })

    if (method === 'initialize') {
        return rpcResult(id, { protocolVersion: negotiatedProtocolVersion(rpcParams?.protocolVersion), capabilities: { tools: {} }, serverInfo: { name: `rerun-app-${slug}`, version: '1.0.0' } })
    }

    const engineAgentId = req.headers.get('x-rerun-agent') ?? ''

    if (method === 'tools/list') {
        const [accounts, brand] = await Promise.all([heldAccounts(engineAgentId, engine.workspaceId, slug), workspaceBrand(engine.workspaceId)])
        return rpcResult(id, { tools: brandTools(listedTools(app, accounts), brand) })
    }

    if (method !== 'tools/call') return rpcError(id, -32601, `Method not found: ${method}`)

    const toolName = typeof rpcParams?.name === 'string' ? rpcParams.name : ''
    const { account, call: callArguments } = takeAccount((rpcParams?.arguments ?? {}) as Record<string, unknown>)
    if (toolName === APP_LIST_TOOLS) return toolResult(id, readDirectory(app, callArguments.scope, await heldAccounts(engineAgentId, engine.workspaceId, slug)))

    const call = toolName === APP_RUN_TOOL ? resolveRunTool(app, callArguments) : toolName === APP_READ_TOOL ? resolveReadTool(app, callArguments) : { tool: app.tools.find(candidate => candidate.name === toolName), args: callArguments }
    if ('refusal' in call) return toolError(id, call.refusal)
    const { tool, args } = call
    if (!tool) return rpcError(id, -32601, `Unknown tool: ${String(rpcParams?.name)}`)

    const supabase = createServiceRoleClient()
    const agent = await callingAgent(supabase, engineAgentId, engine.workspaceId)
    if (!agent) return rpcError(id, -32603, 'Coworker does not belong to the authenticated workspace')

    const accounts = await agentConnections(supabase, agent.id, slug)
    if (accounts.length === 0) {
        const { data: workspaceAccounts } = await selectCount(supabase, 'app_connections', { workspace_id: engine.workspaceId, app_slug: slug, status: 'connected' })
        const attach = workspaceAccounts
            ? `No ${app.providerLabel} account is attached to you, but the workspace already has one: call suggest_service with ${app.serviceSlug} and the user picks it for you on the card.`
            : `No ${app.providerLabel} account is attached to you: call suggest_service with ${app.serviceSlug} so the user connects one.`
        return toolError(id, app.readWithoutAccount ? `${attach} ${app.readWithoutAccount}` : attach)
    }
    const picked = pickConnection(accounts, account, app.providerLabel)
    if ('refusal' in picked) return toolError(id, picked.refusal)
    const { connection } = picked
    if (connection.workspace_id !== engine.workspaceId) return rpcError(id, -32603, 'Account does not belong to the authenticated workspace')
    const { data: workspaceApp } = await selectMaybeSingle(supabase, 'workspace_apps', ['status'] as const, { workspace_id: connection.workspace_id, app_slug: slug })
    if (workspaceApp?.status !== 'active') return toolError(id, `${app.name} is paused while the workspace is paused. Nothing was sent.`)

    if (connection.status === 'paused' && connection.pause_reason === 'rate_limited' && connection.paused_until && new Date(connection.paused_until) <= new Date()) {
        await updateConnection(supabase, connection.id, { status: 'connected', pause_reason: null, paused_until: null })
    } else if (connection.status === 'paused') {
        const until = connection.paused_until ? ` until ${new Date(connection.paused_until).toUTCString()}` : ''
        return toolError(id, `This ${app.providerLabel} account is paused${until}${connection.pause_reason === 'rate_limited' ? ` because ${app.providerLabel} asked it to slow down` : ', its slot is not paid for'}. Nothing was sent. Tell the user.`)
    } else if (connection.status !== 'connected') {
        return toolError(id, `This ${app.providerLabel} account needs to be reconnected by the user, from Settings → Apps. Nothing was sent.`)
    }
    if (!connection.provider_account_id) return toolError(id, `This ${app.providerLabel} account is still being connected. Try again in a minute.`)

    const linkupParams = toolParams(tool, args)
    const missing = missingRequired(tool, linkupParams)
    if (missing.length > 0) return toolError(id, `Missing ${missing.join(', ')}.`)
    const access = app.provider === 'linkup' && app.chatAccess ? await chatAccessOf(supabase, agent.id, connection.id) : undefined
    if (access === null) return toolError(id, ACCESS_UNCHECKED)
    const refusal = access && chatAccessRefusal(tool, linkupParams, access)
    if (refusal) return toolError(id, refusal)

    try {
        const extra = await tool.extraQuota?.(connection.provider_account_id, linkupParams)
        const claims = [...(extra ? [{ action: extra, amount: 1 }] : []), ...(tool.quota ? [{ action: tool.quota.action, amount: tool.quota.amount?.(linkupParams) ?? 1 }] : [])]
        const notes: string[] = []
        for (const claim of claims) {
            const { periods, maxes } = app.quotaClaim(claim.action, new Date())
            const counts = await countUsage(supabase, connectionScope(connection.id), claim.action, periods, claim.amount)
            const notice = app.quotaNotice(claim.action, counts)
            if (!notice) continue
            notes.push(notice)
            if (counts.some((count, index) => count - claim.amount <= maxes[index] && count > maxes[index])) {
                await reportWorkspaceEvent(supabase, connection.workspace_id, 'app_quota_hit', { app: slug, action: claim.action })
            }
        }
        const accountId = connection.provider_account_id
        const { category, action } = tool
        const result = tool.run
            ? await tool.run({ slug, accountId, connectionId: connection.id, engineAgentId, engine: () => getWorkspaceConnection(engine.workspaceId) }, linkupParams)
            : category
              ? access && keepsChats(access) && tool.name === 'list_conversations'
                  ? await listVisibleConversations(params => runAction(accountId, category, action, params), linkupParams, access)
                  : await runAction(accountId, category, action, linkupParams)
              : null
        return toolResult(id, access ? visibleToolResult(tool.name, result, access) : result, notes)
    } catch (err) {
        if (err instanceof AppToolRefusal) return toolError(id, err.message)
        return toolError(id, await toolFailure(supabase, err, app, { toolName: tool.name, reads: tool.reads, connection }))
    }
}
