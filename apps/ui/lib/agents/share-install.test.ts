import { beforeEach, describe, expect, it, vi } from 'vitest'

const selectMaybeSingle = vi.fn()
const selectMany = vi.fn()
const importAgent = vi.fn()
const deriveUniqueHandles = vi.fn(async () => ['outreach'])
const supportsImportRenameMentions = vi.fn(async () => true)
const downloadPrivateFile = vi.fn(async () => new Blob(['archive']))
const supportsImportDropCommands = vi.fn(async () => true)
const getEngineHealth = vi.fn(async () => ({ capabilities: [] as string[] }))

vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle, selectMany }))
vi.mock('@/app/api/_services/agent.service', () => ({ importAgent, deriveUniqueHandles }))
vi.mock('@/lib/storage/private', () => ({ downloadPrivateFile }))
vi.mock('@/lib/engine/client', () => ({ supportsImportDropCommands, supportsImportRenameMentions, getEngineHealth }))
vi.mock('@/app/api/_services/space.service', () => ({ getSpaceConnection: async () => ({ baseUrl: 'http://box' }) }))
vi.mock('./capture-archive', () => ({ staleImportError: () => new Error('stale engine') }))
vi.mock('./share-create', () => ({ AGENT_SHARE_BUCKET: 'agent-shares', AGENT_SHARE_TOKEN_LENGTH: 32 }))

const { installAgentShare } = await import('./share-install')

const TOKEN = 'abcdefghijkmnpqrstuvwxyz23456789'
const TARGET = { workspaceId: 13119, spaceId: 'space-1', actor: { kind: 'workspace' as const, workspaceId: 13119 } }

const preview = (schedules: { name: string; cron: string }[]) => ({ agent: { key: 'agent', name: 'Outreach', schedules } })
const share = (schedules: { name: string; cron: string }[] = []) => ({
    id: 'share-1',
    archive_path: 'shares/share-1.tar.gz',
    source_agent_name: 'Outreach',
    source_handle: null as string | null,
    install_count: 2,
    revoked_at: null,
    preview: preview(schedules),
})

const update = vi.fn(() => ({ eq: async () => ({ error: null }) }))
const supabase = { from: () => ({ update }) } as never

