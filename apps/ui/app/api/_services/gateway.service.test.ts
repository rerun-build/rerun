import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ selectMany: vi.fn(), selectMaybeSingle: vi.fn(), spaceAccessMap: vi.fn(), findWorkspaceEngine: vi.fn(), getMachineResources: vi.fn(), readMachineBackup: vi.fn(), readMachinePressure: vi.fn(), readMachineRestart: vi.fn(), readMachineTransition: vi.fn(), readMachineUpdate: vi.fn(), requestMachineUpdate: vi.fn(), getEngineHealth: vi.fn() }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: mocks.selectMany, selectMaybeSingle: mocks.selectMaybeSingle }))
vi.mock('@/app/api/_auth/access', () => ({ spaceAccessMap: mocks.spaceAccessMap }))
vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: mocks.findWorkspaceEngine }))
vi.mock('@rerun/cloud/engines', () => ({ readMachineBackup: mocks.readMachineBackup, readMachinePressure: mocks.readMachinePressure, readMachineRestart: mocks.readMachineRestart, readMachineTransition: mocks.readMachineTransition, readMachineUpdate: mocks.readMachineUpdate, requestMachineUpdate: mocks.requestMachineUpdate }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), getMachineResources: mocks.getMachineResources, getEngineHealth: mocks.getEngineHealth }))

const { checkAllAgentsHealth, forgetEngineReading, startMachineUpdate } = await import('./gateway.service')

const member = { kind: 'user' as const, userId: 'u2', workspaceId: 1, role: 'member' as const, boxScope: 'all' as const }

