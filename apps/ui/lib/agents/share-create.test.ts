import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agentArchivePlanSchema, type AgentShareInclude, type AgentSharePreview } from '@rerun/contracts'
import { selectMany } from '@/supabase/supabase-helpers'
import { captureAgentArchive } from './capture-archive'
import { createAgentShare, previewUnchanged } from './share-create'

vi.mock('@/supabase/supabase-helpers', () => ({
    selectSingle: vi.fn(async () => ({ data: { name: 'Outreach', kind: 'agent', engine_agent_id: 'eng-1', workspace_id: 7 }, error: null })),
    selectMaybeSingle: vi.fn(async () => ({ data: { name: 'Fieldnote Studio' }, error: null })),
    selectMany: vi.fn(),
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({})) }))
vi.mock('@/lib/engine/client', () => ({ planAgentArchive: vi.fn(async () => PLAN) }))
vi.mock('@/lib/services/registry', () => ({ readRegistry: vi.fn(async () => ({ services: {} })), connectorSkillSlugs: () => new Set<string>() }))
vi.mock('@/lib/app-origin', () => ({ appOriginOf: async () => 'https://app.test' }))
vi.mock('@/lib/storage/private', () => ({ uploadPrivateFile: vi.fn(async () => undefined) }))
vi.mock('@/lib/templates/connectors', () => ({ resolveAgentConnectors: async () => ({ connectors: [] }) }))
vi.mock('./capture-archive', async importOriginal => ({
    ...(await importOriginal<typeof import('./capture-archive')>()),
    captureAgentArchive: vi.fn(async () => ({ plan: PLAN, bytes: new Uint8Array([1]) })),
}))

// A link already made for a coworker is handed back only while its card still tells that coworker as
// it is: one made before an app was added kept showing, and carrying, the coworker without it (RER-789).

const NONE: AgentShareInclude = { memories: false, database: false, files: false }

const SNAPSHOT = {
    agent: {
        key: 'agent',
        name: 'Outreach',
        role: '',
        description: 'Books meetings',
        connectorSlugs: ['gmail'],
        setupRequired: false,
        skills: [{ name: 'Prospect', description: 'Finds leads' }],
        schedules: [{ name: 'Daily', cron: '0 9 * * *' }],
        triggers: [],
        tools: ['web'],
    },
    envKeyCount: 0,
    mcpAuthCount: 1,
    contents: { memories: { count: 2, bytes: 200 }, database: { count: 0, bytes: 0 }, files: { count: 1, bytes: 50 } },
}

function stored(include: AgentShareInclude = NONE): AgentSharePreview {
    return { ...SNAPSHOT, connectors: [{ slug: 'gmail', name: 'Gmail', icon: null }], include, capturedAt: '2026-12-04T11:13:04.198Z', sharedBy: 'Fieldnote Studio' } as AgentSharePreview
}

describe('previewUnchanged', () => {
    it('hands the link back when nothing the card tells has moved', () => {
        expect(previewUnchanged(stored(), SNAPSHOT, NONE)).toBe(true)
    })

    it('takes a new snapshot once an app was added, connected or not', () => {
        const added = { ...SNAPSHOT, agent: { ...SNAPSHOT.agent, connectorSlugs: ['gmail', 'linkedin-pro'] } }
        expect(previewUnchanged(stored(), added, NONE)).toBe(false)
    })

    it('takes a new snapshot when a skill, a schedule or the keys to fill in changed', () => {
        expect(previewUnchanged(stored(), { ...SNAPSHOT, agent: { ...SNAPSHOT.agent, skills: [] } }, NONE)).toBe(false)
        expect(previewUnchanged(stored(), { ...SNAPSHOT, agent: { ...SNAPSHOT.agent, schedules: [] } }, NONE)).toBe(false)
        expect(previewUnchanged(stored(), { ...SNAPSHOT, envKeyCount: 1 }, NONE)).toBe(false)
    })

    it('ignores a memory written since when the link does not carry memories', () => {
        const remembered = { ...SNAPSHOT, contents: { ...SNAPSHOT.contents, memories: { count: 3, bytes: 300 } } }
        expect(previewUnchanged(stored(), remembered, NONE)).toBe(true)
        const withMemories = { ...NONE, memories: true }
        expect(previewUnchanged(stored(withMemories), remembered, withMemories)).toBe(false)
    })

    it('takes a new snapshot when the stored card cannot be read', () => {
        expect(previewUnchanged({ agent: { name: '' } }, SNAPSHOT, NONE)).toBe(false)
        expect(previewUnchanged(null, SNAPSHOT, NONE)).toBe(false)
    })

    it('takes a new snapshot rather than failing when the coworker now holds a schedule with no name', () => {
        const unnamed = { ...SNAPSHOT, agent: { ...SNAPSHOT.agent, schedules: [{ name: '', cron: '0 9 * * *' }] } }
        expect(previewUnchanged(stored(), unnamed, NONE)).toBe(false)
    })
})

const PLAN = agentArchivePlanSchema.parse({
    agentId: 'eng-1',
    name: 'outreach',
    displayName: 'Outreach',
    description: 'Books meetings',
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    totalBytes: 0,
    connectorSlugs: ['gmail', 'linkedin-pro'],
    setup: { required: false },
})

describe('createAgentShare', () => {
    const insert = vi.fn(async () => ({ error: null }))
    const supabase = { from: () => ({ insert }) } as never
    const input = { agentRowId: '00000000-0000-4000-8000-000000000001', workspaceId: 7, userId: 'user-1', include: NONE }

    beforeEach(() => vi.clearAllMocks())

    // Two links stay alive once the coworker changed after the first: the newest one decides.
    it('hands back the newest live link while its card still tells the coworker', async () => {
        const current = { ...stored(), agent: { key: 'agent', name: 'Outreach', description: 'Books meetings', connectorSlugs: ['gmail', 'linkedin-pro'], setupRequired: false }, mcpAuthCount: 0 }
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ token: 'newest', preview: current }], error: null } as never)

        const share = await createAgentShare(supabase, input)

        expect(share).toMatchObject({ token: 'newest', reused: true })
        expect(vi.mocked(selectMany).mock.calls[0]?.slice(4)).toEqual([{ column: 'created_at', ascending: false }, 1])
        expect(captureAgentArchive).not.toHaveBeenCalled()
        expect(insert).not.toHaveBeenCalled()
    })

    it('takes a new snapshot when the newest live link shows the coworker without an app added since', async () => {
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ token: 'stale', preview: stored() }], error: null } as never)

        const share = await createAgentShare(supabase, input)

        expect(share.reused).toBe(false)
        expect(share.token).not.toBe('stale')
        expect(captureAgentArchive).toHaveBeenCalledOnce()
        expect(insert).toHaveBeenCalledOnce()
    })
})
