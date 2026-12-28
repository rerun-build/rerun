import { beforeEach, describe, expect, it, vi } from 'vitest'

import { composioUserId } from '@/lib/composio/client'
import { EngineRequestError } from '@/lib/engine/client'
import { getVaultItem } from '@/lib/engine/vault-client'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { driveScopeOfAccount } from './drive-scope'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/vault-client', () => ({ getVaultItem: vi.fn() }))

const WORKSPACE_ID = 7
const MIGRATED_COWORKER = '11111111-1111-4111-8111-111111111111'
const conn = { baseUrl: 'https://engine.test', apiKey: null }
const SCOPE = [{ folderId: 'X', path: [{ id: 'X', name: 'AI Marketing OS' }] }]

const drive = (id: string, userId?: string, toolkit = 'googledrive') => ({ id, composio: { toolkit, serverName: toolkit, ...(userId ? { userId } : {}) } })

function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

function database(scopes: { vault_item_id: string; folders: unknown }[] | Error) {
    return withServiceRole(
        fakeSupabase((table, calls) => {
            if (table === 'vault_drive_scopes') return scopes instanceof Error ? { error: scopes } : { data: scopes }
            if (table === 'agents') return { data: eqValue(calls, 'id') === MIGRATED_COWORKER && eqValue(calls, 'workspace_id') === WORKSPACE_ID ? { id: MIGRATED_COWORKER } : null }
            return undefined
        }),
    )
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('COMPOSIO_USER_NAMESPACE', '')
})

describe('driveScopeOfAccount', () => {
    it("finds the folders of the entry migrated from the coworker whose own account is called", async () => {
        database([
            { vault_item_id: 'vlt_gone', folders: SCOPE },
            { vault_item_id: 'vlt_own', folders: [{ folderId: 'Y', path: [{ id: 'Y', name: 'Other' }] }] },
            { vault_item_id: 'vlt_migrated', folders: SCOPE },
        ])
        vi.mocked(getVaultItem).mockImplementation(async (_conn, id) => {
            if (id === 'vlt_gone') throw new EngineRequestError('gone', 404)
            return (id === 'vlt_migrated' ? drive(id, composioUserId(MIGRATED_COWORKER)) : drive(id)) as never
        })

        expect(await driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'googledrive')).toEqual(SCOPE)
        expect(await driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId('22222222-2222-4222-8222-222222222222'), 'googledrive')).toBeNull()
    })

    it('keeps the folders of a OneDrive entry to OneDrive, those of a Google Drive entry to Google Drive', async () => {
        const ONEDRIVE_SCOPE = [{ folderId: 'D464!1', path: [{ id: 'D464!1', name: 'Family' }] }]
        database([
            { vault_item_id: 'vlt_onedrive', folders: ONEDRIVE_SCOPE },
            { vault_item_id: 'vlt_drive', folders: SCOPE },
        ])
        vi.mocked(getVaultItem).mockImplementation(async (_conn, id) => (id === 'vlt_onedrive' ? drive(id, composioUserId(MIGRATED_COWORKER), 'one_drive') : drive(id, composioUserId(MIGRATED_COWORKER))) as never)

        expect(await driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'googledrive')).toEqual(SCOPE)
        expect(await driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'one_drive')).toEqual(ONEDRIVE_SCOPE)
    })

    it('reads no entry when no account of the workspace is held to folders', async () => {
        database([])
        expect(await driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'googledrive')).toBeNull()
        expect(getVaultItem).not.toHaveBeenCalled()
    })

    it('throws when it cannot tell, rather than open the whole Drive', async () => {
        database(new Error('database down'))
        await expect(driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'googledrive')).rejects.toThrow('unreadable')

        database([{ vault_item_id: 'vlt_migrated', folders: SCOPE }])
        vi.mocked(getVaultItem).mockRejectedValue(new EngineRequestError('engine down', 503))
        await expect(driveScopeOfAccount(conn, WORKSPACE_ID, composioUserId(MIGRATED_COWORKER), 'googledrive')).rejects.toThrow('engine down')
    })
})
