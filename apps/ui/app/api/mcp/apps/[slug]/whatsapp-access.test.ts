import { beforeEach, describe, expect, it, vi } from 'vitest'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { runAction } from '@/lib/apps/linkup/client'
import { CLOSED_CHAT_REFUSAL, REPLIES_OFF_REFUSAL, type ChatAccessRow } from '@/lib/apps/whatsapp/chat-access'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { POST } from './route'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(), getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/apps/linkup/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/linkup/client')>()), runAction: vi.fn() }))

const BOX_KEY = 'box-key-of-workspace-7'
const WORKSPACE_ID = 7
const NUMBER = { id: 'connection-wa', workspace_id: WORKSPACE_ID, app_slug: 'whatsapp', status: 'connected', pause_reason: null, provider_account_id: 'linkup-wa', provider_member_id: '+33612345678', label: 'Khairy BTP' }

const SITE = '120363000000000001@g.us'
const SUPPLIERS = '120363000000000002@g.us'
const FAMILY = '120363000000000003@g.us'

// RER-1062, the check the issue asks for: a reception coworker reads two work groups and may not reply.
const RECEPTION: ChatAccessRow = { allowed_chats: [SITE, SUPPLIERS], hidden_chats: [], wake_keywords: [], wake_types: [], read_only: true }

function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

function numberHeldWith(access: ChatAccessRow | null, accessError: { message: string } | null = null) {
    return fakeSupabase((table, calls) => {
        if (table === 'agents') return { data: { id: 'agent-reception' } }
        // The binding with its access is read by (agent, connection); the coworker's accounts by app.
        if (table === 'app_connection_agents') return eqValue(calls, 'connection_id') ? { data: access, error: accessError } : { data: [{ connection_id: NUMBER.id }] }
        if (table === 'app_connections') return { data: [NUMBER] }
        if (table === 'workspace_apps') return { data: { status: 'active' } }
        if (table === 'rpc:count_app_usage') return { data: [1] }
        return undefined
    })
}

async function call(name: string, args: Record<string, unknown> = {}) {
    const request = new Request('https://rerun.test/api/mcp/apps/whatsapp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-rerun-key': BOX_KEY, 'x-rerun-agent': 'engine-reception' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
    const body = await (await POST(request, { params: Promise.resolve({ slug: 'whatsapp' }) })).json()
    const text = body.result.content[0].text as string
    return { isError: body.result.isError === true, value: JSON.parse(text) }
}

const INBOX = {
    conversations: [
        { conversation_id: SITE, is_group_chat: true, title: 'Chantier Lyon', unread: 12 },
        { conversation_id: FAMILY, is_group_chat: true, title: 'Famille', unread: 3 },
        { conversation_id: SUPPLIERS, is_group_chat: true, title: 'Achats', unread: 5 },
        { conversation_id: '33611223344@s.whatsapp.net', participant: { name: 'Maman' } },
    ],
    total_results: 4,
    next_cursor: 'cursor-2',
}

describe('WhatsApp tools of a coworker given some chats and no replies', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === BOX_KEY ? { workspaceId: WORKSPACE_ID } : null))
    })

    it('lists only the chats it reads, without the total of the others', async () => {
        withServiceRole(numberHeldWith(RECEPTION))
        vi.mocked(runAction).mockResolvedValueOnce(INBOX).mockResolvedValueOnce({ conversations: [], next_cursor: null })

        const { isError, value } = await call('list_conversations')

        expect(isError).toBe(false)
        expect(value.conversations.map((conversation: { conversation_id: string }) => conversation.conversation_id)).toEqual([SITE, SUPPLIERS])
        expect(value).not.toHaveProperty('total_results')
        expect(value.next_cursor).toBeNull()
    })

    it('reads further pages when the first holds none of its chats', async () => {
        withServiceRole(numberHeldWith(RECEPTION))
        vi.mocked(runAction)
            .mockResolvedValueOnce({ conversations: [{ conversation_id: FAMILY }], next_cursor: 'cursor-2' })
            .mockResolvedValueOnce({ conversations: [{ conversation_id: SITE }, { conversation_id: SUPPLIERS }], next_cursor: null })

        const { value } = await call('list_conversations', { count: 2 })

        expect(value).toEqual({ conversations: [{ conversation_id: SITE }, { conversation_id: SUPPLIERS }], next_cursor: null })
        expect(runAction).toHaveBeenLastCalledWith('linkup-wa', 'messages', 'list_inbox', expect.objectContaining({ cursor: 'cursor-2', count: 2 }))
    })

    it('refuses a call that names a chat it reads and a private one', async () => {
        withServiceRole(numberHeldWith(RECEPTION))

        const both = await call('get_conversation', { conversation_id: SITE, phone_number: '+33611223344' })
        const odd = await call('get_conversation', { phone_number: 33611223344 })

        expect(both.value.error).toBe(CLOSED_CHAT_REFUSAL)
        expect(odd.value.error).toBe(CLOSED_CHAT_REFUSAL)
        expect(runAction).not.toHaveBeenCalled()
    })

    it('refuses the call when its access cannot be read', async () => {
        withServiceRole(numberHeldWith(null, { message: 'connection reset' }))

        const { isError, value } = await call('list_conversations')

        expect(isError).toBe(true)
        expect(value.error).toMatch(/could not be checked/)
        expect(runAction).not.toHaveBeenCalled()
    })

    it('refuses to open a chat it does not read, before asking WhatsApp', async () => {
        withServiceRole(numberHeldWith(RECEPTION))

        const byId = await call('get_conversation', { conversation_id: FAMILY })
        const byNumber = await call('get_conversation', { phone_number: '+33 6 11 22 33 44' })
        const history = await call('run_tool', { tool: 'sync_history', arguments: { conversation_id: FAMILY } })

        expect(byId).toEqual({ isError: true, value: { error: CLOSED_CHAT_REFUSAL } })
        expect(byNumber.value.error).toBe(CLOSED_CHAT_REFUSAL)
        expect(history.value.error).toBe(CLOSED_CHAT_REFUSAL)
        expect(runAction).not.toHaveBeenCalled()
    })

    it('reads a chat it is given', async () => {
        withServiceRole(numberHeldWith(RECEPTION))
        vi.mocked(runAction).mockResolvedValue({ messages: [] })

        const { isError } = await call('get_conversation', { conversation_id: SITE })

        expect(isError).toBe(false)
        expect(runAction).toHaveBeenCalledWith('linkup-wa', 'messages', 'get_conversation', expect.objectContaining({ conversation_id: SITE }))
    })

    it('refuses every send, even in a chat it reads, and reaches neither the quota nor WhatsApp', async () => {
        withServiceRole(numberHeldWith(RECEPTION))

        const send = await call('send_message', { conversation_id: SITE, message_text: 'Bien reçu' })
        const react = await call('run_tool', { tool: 'react_to_message', arguments: { message_id: '3EB0', emoji: '👍' } })
        const status = await call('post_status', { message: 'Fermé demain' })

        expect(send.value.error).toBe(REPLIES_OFF_REFUSAL)
        expect(react.value.error).toBe(REPLIES_OFF_REFUSAL)
        expect(status.value.error).toBe(REPLIES_OFF_REFUSAL)
        expect(runAction).not.toHaveBeenCalled()
    })

    it('leaves a coworker given nothing as before', async () => {
        withServiceRole(numberHeldWith({ allowed_chats: null, hidden_chats: [], wake_keywords: [], wake_types: [], read_only: false }))
        vi.mocked(runAction).mockResolvedValue(INBOX)

        const { value } = await call('list_conversations')

        expect(value).toEqual(INBOX)
    })
})
