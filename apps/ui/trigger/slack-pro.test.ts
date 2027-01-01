import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unbindConnection } from '@/lib/apps/bindings'
import { markNeedsReconnect, updateConnection } from '@/lib/apps/connections'
import { SlackApiError, authTest } from '@/lib/apps/slack/client'
import { SlackConfigTokenMissing } from '@/lib/apps/slack/config-token'
import { removeSlackApp, sealAppSecrets } from '@/lib/apps/slack/connections'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { runContext } from '@/test/trigger-sdk'
import { slackProDailySchedule } from './slack-pro'

vi.mock('@trigger.dev/sdk/v3', async () => (await import('@/test/trigger-sdk')).triggerSdkMock())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/apps/bindings', () => ({ unbindConnection: vi.fn() }))
vi.mock('@/lib/apps/connections', () => ({ markNeedsReconnect: vi.fn(), updateConnection: vi.fn() }))
vi.mock('@/lib/apps/slack/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/slack/client')>()), authTest: vi.fn() }))
vi.mock('@/lib/apps/slack/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/slack/connections')>()), removeSlackApp: vi.fn() }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'slack-daily-test-key')
})

const NOW = Date.now()
const HOURS_AGO = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString()

function database(connections: object[] = []): FakeSupabase {
    const db = fakeSupabase(tableResolver({ app_connections: connections }))
    withServiceRole(db)
    return db
}

type Run = (payload: unknown, context: unknown) => Promise<{ signedOut: string[]; cleanup: { removed: string[]; failed: string[] } } | null>
const runDaily = (environment: Parameters<typeof runContext>[0] = 'PRODUCTION') => (slackProDailySchedule as unknown as { run: Run }).run({}, runContext(environment))

beforeEach(() => {
    vi.clearAllMocks()
})

describe('slack-pro-daily', () => {
    it('does nothing outside production, where the database may be a copy of it', async () => {
        database()
        await expect(runDaily('PREVIEW')).resolves.toBeNull()
        await expect(runDaily('STAGING')).resolves.toBeNull()
        expect(createServiceRoleClient).not.toHaveBeenCalled()
    })

    it('leaves a coworker whose secrets do not open, and still checks the others', async () => {
        database([
            { id: 'unreadable', workspace_id: 7, app_slug: 'slack', status: 'connected', label: 'Léa', provider_credentials: 'not-a-sealed-secret' },
            { id: 'revoked', workspace_id: 7, app_slug: 'slack', status: 'connected', label: 'Marc', provider_credentials: sealAppSecrets({ clientId: '1', clientSecret: 's', botToken: 'xoxb-marc' }) },
        ])
        vi.mocked(authTest).mockRejectedValue(new SlackApiError('auth.test', 'token_revoked'))

        const report = await runDaily()

        expect(report?.signedOut).toEqual(['revoked'])
        expect(markNeedsReconnect).toHaveBeenCalledTimes(1)
        expect(markNeedsReconnect).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'revoked' }), 'slack', 'token_revoked')
    })

    it('gives back the slot of a coworker nobody allowed, even when its app cannot be deleted yet', async () => {
        const stale = { id: 'stale', workspace_id: 7, app_slug: 'slack', status: 'connecting', label: 'Léa', provider_account_id: 'A_LEA', provider_credentials: sealAppSecrets({ clientId: '1', clientSecret: 's' }), created_at: HOURS_AGO(30) }
        const recent = { ...stale, id: 'recent', created_at: HOURS_AGO(2) }
        database([stale, recent])
        vi.mocked(removeSlackApp).mockRejectedValue(new SlackConfigTokenMissing('dead'))

        const report = await runDaily()

        expect(unbindConnection).toHaveBeenCalledWith(expect.anything(), 7, 'stale', 'slack')
        expect(updateConnection).toHaveBeenCalledTimes(1)
        expect(updateConnection).toHaveBeenCalledWith(expect.anything(), 'stale', { status: 'deleted', pause_reason: 'never_allowed' })
        expect(vi.mocked(updateConnection).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(removeSlackApp).mock.invocationCallOrder[0])
        expect(report?.cleanup).toEqual({ removed: [], failed: ['stale'] })
    })

    it.each([
        ['the workspaces whose token it renews', 'workspace_apps', 'the Slack workspaces were not read: offline'],
        ['the coworkers it checks', 'app_connections', 'the Slack coworkers were not read: offline'],
    ])('fails when it cannot read %s, rather than reporting nothing to do', async (_name, unreadable, message) => {
        withServiceRole(fakeSupabase(table => (table === unreadable ? { data: null, error: { message: 'offline' } } : { data: [] })))
        await expect(runDaily()).rejects.toThrow(message)
    })

    it.each([
        ['deleted', 'the Slack apps left behind were not read: offline'],
        ['connecting', 'the Slack additions nobody allowed were not read: offline'],
    ])('removes nothing when the %s rows cannot be read', async (status, message) => {
        withServiceRole(fakeSupabase((_table, calls) => (calls.some(call => call.method === 'eq' && call.args[1] === status) ? { data: null, error: { message: 'offline' } } : { data: [] })))
        await expect(runDaily()).rejects.toThrow(message)
        expect(unbindConnection).not.toHaveBeenCalled()
        expect(removeSlackApp).not.toHaveBeenCalled()
    })

    it('still checks the coworkers and purges the deliveries when the workspaces cannot be read', async () => {
        const revoked = { id: 'revoked', workspace_id: 7, app_slug: 'slack', status: 'connected', label: 'Marc', provider_credentials: sealAppSecrets({ clientId: '1', clientSecret: 's', botToken: 'xoxb-marc' }) }
        const rows = tableResolver({ app_connections: [revoked] })
        const db = fakeSupabase((table, calls) => (table === 'workspace_apps' ? { data: null, error: { message: 'offline' } } : rows(table, calls)))
        withServiceRole(db)
        vi.mocked(authTest).mockRejectedValue(new SlackApiError('auth.test', 'token_revoked'))

        await expect(runDaily()).rejects.toThrow('the Slack workspaces were not read: offline')

        expect(markNeedsReconnect).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'revoked' }), 'slack', 'token_revoked')
        expect(db.writes('app_webhook_events')).toHaveLength(1)
    })

    it('gives the reason of every step that failed', async () => {
        withServiceRole(fakeSupabase(() => ({ data: null, error: { message: 'offline' } })))
        await expect(runDaily()).rejects.toThrow('the Slack workspaces were not read: offline; the Slack coworkers were not read: offline; the Slack apps left behind were not read: offline')
    })

    it('is tried once, since a second try would rotate every token again', () => {
        expect(slackProDailySchedule).toMatchObject({ retry: { maxAttempts: 1 } })
    })

    it('purges the Slack deliveries older than a day, and only those of Slack', async () => {
        const db = database()
        await runDaily()
        const [purge] = db.writes('app_webhook_events')
        expect(purge.method).toBe('delete')
        expect(purge.filters).toEqual([
            { table: 'app_webhook_events', method: 'eq', args: ['app_slug', 'slack'] },
            { table: 'app_webhook_events', method: 'lt', args: ['received_at', expect.any(String)] },
        ])
        const cutoff = new Date((purge.filters[1].args as [string, string])[1]).getTime()
        expect(NOW - cutoff).toBeGreaterThanOrEqual(24 * 3_600_000 - 5_000)
    })
})
