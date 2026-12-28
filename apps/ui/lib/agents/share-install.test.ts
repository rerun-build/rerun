import { beforeEach, describe, expect, it, vi } from 'vitest'

const selectMaybeSingle = vi.fn()
const importAgent = vi.fn()
const deriveUniqueHandle = vi.fn(async () => 'outreach')
const downloadPrivateFile = vi.fn(async () => new Blob(['archive']))
const supportsImportDropCommands = vi.fn(async () => true)
const getEngineHealth = vi.fn(async () => ({ capabilities: [] as string[] }))

vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle }))
vi.mock('@/app/api/_services/agent.service', () => ({ importAgent, deriveUniqueHandle }))
vi.mock('@/lib/storage/private', () => ({ downloadPrivateFile }))
vi.mock('@/lib/engine/client', () => ({ supportsImportDropCommands, getEngineHealth }))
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
    install_count: 2,
    revoked_at: null,
    preview: preview(schedules),
})

const update = vi.fn(() => ({ eq: async () => ({ error: null }) }))
const supabase = { from: () => ({ update }) } as never

describe('installAgentShare', () => {
    beforeEach(() => {
        vi.clearAllMocks()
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

        await expect(installAgentShare(supabase, TOKEN, TARGET)).resolves.toMatchObject({ agentId: 'agent-new' })
    })

    it('still installs a shared coworker, counts the install and tells what to do next', async () => {
        selectMaybeSingle.mockResolvedValue({ data: share() })
        importAgent.mockResolvedValue({ agent: { id: 'agent-new', disabled_at: null }, imported: { skippedPaths: [], triggers: ['inbound'], envKeys: ['API_KEY'], droppedMcpServers: [] } })

        const outcome = await installAgentShare(supabase, TOKEN, TARGET)

        expect(outcome).toMatchObject({ agentId: 'agent-new', agentName: 'Outreach', inactive: false })
        expect(update).toHaveBeenCalledWith({ install_count: 3 })
        expect(outcome.warnings).toHaveLength(2)
        expect(outcome.warnings.some(warning => warning.includes('routine'))).toBe(false)
    })

    it('answers a revoked link as gone without importing anything', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { ...share(), revoked_at: '2026-12-01T00:00:00.000Z' } })

        await expect(installAgentShare(supabase, TOKEN, TARGET)).rejects.toMatchObject({ code: 'shareLinkGone' })
        expect(importAgent).not.toHaveBeenCalled()
    })
})
