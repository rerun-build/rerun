import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMicrosoft } from '@/test/fake-microsoft'
import { fakeTables } from '@/test/supabase-fake'
import { sealSecret } from '@/lib/auth/two-step/seal'
import { openBotSecrets, removeTeamsBot, sealBotSecrets, type TeamsBotSecrets } from './connections'
import { orgCatalogToken, TeamsSignInMissing } from './org-token'
import { forgetAppTokens } from './tokens'

const secrets: TeamsBotSecrets = { tenantId: 'acme', objectId: 'obj-1', botName: 'rerun-c1', clientSecret: 's', catalogAppId: 'cat-1', version: 1 }
const signIn = (expiresAt = Date.now() + 3_600_000) => sealSecret(JSON.stringify({ refreshToken: 'refresh-1', accessToken: 'admin-token', expiresAt }))

function database({ tenantId = 'acme', credentials = signIn() as string | null } = {}) {
    const tables = {
        workspace_apps: [{ workspace_id: 7, app_slug: 'teams', provider_team_id: tenantId, provider_credentials: credentials, updated_at: '2026-12-31T10:00:00+00:00' }],
        app_connections: [{ id: 'c1', workspace_id: 7, app_slug: 'teams', status: 'deleted', provider_credentials: sealBotSecrets(secrets) as string | null }],
    }
    return { tables, ...fakeTables(tables) }
}

const removed = (calls: { method: string; url: string }[]) => calls.filter(call => call.method === 'DELETE').map(call => (call.url.includes('botServices') ? 'bot' : call.url.includes('teamsApps') ? 'catalog' : 'entra'))

beforeEach(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-connections-test-key')
    forgetAppTokens()
})

describe('removeTeamsBot', () => {
    it('takes off the bot, its Entra app and its catalogue entry, and forgets them', async () => {
        const { calls } = fakeMicrosoft()
        const { tables, client } = database()
        await removeTeamsBot(client, tables.app_connections[0])
        expect(removed(calls)).toEqual(['bot', 'entra', 'catalog'])
        expect(tables.app_connections[0].provider_credentials).toBeNull()
    })

    it('stops the coworker without the admin’s sign-in, and keeps what is left to take off', async () => {
        const { calls } = fakeMicrosoft()
        const { tables, client } = database({ credentials: null })
        await expect(removeTeamsBot(client, tables.app_connections[0])).rejects.toBeInstanceOf(TeamsSignInMissing)
        expect(removed(calls)).toEqual(['bot', 'entra'])
        expect(openBotSecrets(tables.app_connections[0].provider_credentials)).toMatchObject({ catalogAppId: 'cat-1' })
    })

    it('takes what is already gone for gone', async () => {
        fakeMicrosoft(call => (call.method === 'DELETE' ? { status: 404, json: {} } : undefined))
        const { tables, client } = database()
        await removeTeamsBot(client, tables.app_connections[0])
        expect(tables.app_connections[0].provider_credentials).toBeNull()
    })

    it('leaves the catalogue of another organization alone', async () => {
        const { calls } = fakeMicrosoft()
        const { tables, client } = database({ tenantId: 'globex' })
        await removeTeamsBot(client, tables.app_connections[0])
        expect(removed(calls)).toEqual(['bot', 'entra'])
        expect(tables.app_connections[0].provider_credentials).toBeNull()
    })
})

describe('orgCatalogToken', () => {
    it('reuses a token that still holds, and renews one about to end', async () => {
        const { to } = fakeMicrosoft()
        expect(await orgCatalogToken(database().client, 7)).toEqual({ token: 'admin-token', tenantId: 'acme' })
        expect(to('/token')).toHaveLength(0)

        const { tables, client } = database({ credentials: signIn(Date.now() + 60_000) })
        const before = tables.workspace_apps[0].provider_credentials
        expect(await orgCatalogToken(client, 7)).toEqual({ token: 'token', tenantId: 'acme' })
        expect(tables.workspace_apps[0].provider_credentials).not.toBe(before)
    })

    it('keeps a sign-in that landed while it was renewing, and puts no token in the address of a request', async () => {
        const db = database({ credentials: signIn(0) })
        const [row] = db.tables.workspace_apps
        const landed = signIn()
        fakeMicrosoft(call => {
            if (call.url.includes('/token')) Object.assign(row, { provider_credentials: landed, updated_at: '2026-12-31T10:00:01+00:00' })
            return undefined
        })
        await orgCatalogToken(db.client, 7)
        expect(row.provider_credentials).toBe(landed)
        expect(db.calls.filter(call => call.method === 'eq').map(call => call.args[0])).not.toContain('provider_credentials')
    })

    it('forgets a sign-in Microsoft no longer renews, and only that one', async () => {
        fakeMicrosoft(call => (call.url.includes('/token') ? { status: 400, json: { error: 'invalid_grant' } } : undefined))
        const ended = database({ credentials: signIn(0) })
        await expect(orgCatalogToken(ended.client, 7)).rejects.toMatchObject({ reason: 'dead' })
        expect(ended.tables.workspace_apps[0].provider_credentials).toBeNull()

        fakeMicrosoft(call => (call.url.includes('/token') ? { status: 500, json: {} } : undefined))
        const down = database({ credentials: signIn(0) })
        await expect(orgCatalogToken(down.client, 7)).rejects.toMatchObject({ status: 500 })
        expect(down.tables.workspace_apps[0].provider_credentials).not.toBeNull()
    })
})
