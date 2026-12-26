import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { AppActionError, readSlotClaim, takeSlot } from '@/app/api/_services/apps.service'
import { installService } from '@/app/api/_services/services.service'
import { unbindConnection } from '@/lib/apps/bindings'
import { TelegramApiError, deleteWebhook, getMe, setMyName, setWebhook } from '@/lib/apps/telegram/client'
import { openBotToken, removeTelegramBot } from '@/lib/apps/telegram/connections'
import { fakeTables } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { addCoworkerToTelegram, removeCoworkerFromTelegram } from './telegram-apps.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn() }))
vi.mock('@/app/api/_auth/ownership', () => ({ AuthorizationError: class AuthorizationError extends Error {}, requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_services/apps.service', async importOriginal => ({
    AppActionError: (await importOriginal<typeof import('@/app/api/_services/apps.service')>()).AppActionError,
    assertCanConnect: vi.fn(),
    claimLoginAttempt: vi.fn(),
    openConnection: vi.fn(async () => 'conn-new'),
    readSlotClaim: vi.fn(),
    takeSlot: vi.fn(async () => null),
}))
vi.mock('@/app/api/_services/getting-started.service', () => ({ markWorkToolConnected: vi.fn() }))
vi.mock('@/app/api/_services/services.service', () => ({ installService: vi.fn(async () => ({})) }))
vi.mock('@/lib/apps/bindings', () => ({ syncAppConnector: vi.fn(async () => 1), unbindConnection: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Acme Agency' })), workspaceStableUrl: vi.fn(async () => null) }))
vi.mock('@/lib/apps/telegram/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/apps/telegram/client')>()),
    getMe: vi.fn(),
    setWebhook: vi.fn(async () => true),
    deleteWebhook: vi.fn(async () => true),
    setMyName: vi.fn(async () => true),
}))
vi.mock('@/lib/apps/telegram/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/connections')>()), removeTelegramBot: vi.fn(async () => {}) }))

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-apps-service-test-key')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.rerun.test')
})

type Row = Record<string, unknown>

let tables: Record<string, Row[]>

function workspace(rows: Record<string, Row[]>) {
    tables = { app_connections: [], app_connection_agents: [], agents: [{ id: 'agent-1', name: 'Léa' }], ...rows }
    const db = fakeTables(tables)
    withServiceRole(db)
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'user-1', supabase: db.client } as never)
}

function slotClaim(allowance: string, organization = false) {
    vi.mocked(readSlotClaim).mockResolvedValue({ state: { subscription: null, lifetime: false, organization }, allowance } as never)
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(assertPermissionOnAgent).mockImplementation(async agentId => ({ agent: { id: agentId, kind: 'coworker', engine_agent_id: 'eng-1' } }) as never)
    slotClaim('free_slot')
    vi.mocked(getMe).mockResolvedValue({ id: 555, is_bot: true, first_name: 'Léa', username: 'lea_acme_bot' })
})

