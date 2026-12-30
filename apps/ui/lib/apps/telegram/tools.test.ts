import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { AppToolRefusal, type AppToolContext } from '../tools'
import { TelegramApiError, sendFile, sendMessage } from './client'
import { sealBotToken } from './connections'
import { TELEGRAM_TOOLS } from './tools'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('./client', async importOriginal => ({ ...(await importOriginal<typeof import('./client')>()), sendMessage: vi.fn(async () => ({ message_id: 1 })), sendFile: vi.fn(async () => ({ message_id: 2 })) }))
vi.mock('@/lib/engine/client', () => ({ fetchRawFile: vi.fn(async () => new Response('bytes')) }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-tools-test-key')
})

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'
const context = { slug: 'telegram', accountId: '555', connectionId: 'c1', engineAgentId: 'eng-lea', engine: async () => ({}) } as unknown as AppToolContext
const chat = (chatId: string, title: string) => ({ chat_id: chatId, topic_id: 0, kind: 'private', title, topic_title: null, left_at: null, last_message_at: '2026-12-24T10:00:00Z' })
const sendFileTool = (path: string) => TELEGRAM_TOOLS.find(tool => tool.name === 'send_file')!.run!(context, { path, chat: 'sam', caption: 'Here' })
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

describe('send_file', () => {
    const sentAs = () => vi.mocked(sendFile).mock.calls.map(call => [call[3], call[4]])

    it('shows a picture in the chat, and sends anything else as a file', async () => {
        await sendFileTool('photos/launch.PNG')
        await sendFileTool('reports/q4.pdf')
        expect(sentAs()).toEqual([
            ['launch.PNG', { asPhoto: true, caption: 'Here' }],
            ['q4.pdf', { asPhoto: false, caption: 'Here' }],
        ])
    })

    it('sends as a file a picture Telegram refuses to show', async () => {
        vi.mocked(sendFile).mockRejectedValueOnce(new TelegramApiError('sendPhoto', 400, 'Bad Request: PHOTO_INVALID_DIMENSIONS'))
        await sendFileTool('banner.jpg')
        expect(sentAs().map(([, options]) => options)).toEqual([{ asPhoto: true, caption: 'Here' }, { asPhoto: false, caption: 'Here' }])
    })

    it('says the bot was removed rather than trying twice', async () => {
        vi.mocked(sendFile).mockRejectedValueOnce(new TelegramApiError('sendPhoto', 403, 'Forbidden: bot was kicked'))
        await expect(sendFileTool('banner.jpg')).rejects.toBeInstanceOf(AppToolRefusal)
        expect(sendFile).toHaveBeenCalledTimes(1)
    })
})
