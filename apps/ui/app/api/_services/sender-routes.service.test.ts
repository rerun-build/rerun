import { beforeEach, describe, expect, it, vi } from 'vitest'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { setAgentWakeEvents } from './apps.service'
import { runAction } from '@/lib/apps/linkup/client'
import { addSenderRoute, getSenderRouting, getWhatsappChats, removeSenderRoute, setChatAccess, setSenderRouteAgent, setUnlistedRoute } from './sender-routes.service'
import { attachVaultPaidAccount } from './vault-apps.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/ownership', () => ({
    AuthorizationError: class AuthorizationError extends Error {},
    requireWorkspaceContext: vi.fn(),
}))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))
vi.mock('./apps.service', () => ({
    AppActionError: class AppActionError extends Error {
        constructor(
            readonly kind: string,
            readonly code: string,
        ) {
            super(code)
        }
    },
    setAgentWakeEvents: vi.fn(),
}))
vi.mock('./vault-apps.service', () => ({ attachVaultPaidAccount: vi.fn() }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: vi.fn(async () => 'chief') }))
vi.mock('@/lib/apps/linkup/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/linkup/client')>()), runAction: vi.fn() }))

const WORKSPACE = 7
const NUMBER = 'conn-team'

const AGENTS = [
    { id: 'chief', name: 'Chief of Staff', kind: 'foreman', space_id: null, disabled_at: null, workspace_id: WORKSPACE, created_at: '1' },
    { id: 'sales', name: 'Sales', kind: 'coworker', space_id: 'box', disabled_at: null, workspace_id: WORKSPACE, created_at: '2' },
    { id: 'front', name: 'Front desk', kind: 'coworker', space_id: 'box', disabled_at: null, workspace_id: WORKSPACE, created_at: '3' },
    { id: 'retired', name: 'Retired', kind: 'coworker', space_id: 'box', disabled_at: '2026-11-01T00:00:00Z', workspace_id: WORKSPACE, created_at: '4' },
]

const CONNECTIONS = [
    { id: NUMBER, workspace_id: WORKSPACE, app_slug: 'whatsapp', label: 'Le Comptoir', status: 'connected', unlisted_agent_id: null, ignore_unlisted: false, provider_account_id: 'linkup-team' },
    { id: 'conn-elsewhere', workspace_id: 99, app_slug: 'whatsapp', label: 'Not ours', status: 'connected', unlisted_agent_id: null, ignore_unlisted: false },
]

let supabase: FakeSupabase

function seed(tables: { bindings?: object[]; routes?: object[] } = {}) {
    const bindings = (tables.bindings ?? []).map(binding => ({ allowed_chats: null, hidden_chats: [], wake_keywords: [], wake_types: [], read_only: false, created_at: '1', ...binding }))
    supabase = fakeSupabase(tableResolver({ agents: AGENTS, app_connections: CONNECTIONS, app_connection_agents: bindings, app_connection_routes: tables.routes ?? [] }))
    withServiceRole(supabase)
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: WORKSPACE }, supabase: supabase.client } as never)
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
    seed()
})

describe('who routes the senders of a number', () => {
    it('asks apps.paid on every entry, and changes nothing for a role without it', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new Error('missingPermission'))
        await expect(addSenderRoute(NUMBER, { number: '+905330002207', name: 'Deniz', agentId: 'sales' })).rejects.toThrow('missingPermission')
        await expect(getSenderRouting(NUMBER)).rejects.toThrow('missingPermission')
        expect(requirePermission).toHaveBeenCalledWith('apps.paid')
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })
})

describe('addSenderRoute', () => {
    it('gives a coworker without the number WhatsApp Pro, the number and its wake-up, then lists the sender', async () => {
        await addSenderRoute(NUMBER, { number: '+905330002207', name: 'Deniz', agentId: 'sales' })
        expect(attachVaultPaidAccount).toHaveBeenCalledTimes(1)
        expect(attachVaultPaidAccount).toHaveBeenCalledWith('whatsapp', NUMBER, 'sales')
        expect(setAgentWakeEvents).toHaveBeenCalledWith('whatsapp', 'sales', NUMBER, ['message_received'])
        expect(supabase.writes('app_connection_routes')).toEqual([expect.objectContaining({ method: 'insert', payload: { connection_id: NUMBER, agent_id: 'sales', sender_number: '+905330002207', sender_name: 'Deniz' } })])
    })

    it('installs nothing for a coworker already woken by the number', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER, wake_on_events: ['message_received'], trigger_slug: 'whatsapp-messages' }] })
        await addSenderRoute(NUMBER, { number: '+905330002207', name: null, agentId: 'sales' })
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(setAgentWakeEvents).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_routes')).toHaveLength(1)
    })

    it('only turns the wake-up on for a coworker that holds the number without it', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER, wake_on_events: [], trigger_slug: null }] })
        await addSenderRoute(NUMBER, { number: '+905330002207', name: null, agentId: 'sales' })
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(setAgentWakeEvents).toHaveBeenCalledWith('whatsapp', 'sales', NUMBER, ['message_received'])
    })

    it('refuses a number already listed, without touching any coworker', async () => {
        seed({ routes: [{ id: 'r1', connection_id: NUMBER, sender_number: '+905330002207', sender_name: 'Deniz', agent_id: 'front', created_at: '1' }] })
        await expect(addSenderRoute(NUMBER, { number: '+905330002207', name: 'Deniz', agentId: 'sales' })).rejects.toMatchObject({ code: 'senderAlreadyListed' })
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })

    it('refuses a coworker that is switched off', async () => {
        await expect(addSenderRoute(NUMBER, { number: '+905330002207', name: null, agentId: 'retired' })).rejects.toThrow('coworkerNotFound')
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })

    it('refuses the number of another workspace', async () => {
        await expect(addSenderRoute('conn-elsewhere', { number: '+905330002207', name: null, agentId: 'sales' })).rejects.toThrow('accountNotFound')
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })
})

