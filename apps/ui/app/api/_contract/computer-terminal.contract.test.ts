import { mobileApi, type RemoteComputerView, type RemoteJob } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { failure } from '@/lib/i18n/action-error'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The job a coworker started on a computer, and the terminals of the mobile app.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({ supportsRemoteComputers: vi.fn(async () => true), supportsTerminal: vi.fn(async () => true) }))
const remote = vi.hoisted(() => ({
    listRemoteComputers: vi.fn<typeof import('@/lib/engine/remote-client').listRemoteComputers>(),
    getRemoteJobLogs: vi.fn<typeof import('@/lib/engine/remote-client').getRemoteJobLogs>(),
    stopRemoteJob: vi.fn<typeof import('@/lib/engine/remote-client').stopRemoteJob>(),
}))
const openTerminalAction = vi.hoisted(() => vi.fn<typeof import('@/app/api/_actions/terminal.actions').openTerminalAction>())

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@/app/api/_services/members.service', () => ({ resolveWorkspaceIdentities: async () => new Map() }))
vi.mock('@/app/api/_actions/terminal.actions', () => ({ openTerminalAction }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/lib/engine/remote-client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/remote-client')>()), ...remote }))

const STUDIO = '0c6f1d2e-8a4b-4f3c-b1e7-6d9a2c5f0e14'
const studioView: RemoteComputerView = { id: STUDIO, handle: 'studio-pc', name: 'Studio PC', online: true, paused: false, connectedAt: '2026-11-19T08:00:00.000Z', lastSeenAt: '2026-11-19T08:40:00.000Z', appVersion: '1.9.0', protocol: 6, capabilities: ['shell', 'jobs', 'terminal'], facts: null, settings: { mode: 'ask', unattended: false, allowedPrograms: [], allowedFolders: [], screenAlways: false, screenGrants: [], coworkers: [], askAlways: [], mcpLaunches: [] }, runningJobs: 1 }
const job: RemoteJob = { id: 'job-1', command: 'render.sh --all', label: 'Render', cwd: '/home/ada', state: 'running', exitCode: null, startedAt: '2026-11-19T08:30:00.000Z', endedAt: null }

const engineRefuses = async (status: number) => {
    const { EngineRequestError } = await import('@/lib/engine/client')
    return new EngineRequestError('refused', status, { method: 'GET', path: '/x', body: null })
}

describe('a computer of the workspace, from the phone', { timeout: 30_000 }, () => {
    beforeEach(() => {
        vi.clearAllMocks()
        state.db = fakeSupabase(
            tableResolver({
                engine_pool: [{ engine_host: 'box-001.internal', engine_api_key: 'key', host_id: 'host-01', box_index: 1, claimed_by_workspace_id: 7 }],
                remote_computers: [{ id: STUDIO, workspace_id: 7, name: 'Studio PC', handle: 'studio-pc', os: 'win', arch: 'x64', hostname: 'STUDIO', app_version: '1.9.0', linked_by: 'user-ada', last_seen_at: null, revoked_at: null, created_at: '2026-11-03T10:00:00.000Z' }],
            })
        )
        state.ctx = contractContext(state.db)
        remote.listRemoteComputers.mockResolvedValue([studioView])
        remote.getRemoteJobLogs.mockResolvedValue({ job, output: 'frame 12/240\n', truncated: false })
        remote.stopRemoteJob.mockResolvedValue({ ...job, state: 'stopped' })
    })

    const list = async (query?: { machine: '1' }) => {
        const { GET } = await import('@/app/api/v1/computers/route')
        return expectContract(mobileApi.listComputers, await callRoute(GET, mobileApi.listComputers, { query }))
    }
    const readJob = async (computer = 'studio-pc') => {
        const { GET } = await import('@/app/api/v1/computer-jobs/[id]/route')
        return expectContract(mobileApi.getComputerJob, await callRoute(GET, mobileApi.getComputerJob, { params: { id: 'job-1' }, query: { computer } }))
    }

    it('says where a terminal opens, and asks the machine only when told to', async () => {
        expect(await list()).toMatchObject({ computers: [{ handle: 'studio-pc', terminal: true }] })
        expect(engine.supportsTerminal).not.toHaveBeenCalled()
        expect(await list({ machine: '1' })).toMatchObject({ machineTerminal: true })
    })

    it('offers neither to a member who linked nothing', async () => {
        state.ctx = contractContext(state.db!, { role: 'member', userId: 'user-bob' })
        expect(await list({ machine: '1' })).toMatchObject({ computers: [{ handle: 'studio-pc', terminal: false }], machineTerminal: false })
    })

    it('follows a job, through a computer that goes offline and one that forgot it', async () => {
        expect(await readJob()).toEqual({ job: { state: 'running', startedAt: job.startedAt, endedAt: null }, output: 'frame 12/240\n', gone: false })
        remote.getRemoteJobLogs.mockRejectedValueOnce(await engineRefuses(409))
        expect(await readJob()).toEqual({ job: null, output: '', gone: false })
        remote.getRemoteJobLogs.mockRejectedValueOnce(await engineRefuses(404))
        expect(await readJob()).toEqual({ job: null, output: '', gone: true })
        expect(await readJob('removed-pc')).toEqual({ job: null, output: '', gone: true })
    })

    it('stops a job', async () => {
        const { DELETE } = await import('@/app/api/v1/computer-jobs/[id]/route')
        await expectContract(mobileApi.stopComputerJob, await callRoute(DELETE, mobileApi.stopComputerJob, { params: { id: 'job-1' }, query: { computer: 'studio-pc' } }))
        expect(remote.stopRemoteJob).toHaveBeenCalledWith(expect.anything(), STUDIO, 'job-1')
    })

    it('hands over the socket of one terminal, and tells a refusal that lasts from one that may pass', async () => {
        const { POST } = await import('@/app/api/v1/terminal/route')
        const open = () => callRoute(POST, mobileApi.openTerminal, { body: { kind: 'computer', computerId: STUDIO, jobId: 'job-1' } })
        openTerminalAction.mockResolvedValueOnce({ ok: true, socketUrl: 'wss://host.test/box/1/desktop/ws?ticket=a.b' })
        expect(await expectContract(mobileApi.openTerminal, await open())).toEqual({ socketUrl: 'wss://host.test/box/1/desktop/ws?ticket=a.b' })
        expect(openTerminalAction).toHaveBeenCalledWith({ kind: 'computer', computerId: STUDIO, jobId: 'job-1' })
        openTerminalAction.mockResolvedValueOnce({ ...failure('terminalNotAllowed'), denied: 'forbidden' })
        expect(await expectContract(mobileApi.openTerminal, await open(), 403)).toMatchObject({ code: 'terminalNotAllowed' })
        openTerminalAction.mockResolvedValueOnce(failure('terminalUnreachable'))
        expect(await expectContract(mobileApi.openTerminal, await open(), 503)).toMatchObject({ code: 'terminalUnreachable' })
    })
})
