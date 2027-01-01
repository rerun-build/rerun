import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unbindConnection } from '@/lib/apps/bindings'
import { markNeedsReconnect, updateConnection } from '@/lib/apps/connections'
import { TelegramApiError, getMe, getWebhookInfo, setWebhook } from '@/lib/apps/telegram/client'
import { removeTelegramBot, sealBotToken } from '@/lib/apps/telegram/connections'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { runContext } from '@/test/trigger-sdk'
import { telegramProDailySchedule } from './telegram-pro'

vi.mock('@trigger.dev/sdk/v3', async () => (await import('@/test/trigger-sdk')).triggerSdkMock())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/apps/bindings', () => ({ unbindConnection: vi.fn() }))
vi.mock('@/lib/apps/connections', () => ({ markNeedsReconnect: vi.fn(), updateConnection: vi.fn() }))
vi.mock('@/lib/apps/telegram/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/client')>()), getMe: vi.fn(), getWebhookInfo: vi.fn(), setWebhook: vi.fn() }))
vi.mock('@/lib/apps/telegram/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/connections')>()), removeTelegramBot: vi.fn(), telegramWebhookUrl: async (_workspaceId: number, id: string) => `https://hub.test/${id}` }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-daily-test-key')
})

beforeEach(() => {
    vi.clearAllMocks()
})

const HOURS_AGO = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
const bot = (id: string, over: object = {}) => ({ id, workspace_id: 7, app_slug: 'telegram', status: 'connected', label: id, provider_credentials: sealBotToken(`token-${id}`), provider_webhook_secret: 'hook', ...over })
const database = (connections: object[] = []) => withServiceRole(fakeSupabase(tableResolver({ app_connections: connections })))

type Run = (payload: unknown, context: unknown) => Promise<{ bots: { signedOut: string[]; webhooksReset: string[]; failed: string[] }; cleanup: { removed: string[]; failed: string[] } } | null>
const runDaily = (environment: Parameters<typeof runContext>[0] = 'PRODUCTION') => (telegramProDailySchedule as unknown as { run: Run }).run({}, runContext(environment))

describe('telegram-pro-daily', () => {
    it('does nothing outside production, where the database may be a copy of it', async () => {
        database()
        await expect(runDaily('PREVIEW')).resolves.toBeNull()
        expect(createServiceRoleClient).not.toHaveBeenCalled()
    })

    it('signs out a revoked bot, points a moved webhook back, and leaves a bot Telegram did not answer for', async () => {
        database([bot('revoked'), bot('moved'), bot('silent'), bot('unreadable', { provider_credentials: 'not-a-sealed-secret' })])
        vi.mocked(getMe).mockImplementation(async token => {
            if (token === 'token-revoked') throw new TelegramApiError('getMe', 401, 'Unauthorized')
            if (token === 'token-silent') throw new Error('timeout')
            return {} as never
        })
        vi.mocked(getWebhookInfo).mockResolvedValue({ url: 'https://elsewhere.test' } as never)

        const report = await runDaily()

        expect(report?.bots).toEqual({ signedOut: ['revoked'], webhooksReset: ['moved'], failed: ['silent'] })
        expect(setWebhook).toHaveBeenCalledWith('token-moved', 'https://hub.test/moved', 'hook')
        expect(markNeedsReconnect).toHaveBeenCalledTimes(1)
    })

    it('gives back the slot of a setup that never finished, and leaves a recent one', async () => {
        database([bot('stale', { status: 'connecting', created_at: HOURS_AGO(30) }), bot('recent', { status: 'connecting', created_at: HOURS_AGO(2) })])

        const report = await runDaily()

        expect(updateConnection).toHaveBeenCalledTimes(1)
        expect(updateConnection).toHaveBeenCalledWith(expect.anything(), 'stale', { status: 'deleted', pause_reason: 'never_finished' })
        expect(report?.cleanup).toEqual({ removed: ['stale'], failed: [] })
    })

    it('fails when it cannot read the bots, rather than reporting nothing to do', async () => {
        withServiceRole(fakeSupabase(() => ({ data: null, error: { message: 'offline' } })))
        await expect(runDaily()).rejects.toThrow('the Telegram bots were not read: offline')
    })

    it.each([
        ['deleted', 'the Telegram bots left behind were not read: offline'],
        ['connecting', 'the unfinished Telegram setups were not read: offline'],
    ])('removes nothing when the %s rows cannot be read', async (status, message) => {
        withServiceRole(fakeSupabase((_table, calls) => (calls.some(call => call.method === 'eq' && call.args[1] === status) ? { data: null, error: { message: 'offline' } } : { data: [] })))
        await expect(runDaily()).rejects.toThrow(message)
        expect(unbindConnection).not.toHaveBeenCalled()
        expect(removeTelegramBot).not.toHaveBeenCalled()
    })

    it('still checks the bots and purges the deliveries when the bots left behind cannot be read', async () => {
        const rows = tableResolver({ app_connections: [bot('revoked')] })
        const db = fakeSupabase((table, calls) => (calls.some(call => call.method === 'eq' && call.args[1] === 'deleted') ? { data: null, error: { message: 'offline' } } : rows(table, calls)))
        withServiceRole(db)
        vi.mocked(getMe).mockRejectedValue(new TelegramApiError('getMe', 401, 'Unauthorized'))

        await expect(runDaily()).rejects.toThrow('the Telegram bots left behind were not read: offline')

        expect(markNeedsReconnect).toHaveBeenCalledTimes(1)
        expect(db.writes('app_webhook_events')).toHaveLength(1)
    })

    it('is tried once, since a second try would call Telegram again for every bot', () => {
        expect(telegramProDailySchedule).toMatchObject({ retry: { maxAttempts: 1 } })
    })
})
