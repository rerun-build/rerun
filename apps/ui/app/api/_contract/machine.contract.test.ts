import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { CONTRACT_WORKSPACE, callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The banner of the mobile Home: what the machine of the workspace has left, read as the app reads it.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, health: null as unknown, reading: null as unknown, pressure: null as unknown, transition: null as unknown, backup: null as unknown, update: null as unknown, started: [] as number[], starts: true, restart: null as 'waiting' | 'starting' | null, asked: [] as unknown[] }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@rerun/cloud/engines', () => ({
    readMachine: async () => state.reading,
    readMachineBackup: async () => state.backup,
    readMachinePressure: async () => state.pressure,
    readMachineTransition: async () => state.transition,
    readMachineUpdate: async () => state.update,
    requestWorkspaceWake: async () => {},
    readMachineRestart: async () => state.restart,
    requestMachineRestart: async (workspaceId: number, mode: string) => {
        state.asked.push([workspaceId, mode])
        return state.starts ? 'waiting' : null
    },
    cancelMachineRestart: async (workspaceId: number) => {
        state.asked.push([workspaceId, 'cancel'])
    },
    requestMachineUpdate: async (workspaceId: number) => {
        state.started.push(workspaceId)
        return state.starts
    },
}))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: async () => ({ conn: { baseUrl: 'http://engine.test', apiKey: 'k' } }) }))
vi.mock('@/lib/engine/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/client')>()),
    getEngineHealth: async () => {
        if (state.health instanceof Error) throw state.health
        return state.health
    },
}))

const resources = (memory: 'ok' | 'full') => ({
    sampledAt: '2026-11-30T12:00:00.000Z',
    isolated: true,
    memory: { state: memory, usedMb: 6700, limitMb: 6912, availableMb: 300, pressure: 30, oomKills: 1 },
    cpu: { state: 'ok', pressure: 10 },
    disk: { state: 'ok', freeMb: 9000, totalMb: 19000 },
    top: [],
})

