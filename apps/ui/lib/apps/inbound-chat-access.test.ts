import { beforeEach, describe, expect, it, vi } from 'vitest'

import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { summarizeAttachments } from '@/lib/apps/attachments'
import { handleLinkupEnvelope, type InboundConnection } from '@/lib/apps/inbound'
import { parseEnvelope } from '@/lib/apps/linkup/envelope'
import { fireTrigger } from '@/lib/engine/client'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ host: 'box', apiKey: 'key' })) }))
vi.mock('@/lib/engine/client', () => ({ fireTrigger: vi.fn(async () => ({ fired: true })) }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global'), aiHelperOn: vi.fn(async () => true) }))
vi.mock('@/lib/apps/attachments', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/attachments')>()), summarizeAttachments: vi.fn(async () => []) }))
vi.mock('@/lib/apps/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/connections')>()), claimQuota: vi.fn(async () => true) }))

const WORKSPACE = 27
const CONNECTION = 'conn-wa'
const SITE = '120363000000000001@g.us'
const SUPPLIERS = '120363000000000002@g.us'
const FAMILY = '120363000000000003@g.us'

type Access = { allowed_chats: string[] | null; hidden_chats: string[]; wake_keywords: string[]; wake_types: string[]; read_only: boolean }
const OPEN: Access = { allowed_chats: null, hidden_chats: [], wake_keywords: [], wake_types: [], read_only: false }

function binding(agentId: string, access: Partial<Access> = {}) {
    return { agent_id: agentId, connection_id: CONNECTION, wake_on_events: ['message_received'], trigger_slug: `wake-${agentId}`, trigger_token: 'token', ...OPEN, ...access }
}

const connection: InboundConnection = { id: CONNECTION, workspace_id: WORKSPACE, app_slug: 'whatsapp', label: 'Khairy BTP', provider_member_id: '+33612345678', status: 'connected', provider_webhook_secret: 'secret' }

type Message = { chat: string; from?: string; text?: string; attachments?: Record<string, unknown>[] }

function envelope({ chat, from = '33611223344', text = 'Bonjour', attachments }: Message) {
    return parseEnvelope(
        JSON.stringify({ event_id: `evt-${Math.random()}`, account_id: 'acc', platform: 'whatsapp', event: { type: 'message', message_text: text, sender: { phone_number: from }, conversation_id: chat, is_group_chat: chat.endsWith('@g.us'), message_id: 'm-1', ...(attachments ? { attachments } : {}) } }),
    )!
}

// Which coworkers a message wakes, with these bindings and these sender routes on the number.
async function wakes(bindings: ReturnType<typeof binding>[], message: Message, number: { unlisted_agent_id?: string | null; ignore_unlisted?: boolean } = {}, routes: { sender_number: string; agent_id: string }[] = []): Promise<string[]> {
    const supabase = fakeSupabase(
        tableResolver({
            workspace_apps: [{ workspace_id: WORKSPACE, app_slug: 'whatsapp', status: 'active' }],
            app_connections: [{ id: CONNECTION, unlisted_agent_id: null, ignore_unlisted: false, ...number }],
            app_connection_routes: routes.map(route => ({ ...route, connection_id: CONNECTION })),
            app_connection_agents: bindings,
            agents: bindings.map(row => ({ id: row.agent_id, engine_agent_id: `engine-${row.agent_id}`, disabled_at: null })),
        }),
    )
    vi.mocked(fireTrigger).mockClear()
    await handleLinkupEnvelope(supabase.client, connection, envelope(message))
    return vi.mocked(fireTrigger).mock.calls.map(([, engineAgentId]) => String(engineAgentId).replace('engine-', ''))
}

