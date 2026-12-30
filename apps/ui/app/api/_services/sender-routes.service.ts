import 'server-only'
import { agentAddress } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { AppActionError, setAgentWakeEvents } from '@/app/api/_services/apps.service'
import { attachVaultPaidAccount } from '@/app/api/_services/vault-apps.service'
import { sitsInABox } from '@/lib/agents/in-box'
import { setBindingAccess } from '@/lib/apps/bindings'
import { runAction } from '@/lib/apps/linkup/client'
import { SLOT_HOLDING_STATUSES } from '@/lib/apps/types'
import { accessOfRow, CHAT_ACCESS_COLUMNS, MAX_ALLOWED_CHATS, normalizedKeywords, readsChat, rowOfAccess, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import { bareChat, chatsOfInbox, maskedChat, type InboxPage, type WhatsappChat } from '@/lib/apps/whatsapp/inbox'
import type { WakeEvent } from '@/lib/apps/whatsapp/wake-events'
import { ensureForemanAgentRow } from '@/lib/foreman/agent-row'
import { formatE164 } from '@/lib/phone/normalize'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type RouteInsert = Database['public']['Tables']['app_connection_routes']['Insert']
type RouteUpdate = Database['public']['Tables']['app_connection_routes']['Update']
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

// Only WhatsApp routes its senders: a LinkedIn account is one person's. Every entry takes `apps.paid`,
// whoever calls it.
const SLUG = 'whatsapp'
const ROUTED_EVENT: WakeEvent = 'message_received'

export type SenderRoute = { id: string; name: string | null; number: string; agentId: string }
export type UnlistedRoute = { kind: 'everyone' } | { kind: 'nobody' } | { kind: 'agent'; agentId: string }
// `id` is its row, what a route is saved with; `address` is what the app knows it by (`foreman`).
export type RoutingCoworker = { id: string; address: string; name: string }

export type SenderRoutingView = {
    connectionId: string
    label: string | null
    senders: SenderRoute[]
    unlisted: UnlistedRoute
    coworkers: RoutingCoworker[]
    // What each coworker that holds the number reads on it, and whether it may reply.
    access: Record<string, WhatsappChatAccess>
}

async function heldConnection(supabase: Client, workspaceId: number, connectionId: string) {
    const { data } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'label', 'status', 'unlisted_agent_id', 'ignore_unlisted', 'provider_account_id'] as const, { id: connectionId, workspace_id: workspaceId, app_slug: SLUG })
    if (!data || !SLOT_HOLDING_STATUSES.includes(data.status as (typeof SLOT_HOLDING_STATUSES)[number])) throw new AuthorizationError('accountNotFound')
    return data
}

// The Chief of Staff first, then every coworker of the workspace still running, in the order they came.
// A coworker a route still names is kept even once switched off, so its row reads who it goes to.
async function workspaceCoworkers(supabase: Client, workspaceId: number, named: string[] = []): Promise<RoutingCoworker[]> {
    const foremanId = await ensureForemanAgentRow(createServiceRoleClient(), workspaceId)
    const { data } = await selectMany(supabase, 'agents', ['id', 'name', 'kind', 'space_id', 'disabled_at'] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: true })
    const rows = data ?? []
    const foreman = rows.find(row => row.id === foremanId)
    const coworkers = rows.filter(row => row.kind === 'coworker' && sitsInABox(row) && (!row.disabled_at || named.includes(row.id)))
    return [...(foreman ? [foreman] : []), ...coworkers].map(row => ({ id: row.id, address: agentAddress(row), name: row.name }))
}

