import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MissingPermissionError } from '@/app/api/_auth/access'
import { assertPermissionInSpace } from '@/app/api/_auth/permissions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { dispatchAccountTool } from '@/app/api/_services/mcp-account.service'
import { getAgent } from '@/lib/engine/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { dispatchCreateAgentHubTool, isCreateAgentHubTool } from './create-agent-hub.service'

vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionInSpace: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/app/api/_services/mcp-account.service', () => ({ dispatchAccountTool: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ getAgent: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn().mockReturnValue({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn() }))

const WORKSPACE_ID = 7
const WORKSPACE = { kind: 'workspace', workspaceId: WORKSPACE_ID }
const ANN = { kind: 'user', userId: 'ann', workspaceId: WORKSPACE_ID, role: 'member', boxScope: 'all', throughCoworker: { spaceId: 'box-own' } } as const
const SELF_IMPROVEMENT = { enabled: true, allowToolInstall: false, allowSoulEdit: true, autoMemory: true }

function caller(tools: Record<string, boolean>) {
    vi.mocked(getAgent).mockResolvedValue({ config: { tools, selfImprovement: SELF_IMPROVEMENT } } as never)
}

describe('dispatchCreateAgentHubTool', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://box', apiKey: 'k' }, engineAgentId: 'engine-recruiter' } as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: { space_id: 'box-own' }, error: null } as never)
        vi.mocked(dispatchAccountTool).mockResolvedValue({ ok: true })
        vi.mocked(assertPermissionInSpace).mockResolvedValue({} as never)
        caller({ createAgent: true, shell: false, web: true })
    })

    it('knows only the Box list and the creation', () => {
        for (const name of ['list_spaces', 'create_agent']) expect(isCreateAgentHubTool(name)).toBe(true)
        for (const name of ['update_agent', 'delete_agent', 'create_boxes', 'team_status', 'toString']) expect(isCreateAgentHubTool(name)).toBe(false)
    })

    it('refuses a coworker whose switch is off, before anything is created', async () => {
        caller({ createAgent: false })

        await expect(dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst' })).rejects.toThrow('Creating coworkers is switched off for this coworker.')
        await expect(dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'list_spaces', {})).rejects.toThrow('switched off')
        expect(dispatchAccountTool).not.toHaveBeenCalled()
    })

    it('lists the Boxes as the workspace', async () => {
        await dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'list_spaces', { anything: true })

        expect(resolveAgentTarget).toHaveBeenCalledWith('recruiter', 'use', WORKSPACE)
        expect(dispatchAccountTool).toHaveBeenCalledWith(WORKSPACE, 'list_spaces', {})
    })

    it('creates in its own Box when it names none, holding no more than its creator and unable to create in turn', async () => {
        await dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst', description: 'Reads the numbers', soul: '# Analyst' })

        expect(assertPermissionInSpace).toHaveBeenCalledWith('box-own', 'coworkers.create', WORKSPACE)
        expect(dispatchAccountTool).toHaveBeenCalledWith(WORKSPACE, 'create_agent', {
            name: 'Analyst',
            description: 'Reads the numbers',
            soul: '# Analyst',
            spaceId: 'box-own',
            tools: { createAgent: false, shell: false, web: true },
            selfImprovement: SELF_IMPROVEMENT,
        })
    })

    it('creates nothing when the Box of its creator cannot be read', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: null, error: { message: 'connection reset' } } as never)

        await expect(dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst' })).rejects.toThrow('Could not read the Box of coworker recruiter: connection reset')
        expect(dispatchAccountTool).not.toHaveBeenCalled()
    })

    it('with nobody behind the run, creates in no other Box than its own', async () => {
        await expect(dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst', spaceId: 'box-2' })).rejects.toThrow('in its own Box only')
        expect(dispatchAccountTool).not.toHaveBeenCalled()
    })

    it("with a person behind the run, creates where their role does, and drops what it may not choose", async () => {
        await dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst', spaceId: 'box-own', tools: { createAgent: true, shell: true }, selfImprovement: { allowToolInstall: true }, model: 'acme/huge', imageId: 'img', connectors: ['stripe'] }, ANN as never)

        expect(resolveAgentTarget).toHaveBeenCalledWith('recruiter', 'use', ANN)
        expect(assertPermissionInSpace).toHaveBeenCalledWith('box-own', 'coworkers.create', ANN)
        expect(dispatchAccountTool).toHaveBeenCalledWith(ANN, 'create_agent', {
            name: 'Analyst',
            description: undefined,
            soul: undefined,
            spaceId: 'box-own',
            tools: { createAgent: false, shell: false, web: true },
            selfImprovement: SELF_IMPROVEMENT,
        })
    })

    it("refuses what the person's role does not hold in the Box, before anything is created", async () => {
        vi.mocked(assertPermissionInSpace).mockRejectedValue(new MissingPermissionError('coworkers.create'))

        await expect(dispatchCreateAgentHubTool('recruiter', WORKSPACE_ID, 'create_agent', { name: 'Analyst' }, ANN as never)).rejects.toBeInstanceOf(MissingPermissionError)
        expect(dispatchAccountTool).not.toHaveBeenCalled()
    })
})
