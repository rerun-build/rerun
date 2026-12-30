import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureSessionRow } from '@/app/api/_services/chat.service'
import { holdWhileAsleep } from '@/app/api/_services/held-signals.service'
import { claimQuota } from '@/lib/apps/connections'
import { readTelegramAttachment } from '@/lib/apps/telegram/attachments'
import { sendMessage, setMessageReaction } from '@/lib/apps/telegram/client'
import { sealBotToken } from '@/lib/apps/telegram/connections'
import type { TelegramMessage } from '@/lib/apps/telegram/events'
import { startChat } from '@/lib/chat/start-chat'
import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'
import { handleTelegramUpdate, type TelegramConnection } from './telegram-inbound.service'

vi.mock('@/app/api/_services/chat.service', () => ({ ensureSessionRow: vi.fn(async () => 'row-new') }))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ recordSessionParticipant: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ baseUrl: 'http://engine', apiKey: 'k' })) }))
vi.mock('@/app/api/_services/telegram-callback.service', () => ({ handleTelegramCallback: vi.fn() }))
vi.mock('@/app/api/_services/held-signals.service', () => ({ holdWhileAsleep: vi.fn(async () => false) }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/apps/connections', () => ({ claimQuota: vi.fn(async () => true), connectionScope: (id: string) => `connection:${id}` }))
vi.mock('@/lib/apps/telegram/attachments', () => ({ readTelegramAttachment: vi.fn(async () => []) }))
vi.mock('@/lib/apps/telegram/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/client')>()), sendMessage: vi.fn(async () => ({ message_id: 99 })), sendChatAction: vi.fn(async () => true), setMessageReaction: vi.fn(async () => true) }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global') }))
vi.mock('@/app/api/_services/session-history.service', () => ({ NOT_ARCHIVED: { archived_at: { isNull: true } } }))
vi.mock('@/lib/chat/start-chat', () => ({ QUEUED_RETRY_DELAYS_MS: [], startChat: vi.fn(), refusedAsArchived: async () => false }))
vi.mock('@/app/api/_services/approver.service', () => ({ refusedForApprover: async () => null, approverOnlyRefusal: async () => ({ error: '' }), startPastDepartedApprover: (_conn: unknown, _id: string, start: () => Promise<Response>) => start() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })) }))
vi.mock('@/app/api/_auth/access', () => ({ memberActor: vi.fn(), agentAccessFor: vi.fn(), actorPermissions: () => new Set() }))
vi.mock('@/app/api/_auth/permissions', () => ({ personRunParams: vi.fn(), personRunIn: vi.fn() }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-inbound-test-key')
})

type Row = Record<string, unknown>
let tables: Record<string, Row[]>

function database() {
    return fakeSupabase((table, calls) => {
        const rows = (tables[table] ??= [])
        const write = writeMethodOf(calls)
        const filters = calls.filter(call => !['from', 'select', 'update', 'upsert', 'order', 'limit', 'maybeSingle', 'single'].includes(call.method))
        const matching = rows.filter(row => filters.every(call => keeps(row, call)))
        if (write === 'upsert') {
            const row = calls.find(call => call.method === 'upsert')!.args[0] as Row
            const existing = rows.find(other => other.connection_id === row.connection_id && other.chat_id === row.chat_id && other.topic_id === row.topic_id)
            if (existing) Object.assign(existing, row)
            else rows.push({ ...row })
            return { data: null }
        }
        if (write === 'update') {
            for (const row of matching) Object.assign(row, calls.find(call => call.method === 'update')!.args[0] as Row)
            return { data: matching }
        }
        if (calls.some(call => call.method === 'maybeSingle')) return { data: matching[0] ?? null }
        const limit = calls.find(call => call.method === 'limit')
        return { data: limit ? matching.slice(0, limit.args[0] as number) : matching }
    }).client
}

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'

