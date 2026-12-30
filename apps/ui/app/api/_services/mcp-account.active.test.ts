import { workspaceActor } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { activateAgent, deactivateAgent } from './agent-activation.service'
import { renameAgent } from './agent.service'
import { resolveAgentTarget } from './chat.service'
import { dispatchAccountTool } from './mcp-account.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), agentRowIdOfAnyId: async (agentId: string) => agentId }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn(), spaceIdsWhereCan: vi.fn() }))
vi.mock('@/lib/engine/client')
vi.mock('@/lib/triggers/webhook', () => ({ MAX_TRIGGER_BODY_BYTES: 1, triggerWebhookUrl: vi.fn(async () => 'https://hook') }))
vi.mock('./agent-activation.service', () => ({ activateAgent: vi.fn(), deactivateAgent: vi.fn() }))
vi.mock('./chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('./workspace-engine.service', async () => ({ ...(await import('@/app/api/_services/no-engine-error')), getWorkspaceConnection: vi.fn() }))
vi.mock('./agent.service', () => ({ changeAgentHandle: vi.fn(), createAgent: vi.fn(), deleteAgent: vi.fn(), moveAgentToBox: vi.fn(), readAgentLook: vi.fn(), renameAgent: vi.fn(), setAgentLook: vi.fn() }))
vi.mock('./agent-setup.service', () => ({ installServiceSlugs: vi.fn() }))
vi.mock('./service-catalog.service', () => ({ listCatalogServices: vi.fn(), searchCatalogServices: vi.fn() }))
vi.mock('./services.service', () => ({ listInstalledServices: vi.fn(), uninstallService: vi.fn() }))
vi.mock('./mcp-knowledge.service', () => ({ dispatchKnowledgeTool: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))
vi.mock('@/lib/foreman/box-tools', () => ({ dispatchBoxTool: vi.fn() }))

const ACTOR = workspaceActor(7)

describe('update_agent, switching a coworker off and on', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'http://engine', apiKey: null }, engineAgentId: 'engine-agent' })
        vi.mocked(renameAgent).mockResolvedValue({ name: 'Renamed', handle: 'renamed', handleChanged: true } as never)
    })

    it('switches it off without reaching its engine', async () => {
        await expect(dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: false })).resolves.toEqual({ agentId: 'a1', updated: ['active'], active: false })

        expect(assertPermissionOnAgent).toHaveBeenCalledWith('a1', 'coworkers.edit', ACTOR)
        expect(deactivateAgent).toHaveBeenCalledWith('a1')
        expect(resolveAgentTarget).not.toHaveBeenCalled()
    })

    it('switches it back on before anything that needs it running', async () => {
        await expect(dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: true, name: 'Renamed' })).resolves.toMatchObject({ updated: ['name', 'handle', 'active'], active: true })

        expect(vi.mocked(activateAgent).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(resolveAgentTarget).mock.invocationCallOrder[0])
        expect(deactivateAgent).not.toHaveBeenCalled()
    })

    it('makes the other changes before switching it off', async () => {
        await dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: false, name: 'Renamed' })

        expect(vi.mocked(renameAgent).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(deactivateAgent).mock.invocationCallOrder[0])
    })

    it('refuses before switching anything when the caller cannot manage it', async () => {
        vi.mocked(assertPermissionOnAgent).mockRejectedValueOnce(new Error('Coworker not found'))

        await expect(dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: false })).rejects.toThrow('Coworker not found')
        expect(deactivateAgent).not.toHaveBeenCalled()
    })

    it('refuses an empty soul before switching it back on', async () => {
        await expect(dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: true, soul: '  ' })).rejects.toThrow('soul cannot be empty')
        expect(activateAgent).not.toHaveBeenCalled()
    })

    it('refuses a wrong look before switching it back on', async () => {
        await expect(dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', active: true, look: { eyes: 'nope' } })).rejects.toThrow('look must be null')
        expect(activateAgent).not.toHaveBeenCalled()
    })

    it('leaves it as it is when active is not passed', async () => {
        await dispatchAccountTool(ACTOR, 'update_agent', { agentId: 'a1', name: 'Renamed' })

        expect(assertPermissionOnAgent).not.toHaveBeenCalled()
        expect(activateAgent).not.toHaveBeenCalled()
        expect(deactivateAgent).not.toHaveBeenCalled()
    })
})