describe('the machine banner of the mobile app', () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver({}))
        state.ctx = contractContext(state.db)
        state.reading = { size: 'small', diskGib: 20, usedDiskGib: 9 }
        state.pressure = null
        state.transition = null
        state.backup = null
        state.update = null
        state.started = []
        state.starts = true
        state.restart = null
        state.asked = []
        state.health = { status: 'ok', activeAgents: 1, capabilities: [], resources: resources('ok') }
    })

    it('says nothing while the machine has room, and gives its line for the settings', async () => {
        state.reading = { size: 'small', diskGib: 20, usedDiskGib: 9, usage: { usedMemoryGib: 2, memoryGib: 8, cpuShare: 0.3, vcpus: 2 } }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({
            alert: null,
            transition: null,
            backup: null,
            machine: { mood: 'running', size: 'small', diskGib: 20, usedDiskGib: 9, usage: { usedMemoryGib: 2, memoryGib: 8, cpuShare: 0.3, vcpus: 2 } },
            update: null,
            restart: { waiting: false, working: false },
        })
    })

    it('reads a machine without a plan or a host as no line at all', async () => {
        state.reading = null
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
    })

    it('names a full memory with what the coworkers share', async () => {
        state.health = { status: 'ok', activeAgents: 1, capabilities: [], resources: resources('full') }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({
            transition: null,
            backup: null,
            alert: { kind: 'memory', diskLevel: null, diskUsedGib: null, diskGib: null, memoryLimitGb: 6.8 },
            machine: { mood: 'full', size: 'small', diskGib: 20, usedDiskGib: 9, usage: null },
            update: null,
            restart: { waiting: false, working: false },
        })
    })

    it('names a disk filling up, and a silent machine its host sees saturated', async () => {
        state.reading = { size: 'small', diskGib: 20, usedDiskGib: 18.5 }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({
            transition: null,
            backup: null,
            alert: { kind: 'disk', diskLevel: 'full', diskUsedGib: 18.5, diskGib: 20, memoryLimitGb: null },
            machine: { mood: 'full', size: 'small', diskGib: 20, usedDiskGib: 18.5, usage: null },
            update: null,
            restart: { waiting: false, working: false },
        })

        state.health = new Error('timeout')
        state.pressure = { sampledAt: new Date().toISOString(), memAvailableMb: 1500, memoryPressure: 3, cpuPressure: 97, load1: 30 }
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ alert: { kind: 'saturated' } })
    })

    it('says nothing of a machine that was powered off, without asking it', async () => {
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, boxes_disabled_at: '2026-11-29T08:00:00.000Z' } })
        state.reading = { size: 'small', diskGib: 20, usedDiskGib: 18.5 }
        state.health = new Error('must not be asked')
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({ alert: null, transition: null, machine: null })
    })

    it('says what stopped a silent machine its host does not see saturated', async () => {
        state.health = new Error('timeout')
        state.transition = { kind: 'updating', startedAt: new Date(Date.now() - 60_000).toISOString(), expectedMs: 4 * 60_000 }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ alert: null, transition: { kind: 'updating', minutesLeft: expect.closeTo(3, 1) }, machine: { mood: 'updating' } })
    })

    it('says a backup runs while the machine answers, then that it is done', async () => {
        const { GET } = await import('@/app/api/v1/machine/route')
        const startedAt = new Date(Date.now() - 60_000).toISOString()
        state.backup = { done: false, startedAt, expectedMs: 4 * 60_000 }
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ transition: null, backup: { done: false, minutesLeft: expect.closeTo(3, 1) }, machine: { mood: 'running' } })
        state.backup = { done: true, startedAt, expectedMs: null }
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ transition: null, backup: { done: true, minutesLeft: null, progress: null } })
    })

    it('says an archived machine waits for its plan, and comes back once the workspace pays again', async () => {
        state.health = new Error('must not be asked')
        const { GET } = await import('@/app/api/v1/machine/route')
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, boxes_archived_at: '2026-11-29T08:00:00.000Z', subscription_status: 'canceled' } })
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({ alert: null, transition: { kind: 'archived', minutesLeft: null, progress: null }, machine: null })
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, boxes_archived_at: '2026-11-29T08:00:00.000Z', subscription_status: 'active' } })
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({ alert: null, transition: { kind: 'restoring', minutesLeft: null, progress: null }, machine: null })
    })

    it('says a newer engine is ready for the machine', async () => {
        state.update = { state: 'available', version: 'bbb2222' }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ update: { state: 'available', version: 'bbb2222' } })
    })

    it('lets whoever manages the machine update it, and says when the update could not start', async () => {
        const { POST } = await import('@/app/api/v1/machine/update/route')
        await expectContract(mobileApi.updateMachine, await callRoute(POST, mobileApi.updateMachine))
        expect(state.started).toEqual([state.ctx!.workspace.id])

        state.starts = false
        await expectContract(mobileApi.updateMachine, await callRoute(POST, mobileApi.updateMachine), 409)

        state.started = []
        state.ctx = contractContext(state.db!, { role: 'member' })
        await expectContract(mobileApi.updateMachine, await callRoute(POST, mobileApi.updateMachine), 403)
        expect(state.started).toEqual([])
    })

    it('says a restart waits for the work in progress, for whoever manages the machine to change', async () => {
        state.restart = 'waiting'
        state.health = { status: 'ok', activeAgents: 1, activeRuns: 1, capabilities: [], resources: resources('ok') }
        const { GET } = await import('@/app/api/v1/machine/route')
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toMatchObject({ transition: null, restart: { waiting: true, working: true } })
    })

    it('restarts the machine and cancels a wait, and says when it cannot restart now', async () => {
        const { POST, DELETE } = await import('@/app/api/v1/machine/restart/route')
        const restart = () => callRoute(POST, mobileApi.restartMachine, { body: { mode: 'idle' } })
        const id = state.ctx!.workspace.id
        await expectContract(mobileApi.restartMachine, await restart())
        await expectContract(mobileApi.cancelMachineRestart, await callRoute(DELETE, mobileApi.cancelMachineRestart))
        expect(state.asked).toEqual([[id, 'idle'], [id, 'cancel']])

        state.starts = false
        await expectContract(mobileApi.restartMachine, await restart(), 409)
        state.starts = true
        state.asked = []
        state.db = fakeSupabase(tableResolver({ workspace_archives: [{ id: 'a1', workspace_id: id, status: 'archiving' }] }))
        state.ctx = contractContext(state.db)
        await expectContract(mobileApi.restartMachine, await restart(), 409)

        state.ctx = contractContext(state.db, { role: 'member' })
        await expectContract(mobileApi.restartMachine, await restart(), 403)
        await expectContract(mobileApi.cancelMachineRestart, await callRoute(DELETE, mobileApi.cancelMachineRestart), 403)
        expect(state.asked).toEqual([])
    })

    it('gives the welcome of a workspace asleep its stage, beside what the older builds read', async () => {
        const { GET } = await import('@/app/api/v1/machine/route')
        state.db = fakeSupabase(tableResolver({ workspaces: [{ id: CONTRACT_WORKSPACE.id, asleep_at: '2026-11-29T08:00:00.000Z' }] }))
        state.ctx = contractContext(state.db, { workspace: { ...CONTRACT_WORKSPACE, asleep_at: '2026-11-29T08:00:00.000Z', boxes_archived_at: '2026-11-29T08:05:00.000Z', subscription_status: 'active' } })
        expect(await expectContract(mobileApi.getMachineHealth, await callRoute(GET, mobileApi.getMachineHealth))).toEqual({ alert: null, transition: { kind: 'restoring', minutesLeft: null, progress: null }, welcome: 'machine', machine: null })
    })
})
