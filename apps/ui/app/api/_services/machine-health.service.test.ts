import { EventEmitter } from 'node:events'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EngineUnreachableError } from '@/lib/engine/client/errors'

const mocks = vi.hoisted(() => ({ connect: vi.fn(), findWorkspaceEngine: vi.fn(), getEngineHealth: vi.fn(), readMachine: vi.fn(), readMachineBackup: vi.fn(), readMachinePressure: vi.fn(), readMachineRestart: vi.fn(), readMachineTransition: vi.fn(), readMachineUpdate: vi.fn(), readRestoreStage: vi.fn() }))

vi.mock('node:net', () => ({ connect: mocks.connect }))

vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: mocks.findWorkspaceEngine }))
vi.mock('./workspace-restore.service', () => ({ readRestoreStage: mocks.readRestoreStage }))
vi.mock('@/lib/engine/client', () => ({ getEngineHealth: mocks.getEngineHealth }))
vi.mock('@rerun/cloud/engines', () => ({ readMachine: mocks.readMachine, readMachineBackup: mocks.readMachineBackup, readMachinePressure: mocks.readMachinePressure, readMachineRestart: mocks.readMachineRestart, readMachineTransition: mocks.readMachineTransition, readMachineUpdate: mocks.readMachineUpdate }))
vi.mock('@rerun/cloud/billing', () => ({ isMachineEntitled: () => true, isPausedAt: () => false }))

const { readMachineHealthView } = await import('./machine-health.service')

type Ctx = Parameters<typeof readMachineHealthView>[0]
let nextWorkspaceId = 1
const newCtx = (): Ctx => ({ workspace: { id: nextWorkspaceId++, boxes_archived_at: null, boxes_disabled_at: null } as unknown as Ctx['workspace'] })
let ctx: Ctx

// What the VM does with a TCP connection: its kernel accepts it, the stopped engine refuses it, or the
// stopped VM never answers.
type Probe = 'accepts' | 'refuses' | 'drops'
function socketThat(probe: Probe) {
    const socket = Object.assign(new EventEmitter(), { destroy: vi.fn() })
    queueMicrotask(() => {
        if (probe === 'accepts') socket.emit('connect')
        else if (probe === 'drops') socket.emit('timeout')
        else socket.emit('error', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }))
    })
    return socket
}
const probeAnswers = (probe: Probe) => mocks.connect.mockImplementation(() => socketThat(probe))