describe('who a WhatsApp message wakes, with the chats each coworker reads', () => {
    beforeEach(() => {
        vi.mocked(summarizeAttachments).mockClear().mockResolvedValue([])
        vi.mocked(reportWorkspaceEvent).mockClear()
    })

    // RER-1062, the check the issue asks for.
    it('never wakes a coworker for a chat it does not read', async () => {
        const reception = binding('reception', { allowed_chats: [SITE, SUPPLIERS], read_only: true })

        expect(await wakes([reception], { chat: FAMILY })).toEqual([])
        expect(await wakes([reception], { chat: SITE })).toEqual(['reception'])
    })

    it('sends a chat a coworker chose to it, before anyone else', async () => {
        const reception = binding('reception', { allowed_chats: [SITE] })
        const sales = binding('sales')

        expect(await wakes([reception, sales], { chat: SITE })).toEqual(['reception'])
        expect(await wakes([reception, sales], { chat: SITE }, { ignore_unlisted: true })).toEqual(['reception'])
        expect(await wakes([reception, sales], { chat: FAMILY })).toEqual(['sales'])
    })

    it('takes no other chat from anyone when a chat is only hidden from a coworker', async () => {
        const reception = binding('reception', { hidden_chats: [FAMILY] })
        const front = binding('front')

        expect(await wakes([reception, front], { chat: SITE }, { unlisted_agent_id: 'front' })).toEqual(['front'])
        expect(await wakes([reception, front], { chat: SITE })).toEqual(['reception', 'front'])
        expect(await wakes([reception, front], { chat: FAMILY })).toEqual(['front'])
    })

    it('keeps a listed sender first, and still keeps them out of a chat their coworker does not read', async () => {
        const reception = binding('reception', { allowed_chats: [SITE] })
        const sales = binding('sales', { allowed_chats: [SUPPLIERS] })
        const karim = [{ sender_number: '+33611223344', agent_id: 'sales' }]

        expect(await wakes([reception, sales], { chat: SUPPLIERS, from: '33611223344' }, {}, karim)).toEqual(['sales'])
        expect(await wakes([reception, sales], { chat: SITE, from: '33611223344' }, {}, karim)).toEqual([])
    })

    it('lets a coworker that does not wake on messages take no chat from anyone', async () => {
        const reader = { ...binding('reader', { allowed_chats: [SITE] }), wake_on_events: [] }
        const front = binding('front')

        expect(await wakes([reader, front], { chat: SITE }, { unlisted_agent_id: 'front' })).toEqual(['front'])
    })

    it('wakes only on the kinds of message asked for', async () => {
        const voiceOnly = binding('reception', { wake_types: ['voice'] })

        expect(await wakes([voiceOnly], { chat: SITE, text: 'Texte' })).toEqual([])
        expect(await wakes([voiceOnly], { chat: SITE, text: '', attachments: [{ type: 'audio', mime_type: 'audio/ogg' }] })).toEqual(['reception'])
    })

    it('matches keywords without case nor accents, in the words of a voice note too', async () => {
        const reception = binding('reception', { wake_keywords: ['Dévis', 'urgent'] })

        expect(await wakes([reception], { chat: SITE, text: 'Merci pour hier' })).toEqual([])
        expect(await wakes([reception], { chat: SITE, text: 'Le DEVIS est signé' })).toEqual(['reception'])

        vi.mocked(summarizeAttachments).mockResolvedValue([{ type: 'audio', name: 'voice.ogg', mimeType: 'audio/ogg', byteSize: 1, durationMs: 1, downloadUrl: null, url: null, expiresAt: null, transcript: "C'est urgent pour jeudi" }])
        expect(await wakes([reception], { chat: SITE, text: '', attachments: [{ type: 'audio', mime_type: 'audio/ogg' }] })).toEqual(['reception'])
    })

    it('transcribes nothing when no coworker reads the chat', async () => {
        const reception = binding('reception', { allowed_chats: [SITE] })

        await wakes([reception], { chat: FAMILY, attachments: [{ type: 'audio', mime_type: 'audio/ogg' }] })

        expect(summarizeAttachments).not.toHaveBeenCalled()
    })
})
