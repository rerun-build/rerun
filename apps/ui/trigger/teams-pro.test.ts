import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unbindConnection } from '@/lib/apps/bindings'
import { openBotSecrets, sealBotSecrets } from '@/lib/apps/teams/connections'
import { forgetAppTokens } from '@/lib/apps/teams/tokens'
import { sealSecret } from '@/lib/auth/two-step/seal'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { fakeMicrosoft } from '@/test/fake-microsoft'
import { withServiceRole } from '@/test/service-role'
import { fakeTables } from '@/test/supabase-fake'
import { runContext } from '@/test/trigger-sdk'
import { teamsProDailyRun, teamsProDailySchedule } from './teams-pro'

vi.mock('@trigger.dev/sdk/v3', async () => (await import('@/test/trigger-sdk')).triggerSdkMock())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/apps/bindings', () => ({ unbindConnection: vi.fn() }))
// A self-hosted install loads the daily task in its Next bundle, where react-dom/server has no place.
vi.mock('@/lib/apps/slack/icon', () => {
    throw new Error('the daily task must not reach the icon renderer')
})

const DAY = 86_400_000
const daysAway = (days: number) => new Date(Date.now() + days * DAY).toISOString()
const secrets = (more: object = {}) => sealBotSecrets({ tenantId: 'acme', objectId: 'obj-1', botName: 'rerun-c1', clientSecret: 'old', secretExpiresAt: daysAway(400), catalogAppId: 'cat-1', version: 1, ...more })
const connection = (id: string, more: object = {}) => ({ id, workspace_id: 7, app_slug: 'teams', status: 'connected', created_at: daysAway(-30), provider_credentials: secrets(), ...more })

let tables: { app_connections: Record<string, unknown>[]; workspace_apps: Record<string, unknown>[] }

function database(connections: Record<string, unknown>[], signedIn = true) {
    tables = {
        app_connections: connections,
        workspace_apps: [{ workspace_id: 7, app_slug: 'teams', provider_team_id: 'acme', provider_credentials: signedIn ? sealSecret(JSON.stringify({ refreshToken: 'r', accessToken: 'a', expiresAt: Date.now() + DAY })) : null }],
    }
    withServiceRole(fakeTables(tables))
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-daily-test-key')
    forgetAppTokens()
})

describe('teams-pro-daily', () => {
    it('does nothing outside production, where the database may be a copy of it', async () => {
        database([])
        const run = (teamsProDailySchedule as unknown as { run: (payload: unknown, context: unknown) => Promise<unknown> }).run
        await expect(run({}, runContext('PREVIEW'))).resolves.toBeNull()
        expect(createServiceRoleClient).not.toHaveBeenCalled()
    })

    it('renews the sign-in of every organization, and the secret of a bot a month before its end', async () => {
        const { to } = fakeMicrosoft(call => (call.url.endsWith('/addPassword') ? { json: { secretText: 'new', endDateTime: daysAway(700) } } : undefined))
        database([connection('c1'), connection('c2', { provider_credentials: secrets({ secretExpiresAt: daysAway(10) }) })])
        const report = await teamsProDailyRun()
        expect(report.signIns).toEqual({ done: 1, failed: [] })
        expect(report.secrets).toEqual({ done: 1, failed: [] })
        expect(to('/acme/oauth2/v2.0/token')).toHaveLength(1)
        expect(openBotSecrets(tables.app_connections[0].provider_credentials as string)?.clientSecret).toBe('old')
        expect(openBotSecrets(tables.app_connections[1].provider_credentials as string)).toMatchObject({ clientSecret: 'new', catalogAppId: 'cat-1' })
    })

    it('finishes the removals and takes back an addition cut short', async () => {
        fakeMicrosoft()
        database([connection('gone', { status: 'deleted' }), connection('stuck', { status: 'connecting', created_at: daysAway(-1) }), connection('starting', { status: 'connecting', created_at: new Date().toISOString() })])
        expect((await teamsProDailyRun()).cleanup).toEqual({ done: 2, failed: [] })
        expect(tables.app_connections.map(row => [row.id, row.status, row.provider_credentials !== null])).toEqual([
            ['gone', 'deleted', false],
            ['stuck', 'deleted', false],
            ['starting', 'connecting', true],
        ])
        expect(unbindConnection).toHaveBeenCalledTimes(1)
    })

    it('waits for the admin to sign in again for what is left in the catalogue, without calling it a failure', async () => {
        fakeMicrosoft()
        database([connection('gone', { status: 'deleted' })], false)
        expect((await teamsProDailyRun()).cleanup).toEqual({ done: 0, failed: [] })
        expect(tables.app_connections[0].provider_credentials).not.toBeNull()
    })
})
