import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TelegramApiError, sendMessage, setMessageReaction } from '@/lib/apps/telegram/client'
import { sealBotToken } from '@/lib/apps/telegram/connections'
import { getRun } from '@/lib/engine/client'
import type { StoredNotification } from '@/lib/notifications/inbound'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { relayToTelegram } from './telegram-outbound.service'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ baseUrl: 'http://engine', apiKey: 'k' })) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun', appUrl: 'https://app.rerun.test' })) }))
vi.mock('@/lib/engine/client', () => ({ getRun: vi.fn() }))
vi.mock('@/lib/apps/telegram/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/client')>()), sendMessage: vi.fn(async () => ({ message_id: 501 })), setMessageReaction: vi.fn(async () => true) }))

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-outbound-test-key')
})

function workspace(channel: string | null, channelRunId = 'run-1') {
    return fakeSupabase(
        tableResolver({
            sessions: [{ id: 'row-1', agent_id: 'agent-1', channel, channel_run_id: channelRunId }],
            app_connection_agents: [{ agent_id: 'agent-1', app_slug: 'telegram', connection_id: 'c1' }],
            app_connections: [{ id: 'c1', workspace_id: 7, status: 'connected', provider_account_id: '555', provider_credentials: sealBotToken(TOKEN) }],
            app_connection_chats: [{ connection_id: 'c1', chat_id: '-1001234', topic_id: 77, woken_by_message_id: 10 }],
        }),
    )
}

const done = (overrides: Partial<StoredNotification> = {}) => ({ event: 'agent.message.completed', kind: 'done', agentId: 'eng-lea', sessionId: 'eng-s', runId: 'run-1', message: 'Here are…', timestamp: '2026-12-24T09:00:00Z', ...overrides }) as StoredNotification
const input = (notification: StoredNotification) => ({ workspaceId: 7, agent: { id: 'agent-1', engine_agent_id: 'eng-lea' }, conversationId: 'row-1', notification })
const GROUP_TOPIC = 'telegram:555:-1001234:77:10'

beforeEach(() => {
    vi.clearAllMocks()
})

describe('relayToTelegram', () => {
    it('answers in the topic, quoting the message that woke it, and turns 👀 into 👌', async () => {
        vi.mocked(getRun).mockResolvedValue({ output: '**Done.** 20 leads.' } as never)
        await relayToTelegram(workspace(GROUP_TOPIC).client, input(done()))

        expect(vi.mocked(sendMessage)).toHaveBeenCalledWith(TOKEN, { chatId: '-1001234', topicId: 77 }, '<b>Done.</b> 20 leads.', { replyTo: 10, keyboard: undefined, html: true })
        expect(vi.mocked(setMessageReaction)).toHaveBeenCalledWith(TOKEN, '-1001234', 10, '👌')
    })

    it('leaves a run started in the app in the app', async () => {
        await relayToTelegram(workspace(GROUP_TOPIC, 'run-from-app').client, input(done()))
        expect(vi.mocked(sendMessage)).not.toHaveBeenCalled()
    })

    it('leaves a conversation that did not start in Telegram alone', async () => {
        await relayToTelegram(workspace('slack:T1:C1:1765000000.000100').client, input(done()))
        expect(vi.mocked(sendMessage)).not.toHaveBeenCalled()
    })

    it('says a failed run failed, with a link to the conversation, and clears 👀', async () => {
        await relayToTelegram(workspace(GROUP_TOPIC).client, input(done({ kind: 'error' })))
        const [, , text, options] = vi.mocked(sendMessage).mock.calls[0]
        expect(text).toBe('I could not finish this one. The conversation is in Rerun.')
        expect(options?.keyboard?.[0][0]).toMatchObject({ text: 'Open in Rerun', url: expect.stringMatching(/^https:\/\/app\.rerun\.test\/\?agent=agent-1&/) })
        expect(vi.mocked(setMessageReaction)).toHaveBeenCalledWith(TOKEN, '-1001234', 10, null)
    })

    it('sends HTML Telegram refuses again as plain text', async () => {
        vi.mocked(getRun).mockResolvedValue({ output: '**Done** & ready' } as never)
        vi.mocked(sendMessage).mockRejectedValueOnce(new TelegramApiError('sendMessage', 400, "Bad Request: can't parse entities", undefined))
        await relayToTelegram(workspace(GROUP_TOPIC).client, input(done()))
        expect(vi.mocked(sendMessage).mock.calls[1][2]).toBe('Done & ready')
        expect(vi.mocked(sendMessage).mock.calls[1][3]).not.toHaveProperty('html')
    })

    it('puts a question with one choice on buttons, and keeps what each button answers', async () => {
        vi.mocked(getRun).mockResolvedValue({ output: '' } as never)
        const db = workspace(GROUP_TOPIC)
        const card = done({ event: 'agent.notification', kind: 'question', metadata: { toolCallId: 'toolu_1', toolName: 'ask_user', input: { question: 'Which slot?', options: ['Monday', 'Tuesday'] } } } as Partial<StoredNotification>)
        await relayToTelegram(db.client, input(card))

        const [, , , options] = vi.mocked(sendMessage).mock.calls[0]
        expect(options?.keyboard?.[0]).toEqual([{ text: 'Monday', callback_data: 'q:0' }])
        expect(db.writes('app_connection_chats')).toEqual([expect.objectContaining({ method: 'update', payload: { pending_question: expect.objectContaining({ messageId: 501, conversationId: 'row-1', toolCallId: 'toolu_1' }) } })])
    })
})
