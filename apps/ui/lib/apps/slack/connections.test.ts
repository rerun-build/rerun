import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { SlackApiError, deleteApp, revokeToken } from './client'
import { freshConfigToken } from './config-token'
import { removeSlackApp, sealAppSecrets } from './connections'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('./client', async importOriginal => ({ ...(await importOriginal<typeof import('./client')>()), deleteApp: vi.fn(), revokeToken: vi.fn() }))
vi.mock('./config-token', async importOriginal => ({ ...(await importOriginal<typeof import('./config-token')>()), freshConfigToken: vi.fn(async () => 'xoxe.xoxp-config') }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'slack-connections-test-key')
})

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(revokeToken).mockResolvedValue(undefined)
    vi.mocked(deleteApp).mockResolvedValue(undefined)
})

const row = () => ({ id: 'c1', workspace_id: 7, provider_account_id: 'A1', provider_credentials: sealAppSecrets({ clientId: '1', clientSecret: 's', botToken: 'xoxb-lea' }) })

describe('removeSlackApp', () => {
    it('revokes the bot token, deletes the app with the configuration token and clears the secrets', async () => {
        const db = fakeSupabase()
        await removeSlackApp(db.client, row())
        expect(revokeToken).toHaveBeenCalledWith('xoxb-lea')
        expect(freshConfigToken).toHaveBeenCalledWith(db.client, 7)
        expect(deleteApp).toHaveBeenCalledWith('xoxe.xoxp-config', 'A1')
        expect(db.writes('app_connections')).toEqual([expect.objectContaining({ method: 'update', payload: expect.objectContaining({ provider_credentials: null }) })])
    })

    it('takes a bot token already revoked and an app already deleted as done', async () => {
        const db = fakeSupabase()
        vi.mocked(revokeToken).mockRejectedValue(new SlackApiError('auth.revoke', 'token_revoked'))
        vi.mocked(deleteApp).mockRejectedValue(new SlackApiError('apps.manifest.delete', 'app_not_found'))
        await removeSlackApp(db.client, row())
        expect(db.writes('app_connections')).toEqual([expect.objectContaining({ method: 'update', payload: expect.objectContaining({ provider_credentials: null }) })])
    })

    it('keeps the secrets when Slack refuses the configuration token: the app is still there', async () => {
        const db = fakeSupabase()
        vi.mocked(deleteApp).mockRejectedValue(new SlackApiError('apps.manifest.delete', 'invalid_auth'))
        await expect(removeSlackApp(db.client, row())).rejects.toMatchObject({ code: 'invalid_auth' })
        expect(db.writes('app_connections')).toEqual([])
    })
})