describe('installAgentShare', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        selectMany.mockResolvedValue({ data: [], error: null })
        importAgent.mockResolvedValue({ agent: { id: 'agent-new', disabled_at: null }, imported: { skippedPaths: [], triggers: [], envKeys: [], droppedMcpServers: [] } })
    })

    it('lands the routines of a shared coworker switched off, for the person who installs it to switch on', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share([{ name: 'Nightly sync', cron: '* * * * *' }]) })

        const outcome = await installAgentShare(supabase, TOKEN, TARGET)

        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ keepRoutinesOff: true, keepWebhooksOff: false, dropCommandServers: true }))
        expect(outcome.warnings).toContainEqual(expect.stringContaining('1 routine(s) arrived switched off'))
    })

    it('tells which MCP servers that start a command were left out', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share() })
        importAgent.mockResolvedValue({ agent: { id: 'agent-new', disabled_at: null }, imported: { skippedPaths: [], triggers: [], envKeys: [], droppedMcpServers: ['helper-tool'] } })

        const outcome = await installAgentShare(supabase, TOKEN, TARGET)

        expect(outcome.warnings).toContainEqual(expect.stringContaining('1 MCP server(s) that start a command on your machine were left out (helper-tool)'))
    })

    it('refuses rather than install on a box too old to keep the routines off and leave the commands out', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share([{ name: 'Nightly sync', cron: '* * * * *' }]) })
        supportsImportDropCommands.mockResolvedValueOnce(false)

        await expect(installAgentShare(supabase, TOKEN, TARGET)).rejects.toMatchObject({ code: 'shareNeedsEngineUpdate' })
        expect(importAgent).not.toHaveBeenCalled()
    })

    it('fails as a machine that does not answer, never as one to update', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share() })
        supportsImportDropCommands.mockResolvedValueOnce(false)
        getEngineHealth.mockRejectedValueOnce(new Error('rerun-engine GET /health failed: fetch failed'))

        await expect(installAgentShare(supabase, TOKEN, TARGET)).rejects.toThrow('fetch failed')
        expect(importAgent).not.toHaveBeenCalled()
    })

    it('installs when the box answers on a second read with what it needs', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share() })
        supportsImportDropCommands.mockResolvedValueOnce(false)
        getEngineHealth.mockResolvedValueOnce({ capabilities: ['agents.import.drop-commands'] })

        await expect(installAgentShare(supabase, TOKEN, TARGET)).resolves.toMatchObject({ agentIds: ['agent-new'] })
    })

    it('still installs a shared coworker, counts the install and tells what to do next', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share() })
        importAgent.mockResolvedValue({ agent: { id: 'agent-new', disabled_at: null }, imported: { skippedPaths: [], triggers: ['inbound'], envKeys: ['API_KEY'], droppedMcpServers: [] } })

        const outcome = await installAgentShare(supabase, TOKEN, TARGET)

        expect(outcome).toMatchObject({ agentIds: ['agent-new'], names: ['Outreach'], inactive: 0, failed: [] })
        expect(update).toHaveBeenCalledWith({ install_count: 3 })
        expect(outcome.warnings).toHaveLength(2)
        expect(outcome.warnings.some(warning => warning.includes('routine'))).toBe(false)
    })

    describe('of several coworkers', () => {
        const landed = (id: string, disabled_at: string | null = null) => ({ agent: { id, disabled_at }, imported: { skippedPaths: [], triggers: [], envKeys: ['API_KEY'], droppedMcpServers: [] } })
        const POSITION = { col: 3, row: 4 }

        beforeEach(() => {
            selectMaybeSingle.mockResolvedValue({ data: { ...share(), source_agent_name: 'Scout', source_handle: 'scout' } })
            selectMany.mockResolvedValue({ data: [{ source_agent_name: 'Penny', source_handle: 'penny', archive_path: 'shares/share-1-2.tar.gz', preview: preview([]) }], error: null })
            deriveUniqueHandles.mockResolvedValue(['scout', 'penny_2'])
        })

        it('lands them all, the first on the tile that was picked, and tells each the new handles', async () => {
            importAgent.mockResolvedValueOnce(landed('scout-new')).mockResolvedValueOnce(landed('penny-new', '2026-12-29'))

            const outcome = await installAgentShare(supabase, TOKEN, { ...TARGET, position: POSITION })

            expect(outcome).toMatchObject({ agentIds: ['scout-new', 'penny-new'], names: ['Scout', 'Penny'], inactive: 1, failed: [] })
            expect(importAgent.mock.calls.map(([input]) => [input.handle, input.position])).toEqual([
                ['scout', POSITION],
                ['penny_2', undefined],
            ])
            for (const [input] of importAgent.mock.calls) expect(input.renames).toEqual([{ from: 'penny', to: 'penny_2' }])
            expect(outcome.warnings).toEqual(['2 API key(s) have to be filled in again before it can run.'])
            expect(update).toHaveBeenCalledExactlyOnceWith({ install_count: 3 })
        })

        it('keeps the ones that landed and names the one that did not', async () => {
            importAgent.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(landed('penny-new'))

            const outcome = await installAgentShare(supabase, TOKEN, { ...TARGET, position: POSITION })

            expect(outcome).toMatchObject({ agentIds: ['penny-new'], names: ['Penny'], failed: [{ name: 'Scout', error: 'disk full' }] })
            expect(importAgent.mock.calls[1][0].position).toEqual(POSITION)
        })

        it('fails when none of them landed', async () => {
            importAgent.mockRejectedValue(new Error('disk full'))

            await expect(installAgentShare(supabase, TOKEN, TARGET)).rejects.toThrow('disk full')
            expect(update).not.toHaveBeenCalled()
        })

        it('says which handles moved on a machine too old to rewrite the calls', async () => {
            importAgent.mockResolvedValueOnce(landed('scout-new')).mockResolvedValueOnce(landed('penny-new'))
            supportsImportRenameMentions.mockResolvedValueOnce(false)

            const outcome = await installAgentShare(supabase, TOKEN, TARGET)

            expect(outcome.warnings).toContainEqual(expect.stringContaining('@penny is @penny_2'))
        })
    })

    it('answers a revoked link as gone without importing anything', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { ...share(), revoked_at: '2026-12-01T00:00:00.000Z' } })

        await expect(installAgentShare(supabase, TOKEN, TARGET)).rejects.toMatchObject({ code: 'shareLinkGone' })
        expect(importAgent).not.toHaveBeenCalled()
    })
})