async function readRouting(supabase: Client, workspaceId: number, connectionId: string): Promise<SenderRoutingView> {
    const connection = await heldConnection(supabase, workspaceId, connectionId)
    const [{ data: routes }, holders] = await Promise.all([
        selectMany(supabase, 'app_connection_routes', ['id', 'sender_name', 'sender_number', 'agent_id'] as const, { connection_id: connectionId }, { column: 'created_at', ascending: true }),
        holdersAccess(supabase, connectionId),
    ])
    const coworkers = await workspaceCoworkers(supabase, workspaceId, [...(routes ?? []).map(route => route.agent_id), ...(connection.unlisted_agent_id ? [connection.unlisted_agent_id] : []), ...Object.keys(holders)])
    return {
        connectionId,
        label: connection.label,
        senders: (routes ?? []).map(route => ({ id: route.id, name: route.sender_name, number: route.sender_number, agentId: route.agent_id })),
        unlisted: connection.unlisted_agent_id ? { kind: 'agent', agentId: connection.unlisted_agent_id } : connection.ignore_unlisted ? { kind: 'nobody' } : { kind: 'everyone' },
        coworkers,
        access: Object.fromEntries(Object.entries(holders).filter(([agentId]) => coworkers.some(coworker => coworker.id === agentId))),
    }
}

async function holdersAccess(supabase: Client, connectionId: string): Promise<Record<string, WhatsappChatAccess>> {
    const { data } = await selectMany(supabase, 'app_connection_agents', ['agent_id', ...CHAT_ACCESS_COLUMNS] as const, { connection_id: connectionId }, { column: 'created_at', ascending: true })
    return Object.fromEntries((data ?? []).map(row => [row.agent_id, accessOfRow(row)]))
}

export async function getSenderRouting(connectionId: string): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    return readRouting(supabase, workspace.id, connectionId)
}

// A coworker picked for a sender gets WhatsApp Pro's tools, holds the account and wakes on its
// messages, so that picking it is all it takes: a route only names a coworker that holds the account
// (foreign key). Uninstalling the app drops the binding, so a coworker still bound has its tools.
async function ensureWakesOnMessages(supabase: Client, agentId: string, connectionId: string): Promise<void> {
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['wake_on_events', 'trigger_slug'] as const, { agent_id: agentId, connection_id: connectionId })
    if (binding?.trigger_slug && binding.wake_on_events.includes(ROUTED_EVENT)) return
    if (!binding) await attachVaultPaidAccount(SLUG, connectionId, agentId)
    await setAgentWakeEvents(SLUG, agentId, connectionId, [...new Set([...(binding?.wake_on_events ?? []), ROUTED_EVENT])])
}

async function assertCoworkerOf(supabase: Client, workspaceId: number, agentId: string): Promise<void> {
    const coworkers = await workspaceCoworkers(supabase, workspaceId)
    if (!coworkers.some(coworker => coworker.id === agentId)) throw new AuthorizationError('coworkerNotFound')
}

export async function addSenderRoute(connectionId: string, input: { number: string; name: string | null; agentId: string }): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    await heldConnection(supabase, workspace.id, connectionId)
    await assertCoworkerOf(supabase, workspace.id, input.agentId)
    const { data: listed } = await selectMaybeSingle(supabase, 'app_connection_routes', ['id'] as const, { connection_id: connectionId, sender_number: input.number })
    if (listed) throw new AppActionError('duplicate', 'senderAlreadyListed', { number: formatE164(input.number) })

    await ensureWakesOnMessages(supabase, input.agentId, connectionId)
    const { error } = await createServiceRoleClient()
        .from('app_connection_routes')
        .insert<RouteInsert>({ connection_id: connectionId, agent_id: input.agentId, sender_number: input.number, sender_name: input.name })
    if (error?.code === '23505') throw new AppActionError('duplicate', 'senderAlreadyListed', { number: formatE164(input.number) })
    if (error) throw new Error(error.message)
    return readRouting(supabase, workspace.id, connectionId)
}

async function routeOf(supabase: Client, workspaceId: number, routeId: string) {
    const { data: route } = await selectMaybeSingle(supabase, 'app_connection_routes', ['id', 'connection_id'] as const, { id: routeId })
    if (!route) throw new AuthorizationError('accountNotFound')
    await heldConnection(supabase, workspaceId, route.connection_id)
    return route
}

export async function setSenderRouteAgent(routeId: string, agentId: string): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    const route = await routeOf(supabase, workspace.id, routeId)
    await assertCoworkerOf(supabase, workspace.id, agentId)
    await ensureWakesOnMessages(supabase, agentId, route.connection_id)
    const { error } = await createServiceRoleClient().from('app_connection_routes').update<RouteUpdate>({ agent_id: agentId, updated_at: new Date().toISOString() }).eq('id', routeId)
    if (error) throw new Error(error.message)
    return readRouting(supabase, workspace.id, route.connection_id)
}