function connection(overrides: Partial<TelegramConnection> = {}): TelegramConnection {
    return { id: 'c1', workspace_id: 7, label: '@lea_acme_bot', status: 'connected', pause_reason: null, provider_account_id: '555', provider_member_id: 'lea_acme_bot', provider_credentials: sealBotToken(TOKEN), connected_by: 'user-1', ...overrides }
}

const paul = { id: 42, is_bot: false, first_name: 'Paul' }
const dm = (overrides: Partial<TelegramMessage> = {}): TelegramMessage => ({ message_id: 10, from: paul, chat: { id: 42, type: 'private', first_name: 'Paul' }, date: 1765000000, text: 'prepare the call', ...overrides })
const group = { id: -1001234, type: 'supergroup' as const, title: 'Acme sales', is_forum: true }

beforeEach(() => {
    vi.clearAllMocks()
    tables = {
        app_connection_agents: [{ agent_id: 'agent-1', connection_id: 'c1', wake_on_events: ['dm', 'mention', 'reply', 'command'], allowed_chats: null }],
        agents: [{ id: 'agent-1', workspace_id: 7, name: 'Léa', kind: 'coworker', space_id: 'box-1', engine_agent_id: 'eng-lea', disabled_at: null }],
        workspace_apps: [{ workspace_id: 7, app_slug: 'telegram', status: 'active' }],
        sessions: [],
        app_connections: [{ id: 'c1' }],
        app_connection_chats: [],
    }
    vi.mocked(startChat).mockResolvedValue(new Response('', { status: 200, headers: { 'x-session-id': 'eng-session-1', 'x-run-id': 'run-1' } }))
})

