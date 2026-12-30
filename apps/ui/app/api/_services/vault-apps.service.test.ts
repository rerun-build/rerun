import { beforeEach, describe, expect, it, vi } from 'vitest'

import { paidAppFlag, unbindAgent } from '@rerun/cloud/apps.server'
import type { Actor } from '@/app/api/_auth/access'
import { can, visibleSpaceIds } from '@/app/api/_auth/access'
import { assertPermission, assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { syncAppConnector } from '@/lib/apps/bindings'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { fakeSupabase } from '@/test/supabase-fake'
import { attachAgentToConnection, detachAgentFromConnection } from './apps.service'
import { installService, uninstallService } from './services.service'
import { attachVaultPaidAccount, detachVaultPaidAccount, setPaidAccountAskBeforePosting, vaultPaidAccounts } from './vault-apps.service'

vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlag: vi.fn(), unbindAgent: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn(() => ({})) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectMaybeSingle: vi.fn() }))
vi.mock('@/lib/apps/bindings', () => ({ syncAppConnector: vi.fn() }))
vi.mock('@/app/api/_auth/access', () => ({ requireLightSessionActor: vi.fn(), visibleSpaceIds: vi.fn(), can: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermission: vi.fn(), assertPermissionOnAgent: vi.fn() }))
vi.mock('./apps.service', () => ({ attachAgentToConnection: vi.fn(), detachAgentFromConnection: vi.fn() }))
vi.mock('./services.service', () => ({ installService: vi.fn(), uninstallService: vi.fn() }))

const actor: Actor = { kind: 'user', userId: 'u-1', workspaceId: 7, role: 'member', boxScope: 'all' }

const TABLES: Record<string, unknown[]> = {
    app_connections: [
        { id: 'conn-a', app_slug: 'linkedin', label: 'Ada', status: 'connected' },
        { id: 'conn-b', app_slug: 'linkedin', label: 'Bea', status: 'needs_reconnect' },
    ],
    app_connection_agents: [
        { agent_id: 'alice', connection_id: 'conn-a' },
        { agent_id: 'carol', connection_id: 'conn-a' },
    ],
    agents: [
        { id: 'alice', space_id: 'box-a' },
        { id: 'carol', space_id: 'box-private' },
    ],
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(paidAppFlag).mockImplementation(async slug => slug === 'linkedin')
    vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) => ({ data: TABLES[table] ?? [], error: null })) as never)
    vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-a']) as never)
    vi.mocked(can).mockReturnValue(false)
    vi.mocked(assertPermissionOnAgent).mockImplementation(async agentId => ({ actor, agent: { id: agentId } }) as never)
})

describe('vaultPaidAccounts', () => {
    it('lists the accounts of the apps switched on, with the coworkers the caller can see', async () => {
        const accounts = await vaultPaidAccounts(actor)
        expect(accounts).toEqual([
            expect.objectContaining({ slug: 'linkedin', connectionId: 'conn-a', label: 'Ada', status: 'connected', agentIds: ['alice'], hiddenAgents: 1 }),
            expect.objectContaining({ slug: 'linkedin', connectionId: 'conn-b', label: 'Bea', status: 'needs_reconnect', agentIds: [], hiddenAgents: 0 }),
        ])
        const query = vi.mocked(selectMany).mock.calls.find(call => call[1] === 'app_connections')
        expect(query?.[3]).toMatchObject({ workspace_id: 7, app_slug: ['linkedin'] })
    })

    it('names the Chief of Staff by its address, seen by every member', async () => {
        const tables: Record<string, unknown[]> = {
            ...TABLES,
            app_connection_agents: [...TABLES.app_connection_agents, { agent_id: 'cos-row', connection_id: 'conn-b' }],
            agents: [...TABLES.agents, { id: 'cos-row', kind: 'foreman', space_id: null }],
        }
        vi.mocked(selectMany).mockImplementation((async (_client: unknown, table: string) => ({ data: tables[table] ?? [], error: null })) as never)
        const accounts = await vaultPaidAccounts(actor)
        expect(accounts[1]).toMatchObject({ connectionId: 'conn-b', agentIds: ['foreman'], hiddenAgents: 0 })
    })

    it('leaves out an account only coworkers of Boxes the caller does not see use', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-b']) as never)
        const accounts = await vaultPaidAccounts(actor)
        expect(accounts.map(account => account.connectionId)).toEqual(['conn-b'])
    })

    it('lists every account to a caller who sees every Box', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue('all')
        const accounts = await vaultPaidAccounts(actor)
        expect(accounts.map(account => [account.connectionId, account.hiddenAgents])).toEqual([
            ['conn-a', 0],
            ['conn-b', 0],
        ])
    })

    it('lists every account to a role that manages the paid apps, whatever Boxes it sees', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-b']) as never)
        vi.mocked(can).mockImplementation((_actor, key) => key === 'apps.paid')
        const accounts = await vaultPaidAccounts(actor)
        expect(accounts.map(account => [account.connectionId, account.agentIds, account.hiddenAgents])).toEqual([
            ['conn-a', [], 2],
            ['conn-b', [], 0],
        ])
    })

    it('lists nothing when no paid app is switched on', async () => {
        vi.mocked(paidAppFlag).mockResolvedValue(false)
        expect(await vaultPaidAccounts(actor)).toEqual([])
        expect(selectMany).not.toHaveBeenCalled()
    })
})

