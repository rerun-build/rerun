import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { TelegramApiError, deleteWebhook, getWebhookInfo } from './client'
import { openBotToken, removeTelegramBot, sealBotToken } from './connections'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('./client', async importOriginal => ({ ...(await importOriginal<typeof import('./client')>()), deleteWebhook: vi.fn(), getWebhookInfo: vi.fn() }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-connections-test-key')
})

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(deleteWebhook).mockResolvedValue(true)
    vi.mocked(getWebhookInfo).mockResolvedValue({ url: 'https://app.rerun.build/api/webhooks/telegram/c1', pending_update_count: 0 })
})

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'
const row = () => ({ id: 'c1', provider_credentials: sealBotToken(TOKEN) })

describe('the bot token', () => {
    it('is sealed, never stored as it was pasted', () => {
        const sealed = sealBotToken(TOKEN)
        expect(sealed).not.toContain(TOKEN)
        expect(openBotToken(sealed)).toBe(TOKEN)
    })
})

describe('removeTelegramBot', () => {
    it('deletes the webhook and forgets the token', async () => {
        const db = fakeSupabase()
        await removeTelegramBot(db.client, row())
        expect(deleteWebhook).toHaveBeenCalledWith(TOKEN)
        expect(db.writes('app_connections')).toEqual([expect.objectContaining({ method: 'update', payload: expect.objectContaining({ provider_credentials: null }) })])
    })

    it('leaves the webhook of a row the bot was given again to, and still forgets the token', async () => {
        const db = fakeSupabase()
        vi.mocked(getWebhookInfo).mockResolvedValue({ url: 'https://app.rerun.build/api/webhooks/telegram/c2', pending_update_count: 0 })
        await removeTelegramBot(db.client, row())
        expect(deleteWebhook).not.toHaveBeenCalled()
        expect(db.writes('app_connections')).toHaveLength(1)
    })

    it('takes a token revoked in BotFather as done: no webhook is left to delete', async () => {
        const db = fakeSupabase()
        vi.mocked(deleteWebhook).mockRejectedValue(new TelegramApiError('deleteWebhook', 401, 'Unauthorized'))
        await removeTelegramBot(db.client, row())
        expect(db.writes('app_connections')).toHaveLength(1)
    })

    it('keeps the token when Telegram cannot be reached, for the daily task to try again', async () => {
        const db = fakeSupabase()
        vi.mocked(deleteWebhook).mockRejectedValue(new TelegramApiError('deleteWebhook', 0, 'timeout'))
        await expect(removeTelegramBot(db.client, row())).rejects.toBeInstanceOf(TelegramApiError)
        expect(db.writes('app_connections')).toEqual([])
    })
})
