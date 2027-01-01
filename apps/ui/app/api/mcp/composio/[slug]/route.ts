import { after } from 'next/server'

import { FOREMAN_AGENT_ID, isRecord, readCapped, SERVICE_INSTANCE_ID_RE, serviceRegistryKey } from '@rerun/contracts'
import { loadKeptManifest } from '@/app/api/_services/services.service'
import { alertLostVaultEntry } from '@/app/api/_services/vault-alert.service'
import { authenticateEngineToken, getWorkspaceConnection, type AuthenticatedWorkspace } from '@/app/api/_services/workspace-engine.service'
import { mimeTypeOf } from '@/lib/apps/attachments'
import { ComposioApiError, type ComposioProject, authConfigIdFor, composioUserId, deleteConnectedAccount, executeTool, getConnectedAccount, listToolkitTools, uploadComposioFile, type ComposioExecuteResult } from '@/lib/composio/client'
import { actingAccount, composioProjectOf, forgetPinnedAccount } from '@/lib/composio/project'
import { missingRequestedScopes } from '@/lib/composio/connected-account'
import { driveProviderOf } from '@/lib/composio/drive-providers'
import { driveScopeNote, driveScopeVerdict, keepInDriveScope, type DriveScopeCall } from '@/lib/composio/drive-scope'
import { resolveFileArgs, withFilePaths, type ComposioFile } from '@/lib/composio/files'
import { GMAIL_LIST_SEND_AS, requestedGmailSender, unverifiedSenderMessage } from '@/lib/composio/gmail-sender'
import { BoxFileRefusal, findBoxFile } from '@/lib/files/box-file'
import { discardBody } from '@/lib/net/discard-body'
import { readRegistry, upsertRegistryEntry } from '@/lib/services/registry'
import { getVaultItem, patchVaultItem } from '@/lib/engine/vault-client'
import { composioVaultUserId } from '@/lib/vault/composio'
import { driveScopeOfAccount, readVaultDriveScope } from '@/lib/vault/drive-scope'
import type { VaultItemSummary } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// A Composio service's MCP server, hosted by the UI — sibling of /api/mcp/managed/<provider>,
// but the third-party token never exists on our side at all: Composio holds it, and every
// tools/call is forwarded to Composio scoped by a per-agent user_id.
//
// Auth model: the engine authenticates via `x-rerun-key` (its RERUN_API_KEY → space), and
// `x-rerun-agent` (the ENGINE agent id) is resolved to the Supabase agent WITHIN that workspace —
// so the user_id is derived server-side and a box can never reach another workspace's
// connections, even with a forged header. The COMPOSIO_API_KEY stays on this server.
// An extra account of the app is compiled with `x-rerun-instance: <instanceId>`, which picks its
// own user_id, so each account of one coworker reaches its own connected account.
export const dynamic = 'force-dynamic'

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07']
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

function rpcResult(id: unknown, result: unknown): Response {
    return Response.json({ jsonrpc: '2.0', id, result })
}

function rpcError(id: unknown, code: number, message: string): Response {
    return Response.json({ jsonrpc: '2.0', id, error: { code, message } })
}

function toolError(id: unknown, message: string): Response {
    return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: message }) }], isError: true })
}

// The HTTP status the provider answered a call with, which Composio leaves in `data`.
function providerStatusOf(failedData: unknown): number | undefined {
    return isRecord(failedData) && typeof failedData.status_code === 'number' ? failedData.status_code : undefined
}