const timedOut = () => new EngineUnreachableError(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
const refused = () => new EngineUnreachableError(new TypeError('fetch failed'))
const hostSample = (ageMs: number) => ({ sampledAt: new Date(Date.now() - ageMs).toISOString(), memAvailableMb: 13_000, memoryPressure: 0, cpuPressure: 0, load1: 0.5 })

describe('readMachineHealthView', () => {
    beforeEach(() => {
        ctx = newCtx()
        probeAnswers('accepts')
        mocks.findWorkspaceEngine.mockReset().mockResolvedValue({ instanceId: 'pool-1', conn: { baseUrl: 'http://engine', apiKey: 'k', workspaceId: 1 }, managed: true })
        mocks.connect.mockClear()
        mocks.getEngineHealth.mockReset()
        mocks.readMachine.mockReset().mockResolvedValue(null)
        mocks.readMachineBackup.mockReset().mockResolvedValue(null)
        mocks.readMachinePressure.mockReset().mockResolvedValue(hostSample(30_000))
        mocks.readMachineTransition.mockReset().mockResolvedValue({ kind: 'restarting', startedAt: null, expectedMs: null })
        mocks.readMachineUpdate.mockReset().mockResolvedValue(null)
        mocks.readMachineRestart.mockReset().mockResolvedValue(null)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('welcomes back whoever opens a workspace asleep, and says it is restoring to the builds before the welcome', async () => {
        mocks.readRestoreStage.mockResolvedValue('data')
        const asleep = { workspace: { ...ctx.workspace, asleep_at: '2026-12-01T00:00:00Z' } }
        await expect(readMachineHealthView(asleep)).resolves.toEqual({ alert: null, transition: { kind: 'restoring', minutesLeft: null, progress: null }, welcome: 'data', machine: null })
        expect(mocks.readRestoreStage).toHaveBeenCalledWith(ctx.workspace.id)
        expect(mocks.findWorkspaceEngine).not.toHaveBeenCalled()
    })

    it('says nothing is away while a heavy read holds the engine on a VM that takes its connections', async () => {
        mocks.getEngineHealth.mockRejectedValue(timedOut())
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
        expect(mocks.connect).toHaveBeenCalledWith(expect.objectContaining({ host: 'engine', port: 80 }))
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
    })

    it('says the timeout of the body read is the same busy engine', async () => {
        mocks.getEngineHealth.mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
    })

    it('says the machine restarts when its engine refuses the connection', async () => {
        mocks.getEngineHealth.mockRejectedValue(refused())
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: { kind: 'restarting', minutesLeft: null, progress: null }, backup: null, machine: null, update: null, restart: null })
    })

    it('says the machine restarts when its VM stopped seconds ago, though its host still saw it run', async () => {
        mocks.getEngineHealth.mockRejectedValue(timedOut())
        mocks.readMachinePressure.mockResolvedValue(hostSample(30_000))
        probeAnswers('drops')
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: { kind: 'restarting' } })
    })

    it('says the machine restarts when its engine times out and then refuses the connection', async () => {
        mocks.getEngineHealth.mockRejectedValue(timedOut())
        probeAnswers('refuses')
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: { kind: 'restarting' } })
    })

    it('says the machine restarts once its engine has been held for more than a minute', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        mocks.getEngineHealth.mockRejectedValue(timedOut())
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
        vi.advanceTimersByTime(50_000)
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
        vi.advanceTimersByTime(20_000)
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: { kind: 'restarting' } })
    })

    it('counts a new silence from zero once the engine answered again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        mocks.getEngineHealth.mockRejectedValue(timedOut())
        await readMachineHealthView(ctx)
        vi.advanceTimersByTime(50_000)
        mocks.getEngineHealth.mockResolvedValueOnce({ status: 'ok', activeAgents: 0, capabilities: [] })
        await readMachineHealthView(ctx)
        vi.advanceTimersByTime(50_000)
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
    })

    it('says a backup runs, its engine answering or not, and nothing is away for it', async () => {
        mocks.readMachineBackup.mockResolvedValue({ done: false, startedAt: new Date(Date.now() - 60_000).toISOString(), expectedMs: 4 * 60_000 })
        const backup = { done: false, minutesLeft: expect.closeTo(3, 1), progress: expect.closeTo(0.25, 2) }
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [] })
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ alert: null, transition: null, backup })
        mocks.getEngineHealth.mockRejectedValue(refused())
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: { kind: 'restarting' }, backup })
    })

    it('keeps the rest of the machine when its backups cannot be read', async () => {
        mocks.readMachineBackup.mockRejectedValue(new Error('database away'))
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [] })
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: null, backup: null })
    })

    it('says a machine someone restarts is away while its engine still answers', async () => {
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [] })
        mocks.readMachineRestart.mockResolvedValue('starting')
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: { kind: 'restarting' } })
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
    })

    it('says a restart waits, and whether something runs on the machine', async () => {
        mocks.readMachine.mockResolvedValue({ size: 'small', diskGib: 20, usedDiskGib: 9 })
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 1, activeRuns: 1, capabilities: [] })
        mocks.readMachineRestart.mockResolvedValue('waiting')
        await expect(readMachineHealthView(ctx)).resolves.toMatchObject({ transition: null, restart: { waiting: true, working: true } })
    })

    it('reads nothing from the host while the engine answers', async () => {
        mocks.getEngineHealth.mockResolvedValue({ status: 'ok', activeAgents: 0, capabilities: [] })
        await expect(readMachineHealthView(ctx)).resolves.toEqual({ alert: null, transition: null, backup: null, machine: null, update: null, restart: null })
        expect(mocks.readMachinePressure).not.toHaveBeenCalled()
        expect(mocks.connect).not.toHaveBeenCalled()
        expect(mocks.readMachineTransition).not.toHaveBeenCalled()
    })
})