describe('attachVaultPaidAccount', () => {
    it('installs the connector and adds the account', async () => {
        await attachVaultPaidAccount('linkedin', 'conn-a', 'bob', actor)
        expect(assertPermissionOnAgent).toHaveBeenCalledWith('bob', 'apps.connect', actor)
        expect(installService).toHaveBeenCalledWith('bob', 'linkedin-pro', {}, undefined, actor)
        expect(attachAgentToConnection).toHaveBeenCalledWith('linkedin', 'bob', 'conn-a', actor)
    })

    it('refuses an account the caller does not see, before anything', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-b']) as never)
        await expect(attachVaultPaidAccount('linkedin', 'conn-a', 'bob', actor)).rejects.toMatchObject({ name: 'AuthorizationError' })
        expect(installService).not.toHaveBeenCalled()
        expect(attachAgentToConnection).not.toHaveBeenCalled()
    })

    it('stops before anything when the caller does not manage the coworker', async () => {
        vi.mocked(assertPermissionOnAgent).mockRejectedValue(new Error('forbidden'))
        await expect(attachVaultPaidAccount('linkedin', 'conn-a', 'bob', actor)).rejects.toThrow('forbidden')
        expect(installService).not.toHaveBeenCalled()
        expect(attachAgentToConnection).not.toHaveBeenCalled()
    })
})

describe('setPaidAccountAskBeforePosting', () => {
    function account(row: object | null = { app_slug: 'linkedin', ask_before_posting: false }) {
        const supabase = fakeSupabase(() => ({ data: null }))
        vi.mocked(createServiceRoleClient).mockReturnValue(supabase.client as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: row, error: null } as never)
        return () => supabase.writes('app_connections').map(write => (write.payload as { ask_before_posting: boolean }).ask_before_posting)
    }

    it('saves it on the account and copies it on every coworker acting with it', async () => {
        const saved = account()
        await setPaidAccountAskBeforePosting('conn-a', true, actor)
        expect(assertPermission).toHaveBeenCalledWith(actor, 'apps.paid', 'adminOnlyPaidApps')
        expect(saved()).toEqual([true])
        expect(vi.mocked(syncAppConnector).mock.calls.map(call => call.slice(1))).toEqual([['alice', 'linkedin'], ['carol', 'linkedin']])
    })

    it('goes back to what it was when one coworker could not be told', async () => {
        const saved = account()
        vi.mocked(syncAppConnector).mockRejectedValueOnce(new Error('machine off'))
        await expect(setPaidAccountAskBeforePosting('conn-a', true, actor)).rejects.toThrow('machine off')
        expect(saved()).toEqual([true, false])
        expect(syncAppConnector).toHaveBeenCalledTimes(4)
    })

    it('is switched off by the person, never by a coworker acting for them', async () => {
        const saved = account()
        const through: Actor = { ...actor, throughCoworker: { spaceId: null } }
        await expect(setPaidAccountAskBeforePosting('conn-a', false, through)).rejects.toThrow('A coworker cannot switch off')
        await setPaidAccountAskBeforePosting('conn-a', true, through)
        expect(saved()).toEqual([true])
    })

    it('knows no account of another workspace, nor one of Slack', async () => {
        const saved = account(null)
        await expect(setPaidAccountAskBeforePosting('conn-z', true, actor)).rejects.toMatchObject({ name: 'AuthorizationError' })
        account({ app_slug: 'slack', ask_before_posting: false })
        await expect(setPaidAccountAskBeforePosting('conn-s', true, actor)).rejects.toThrow()
        expect(saved()).toEqual([])
    })
})

describe("a coworker's own Slack app", () => {
    it('is lent to no other coworker and taken off none: nothing is read nor written', async () => {
        await expect(attachVaultPaidAccount('slack', 'conn-slack', 'bob', actor)).rejects.toThrow('Slack app is its own')
        await expect(detachVaultPaidAccount('slack', 'conn-slack', 'alice', actor)).rejects.toThrow('Slack app is its own')
        expect(assertPermissionOnAgent).not.toHaveBeenCalled()
        expect(installService).not.toHaveBeenCalled()
        expect(attachAgentToConnection).not.toHaveBeenCalled()
        expect(uninstallService).not.toHaveBeenCalled()
        expect(unbindAgent).not.toHaveBeenCalled()
    })
})

describe('detachVaultPaidAccount', () => {
    const holds = (...ids: string[]) => vi.mocked(selectMany).mockResolvedValue({ data: ids.map(connection_id => ({ connection_id })), error: null } as never)

    it('takes off this account only when the coworker holds others', async () => {
        holds('conn-a', 'conn-b')
        await detachVaultPaidAccount('linkedin', 'conn-a', 'alice', actor)
        expect(detachAgentFromConnection).toHaveBeenCalledWith('linkedin', 'alice', 'conn-a', actor)
        expect(uninstallService).not.toHaveBeenCalled()
        expect(unbindAgent).not.toHaveBeenCalled()
    })

    it('removes the connector with the last account', async () => {
        holds('conn-a')
        await detachVaultPaidAccount('linkedin', 'conn-a', 'alice', actor)
        expect(uninstallService).toHaveBeenCalledWith('alice', 'linkedin-pro', actor)
        expect(unbindAgent).toHaveBeenCalledWith(expect.anything(), 7, 'alice', 'linkedin')
        expect(detachAgentFromConnection).not.toHaveBeenCalled()
    })

    it('leaves a coworker that does not hold this account alone', async () => {
        holds('conn-b')
        await detachVaultPaidAccount('linkedin', 'conn-a', 'alice', actor)
        expect(uninstallService).not.toHaveBeenCalled()
        expect(unbindAgent).not.toHaveBeenCalled()
        expect(detachAgentFromConnection).not.toHaveBeenCalled()
    })
})
