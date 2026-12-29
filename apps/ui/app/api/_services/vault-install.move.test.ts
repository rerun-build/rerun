import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AccessDeniedError } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { supportsVaultFromAgentKeys } from '@/lib/engine/client'
import { moveAgentKeysToVault } from '@/lib/engine/vault-client'
import { readAgentVariables } from '@/lib/services/agent-variables.server'
import { moveVariablesToVault } from './vault-install.service'
import { assertManagesCoworker, recordVaultAdded } from './vault.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlags: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), supportsVaultFromAgentKeys: vi.fn(async () => true) }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn(async () => ({})) }))
vi.mock('@/lib/services/agent-variables.server', () => ({ readAgentVariables: vi.fn(async () => [{ name: 'SERPER_API_KEY', usedBy: [], app: null }]) }))
vi.mock('@/lib/engine/vault-client', () => ({ moveAgentKeysToVault: vi.fn(async (_c: unknown, input: Record<string, unknown>) => ({ id: 'new', ...input })) }))
vi.mock('./vault.service', async () => {
    const actual = await vi.importActual<typeof import('./vault.service')>('./vault.service')
    const foreman = { id: FOREMAN_AGENT_ID, engineAgentId: FOREMAN_AGENT_ID, name: 'Chief of Staff', spaceId: '' }
    const alice = { id: 'alice', engineAgentId: 'e-alice', name: 'Alice', spaceId: 'box' }
    const bob = { id: 'bob', engineAgentId: 'e-bob', name: 'Bob', spaceId: 'other-box' }
    return {
        rethrowConflict: actual.rethrowConflict,
        requireManageShared: actual.requireManageShared,
        vaultContext: vi.fn(async (actor: unknown) => ({ actor, conn: {}, coworkers: [foreman, alice, bob], byEngineId: new Map() })),
        assertCanAdd: vi.fn(async () => {}),
        assertManagesCoworker: vi.fn(async (ctx: { coworkers: { id: string }[] }, id: string) => {
            if (id === 'bob') throw new AccessDeniedError()
            return ctx.coworkers.find(c => c.id === id)
        }),
        recordVaultAdded: vi.fn(),
    }
})

const ADMIN = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as const
const MEMBER = { ...ADMIN, role: 'member' } as const

beforeEach(() => vi.clearAllMocks())

describe('moveVariablesToVault', () => {
    it("moves the Chief of Staff's own variables by default, lent to the coworkers named by their engine id", async () => {
        await moveVariablesToVault({ keys: ['SERPER_API_KEY'], name: 'Serper', agentIds: ['alice'] }, ADMIN)
        expect(assertManagesCoworker).toHaveBeenCalledWith(expect.anything(), FOREMAN_AGENT_ID)
        expect(moveAgentKeysToVault).toHaveBeenCalledWith({}, { agentId: FOREMAN_AGENT_ID, keys: ['SERPER_API_KEY'], name: 'Serper', agentIds: ['e-alice'], createdBy: 'user-1' })
        expect(recordVaultAdded).toHaveBeenCalledTimes(1)
    })

    it('takes a coworker named as the source, once the person may change its variables', async () => {
        await moveVariablesToVault({ keys: ['A_KEY'], fromAgentId: 'alice', name: 'A', sharedWithAll: true }, ADMIN)
        expect(assertPermissionOnAgent).toHaveBeenCalledWith('alice', 'coworkers.edit', ADMIN)
        expect(moveAgentKeysToVault).toHaveBeenCalledWith({}, expect.objectContaining({ agentId: 'e-alice', agentIds: [], sharedWithAll: true }))
    })

    it("asks no coworker's right for the Chief of Staff's own variables", async () => {
        await moveVariablesToVault({ keys: ['SERPER_API_KEY'], name: 'Serper' }, ADMIN)
        expect(assertPermissionOnAgent).not.toHaveBeenCalled()
    })

    it('refuses a coworker whose variables the person may not change, before moving anything', async () => {
        vi.mocked(assertPermissionOnAgent).mockRejectedValueOnce(new AccessDeniedError())
        await expect(moveVariablesToVault({ keys: ['A_KEY'], fromAgentId: 'alice', name: 'A' }, ADMIN)).rejects.toThrow(AccessDeniedError)
        expect(moveAgentKeysToVault).not.toHaveBeenCalled()
    })

    it('leaves a key an MCP server of the source still reads, naming what reads it', async () => {
        vi.mocked(readAgentVariables).mockResolvedValueOnce([
            { name: 'SERPER_API_KEY', usedBy: ['serper'], app: null },
            { name: 'OTHER_KEY', usedBy: [], app: null },
        ])
        await expect(moveVariablesToVault({ keys: ['SERPER_API_KEY', 'OTHER_KEY'], name: 'Serper', agentIds: ['alice'] }, ADMIN)).rejects.toThrow('SERPER_API_KEY is read by serper, on Chief of Staff')
        expect(readAgentVariables).toHaveBeenCalledWith({}, FOREMAN_AGENT_ID)
        expect(moveAgentKeysToVault).not.toHaveBeenCalled()
    })

    it('refuses a source or a coworker the person does not manage, before moving anything', async () => {
        await expect(moveVariablesToVault({ keys: ['A_KEY'], fromAgentId: 'bob', name: 'A' }, ADMIN)).rejects.toThrow(AccessDeniedError)
        await expect(moveVariablesToVault({ keys: ['A_KEY'], name: 'A', agentIds: ['bob'] }, ADMIN)).rejects.toThrow(AccessDeniedError)
        expect(moveAgentKeysToVault).not.toHaveBeenCalled()
    })

    it('refuses every coworker to a member before moving anything', async () => {
        await expect(moveVariablesToVault({ keys: ['A_KEY'], name: 'A', sharedWithAll: true }, MEMBER)).rejects.toThrow('Only an admin')
        expect(moveAgentKeysToVault).not.toHaveBeenCalled()
    })

    it('says the machine needs an update when it cannot move them itself', async () => {
        vi.mocked(supportsVaultFromAgentKeys).mockResolvedValueOnce(false)
        await expect(moveVariablesToVault({ keys: ['A_KEY'], name: 'A' }, ADMIN)).rejects.toThrow()
        expect(moveAgentKeysToVault).not.toHaveBeenCalled()
    })
})