describe('checkAllAgentsHealth', () => {
    beforeEach(() => {
        mocks.selectMany.mockResolvedValue({ data: [{ id: 'seen', engine_agent_id: 'e1', space_id: 'open' }, { id: 'hidden', engine_agent_id: 'e2', space_id: 'closed' }], error: null })
        mocks.selectMaybeSingle.mockResolvedValue({ data: { boxes_disabled_at: null, boxes_archived_at: null }, error: null })
        mocks.spaceAccessMap.mockResolvedValue(
            new Map([
                ['open', 'use'],
                ['closed', 'none'],
                ['managed', 'manage'],
            ])
        )
        mocks.findWorkspaceEngine.mockResolvedValue(null)
        mocks.readMachineTransition.mockReset().mockResolvedValue(null)
        mocks.readMachineBackup.mockReset().mockResolvedValue(null)
        mocks.readMachinePressure.mockReset().mockResolvedValue(null)
        mocks.readMachineUpdate.mockReset().mockResolvedValue(null)
        mocks.readMachineRestart.mockReset().mockResolvedValue(null)
        mocks.getEngineHealth.mockReset().mockResolvedValue({ status: 'ok', activeAgents: 0, activeRuns: 0, capabilities: [] })
    })

    it('answers only for the coworkers of the Boxes the caller reaches, and names those Boxes', async () => {
        await expect(checkAllAgentsHealth(member)).resolves.toEqual({ statuses: { seen: 'offline' }, links: [], spaceIds: ['open', 'managed'], machine: { resources: null, saturated: false, transition: null, backup: null, update: null, restart: null, foremanWorking: false } })
    })

    it('still names the Boxes and reads the machine when no Box the caller reaches holds a coworker', async () => {
        mocks.selectMany.mockResolvedValue({ data: [{ id: 'hidden', engine_agent_id: 'e2', space_id: 'closed' }], error: null })
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-empty.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.readMachineRestart.mockResolvedValueOnce('waiting')
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [] }))))
        const machine = { resources: null, saturated: false, transition: null, backup: null, update: null, foremanWorking: false }
        await expect(checkAllAgentsHealth(member)).resolves.toEqual({ statuses: {}, links: [], spaceIds: ['open', 'managed'], machine: { ...machine, restart: 'waiting' } })
        await forgetEngineReading(1)
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { ...machine, restart: null } })
        vi.unstubAllGlobals()
    })

    it.each(['boxes_disabled_at', 'boxes_archived_at'])('asks nothing of a machine that is off or archived (%s)', async column => {
        mocks.selectMaybeSingle.mockResolvedValue({ data: { boxes_disabled_at: null, boxes_archived_at: null, [column]: '2026-12-30T00:00:00Z' }, error: null })
        mocks.findWorkspaceEngine.mockClear()
        await expect(checkAllAgentsHealth(member)).resolves.toEqual({ statuses: { seen: 'offline' }, links: [], spaceIds: ['open', 'managed'] })
        expect(mocks.findWorkspaceEngine).not.toHaveBeenCalled()
    })

    it('hands on what the machine has left, its heaviest coworkers named by their hub id, without those of a Box the caller does not reach', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-1.test', apiKey: 'k' } })
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle' }] }))))
        const resources = { sampledAt: '2026-11-30T12:00:00Z', isolated: true, memory: { state: 'full', usedMb: 6700, limitMb: 6912, availableMb: 300, pressure: 40, oomKills: 1 }, cpu: { state: 'ok', pressure: 5 }, disk: { state: 'ok', freeMb: 9000, totalMb: 19000 }, top: [{ agentId: 'e2', memoryMb: 4100, processes: 12, browserProcesses: 9 }, { agentId: 'e1', memoryMb: 3200, processes: 9, browserProcesses: 7 }] }
        mocks.getMachineResources.mockResolvedValue(resources)
        const result = await checkAllAgentsHealth(member)
        expect(result.machine).toEqual({ resources: { ...resources, top: [{ ...resources.top[1], agentId: 'seen' }] }, saturated: false, transition: null, backup: null, update: null, restart: null, foremanWorking: false })
        expect(mocks.readMachinePressure).not.toHaveBeenCalled()
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
        vi.unstubAllGlobals()
    })

    it('reads the host of a machine whose engine does not answer, and says it is saturated when the VM is loaded', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-2.test', apiKey: 'k' } })
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timeout') }))
        mocks.getMachineResources.mockRejectedValue(new Error('timeout'))
        mocks.readMachinePressure.mockResolvedValue({ sampledAt: new Date().toISOString(), memAvailableMb: 1800, memoryPressure: 5, cpuPressure: 97, load1: 28 })
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'offline' }, machine: { resources: null, saturated: true, transition: null } })
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
        mocks.readMachinePressure.mockResolvedValue({ sampledAt: new Date(Date.now() - 10 * 60_000).toISOString(), memAvailableMb: 1800, memoryPressure: 5, cpuPressure: 97, load1: 28 })
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { saturated: false } })
        vi.unstubAllGlobals()
    })

    it('says what stopped a silent machine that is not saturated, and when it comes back', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-3.test', apiKey: 'k' } })
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timeout') }))
        mocks.getMachineResources.mockRejectedValue(new Error('timeout'))
        mocks.readMachinePressure.mockResolvedValue(null)
        mocks.readMachineTransition.mockResolvedValue({ kind: 'updating', startedAt: new Date(Date.now() - 3 * 60_000).toISOString(), expectedMs: 9 * 60_000 })
        const result = await checkAllAgentsHealth(member)
        expect(result.machine?.transition).toMatchObject({ kind: 'updating', progress: expect.closeTo(1 / 3, 2) })
        expect(result.machine?.transition?.minutesLeft).toBeCloseTo(6, 1)
        mocks.readMachineTransition.mockResolvedValue(null)
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { saturated: false, transition: null } })
        vi.unstubAllGlobals()
    })

    it('says a backup runs while the engine keeps answering, without anything away', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-backup.test', apiKey: 'k' } })
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle' }] }))))
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.readMachineBackup.mockResolvedValueOnce({ done: false, startedAt: new Date(Date.now() - 3 * 60_000).toISOString(), expectedMs: 9 * 60_000 })
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'idle' }, machine: { transition: null, backup: { done: false, minutesLeft: expect.closeTo(6, 1), progress: expect.closeTo(1 / 3, 2) } } })
        vi.unstubAllGlobals()
    })

    it('holds for a while that no backup runs, and reads a running or failed one again each time', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-no-backup.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [] }))))
        const readsAfter = async (ms: number) => {
            vi.setSystemTime(Date.now() + ms)
            await checkAllAgentsHealth(member)
            return mocks.readMachineBackup.mock.calls.length
        }
        expect(await readsAfter(0)).toBe(1)
        expect(await readsAfter(10_000)).toBe(1)
        mocks.readMachineBackup.mockResolvedValue({ done: false, startedAt: new Date().toISOString(), expectedMs: null })
        expect(await readsAfter(20_000)).toBe(2)
        expect(await readsAfter(10_000)).toBe(3)
        mocks.readMachineBackup.mockRejectedValue(new Error('away'))
        expect(await readsAfter(10_000)).toBe(4)
        expect(await readsAfter(10_000)).toBe(5)
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })

    it('reads the machine once for every member who polls within a few seconds, and filters it for each', async () => {
        const conn = { baseUrl: 'http://engine-shared.test', apiKey: 'k' }
        mocks.findWorkspaceEngine.mockResolvedValue({ conn })
        mocks.getMachineResources.mockResolvedValue(null)
        const fetch = vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'busy', calledBy: 'e2' }, { id: 'e2', status: 'busy', calledBy: null }] })))
        vi.stubGlobal('fetch', fetch)
        const admin = { ...member, userId: 'u1', role: 'admin' as const }
        mocks.spaceAccessMap.mockResolvedValueOnce(new Map([['open', 'use'], ['closed', 'manage']]))
        const seenByAdmin = await checkAllAgentsHealth(admin)
        const seenByMember = await checkAllAgentsHealth(member)
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(seenByAdmin).toMatchObject({ statuses: { seen: 'working', hidden: 'working' }, links: [{ source: 'hidden', target: 'seen' }] })
        // The member does not reach the Box of the caller: neither it nor the link shows.
        expect(seenByMember).toMatchObject({ statuses: { seen: 'working' }, links: [] })
        expect(seenByMember.statuses).not.toHaveProperty('hidden')
        vi.unstubAllGlobals()
    })

    it('says a newer engine is ready, from the commit the engine runs, read once for everyone who polls', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-behind.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [], commit: 'aaa1111' })
        mocks.readMachineUpdate.mockResolvedValue({ state: 'available', version: 'bbb2222' })
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle', calledBy: null }] }))))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { update: { state: 'available', version: 'bbb2222' } } })
        await checkAllAgentsHealth({ ...member, userId: 'u3' })
        expect(mocks.readMachineUpdate.mock.calls).toEqual([[1, 'aaa1111']])
        vi.unstubAllGlobals()
    })

    it('keeps the rest of the board when the update cannot be read', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-unread.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.readMachineUpdate.mockRejectedValue(new Error('database away'))
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle', calledBy: null }] }))))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'idle' }, machine: { update: null } })
        vi.unstubAllGlobals()
    })

    it('starts the update from the commit the engine runs now, and the next poll no longer offers it', async () => {
        await expect(startMachineUpdate(1)).resolves.toBe(false)
        expect(mocks.requestMachineUpdate).not.toHaveBeenCalled()

        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-updating.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [], commit: 'aaa1111' })
        mocks.readMachineUpdate.mockResolvedValueOnce({ state: 'available', version: 'bbb2222' }).mockResolvedValueOnce({ state: 'waiting', version: 'bbb2222' })
        mocks.requestMachineUpdate.mockResolvedValue(true)
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle', calledBy: null }] }))))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { update: { state: 'available' } } })
        await expect(startMachineUpdate(1)).resolves.toBe(true)
        expect(mocks.requestMachineUpdate).toHaveBeenCalledWith(1, 'aaa1111')
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { update: { state: 'waiting' } } })
        vi.unstubAllGlobals()
    })

    it('says a restart waits, whom it waits for, then that the machine restarts while the engine still answers', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-restarting.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        mocks.readMachineTransition.mockClear()
        mocks.readMachineRestart.mockResolvedValueOnce('waiting').mockResolvedValueOnce('starting')
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle', calledBy: null }] }))))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { restart: 'waiting', transition: null } })
        await forgetEngineReading(1)
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ machine: { restart: 'starting', transition: { kind: 'restarting', minutesLeft: null, progress: null } } })
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
        vi.unstubAllGlobals()
    })

    it('reads the Chief of Staff at work from its runs, only while the machine has some', async () => {
        const run = { id: 'r1', agentId: 'foreman', sessionId: 's1', status: 'running', stepCount: 0, usageJson: null, provider: null, model: null, triggerSource: null, triggerSlug: null, costMicros: null, inputTokens: null, outputTokens: null, cachedInputTokens: null, reasoningTokens: null, totalTokens: null, startedAt: '2026-12-30T12:00:00Z', finishedAt: null, error: null }
        let runs = () => new Response(JSON.stringify({ runs: [run] }))
        const fetch = vi.fn(async (url: string) => (url.includes('/agents/foreman/runs') ? runs() : new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'idle', calledBy: null }] }))))
        vi.stubGlobal('fetch', fetch)
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-foreman.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        const read = async () => {
            await forgetEngineReading(1)
            fetch.mockClear()
            return (await checkAllAgentsHealth(member)).machine?.foremanWorking
        }
        const asked = () => fetch.mock.calls.some(([url]) => url.includes('/runs'))

        await expect(read()).resolves.toBe(false)
        expect(asked()).toBe(false)
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 1, activeRuns: 1, capabilities: [] })
        await expect(read()).resolves.toBe(true)
        runs = () => new Response(JSON.stringify({ runs: [{ ...run, status: 'done' }] }))
        await expect(read()).resolves.toBe(false)
        runs = () => new Response('{}', { status: 500 })
        await expect(read()).resolves.toBe(false)
        mocks.getEngineHealth.mockRejectedValue(new Error('timeout'))
        await expect(read()).resolves.toBe(false)
        expect(asked()).toBe(false)
        vi.unstubAllGlobals()
    })

    it('asks an engine that does not name the caller for the run, as before', async () => {
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-older.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        const fetch = vi.fn(async (url: string) => {
            if (url.endsWith('/agents')) return new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'busy' }] }))
            if (url.includes('/runs')) return new Response(JSON.stringify({ runs: [] }))
            return new Response('{}')
        })
        vi.stubGlobal('fetch', fetch)
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'working' }, links: [] })
        expect(fetch.mock.calls.some(([url]) => String(url).includes('/runs'))).toBe(true)
        vi.unstubAllGlobals()
    })

    it('shows a machine slow to answer as it last answered, for a while, rather than off', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        mocks.findWorkspaceEngine.mockResolvedValue({ conn: { baseUrl: 'http://engine-slow.test', apiKey: 'k' } })
        mocks.getMachineResources.mockResolvedValue(null)
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [{ id: 'e1', status: 'busy', calledBy: null }] }))))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'working' } })
        vi.setSystemTime(Date.now() + 10_000)
        vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }) }))
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'working' } })
        vi.setSystemTime(Date.now() + 120_000)
        await expect(checkAllAgentsHealth(member)).resolves.toMatchObject({ statuses: { seen: 'offline' } })
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })
})
