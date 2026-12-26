import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { AppToolRefusal, type AppToolContext } from '../tools'
import { sendMessage } from './client'
import { sealBotToken } from './connections'
import { TELEGRAM_TOOLS } from './tools'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('./client', async importOriginal => ({ ...(await importOriginal<typeof import('./client')>()), sendMessage: vi.fn(async () => ({ message_id: 1 })) }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-tools-test-key')
})

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'
const context = { slug: 'telegram', accountId: '555', connectionId: 'c1', engineAgentId: 'eng-lea', engine: async () => ({}) } as unknown as AppToolContext
const chat = (chatId: string, title: string) => ({ chat_id: chatId, topic_id: 0, kind: 'private', title, topic_title: null, left_at: null, last_message_at: '2026-12-24T10:00:00Z' })
const send = (params: Record<string, unknown>) => TELEGRAM_TOOLS.find(tool => tool.name === 'send_message')!.run!(context, params)

beforeEach(() => {
    vi.clearAllMocks()
    withServiceRole(
        fakeSupabase(table => {
            if (table === 'app_connections') return { data: { provider_credentials: sealBotToken(TOKEN) } }
            if (table === 'app_connection_chats') return { data: [chat('101', 'Alex'), chat('102', 'Alex'), chat('103', 'Sam')] }
            return undefined
        }),
    )
})

describe('send_message', () => {
    it('refuses a name two chats share, sending nothing', async () => {
        await expect(send({ chat: 'Alex', text: 'Hi' })).rejects.toBeInstanceOf(AppToolRefusal)
        expect(sendMessage).not.toHaveBeenCalled()
    })

    it('writes to the chat its id names, and to a name only one chat has', async () => {
        await send({ chat: '102', text: 'Hi' })
        await send({ chat: 'sam', text: 'Hi' })
        expect(vi.mocked(sendMessage).mock.calls.map(call => call[1])).toEqual([
            { chatId: '102', topicId: 0 },
            { chatId: '103', topicId: 0 },
        ])
    })
})