// The coworker keeps the account: it may still act with it, and wake for whoever the number sends its way.
export async function removeSenderRoute(routeId: string): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    const route = await routeOf(supabase, workspace.id, routeId)
    const { error } = await createServiceRoleClient().from('app_connection_routes').delete().eq('id', routeId)
    if (error) throw new Error(error.message)
    return readRouting(supabase, workspace.id, route.connection_id)
}

// Not through updateConnection: its updated_at is what an unpaid pause is measured from.
export async function setUnlistedRoute(connectionId: string, unlisted: UnlistedRoute): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    await heldConnection(supabase, workspace.id, connectionId)
    if (unlisted.kind === 'agent') {
        await assertCoworkerOf(supabase, workspace.id, unlisted.agentId)
        await ensureWakesOnMessages(supabase, unlisted.agentId, connectionId)
    }
    const { error } = await createServiceRoleClient()
        .from('app_connections')
        .update<ConnectionUpdate>({ unlisted_agent_id: unlisted.kind === 'agent' ? unlisted.agentId : null, ignore_unlisted: unlisted.kind === 'nobody' })
        .eq('id', connectionId)
    if (error) throw new Error(error.message)
    return readRouting(supabase, workspace.id, connectionId)
}

// --- What each coworker reads on the number ---

// Saved once tidied: the chats without duplicates, the hidden ones only beside every chat, the
// keywords folded.
export async function setChatAccess(connectionId: string, agentId: string, access: WhatsappChatAccess): Promise<SenderRoutingView> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    await heldConnection(supabase, workspace.id, connectionId)
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { agent_id: agentId, connection_id: connectionId })
    if (!binding) throw new AuthorizationError('coworkerNotFound')
    const tidied: WhatsappChatAccess = {
        chats: access.chats === null ? null : [...new Set(access.chats)].slice(0, MAX_ALLOWED_CHATS),
        hidden: access.chats === null ? [...new Set(access.hidden)].slice(0, MAX_ALLOWED_CHATS) : [],
        keywords: normalizedKeywords(access.keywords),
        types: [...new Set(access.types)],
        readOnly: access.readOnly,
    }
    await setBindingAccess(createServiceRoleClient(), agentId, connectionId, rowOfAccess(tidied))
    return readRouting(supabase, workspace.id, connectionId)
}

const INBOX_PAGE = 50
const INBOX_PAGES = 2

// The recent chats of the number, then the older ones a coworker was given or kept from, so each can
// still be shown or hidden again. A chat no coworker reads comes without the words of its last
// message: an admin picks what a coworker reads, not what the owner of the number writes in private.
export async function getWhatsappChats(connectionId: string): Promise<WhatsappChat[]> {
    const { workspace, supabase } = await requirePermission('apps.paid')
    const connection = await heldConnection(supabase, workspace.id, connectionId)
    if (!connection.provider_account_id) return []
    const accountId = connection.provider_account_id
    const chats: WhatsappChat[] = []
    let cursor: string | null = null
    for (let page = 0; page < INBOX_PAGES; page += 1) {
        const answer: InboxPage = await runAction<InboxPage>(accountId, 'messages', 'list_inbox', { count: INBOX_PAGE, ...(cursor ? { cursor } : {}) })
        chats.push(...chatsOfInbox(answer))
        cursor = typeof answer.next_cursor === 'string' && answer.next_cursor ? answer.next_cursor : null
        if (!cursor) break
    }
    const holders = Object.values(await holdersAccess(supabase, connectionId))
    const listed = new Set(chats.map(chat => chat.id))
    const older = [...new Set(holders.flatMap(access => access.chats ?? access.hidden))].filter(chatId => !listed.has(chatId)).map(bareChat)
    return [...chats, ...older].map(chat => (holders.some(access => readsChat(access, chat.id)) ? chat : maskedChat(chat)))
}