// Composio can answer a failed call with an empty `error`, the provider's status left in `data`:
// Reddit's 429s come back that way (RER-959).
function toolFailureMessage(name: string, failedData: unknown): string {
    const data = isRecord(failedData) ? failedData : {}
    const status = providerStatusOf(failedData)
    if (status === 429) return `${name} is rate limiting requests (HTTP 429). Wait a few minutes, then retry with fewer calls at once.`
    const detail = [data.message, data.http_error]
        .find((value): value is string => typeof value === 'string' && value.length > 0)
        // http_error quotes the provider's full URL, whose path or query string can carry an API key.
        ?.replace(/(https?:\/\/[^\s/?#]+)\S*/g, '$1')
    if (status === undefined && !detail) return `${name} failed without giving a reason.`
    return `${name} answered${status === undefined ? '' : ` HTTP ${status}`}${detail ? `: ${detail}` : ''}`
}

// Composio runs the call, then refuses to return an answer over its size limit. A 413 about the request
// itself says something else.
function isAnswerTooLarge(err: unknown): boolean {
    return err instanceof ComposioApiError && err.status === 413 && /response payload is too large|Upstream_PayloadTooLarge/i.test(err.message)
}

function answerTooLargeMessage(name: string): string {
    return (
        `${name}'s answer is too large to come back. ${name} works, and the same call will fail again: ask for less, with fewer results per call and then the next page, a narrower search, or without the full content. ` +
        'If this call changes something, it may have gone through: check before you repeat it.'
    )
}

function isNotConnectedError(message: string): boolean {
    return /connected account|no connection|not connected|inactive|expired/i.test(message)
}

type NotConnectedReason = 'never' | 'lost' | 'lent'

// A coworker gets the app's tools as soon as it is installed, before the user connects the account
// behind it, so "not connected" is more often a first connection than a lost one: only an active
// entry was ever connected. That one goes back to needs_auth, so the Services tab shows Reconnect
// instead of a silently broken connector. Failures are logged, never surfaced to the agent.
async function settleNotConnected(workspaceId: number, engineAgentId: string, key: string): Promise<NotConnectedReason> {
    try {
        const conn = await getWorkspaceConnection(workspaceId)
        const entry = (await readRegistry(conn, engineAgentId)).services[key]
        if (!entry?.composio || entry.status !== 'active') return 'never'
        // The Vault's entry serves other coworkers too: only a call that acts as its account, through the
        // header the engine sets, can tell that the account is lost (RER-1914).
        if (entry.vaultItemId) return 'lent'
        const composio = { toolkit: entry.composio.toolkit, serverName: entry.composio.serverName }
        await upsertRegistryEntry(conn, engineAgentId, key, { ...entry, status: 'needs_auth', composio })
        return 'lost'
    } catch (err) {
        console.warn(`[composio:${key}] could not read or flag the registry entry:`, err instanceof Error ? err.message : err)
        return 'never'
    }
}

function notConnectedMessage(name: string, slug: string, connection: NotConnectedReason): string {
    if (connection === 'lent') return `${name} is connected through the workspace's Vault and answers only through its own tools. Use those tools. If you do not have them, tell the user they are unavailable right now, and never ask them to reconnect.`
    const situation = connection === 'never' ? `${name} is not connected yet.` : `${name}'s connection expired or was revoked.`
    return `${situation} Call suggest_service with slug "${slug}" so the user gets a Connect card, then end your turn.`
}

// suggest_service only knows catalog slugs, so the agent is pointed at the app, not the account.
async function notConnectedResponse(id: unknown, ctx: { workspaceId: number; engineAgentId: string; slug: string; instanceId?: string; name: string; tool: string; rawMessage: string }): Promise<Response> {
    const key = serviceRegistryKey(ctx.slug, ctx.instanceId)
    const connection = await settleNotConnected(ctx.workspaceId, ctx.engineAgentId, key)
    console.warn(`[composio:${key}] tools/call ${ctx.tool}: not connected (${connection}):`, ctx.rawMessage)
    return toolError(id, notConnectedMessage(ctx.name, ctx.slug, connection))
}

function isMissingPermissionError(message: string): boolean {
    return /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(message)
}

function missingPermissionMessage(name: string, slug: string): string {
    return `${name} is connected without every permission it needs. Call suggest_service with slug "${slug}" so the user gets a Connect card, tell them to tick every box on Google's screen, then end your turn.`
}

// The account holds every permission the app needs, so the one refused is optional (Gmail's contacts,
// RER-1395) or one the app never asks for. Sending the user back to Connect would loop.
function optionalPermissionMessage(name: string, tool: string): string {
    return `${name} is connected without the permission ${tool} needs, and that permission is optional. Do the task another way, and never ask the user to reconnect for it.`
}

// Only an account the hub could judge gets an answer of its own: when it could not (an error, an
// entry a parallel call already sent back to Connect), Google's refusal goes on as it came.
async function missingPermissionResponse(id: unknown, ctx: MissingPermissionContext, name: string, slug: string, tool: string, message: string): Promise<Response> {
    const check = await settleMissingPermission(ctx)
    if (check === 'reconnect') return toolError(id, missingPermissionMessage(name, slug))
    if (check === 'complete') return toolError(id, optionalPermissionMessage(name, tool))
    return toolError(id, message)
}

// Composio sends the Customer ID typed when Google Ads was connected as the login-customer-id of every call,
// and its tools take none of their own: a connection reaches that account, and its sub-accounts when it is
// a manager, nothing else. Google's answer names the header, which led coworkers to blame the app (RER-1165).
function isGoogleAdsManagerRefusal(toolkit: string, message: string): boolean {
    return toolkit === 'googleads' && message.includes('USER_PERMISSION_DENIED') && message.includes('login-customer-id')
}

function googleAdsManagerRefusalMessage(customerId: unknown): string {
    const account = typeof customerId === 'string' && customerId ? `account ${customerId}` : 'the account entered as Customer ID when Google Ads was connected'
    return (
        `Google Ads refused ${account}. A connection reaches that account only when this Google login opens it directly, plus the accounts under it when it is a manager (MCC), and nothing else. ` +
        "To read a client account through a manager, ask the user to reconnect Google Ads and enter the manager (MCC) account's ID as Customer ID. For an account outside that manager, they connect another Google Ads account with that account's ID. " +
        'Never ask them to add a login to each client account.'
    )
}

const GOOGLE_ADS_CONVERSION_ACTIONS = 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS'

const CANVA_FILE_BY_URL_RULE = 'Only for a file that is already online, or one over 25 MB.'

// A coworker keeps the skill copied when it installed the app, so the rule of a tool added later
// reaches the coworkers installed before it only through the tool itself (RER-1359, RER-1414, RER-1539).
const TOOL_RULES: Record<string, string> = {
    CANVA_CREATE_DESIGN_IMPORT_JOB:
        'Use it for any document of your workspace or of the shared space up to 25 MB: this replaces any line of your Canva skill about importing from a public URL. Never publish a file to import it. Follow the job with CANVA_RETRIEVE_DESIGN_IMPORT_JOB_STATUS.',
    CANVA_CREATE_ASSET_UPLOAD_JOB:
        'Use it for any image or video of your workspace or of the shared space up to 25 MB: this replaces any line of your Canva skill about importing from a public URL. Never publish a file to upload it. Follow the job with CANVA_FETCH_ASSET_UPLOAD_JOB_STATUS.',
    CANVA_POST_URL_IMPORTS:
        `${CANVA_FILE_BY_URL_RULE} Any other file of your workspace or of the shared space goes through CANVA_CREATE_DESIGN_IMPORT_JOB, never through a public link.`,
    CANVA_CREATE_URL_ASSET_UPLOAD_JOB:
        `${CANVA_FILE_BY_URL_RULE} Any other file of your workspace or of the shared space goes through CANVA_CREATE_ASSET_UPLOAD_JOB, never through a public link.`,
    GOOGLE_ANALYTICS_LIST_KEY_EVENTS:
        'Key Events are read-only: this replaces any line of your Google Analytics skill about marking, unmarking or approving a Key Event change. To change one, tell the user to do it in Google Analytics, Admin › Key events.',
    [GOOGLE_ADS_CONVERSION_ACTIONS]:
        'Change existing conversion actions only: never create one. Before any change, call request_approval with one approval per action (its name, the current value and the new one), then apply only what the user approved. A remove cannot be undone: confirm it a second time.',
    ZOHO_BOOKS_CREATE_ESTIMATE:
        "Creates a draft estimate; nothing is sent. This replaces any line of your Zoho Books skill saying estimates cannot be created. From an invoice: read it with ZOHO_BOOKS_GET_INVOICE and reuse its `customer_id` and lines (`item_id` or `name`, `description`, `rate`, `quantity`, `tax_id`). A line is booked to its item's income account: find the item with ZOHO_BOOKS_LIST_ITEMS filtered by `account_id`, or create one with ZOHO_BOOKS_CREATE_ITEM and `sales_account_id`. Set a discount or tax-inclusive prices next with ZOHO_BOOKS_UPDATE_ESTIMATE. Read it back with ZOHO_BOOKS_GET_ESTIMATE and give its number, tax and total.",
}

function toolDescription(tool: string, description: string): string {
    const rule = TOOL_RULES[tool]
    return rule ? `${description} ${rule}` : description
}

function createsConversionAction(toolkit: string, tool: string, args: Record<string, unknown>): boolean {
    return toolkit === 'googleads' && tool === GOOGLE_ADS_CONVERSION_ACTIONS && Array.isArray(args.operations) && args.operations.some(operation => isRecord(operation) && operation.create != null)
}

// What a 403 on a scope says of the account: `reconnect` when signing in again can fix it (the
// caller's own account, of this app, lacks a permission the app asks for), `complete` when it holds
// every one the app needs, `unknown` when the hub could not judge it.
type PermissionCheck = 'reconnect' | 'complete' | 'unknown'

async function checkRequestedScopes(connectedAccountId: string, ctx: MissingPermissionContext): Promise<PermissionCheck> {
    if (!ctx.authConfigId) return 'unknown'
    const account = await getConnectedAccount(ctx.project, connectedAccountId)
    if (account.userId !== ctx.userId || account.toolkit !== ctx.toolkit) return 'unknown'
    const missing = await missingRequestedScopes(ctx.project, account, ctx.authConfigId)
    if (!missing) return 'unknown'
    return missing.length > 0 ? 'reconnect' : 'complete'
}

type MissingPermissionContext = { workspaceId: number; engineAgentId: string; key: string; userId: string; toolkit: string; project: ComposioProject; authConfigId: string | undefined; vaultItem: VaultItemSummary | null }

// A connection made with a box left unticked on Google's consent screen, before the sign-in checked
// what Google granted. The coworker's partial account is deleted, since a reconnect does not revoke
// the account it replaces; a Vault entry's goes when it is reconnected, so until then every call
// through it, already flagged or not, gets the same answer. A call without the engine's header never
// touches an entry the Vault lends: the next one that carries it flags the entry (RER-1914).
async function settleMissingPermission(ctx: MissingPermissionContext): Promise<PermissionCheck> {
    try {
        const conn = await getWorkspaceConnection(ctx.workspaceId)
        if (ctx.vaultItem) {
            const accountId = ctx.vaultItem.composio?.connectedAccountId
            if (!accountId) return 'unknown'
            const check = await checkRequestedScopes(accountId, ctx)
            if (check === 'reconnect' && ctx.vaultItem.status === 'active') {
                await patchVaultItem(conn, ctx.vaultItem.id, { status: 'needs_auth' })
                alertLost(ctx, ctx.vaultItem.id)
            }
            return check
        }
        const entry = (await readRegistry(conn, ctx.engineAgentId)).services[ctx.key]
        const accountId = entry?.composio?.connectedAccountId
        if (!entry?.composio || entry.status !== 'active' || !accountId) return 'unknown'
        const check = await checkRequestedScopes(accountId, ctx)
        if (check !== 'reconnect') return check
        if (entry.vaultItemId) return 'unknown'
        await deleteConnectedAccount(ctx.project, accountId).catch(err => console.warn(`[composio:${ctx.key}] partial account ${accountId} left at Composio:`, err instanceof Error ? err.message : err))
        const composio = { toolkit: entry.composio.toolkit, serverName: entry.composio.serverName }
        await upsertRegistryEntry(conn, ctx.engineAgentId, ctx.key, { ...entry, status: 'needs_auth', composio })
        return 'reconnect'
    } catch (err) {
        console.warn(`[composio:${ctx.key}] could not check or flag a connection missing a permission:`, err instanceof Error ? err.message : err)
        return 'unknown'
    }
}

// The account the finished sign-in of the coworker's app, or of the Vault entry, pinned.
async function pinnedAccountOf(workspaceId: number, engineAgentId: string, key: string, vaultItem: VaultItemSummary | null): Promise<string | undefined> {
    if (vaultItem) return vaultItem.composio?.connectedAccountId
    const entry = (await readRegistry(await getWorkspaceConnection(workspaceId), engineAgentId)).services[key]
    return entry?.composio?.connectedAccountId
}

// The entry behind a server of the Vault, read off the box of the authenticated workspace: the right
// app, and held by the coworker calling.
async function vaultEntryFor(workspaceId: number, itemId: string, engineAgentId: string, toolkit: string): Promise<VaultItemSummary | null> {
    try {
        const item = await getVaultItem(await getWorkspaceConnection(workspaceId), itemId)
        const holds = item.sharedWithAll || item.agentIds.includes(engineAgentId)
        return holds && item.composio?.toolkit === toolkit ? item : null
    } catch {
        return null
    }
}

// The admins hear of an entry that stopped working once the answer has left, as when the box reports
// a refresh it was refused.
function alertLost({ workspaceId }: AuthenticatedWorkspace, itemId: string): void {
    after(() => alertLostVaultEntry(workspaceId, itemId))
}

// An entry that was connected and no longer answers goes back to needs_auth, for every coworker
// using it: the Vault shows it to reconnect.
async function vaultNotConnected(id: unknown, workspace: AuthenticatedWorkspace, item: VaultItemSummary, slug: string, name: string): Promise<Response> {
    const lost = item.status === 'active'
    if (lost) {
        const signedOut = await patchVaultItem(await getWorkspaceConnection(workspace.workspaceId), item.id, { status: 'needs_auth' }).then(
            () => true,
            () => false,
        )
        if (signedOut) alertLost(workspace, item.id)
    }
    return toolError(id, notConnectedMessage(name, slug, lost ? 'lost' : 'never'))
}

// The hub holds the whole file while it uploads it: Gmail itself stops at 20 MB.
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

type BoxFileRequest = { workspaceId: number; engineAgentId: string; project: ComposioProject; toolkit: string; tool: string }

async function uploadBoxFile(ctx: BoxFileRequest, requested: string): Promise<ComposioFile> {
    const { location, res } = await findBoxFile(await getWorkspaceConnection(ctx.workspaceId), ctx.engineAgentId, requested)

    const name = location.path.split('/').pop() || 'file'
    const tooLarge = new BoxFileRefusal(`${name} is over ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB, too large to attach.`)
    if (Number(res.headers.get('Content-Length') ?? 0) > MAX_ATTACHMENT_BYTES) {
        discardBody(res)
        throw tooLarge
    }
    const bytes = res.body ? await readCapped(res.body, MAX_ATTACHMENT_BYTES) : new Uint8Array()
    if (!bytes) throw tooLarge

    const mimetype = mimeTypeOf(res.headers.get('Content-Type'), name)
    const s3key = await uploadComposioFile(ctx.project, ctx.tool, ctx.toolkit, { name, mimetype, bytes })
    return { name, mimetype, s3key }
}

async function originalToolSchema(project: ComposioProject, toolkit: string, tool: string): Promise<unknown> {
    try {
        return (await listToolkitTools(project, toolkit)).find(t => t.slug === tool)?.inputParameters
    } catch {
        return undefined
    }
}

// What the coworker is told with every tool of a drive account held to some folders. The calls
// themselves are checked whatever the list said.
async function driveScopeNoteFor(req: Request, workspaceId: number, toolkit: string): Promise<string | null> {
    const itemId = req.headers.get('x-rerun-vault-item')
    const provider = driveProviderOf(toolkit)
    if (!provider || !itemId) return null
    const item = await vaultEntryFor(workspaceId, itemId, req.headers.get('x-rerun-agent') ?? '', toolkit)
    const picks = item
        ? await readVaultDriveScope(workspaceId, item.id).catch(err => {
              console.warn(`[composio:${toolkit}] tools/list: Drive scope note left out:`, err instanceof Error ? err.message : err)
              return null
          })
        : null
    return picks && picks.length > 0 ? driveScopeNote(provider.scope, picks) : null
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
    const { slug } = await params

    const engineKey = req.headers.get('x-rerun-key') ?? ''
    const engine = await authenticateEngineToken(engineKey)
    if (!engine) {
        console.warn('[composio] rejected request with invalid/absent engine key')
        return new Response('Unauthorized', { status: 401 })
    }

    // A malformed id must not fall back to the base account: that would act as the wrong mailbox.
    const instanceHeader = req.headers.get('x-rerun-instance')
    if (instanceHeader && !SERVICE_INSTANCE_ID_RE.test(instanceHeader)) return new Response('Invalid x-rerun-instance', { status: 400 })
    const instanceId = instanceHeader || undefined

    const manifest = await loadKeptManifest(slug)
    const method = manifest?.authMethods.find(m => m.kind === 'composio' && m.composio)
    if (!manifest || !method?.composio) return new Response('Unknown Composio service', { status: 404 })
    const { toolkit, allowedTools } = method.composio

    let rpc: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> }
    try {
        rpc = await req.json()
    } catch {
        return rpcError(null, -32700, 'Parse error')
    }

    const { method: rpcMethod, id, params: rpcParams } = rpc

    if (typeof rpcMethod === 'string' && rpcMethod.startsWith('notifications/')) {
        return new Response(null, { status: 202 })
    }

    if (rpcMethod === 'initialize') {
        const requested = rpcParams?.protocolVersion
        const protocolVersion = typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL_VERSION
        return rpcResult(id, {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: `rerun-composio-${slug}`, version: '1.0.0' },
        })
    }

    if (rpcMethod === 'tools/list') {
        try {
            const [tools, driveNote] = await Promise.all([listToolkitTools(await composioProjectOf(engine.workspaceId), toolkit), driveScopeNoteFor(req, engine.workspaceId, toolkit)])
            const allowed = allowedTools?.length ? tools.filter(t => allowedTools.includes(t.slug)) : tools
            if (allowedTools?.length && allowed.length === 0) console.warn(`[composio:${slug}] allowedTools filtered out every ${toolkit} tool`)
            const describe = (tool: string, description: string) => [toolDescription(tool, description), driveNote].filter(Boolean).join(' ')
            return rpcResult(id, { tools: allowed.map(t => ({ name: t.slug, description: describe(t.slug, t.description), inputSchema: withFilePaths(t.inputParameters) })) })
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Composio is unavailable'
            console.error(`[composio:${slug}] tools/list failed:`, message)
            return rpcError(id, -32000, `${manifest.name} tools are temporarily unavailable.`)
        }
    }

    if (rpcMethod === 'tools/call') {
        const name = typeof rpcParams?.name === 'string' ? rpcParams.name : ''
        if (allowedTools?.length && !allowedTools.includes(name)) return rpcError(id, -32601, `Unknown tool: ${name}`)
        const args = (rpcParams?.arguments ?? {}) as Record<string, unknown>

        const engineAgentId = req.headers.get('x-rerun-agent') ?? ''
        const supabase = createServiceRoleClient()
        // The Chief of Staff's row is not read here: it only ever acts as the account of a Vault entry it holds.
        const foreman = engineAgentId === FOREMAN_AGENT_ID
        const { data: agent } = engineAgentId && !foreman ? await selectMaybeSingle(supabase, 'agents', ['id'] as const, { engine_agent_id: engineAgentId, workspace_id: engine.workspaceId }) : { data: null }
        if (!agent && !foreman) return rpcError(id, -32603, 'Coworker does not belong to the authenticated workspace')

        // A server of a Vault entry acts as the entry's account, once the calling coworker is proven to
        // hold it. The header is the engine's own: a server a coworker wrote itself never carries one.
        const vaultItemId = req.headers.get('x-rerun-vault-item')
        let vaultItem: VaultItemSummary | null = null
        if (vaultItemId) {
            vaultItem = await vaultEntryFor(engine.workspaceId, vaultItemId, engineAgentId, toolkit)
            if (!vaultItem) return rpcError(id, -32603, 'This coworker does not hold that Vault entry')
        }
        let userId: string
        if (vaultItem) userId = await composioVaultUserId(engine.workspaceId, vaultItem)
        else if (agent) userId = composioUserId(agent.id, instanceId)
        else return rpcError(id, -32603, 'This coworker does not hold that Vault entry')

        const key = serviceRegistryKey(slug, instanceId)
        const settle = (message: string): Promise<Response> =>
            vaultItem ? vaultNotConnected(id, engine, vaultItem, slug, manifest.name) : notConnectedResponse(id, { workspaceId: engine.workspaceId, engineAgentId, slug, instanceId, name: manifest.name, tool: name, rawMessage: message })
        // An account Composio holds for this user acts only once a finished sign-in pinned it.
        let acting: Awaited<ReturnType<typeof actingAccount>>
        try {
            acting = await actingAccount(engine.workspaceId, userId, await pinnedAccountOf(engine.workspaceId, engineAgentId, key, vaultItem))
        } catch (err) {
            console.error(`[composio:${slug}] tools/call ${name}: account unreadable:`, err instanceof Error ? err.message : err)
            return toolError(id, `${manifest.name} is temporarily unavailable. Try again later.`)
        }
        if (!acting) return settle('no account pinned by a finished sign-in')
        const { project, account } = acting
        const authConfigId = authConfigIdFor(method.composio, project)
        const missingPermission = { workspaceId: engine.workspaceId, engineAgentId, key, userId, toolkit, project, authConfigId, vaultItem }
        const notConnected = (message: string): Promise<Response> => {
            forgetPinnedAccount(account.connectedAccountId)
            return settle(message)
        }
        const failure = async (message: string, providerStatus?: number): Promise<Response> => {
            if (isMissingPermissionError(message)) return missingPermissionResponse(id, missingPermission, manifest.name, slug, name, message)
            // A provider that answered (any status but a 401) is taken to have accepted the token: its words can say
            // "connected account" or "expired" about a document not shared or a stale page (RER-1679). A dead token
            // reported under another status (Meta's 400 OAuthException, Slack's token_expired) is not caught here.
            if ((providerStatus === undefined || providerStatus === 401) && isNotConnectedError(message)) return notConnected(message)
            if (isGoogleAdsManagerRefusal(toolkit, message)) return toolError(id, googleAdsManagerRefusalMessage(args.customer_id))
            return toolError(id, message)
        }
        // Only Composio's own error is classified: the provider's text can say "expired" about anything.
        const failed = (out: ComposioExecuteResult): Promise<Response> | Response =>
            out.error ? failure(out.error, providerStatusOf(out.data)) : toolError(id, toolFailureMessage(manifest.name, out.data))

        // A drive account of the Vault held to some folders (RER-1616, RER-1800), reached through its entry
        // or, for an entry migrated from a coworker, through that coworker's own account. A scope the hub
        // cannot read refuses the call: it never falls back on the whole drive.
        let drive: DriveScopeCall | null = null
        const driveProvider = driveProviderOf(toolkit)
        if (driveProvider) {
            try {
                const picks = vaultItem ? await readVaultDriveScope(engine.workspaceId, vaultItem.id) : await driveScopeOfAccount(await getWorkspaceConnection(engine.workspaceId), engine.workspaceId, userId, toolkit)
                if (picks) drive = { provider: driveProvider.scope, picks, userId, execute: (tool, toolArgs) => executeTool(project, tool, account, toolArgs) }
            } catch (err) {
                console.error(`[composio:${slug}] tools/call ${name}: Drive scope unreadable:`, err instanceof Error ? err.message : err)
                return toolError(id, `${manifest.name} is temporarily unavailable. Try again later.`)
            }
        }

        try {
            if (createsConversionAction(toolkit, name, args)) return toolError(id, 'Nothing was created: change an existing conversion action instead, by its resource_name.')
            let callArgs = args
            if (drive) {
                const verdict = await driveScopeVerdict(drive, name, args)
                if ('refusal' in verdict) return toolError(id, verdict.refusal)
                callArgs = verdict.args
            }
            // Checked before any attachment is uploaded, since a refused sender sends nothing.
            const sender = requestedGmailSender(name, args)
            if (sender) {
                const listing = await executeTool(project, GMAIL_LIST_SEND_AS, account, { user_id: args.user_id ?? 'me' })
                if (!listing.successful) return failed(listing)
                const refusal = unverifiedSenderMessage(listing.data, sender)
                if (refusal) return toolError(id, refusal)
            }

            let toolArgs: Record<string, unknown>
            try {
                const fileRequest = { workspaceId: engine.workspaceId, engineAgentId, project, toolkit, tool: name }
                toolArgs = await resolveFileArgs(await originalToolSchema(project, toolkit, name), callArgs, path => uploadBoxFile(fileRequest, path))
            } catch (err) {
                if (err instanceof BoxFileRefusal) return toolError(id, err.message)
                console.error(`[composio:${slug}] tools/call ${name}: file upload failed:`, err instanceof Error ? err.message : err)
                return toolError(id, `${manifest.name} is temporarily unavailable. Try again later.`)
            }

            const out = await executeTool(project, name, account, drive ? drive.provider.scopeArgs(name, toolArgs) : toolArgs)
            if (!out.successful) return failed(out)
            const data = drive ? await keepInDriveScope(drive, name, out.data) : out.data
            return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data })
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Tool failed'
            if (isAnswerTooLarge(err)) {
                console.error(`[composio:${slug}] tools/call ${name}: answer too large:`, message)
                return toolError(id, answerTooLargeMessage(manifest.name))
            }
            // Order matters: Composio reports a missing connected account as a 404 too, so the
            // not-connected check must run before the 404 → unknown-tool mapping.
            if (isNotConnectedError(message)) return notConnected(message)
            if (isMissingPermissionError(message)) return missingPermissionResponse(id, missingPermission, manifest.name, slug, name, message)
            if (err instanceof ComposioApiError && err.status === 404) return rpcError(id, -32601, `Unknown tool: ${name}`)
            console.error(`[composio:${slug}] tools/call ${name} failed:`, message)
            return toolError(id, `${manifest.name} is temporarily unavailable. Try again later.`)
        }
    }

    return rpcError(id, -32601, `Method not found: ${rpcMethod}`)
}
