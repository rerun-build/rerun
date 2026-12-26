import { afterEach, describe, expect, it, vi } from 'vitest'
import { TelegramApiError, isDeadToken, isUnreachableChat, sendMessage, tokenIn } from './client'

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('tokenIn', () => {
    it('finds the token in the whole message BotFather sends', () => {
        const message = 'Done! Congratulations on your new bot.\nUse this token to access the HTTP API:\n123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0\nKeep your token secure'
        expect(tokenIn(message)).toBe('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0')
    })

    it('takes the token alone', () => {
        expect(tokenIn('  7012345678:AAF-abcdefghijklmnopqrstuvwxyz_0123 ')).toBe('7012345678:AAF-abcdefghijklmnopqrstuvwxyz_0123')
    })

    it('refuses what is not a token', () => {
        expect(tokenIn('my bot is @octocrew_lea_bot')).toBeNull()
        expect(tokenIn('123456789:short')).toBeNull()
    })
})

describe('errors', () => {
    it('reads a 401 as a token gone for good', () => {
        expect(isDeadToken(new TelegramApiError('getMe', 401, 'Unauthorized'))).toBe(true)
        expect(isDeadToken(new TelegramApiError('getMe', 429, 'Too Many Requests', 3))).toBe(false)
    })

    it('reads a bot removed from a chat as a chat it cannot reach', () => {
        expect(isUnreachableChat(new TelegramApiError('sendMessage', 403, 'Forbidden: bot was kicked from the supergroup chat'))).toBe(true)
        expect(isUnreachableChat(new TelegramApiError('sendMessage', 400, 'Bad Request: chat not found'))).toBe(true)
        expect(isUnreachableChat(new TelegramApiError('sendMessage', 400, "Bad Request: can't parse entities"))).toBe(false)
    })
})

describe('sendMessage', () => {
    it('answers in the topic and under the message it replies to', async () => {
        const fetchMock = vi.fn(async () => Response.json({ ok: true, result: { message_id: 42 } }))
        vi.stubGlobal('fetch', fetchMock)
        await expect(sendMessage('1:t', { chatId: '-100123', topicId: 7 }, '<b>Done</b>', { replyTo: 40, html: true })).resolves.toEqual({ message_id: 42 })
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe('https://api.telegram.org/bot1:t/sendMessage')
        expect(JSON.parse(init.body as string)).toMatchObject({ chat_id: '-100123', message_thread_id: 7, parse_mode: 'HTML', reply_parameters: { message_id: 40 } })
    })

    it('leaves the topic out in a chat without topics', async () => {
        const fetchMock = vi.fn(async () => Response.json({ ok: true, result: { message_id: 1 } }))
        vi.stubGlobal('fetch', fetchMock)
        await sendMessage('1:t', { chatId: '55', topicId: 0 }, 'hi')
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(JSON.parse(init.body as string)).not.toHaveProperty('message_thread_id')
    })

    it('throws what Telegram refused, with the wait it asks for', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, error_code: 429, description: 'Too Many Requests: retry after 5', parameters: { retry_after: 5 } }, { status: 429 })))
        await expect(sendMessage('1:t', { chatId: '55', topicId: 0 }, 'hi')).rejects.toMatchObject({ status: 429, retryAfter: 5 })
    })
})
