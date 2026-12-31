import { beforeEach, describe, expect, it, vi } from 'vitest'

const engine = vi.hoisted(() => ({
    getAgent: vi.fn(),
    listAgentTools: vi.fn(),
    requireEngineCapabilities: vi.fn(),
    supportsBrowserAllowedSites: vi.fn(async () => true),
    supportsBrowserFreshSession: vi.fn(async () => false),
    supportsBrowserKeepConsentBanners: vi.fn(async () => true),
    supportsReadOnly: vi.fn(async () => true),
    supportsSkillWriting: vi.fn(async () => false),
}))
const getApproverChoicesAction = vi.hoisted(() => vi.fn())

vi.mock('@/lib/engine/client', () => engine)
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: async () => ({ conn: { baseUrl: 'https://engine.test' }, engineAgentId: 'freya' }) }))
vi.mock('@/app/api/_actions/approver.actions', () => ({ getApproverChoicesAction }))
vi.mock('@/lib/workspace/features.server', () => ({ requireCoworkerConfigContext: vi.fn() }))

const { loadCapabilitiesAction } = await import('./capabilities.actions')

const WEB = { family: 'web', description: '', enabled: true, tools: [] }

beforeEach(() => {
    engine.listAgentTools.mockResolvedValue([WEB])
    engine.getAgent.mockResolvedValue({ config: { readOnly: false }, resolvedProvider: 'codex' })
    engine.requireEngineCapabilities.mockResolvedValue(new Set())
    getApproverChoicesAction.mockResolvedValue({ supported: false, members: [] })
})

describe('loadCapabilitiesAction', () => {
    it('reads the whole panel at once', async () => {
        await expect(loadCapabilitiesAction('agent-1')).resolves.toEqual({
            families: [WEB],
            config: { readOnly: false },
            onChatgptPlan: true,
            supports: { allowedSites: true, keepConsentBanners: true, freshSession: false, readOnly: true, skillWriting: false },
            approverChoices: { supported: false, members: [] },
        })
    })

    it.each(['listAgentTools', 'getAgent', 'requireEngineCapabilities'] as const)('fails when %s gets no answer, instead of showing less', async read => {
        engine[read].mockRejectedValue(new Error('timeout'))
        await expect(loadCapabilitiesAction('agent-1')).rejects.toThrow('timeout')
    })

    it('fails when the approvers cannot be read', async () => {
        getApproverChoicesAction.mockRejectedValue(new Error('database down'))
        await expect(loadCapabilitiesAction('agent-1')).rejects.toThrow('database down')
    })

    it('fails when the engine lists nothing', async () => {
        engine.listAgentTools.mockResolvedValue([])
        await expect(loadCapabilitiesAction('agent-1')).rejects.toThrow('no capability')
    })
})
