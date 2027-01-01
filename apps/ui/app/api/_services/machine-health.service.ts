import 'server-only'
import { connect } from 'node:net'

import { diskAlertLevel, engineHasWork, isMachineSaturated, machineMood, type MachineHealthView, type MachineReading, type MachineResources, type MachineTransitionView } from '@rerun/contracts'
import { isMachineEntitled, isPausedAt } from '@rerun/cloud/billing'
import { readMachine, readMachineBackup, readMachinePressure, readMachineRestart, readMachineTransition, readMachineUpdate } from '@rerun/cloud/engines'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { readRestoreStage } from '@/app/api/_services/workspace-restore.service'
import { getEngineHealth } from '@/lib/engine/client'
import { pickMachineAlert } from '@/lib/machine/machine-alert'
import { RESTARTING, UNKNOWN_TIME, backupView, transitionView } from '@/lib/machine/machine-transition'

const PROBE_TIMEOUT_MS = 2000
// As long as the board shows a slow engine as it last answered: past it, a silent engine is away.
const BUSY_AT_MOST_MS = 60_000

// When each workspace's engine went silent, forgotten as soon as it answers. Kept by this hub
// process: another one counts from its own first silent read.
const silentSince = new Map<number, number>()

// A read that ran out of time, rather than one the machine refused: the timeout is wrapped in an
// `EngineUnreachableError` when it cut the request, and thrown as it is when it cut the body.
function isTimeout(err: unknown): boolean {
    const cause = err instanceof Error ? err.cause : undefined
    return (err instanceof Error && err.name === 'TimeoutError') || (cause instanceof Error && cause.name === 'TimeoutError')
}

// A stopped VM drops the connection (the host forwards to an address nobody holds) and a stopped
// engine refuses it, while the kernel of a running VM accepts it for an engine whose thread is held.
function acceptsConnections(baseUrl: string): Promise<boolean> {
    let url: URL
    try {
        url = new URL(baseUrl)
    } catch {
        return Promise.resolve(false)
    }
    const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
    return new Promise(resolve => {
        const socket = connect({ host: url.hostname.replace(/^\[|\]$/g, ''), port, timeout: PROBE_TIMEOUT_MS })
        const settle = (accepted: boolean) => {
            socket.destroy()
            resolve(accepted)
        }
        socket.once('connect', () => settle(true))
        socket.once('timeout', () => settle(false))
        socket.once('error', () => settle(false))
    })
}

// An engine too slow to answer on a VM that still takes its connections is busy with a heavy read, not
// restarting, for as long as the board would show it as it last answered.
async function isBusy(workspaceId: number, baseUrl: string): Promise<boolean> {
    const since = silentSince.get(workspaceId) ?? Date.now()
    return Date.now() - since <= BUSY_AT_MOST_MS && (await acceptsConnections(baseUrl))
}

// The machine of the workspace as the mobile Home shows it, with the rules of the web banner: the
// engine's own sample, the disk its host last read, and the host's view when the engine is silent.
// A self-hosted install has no host reading, so only the engine speaks there. A machine the teardown
// powered off or archived answers nothing: asking it would spend the full timeout at every read. A
// silent machine that is not saturated says what stopped it, as the web board does.
export async function readMachineHealthView(ctx: Pick<WorkspaceContext, 'workspace'>): Promise<MachineHealthView> {
    if (ctx.workspace.asleep_at && archivedTransition(ctx.workspace).kind === 'restoring') return { alert: null, transition: archivedTransition(ctx.workspace), welcome: await readRestoreStage(ctx.workspace.id), machine: null }
    if (ctx.workspace.boxes_archived_at) return { alert: null, transition: archivedTransition(ctx.workspace), machine: null }
    if (ctx.workspace.boxes_disabled_at) return { alert: null, transition: null, machine: null }
    const workspaceId = ctx.workspace.id
    const [machine, engine, asked, sending] = await Promise.all([readMachine(workspaceId).catch(() => null), findWorkspaceEngine(workspaceId).catch(() => null), readMachineRestart(workspaceId).catch(() => null), readMachineBackup(workspaceId).catch(() => null)])
    const { health, timedOut } = engine ? await getEngineHealth(engine.conn).then(health => ({ health, timedOut: false }), (err: unknown) => ({ health: null, timedOut: isTimeout(err) })) : { health: null, timedOut: false }
    const silent = engine !== null && health === null
    if (!silent) silentSince.delete(workspaceId)
    else if (!silentSince.has(workspaceId)) silentSince.set(workspaceId, Date.now())
    const starting = asked === 'starting'
    const saturated = silent && !starting && isMachineSaturated(await readMachinePressure(workspaceId).catch(() => null))
    const busy = silent && !saturated && timedOut && (await isBusy(workspaceId, engine.conn.baseUrl))
    const resources = health?.resources ?? null
    const diskLevel = machine ? diskAlertLevel(machine.usedDiskGib, machine.diskGib) : null
    const disk = machine && diskLevel ? { level: diskLevel, usedGib: machine.usedDiskGib ?? 0, diskGib: machine.diskGib, canAddStorage: false } : null
    const reading = starting ? RESTARTING : silent && !saturated && !busy ? await readMachineTransition(workspaceId).catch(() => null) : null
    const transition = reading ? transitionView(reading) : null
    const backup = sending ? backupView(sending) : null
    const kind = pickMachineAlert(resources, saturated, disk)
    const line = machineLine(machine, resources, saturated, transition)
    const update = engine ? await readMachineUpdate(workspaceId, health?.commit ?? null).catch(() => null) : null
    const restart = machine ? { waiting: asked === 'waiting', working: health !== null && engineHasWork(health) } : null
    if (!kind) return { alert: null, transition, backup, machine: line, update, restart }
    return {
        transition,
        backup,
        machine: line,
        update,
        restart,
        alert: {
            kind,
            diskLevel: kind === 'disk' ? diskLevel : null,
            diskUsedGib: kind === 'disk' ? (machine?.usedDiskGib ?? null) : null,
            diskGib: kind === 'disk' ? (machine?.diskGib ?? null) : null,
            memoryLimitGb: kind === 'memory' && resources ? Math.round((resources.memory.limitMb / 1024) * 10) / 10 : null,
        },
    }
}

function machineLine(machine: MachineReading | null, resources: MachineResources | null, saturated: boolean, transition: MachineTransitionView | null): MachineHealthView['machine'] {
    if (!machine) return null
    return { mood: machineMood(resources, saturated, transition?.kind ?? null, machine), size: machine.size, diskGib: machine.diskGib, usedDiskGib: machine.usedDiskGib, usage: machine.usage ?? null }
}

// An archived machine waits for its plan; once the workspace pays again, its archive is on its way back.
// A workspace its owner paused keeps an `active` status and stays archived until the pause ends.
function archivedTransition(workspace: WorkspaceContext['workspace']): MachineTransitionView {
    const back = isMachineEntitled(workspace.subscription_status) && !isPausedAt(workspace, new Date())
    return back ? { kind: 'restoring', ...UNKNOWN_TIME } : { kind: 'archived', ...UNKNOWN_TIME }
}