describe('addCoworkerToTelegram', () => {
    it('keeps the sealed token, points the webhook at the hub with its secret and names the bot after the coworker', async () => {
        workspace({ app_connections: [{ id: 'conn-new', workspace_id: 7, app_slug: 'telegram', status: 'connecting' }] })

        await expect(addCoworkerToTelegram('agent-1', `Use this token to access the HTTP API:\n${TOKEN}\nKeep it secure`)).resolves.toEqual({ connectionId: 'conn-new', username: 'lea_acme_bot', trialEndsAt: null })

        const row = tables.app_connections[0]
        expect(row).toMatchObject({ status: 'connected', label: '@lea_acme_bot', provider_account_id: '555', provider_member_id: 'lea_acme_bot', connected_by: 'user-1' })
        expect(openBotToken(row.provider_credentials as string)).toBe(TOKEN)
        expect(vi.mocked(setWebhook)).toHaveBeenCalledWith(TOKEN, 'https://app.rerun.test/api/webhooks/telegram/conn-new', row.provider_webhook_secret)
        expect(row.provider_webhook_secret).toMatch(/^[0-9a-f]{64}$/)
        expect(tables.app_connection_agents).toEqual([{ agent_id: 'agent-1', app_slug: 'telegram', connection_id: 'conn-new' }])
        expect(vi.mocked(setMyName)).toHaveBeenCalledWith(TOKEN, 'Léa')
        expect(vi.mocked(installService)).toHaveBeenCalledWith('agent-1', 'telegram-pro', {}, undefined, { kind: 'workspace', workspaceId: 7 })
        expect(vi.mocked(takeSlot)).toHaveBeenCalledWith(expect.anything(), 'telegram', expect.objectContaining({ allowance: 'free_slot' }), 'conn-new', '555')
    })

    it('refuses the Chief of Staff', async () => {
        workspace({})
        vi.mocked(assertPermissionOnAgent).mockResolvedValue({ agent: { id: 'agent-1', kind: 'foreman' } } as never)
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramCoworkersOnly' })
        expect(vi.mocked(getMe)).not.toHaveBeenCalled()
    })

    it('refuses a paste with no token in it, and a token Telegram does not know', async () => {
        workspace({})
        await expect(addCoworkerToTelegram('agent-1', 'hello')).rejects.toMatchObject({ code: 'telegramTokenRefused' })
        vi.mocked(getMe).mockRejectedValue(new TelegramApiError('getMe', 401, 'Unauthorized'))
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramTokenRefused' })
        expect(tables.app_connections).toEqual([])
    })

    it('refuses a bot that already answers for another coworker', async () => {
        workspace({ app_connections: [{ id: 'conn-other', workspace_id: 9, app_slug: 'telegram', status: 'connected', provider_account_id: '555' }] })
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramBotTaken', reason: 'duplicate' })
        expect(vi.mocked(setWebhook)).not.toHaveBeenCalled()
    })

    it('says the bot is taken when another coworker got it between the check and the write', async () => {
        workspace({ app_connections: [{ id: 'conn-new', workspace_id: 7, app_slug: 'telegram', status: 'connecting' }] })
        vi.mocked(setWebhook).mockRejectedValueOnce(new Error('duplicate key value violates unique constraint "app_connections_provider_account_idx"'))
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramBotTaken', reason: 'duplicate' })
    })

    it('refuses a coworker that already has its bot', async () => {
        workspace({ app_connections: [{ id: 'conn-1', workspace_id: 7, app_slug: 'telegram', status: 'connected', provider_account_id: '555' }], app_connection_agents: [{ agent_id: 'agent-1', app_slug: 'telegram', connection_id: 'conn-1' }] })
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramAlreadyOnTelegram', params: { name: 'Léa' } })
    })

    it('asks for a slot when every one is taken, from the organization for a client workspace', async () => {
        workspace({})
        slotClaim('buy_slot')
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramSlotsTaken', reason: 'needs_slot' })
        slotClaim('buy_slot', true)
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'telegramSlotsTakenManaged', params: { organization: 'Acme Agency' } })
    })

    it('gives the slot back when Telegram refuses the webhook', async () => {
        workspace({ app_connections: [{ id: 'conn-new', workspace_id: 7, app_slug: 'telegram', status: 'connecting' }] })
        vi.mocked(setWebhook).mockRejectedValueOnce(new TelegramApiError('setWebhook', 400, 'Bad Request: bad webhook'))
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'connectionFailedRetry' })
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted', provider_account_id: null, provider_credentials: null })
    })

    it('takes the webhook back off when the free trial was already used', async () => {
        workspace({ app_connections: [{ id: 'conn-new', workspace_id: 7, app_slug: 'telegram', status: 'connecting' }] })
        slotClaim('subscriber_trial')
        vi.mocked(takeSlot).mockRejectedValueOnce(new AppActionError('trial_used', 'appTrialUsed', { provider: 'Telegram' }))
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).rejects.toMatchObject({ code: 'appTrialUsed' })
        expect(vi.mocked(deleteWebhook)).toHaveBeenCalledWith(TOKEN)
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted' })
    })

    it('takes a new token on the same row and slot once the old one was revoked', async () => {
        workspace({ app_connections: [{ id: 'conn-1', workspace_id: 7, app_slug: 'telegram', status: 'needs_reconnect', provider_account_id: '555' }], app_connection_agents: [{ agent_id: 'agent-1', app_slug: 'telegram', connection_id: 'conn-1' }] })
        await expect(addCoworkerToTelegram('agent-1', TOKEN)).resolves.toMatchObject({ connectionId: 'conn-1' })
        expect(tables.app_connections).toHaveLength(1)
        expect(tables.app_connections[0]).toMatchObject({ status: 'connected', pause_reason: null })
        expect(tables.app_connection_agents).toHaveLength(1)
        expect(vi.mocked(takeSlot)).not.toHaveBeenCalled()
    })
})

describe('removeCoworkerFromTelegram', () => {
    it('deletes the row, unbinds the coworker and takes the webhook off', async () => {
        workspace({ app_connections: [{ id: 'conn-1', workspace_id: 7, app_slug: 'telegram', status: 'connected', provider_credentials: 'sealed' }] })
        await removeCoworkerFromTelegram('conn-1')
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted' })
        expect(vi.mocked(unbindConnection)).toHaveBeenCalledWith(expect.anything(), 7, 'conn-1', 'telegram')
        expect(vi.mocked(removeTelegramBot)).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'conn-1' }))
    })

    it('still deletes the row when Telegram cannot be reached', async () => {
        workspace({ app_connections: [{ id: 'conn-1', workspace_id: 7, app_slug: 'telegram', status: 'connected', provider_credentials: 'sealed' }] })
        vi.mocked(removeTelegramBot).mockRejectedValue(new Error('network'))
        await removeCoworkerFromTelegram('conn-1')
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted' })
    })
})
