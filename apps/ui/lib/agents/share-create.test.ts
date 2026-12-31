import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agentArchivePlanSchema, type AgentShareInclude, type AgentSharePreview } from '@rerun/contracts'
import { selectMany } from '@/supabase/supabase-helpers'
import { appOriginOf } from '@/lib/app-origin'
import { AppError } from '@/lib/i18n/action-error'
import { removePrivateFiles } from '@/lib/storage/private'
import { captureAgentArchive } from './capture-archive'
import { createAgentShare, previewUnchanged } from './share-create'

vi.mock('@/supabase/supabase-helpers', () => ({
    selectSingle: vi.fn(async () => ({ data: { name: 'Outreach', kind: 'agent', engine_agent_id: 'eng-1', workspace_id: 7 }, error: null })),
    selectMaybeSingle: vi.fn(async () => ({ data: { name: 'Fieldnote Studio' }, error: null })),
    selectMany: vi.fn(async () => ({ data: [], error: null })),
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({})) }))
vi.mock('@/lib/engine/client', () => ({ planAgentArchive: vi.fn(async () => PLAN) }))
vi.mock('@/lib/services/registry', () => ({ readRegistry: vi.fn(async () => ({ services: {} })), connectorSkillSlugs: () => new Set<string>() }))
vi.mock('@/lib/app-origin', () => ({ appOriginOf: vi.fn(async () => 'https://app.test') }))
vi.mock('@/lib/storage/private', () => ({ uploadPrivateFile: vi.fn(async () => undefined), removePrivateFiles: vi.fn(async () => undefined) }))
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
    const FIRST = '00000000-0000-4000-8000-000000000001'
    const SECOND = '00000000-0000-4000-8000-000000000002'
    const insertShare = vi.fn<(row: Record<string, unknown>) => unknown>(() => ({ select: () => ({ single: async () => ({ data: { id: 'share-1' }, error: null }) }) }))
    const insertTeammates = vi.fn<(rows: Record<string, unknown>[]) => Promise<{ error: { message: string } | null }>>(async () => ({ error: null }))
    const deleteShare = vi.fn(async () => ({ error: null }))
    const supabase = { from: (table: string) => (table === 'agent_shares' ? { insert: insertShare, delete: () => ({ eq: deleteShare }) } : { insert: insertTeammates }) } as never
    const input = { agentRowIds: [FIRST], workspaceId: 7, userId: 'user-1', include: NONE }

    beforeEach(() => vi.clearAllMocks())

    // Two links stay alive once the coworker changed after the first: the newest one decides.
    it('hands back the newest live link while its card still tells the coworker', async () => {
        const current = { ...stored(), agent: { key: 'agent', name: 'Outreach', description: 'Books meetings', connectorSlugs: ['gmail', 'linkedin-pro'], setupRequired: false }, mcpAuthCount: 0 }
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'newest', token: 'newest', source_agent_id: FIRST, preview: current }], error: null } as never)

        const share = await createAgentShare(supabase, input)

        expect(share).toMatchObject({ token: 'newest', reused: true })
        expect(vi.mocked(selectMany).mock.calls[0]?.slice(4)).toEqual([{ column: 'created_at', ascending: false }, 20])
        expect(captureAgentArchive).not.toHaveBeenCalled()
        expect(insertShare).not.toHaveBeenCalled()
    })

    it('takes a new snapshot when the newest live link shows the coworker without an app added since', async () => {
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'stale', token: 'stale', source_agent_id: FIRST, preview: stored() }], error: null } as never)

        const share = await createAgentShare(supabase, input)

        expect(share.reused).toBe(false)
        expect(share.token).not.toBe('stale')
        expect(captureAgentArchive).toHaveBeenCalledOnce()
        expect(insertShare).toHaveBeenCalledOnce()
        expect(insertShare.mock.calls[0][0]).toMatchObject({ source_agent_id: FIRST, source_handle: null })
        expect(insertTeammates).not.toHaveBeenCalled()
    })

    describe('of several coworkers', () => {
        const team = { ...input, agentRowIds: [FIRST, SECOND] }
        const current = { ...stored(), agent: { key: 'agent', name: 'Outreach', description: 'Books meetings', connectorSlugs: ['gmail', 'linkedin-pro'], setupRequired: false }, mcpAuthCount: 0 }
        const live = (id: string, source_agent_id: string) => ({ id, token: id, source_agent_id, preview: current })
        const teammate = (share_id: string, source_agent_id: string) => ({ share_id, source_agent_id, preview: current })
        const existing = (shares: unknown[], teammates: unknown[]) => {
            vi.mocked(selectMany).mockResolvedValueOnce({ data: shares, error: null } as never)
            if (shares.length > 0) vi.mocked(selectMany).mockResolvedValueOnce({ data: teammates, error: null } as never)
        }

        it('records the first on the link and the others beside it, each with its own archive and face', async () => {
            existing([], [])

            const share = await createAgentShare(supabase, team)

            expect(share.reused).toBe(false)
            const first = insertShare.mock.calls[0][0] as { archive_path: string; preview: AgentSharePreview }
            const [second] = insertTeammates.mock.calls[0][0] as { archive_path: string; preview: AgentSharePreview }[]
            expect(first).toMatchObject({ source_agent_id: FIRST, source_handle: 'outreach' })
            expect(second).toMatchObject({ share_id: 'share-1', position: 2, source_agent_id: SECOND, source_handle: 'outreach' })
            expect(second.archive_path).not.toBe(first.archive_path)
            expect(second.preview.agent.key).not.toBe(first.preview.agent.key)
        })

        it('hands back the link of the same coworkers whatever the order they were picked in', async () => {
            existing([live('pair', SECOND)], [teammate('pair', FIRST)])

            await expect(createAgentShare(supabase, team)).resolves.toMatchObject({ token: 'pair', reused: true })
        })

        it('never hands back the link of one coworker for two, nor of two for one', async () => {
            existing([live('alone', FIRST)], [])
            await expect(createAgentShare(supabase, team)).resolves.toMatchObject({ reused: false })

            existing([live('pair', FIRST)], [teammate('pair', SECOND)])
            await expect(createAgentShare(supabase, input)).resolves.toMatchObject({ reused: false })
        })

        it('makes no link while it cannot tell a team link from the link of one coworker', async () => {
            vi.mocked(selectMany)
                .mockResolvedValueOnce({ data: [live('pair', FIRST)], error: null } as never)
                .mockResolvedValueOnce({ data: null, error: { message: 'timeout' } } as never)

            await expect(createAgentShare(supabase, input)).rejects.toThrow('timeout')

            expect(insertShare).not.toHaveBeenCalled()
        })

        it('makes no link when one coworker cannot be packed, names it and removes what was sent', async () => {
            existing([], [])
            vi.mocked(captureAgentArchive).mockResolvedValueOnce({ plan: PLAN, bytes: new Uint8Array([1]) } as never).mockRejectedValueOnce(new Error('socket hang up'))
            vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)

            await expect(createAgentShare(supabase, team)).rejects.toMatchObject({ code: 'shareCoworkerNotPacked', params: { name: 'Outreach' } })

            expect(insertShare).not.toHaveBeenCalled()
            expect(vi.mocked(removePrivateFiles).mock.calls[0]?.[2]).toHaveLength(2)
        })

        it('says how heavy a coworker is, not only that it could not be packed', async () => {
            existing([], [])
            vi.mocked(captureAgentArchive)
                .mockResolvedValueOnce({ plan: PLAN, bytes: new Uint8Array([1]) } as never)
                .mockRejectedValueOnce(new AppError('coworkerTooHeavy', { name: 'Outreach', size: 356, max: 150 }))

            await expect(createAgentShare(supabase, team)).rejects.toMatchObject({ code: 'coworkerTooHeavy', params: { name: 'Outreach', size: 356, max: 150 } })

            expect(insertShare).not.toHaveBeenCalled()
        })

        it('sends and records nothing when the address of the link cannot be told', async () => {
            existing([], [])
            vi.mocked(appOriginOf).mockRejectedValueOnce(new Error('brand not read'))

            await expect(createAgentShare(supabase, team)).rejects.toThrow('brand not read')

            expect(captureAgentArchive).not.toHaveBeenCalled()
            expect(insertShare).not.toHaveBeenCalled()
            expect(removePrivateFiles).not.toHaveBeenCalled()
        })

        it('leaves no half link when the others cannot be recorded', async () => {
            existing([], [])
            insertTeammates.mockResolvedValueOnce({ error: { message: 'insert failed' } })

            await expect(createAgentShare(supabase, team)).rejects.toThrow('insert failed')

            expect(deleteShare).toHaveBeenCalledWith('id', 'share-1')
            expect(removePrivateFiles).toHaveBeenCalledOnce()
        })
    })
})