describe('handleTelegramUpdate', () => {
    it('starts a conversation on a private message, as someone outside the workspace, tied to the chat', async () => {
        await handleTelegramUpdate(database(), connection(), { update_id: 1, message: dm() }, { now: new Date('2026-12-24T10:00:00Z') })

        const [, engineAgentId, body] = vi.mocked(startChat).mock.calls[0]
        expect(engineAgentId).toBe('eng-lea')
        expect(body).toMatchObject({ source: 'api', callableAgentIds: ['eng-lea', 'foreman'] })
        expect(body.author).toBeUndefined()
        expect(body.message).toContain('<telegram_message from="Paul" where="a private chat with you"')
        expect(vi.mocked(ensureSessionRow)).toHaveBeenCalledWith('agent-1', 'eng-session-1', 'prepare the call', { source: 'api', status: 'working' })
        expect(vi.mocked(setMessageReaction)).toHaveBeenCalledWith(TOKEN, '42', 10, '👀')
        expect(tables.app_connection_chats).toEqual([expect.objectContaining({ connection_id: 'c1', chat_id: '42', topic_id: 0, kind: 'private', title: 'Paul', woken_by_message_id: 10 })])
    })

    it('continues the last conversation of the chat within two hours', async () => {
        tables.sessions = [{ id: 'row-1', agent_id: 'agent-1', engine_session_id: 'eng-session-0', channel: 'telegram:555:42:0:5', last_message_at: '2026-12-24T09:30:00Z', updated_at: '2026-12-24T09:30:00Z', archived_at: null }]
        await handleTelegramUpdate(database(), connection(), { update_id: 2, message: dm() }, { now: new Date('2026-12-24T10:00:00Z') })
        expect(vi.mocked(startChat).mock.calls[0][2]).toMatchObject({ sessionId: 'eng-session-0' })
        expect(tables.sessions[0]).toMatchObject({ channel: 'telegram:555:42:0:5', channel_run_id: 'run-1' })
    })

    it('answers in the topic it was mentioned in, and keeps the topic’s name', async () => {
        const mention = dm({ chat: group, is_topic_message: true, message_thread_id: 77, text: '@lea_acme_bot status?', entities: [{ type: 'mention', offset: 0, length: 13 }], reply_to_message: { message_id: 77, chat: group, date: 1, forum_topic_created: { name: 'Leads' } } })
        await handleTelegramUpdate(database(), connection(), { update_id: 3, message: mention }, { now: new Date('2026-12-24T10:00:00Z') })
        expect(vi.mocked(startChat).mock.calls[0][2].message).toContain('where="a mention in the group Acme sales, topic Leads"')
        expect(tables.sessions).toEqual([])
        expect(tables.app_connection_chats[0]).toMatchObject({ chat_id: '-1001234', topic_id: 77, kind: 'topic', topic_title: 'Leads' })
    })

    it('keeps a group message not meant for it without waking the coworker', async () => {
        await handleTelegramUpdate(database(), connection(), { update_id: 4, message: dm({ chat: group, text: 'just chatting' }) })
        expect(vi.mocked(startChat)).not.toHaveBeenCalled()
        expect(tables.app_connection_chats).toHaveLength(1)
    })

    it('says it is paused, without waking the coworker', async () => {
        await handleTelegramUpdate(database(), connection({ status: 'paused', pause_reason: 'slots' }), { update_id: 5, message: dm() })
        expect(vi.mocked(startChat)).not.toHaveBeenCalled()
        expect(vi.mocked(sendMessage).mock.calls[0][2]).toBe('I am paused: my Telegram slot in Rerun is not paid for. Ask an admin to add one in Billing.')
    })

    it('stays mute on an event switched off and in a group it was not given, whose name it still keeps', async () => {
        const mention = dm({ chat: group, text: '@lea_acme_bot status?', entities: [{ type: 'mention', offset: 0, length: 13 }] })
        tables.app_connection_agents[0].wake_on_events = ['dm']
        await handleTelegramUpdate(database(), connection(), { update_id: 30, message: mention })
        Object.assign(tables.app_connection_agents[0], { wake_on_events: ['dm', 'mention'], allowed_chats: ['-1009999'] })
        await handleTelegramUpdate(database(), connection(), { update_id: 31, message: mention })
        expect(vi.mocked(startChat)).not.toHaveBeenCalled()
        expect(vi.mocked(sendMessage)).not.toHaveBeenCalled()
        expect(tables.app_connection_chats).toEqual([expect.objectContaining({ chat_id: '-1001234', title: 'Acme sales' })])

        await handleTelegramUpdate(database(), connection(), { update_id: 32, message: dm() })
        expect(vi.mocked(startChat)).toHaveBeenCalledOnce()
    })

    it('says it reached its limit for the day', async () => {
        vi.mocked(claimQuota).mockResolvedValueOnce(false)
        await handleTelegramUpdate(database(), connection(), { update_id: 6, message: dm() })
        expect(vi.mocked(startChat)).not.toHaveBeenCalled()
        expect(vi.mocked(sendMessage).mock.calls[0][2]).toContain('limit of requests')
    })

    it('reads the voice note before waking the coworker', async () => {
        vi.mocked(readTelegramAttachment).mockResolvedValueOnce(['[voice: voice-10.ogg, in your files at attachments/telegram/voice-10.ogg]', 'Transcript: call Paul back'])
        await handleTelegramUpdate(database(), connection(), { update_id: 7, message: dm({ text: undefined, voice: { file_id: 'v', file_unique_id: 'u', duration: 4 } }) })
        expect(vi.mocked(startChat).mock.calls[0][2].message).toContain('Transcript: call Paul back')
    })

    it('reads an album as one message, its photos without a caption following the one that mentions the bot', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] })
        try {
            vi.mocked(readTelegramAttachment).mockImplementation(async ({ message }) => [`[photo: photo-${message.message_id}.jpg]`])
            const item = (messageId: number, caption?: string): TelegramMessage => ({ ...dm({ message_id: messageId, chat: group, text: undefined, media_group_id: 'album-1', photo: [{ file_id: `p${messageId}`, file_unique_id: `u${messageId}`, width: 1, height: 1 }] }), ...(caption ? { caption, caption_entities: [{ type: 'mention', offset: 0, length: 13 }] } : {}) })
            const handled = [item(21, '@lea_acme_bot which one?'), item(22), item(23)].map((message, index) => handleTelegramUpdate(database(), connection(), { update_id: 20 + index, message }, { now: new Date('2026-12-24T10:00:00Z') }))
            await vi.runAllTimersAsync()
            await Promise.all(handled)

            expect(vi.mocked(startChat)).toHaveBeenCalledTimes(1)
            const sent = vi.mocked(startChat).mock.calls[0][2].message
            expect(sent).toContain('@Léa which one?')
            for (const id of [21, 22, 23]) expect(sent).toContain(`[photo: photo-${id}.jpg]`)
            expect(vi.mocked(setMessageReaction)).toHaveBeenCalledWith(TOKEN, '-1001234', 21, '👀')
        } finally {
            vi.useRealTimers()
            vi.mocked(readTelegramAttachment).mockImplementation(async () => [])
        }
    })

    it('takes its 👀 off a message the coworker could not take because it is still working', async () => {
        vi.mocked(startChat).mockResolvedValueOnce(new Response('', { status: 409 }))
        await handleTelegramUpdate(database(), connection(), { update_id: 30, message: dm() })
        expect(vi.mocked(setMessageReaction)).toHaveBeenLastCalledWith(TOKEN, '42', 10, null)
        expect(vi.mocked(sendMessage)).toHaveBeenCalledTimes(1)
    })

    it('tells the person when the engine could not start', async () => {
        vi.mocked(startChat).mockRejectedValueOnce(new Error('down'))
        await handleTelegramUpdate(database(), connection(), { update_id: 8, message: dm() })
        expect(vi.mocked(sendMessage).mock.calls[0][2]).toBe('I could not start on this one. Try again in a minute.')
        expect(vi.mocked(setMessageReaction)).toHaveBeenLastCalledWith(TOKEN, '42', 10, null)
    })

    it('keeps a channel that made it an administrator, to post there', async () => {
        const channel = { id: -1009876, type: 'channel' as const, title: 'Announcements' }
        await handleTelegramUpdate(database(), connection(), { update_id: 10, my_chat_member: { chat: channel, from: paul, date: 1765000000, new_chat_member: { status: 'administrator', user: { id: 555, is_bot: true, first_name: 'Léa' } } } })
        expect(tables.app_connection_chats).toContainEqual(expect.objectContaining({ connection_id: 'c1', chat_id: '-1009876', title: 'Announcements', left_at: null }))
        expect(startChat).not.toHaveBeenCalled()
    })

    it('marks a group it was removed from as left', async () => {
        tables.app_connection_chats = [{ connection_id: 'c1', chat_id: '-1001234', topic_id: 0, left_at: null }]
        await handleTelegramUpdate(database(), connection(), { update_id: 9, my_chat_member: { chat: group, from: paul, date: 1765000000, new_chat_member: { status: 'kicked', user: { id: 555, is_bot: true, first_name: 'Léa' } } } })
        expect(tables.app_connection_chats[0].left_at).toBe('2025-12-06T05:46:40.000Z')
    })

    it('keeps a message for a workspace asleep with the photos sent beside it, seen but not answered yet', async () => {
        vi.mocked(holdWhileAsleep).mockResolvedValueOnce(true)
        const update = { update_id: 40, message: dm() }
        await handleTelegramUpdate(database(), connection(), update)
        expect(holdWhileAsleep).toHaveBeenCalledWith(7, { kind: 'telegram', connectionId: 'c1', update, album: [update.message] })
        expect(setMessageReaction).toHaveBeenCalledOnce()
        expect(claimQuota).not.toHaveBeenCalled()
        expect(startChat).not.toHaveBeenCalled()
    })

    it('answers a kept album at once, without waiting for its photos again', async () => {
        const photos = [dm({ message_id: 50, media_group_id: 'g1', text: undefined, caption: 'which one?' }), dm({ message_id: 51, media_group_id: 'g1', text: undefined })]
        await handleTelegramUpdate(database(), connection(), { update_id: 41, message: photos[0] }, { album: photos })
        expect(startChat).toHaveBeenCalledOnce()
        expect(readTelegramAttachment).toHaveBeenCalledTimes(2)
    })
})