describe('a route of another workspace', () => {
    beforeEach(() => seed({ routes: [{ id: 'r-other', connection_id: 'conn-elsewhere', sender_number: '+905330002207', sender_name: null, agent_id: 'x', created_at: '1' }] }))

    it('cannot be moved to another coworker', async () => {
        await expect(setSenderRouteAgent('r-other', 'sales')).rejects.toThrow('accountNotFound')
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })

    it('cannot be removed', async () => {
        await expect(removeSenderRoute('r-other')).rejects.toThrow('accountNotFound')
        expect(supabase.writes('app_connection_routes')).toEqual([])
    })
})

describe('setUnlistedRoute', () => {
    it('ignores anyone not listed without waking or installing anything', async () => {
        await setUnlistedRoute(NUMBER, { kind: 'nobody' })
        expect(attachVaultPaidAccount).not.toHaveBeenCalled()
        expect(supabase.writes('app_connections')).toEqual([expect.objectContaining({ method: 'update', payload: { unlisted_agent_id: null, ignore_unlisted: true } })])
    })

    it('gives the default coworker the number before naming it', async () => {
        await setUnlistedRoute(NUMBER, { kind: 'agent', agentId: 'front' })
        expect(attachVaultPaidAccount).toHaveBeenCalledWith('whatsapp', NUMBER, 'front')
        expect(supabase.writes('app_connections')).toEqual([expect.objectContaining({ payload: { unlisted_agent_id: 'front', ignore_unlisted: false } })])
    })
})

describe('what each coworker reads on the number', () => {
    const SITE = '120363000000000001@g.us'
    const FAMILY = '120363000000000003@g.us'

    it('lists the access of the coworkers that hold the number, and of them only', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER, allowed_chats: [SITE], read_only: true }] })
        const view = await getSenderRouting(NUMBER)
        expect(view.access).toEqual({ sales: { chats: [SITE], hidden: [], keywords: [], types: [], readOnly: true } })
    })

    it('saves it tidied, for a coworker that holds the number', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER }] })
        await setChatAccess(NUMBER, 'sales', { chats: [SITE, SITE], hidden: [FAMILY], keywords: [' Devis ', 'dévis'], types: ['voice', 'voice'], readOnly: true })
        await setChatAccess(NUMBER, 'sales', { chats: null, hidden: [FAMILY, FAMILY], keywords: [], types: [], readOnly: false })
        expect(supabase.writes('app_connection_agents')).toEqual([
            expect.objectContaining({ method: 'update', payload: expect.objectContaining({ allowed_chats: [SITE], hidden_chats: [], wake_keywords: ['Devis'], wake_types: ['voice'], read_only: true }) }),
            expect.objectContaining({ method: 'update', payload: expect.objectContaining({ allowed_chats: null, hidden_chats: [FAMILY] }) }),
        ])
    })

    it('refuses a coworker that does not hold the number', async () => {
        await expect(setChatAccess(NUMBER, 'front', { chats: null, hidden: [], keywords: [], types: [], readOnly: false })).rejects.toThrow()
        expect(supabase.writes('app_connection_agents')).toEqual([])
    })

    it('keeps the words of a chat no coworker reads on the server', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER, allowed_chats: [SITE] }] })
        vi.mocked(runAction).mockResolvedValue({
            conversations: [
                { conversation_id: SITE, is_group_chat: true, title: 'Chantier', last_message: { text: 'Livraison jeudi', time: 1_765_791_660_000 } },
                { conversation_id: FAMILY, is_group_chat: true, title: 'Famille', last_message: { text: 'Dessert dimanche ?', time: 1_765_791_000_000 } },
            ],
        })
        const chats = await getWhatsappChats(NUMBER)
        expect(runAction).toHaveBeenCalledWith('linkup-team', 'messages', 'list_inbox', { count: 50 })
        expect(chats.map(chat => [chat.name, chat.last?.text, chat.last?.masked])).toEqual([
            ['Chantier', 'Livraison jeudi', undefined],
            ['Famille', '', true],
        ])
    })

    it('lists an older chat a coworker is kept from, so it can be shown again', async () => {
        seed({ bindings: [{ agent_id: 'sales', connection_id: NUMBER, hidden_chats: [FAMILY] }] })
        vi.mocked(runAction).mockResolvedValue({ conversations: [{ conversation_id: SITE, is_group_chat: true, title: 'Chantier' }] })
        const chats = await getWhatsappChats(NUMBER)
        expect(chats.map(chat => chat.id)).toEqual([SITE, FAMILY])
    })
})
