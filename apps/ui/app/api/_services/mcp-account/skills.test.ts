import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getSkill: vi.fn(), readBrainSkill: vi.fn(), resolveAgentTarget: vi.fn() }))

class EngineRequestError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message)
    }
}

vi.mock('@/lib/engine/client', () => ({ EngineRequestError, getSkill: mocks.getSkill, readBrainSkill: mocks.readBrainSkill }))
vi.mock('../chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
vi.mock('@/lib/services/registry', () => ({ connectorSkillOwners: () => new Map(), readRegistry: vi.fn(async () => ({})) }))
vi.mock('@/lib/skills/reference-files', () => ({ describeSkillFiles: vi.fn(async () => []) }))

const { skillTools } = await import('./skills')

const conn = { baseUrl: 'https://engine.test', apiKey: null }
const getSkill = (slug: string) => skillTools.get_skill({ actor: { kind: 'workspace', workspaceId: 7 }, workspaceId: 7, args: { agentId: 'beck', slug }, followerId: null, listConnections: vi.fn() })

describe('get_skill', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-beck' })
        mocks.getSkill.mockRejectedValue(new EngineRequestError('Engine GET /agents/engine-beck/skills/x failed: 404', 404))
    })

    it('points a skill of the Brain at get_brain_skill', async () => {
        mocks.readBrainSkill.mockResolvedValue({ slug: 'planning-qc' })
        await expect(getSkill('planning-qc')).rejects.toThrow('"planning-qc" is a skill of the Brain, not one of this coworker\'s own: read it with get_brain_skill.')
        expect(mocks.readBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc')
    })

    it('says the coworker has no such skill when the Brain has none either', async () => {
        mocks.readBrainSkill.mockRejectedValue(new EngineRequestError('Engine GET /brain/skills/nope failed: 404', 404))
        const refusal = (await getSkill('nope').catch((err: unknown) => err)) as Error
        expect(refusal.constructor).toBe(Error)
        expect(refusal.message).toBe('Coworker "beck" has no skill "nope". list_skills gives its slugs.')
    })

    it('lets any other failure of the machine through', async () => {
        const outage = new EngineRequestError('Engine GET /agents/engine-beck/skills/x failed: 502', 502)
        mocks.getSkill.mockRejectedValue(outage)
        await expect(getSkill('x')).rejects.toBe(outage)
        expect(mocks.readBrainSkill).not.toHaveBeenCalled()
    })
})
