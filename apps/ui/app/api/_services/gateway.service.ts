import { spaceAccessMap, type Actor } from '@/app/api/_auth/access'
import { FOREMAN_AGENT_ID, isMachineSaturated, type AgentHealthResult, type AgentCallLink, type AgentStatus, type MachineBackupReading, type MachineResources, type MachineRestartState, type MachineUpdate } from '@rerun/contracts'
import { readMachineBackup, readMachinePressure, readMachineRestart, readMachineTransition, readMachineUpdate, requestMachineUpdate } from '@rerun/cloud/engines'
import { getEngineHealth, getMachineResources, getSession, listRuns, listSessions } from '@/lib/engine/client'
import type { EngineConnection, EngineRun } from '@/lib/engine/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle, selectMany } from '@/supabase/supabase-helpers'
import { findWorkspaceEngine } from './workspace-engine.service'
import { sitsInABox } from '@/lib/agents/in-box'
import { RESTARTING, backupView, transitionView } from '@/lib/machine/machine-transition'

// Result of verifying that a Space points at a real, reachable rerun-engine whose
// RERUN_API_KEY we hold. Used at Space creation time to block invalid Spaces.
type EngineCheck =
    | { ok: true; activeAgents: number }
    | { ok: false; reason: 'unreachable' | 'not-rerun' | 'unauthorized' }

export async function verifyEngine(conn: EngineConnection): Promise<EngineCheck> {
    // 1. /health is public — confirms reachability AND that this is a rerun-engine.
    let activeAgents: number
    try {
        const res = await fetch(`${conn.baseUrl}/health`, {
            signal: AbortSignal.timeout(4000),
            headers: conn.apiKey ? { Authorization: `Bearer ${conn.apiKey}` } : {},
        })
        if (!res.ok) return { ok: false, reason: 'unreachable' }

        const body = (await res.json()) as { status?: unknown; activeAgents?: unknown }
        if (body.status !== 'ok' || typeof body.activeAgents !== 'number') {
            return { ok: false, reason: 'not-rerun' }
        }
        activeAgents = body.activeAgents
    } catch {
        return { ok: false, reason: 'unreachable' }
    }

    // 2. /tools is protected — confirms the RERUN_API_KEY is accepted.
    try {
        const res = await fetch(`${conn.baseUrl}/tools`, {
            signal: AbortSignal.timeout(4000),
            headers: conn.apiKey ? { Authorization: `Bearer ${conn.apiKey}` } : {},
        })
        if (res.status === 401 || res.status === 403) return { ok: false, reason: 'unauthorized' }
        if (!res.ok) return { ok: false, reason: 'unreachable' }
    } catch {
        return { ok: false, reason: 'unreachable' }
    }

    return { ok: true, activeAgents }
}

// `calledBy` is the coworker whose call a busy one answers; `undefined` from an engine that predates it.
type EngineAgent = { status: string; calledBy?: string | null }

const ENGINE_STATUS_TIMEOUT_MS = 3000

// Fetches the engine's agent index, which carries the live run status
// (busy/idle) for every agent on that Space regardless of what triggered the
// run (user chat, schedule, call from another agent). `slow`: it did not answer in time; `down`:
// it refused or is unreachable.
async function fetchEngineStatuses(conn: EngineConnection): Promise<Map<string, EngineAgent> | 'slow' | 'down'> {
    try {
        const res = await fetch(`${conn.baseUrl}/agents`, {
            signal: AbortSignal.timeout(ENGINE_STATUS_TIMEOUT_MS),
            headers: conn.apiKey ? { Authorization: `Bearer ${conn.apiKey}` } : {},
        })
        if (!res.ok) return 'down'
        const body = (await res.json()) as { agents?: { id: string; status?: string; calledBy?: string | null }[] }
        return new Map((body.agents ?? []).map(a => [a.id, { status: a.status ?? 'idle', calledBy: a.calledBy }]))
    } catch (err) {
        return err instanceof Error && err.name === 'TimeoutError' ? 'slow' : 'down'
    }
}

function statusFromEngine(statuses: Map<string, EngineAgent> | null, engineAgentId: string): AgentStatus {
    if (!statuses) return 'offline'
    return statuses.get(engineAgentId)?.status === 'busy' ? 'working' : 'idle'
}

// What the workspace's machine says, the same for every member who asks: read once every few
// seconds however many tabs poll, and filtered for each of them afterwards. An engine slow to answer
// is shown as it last answered, for a short while, rather than as off.
type EngineReading = { statuses: Map<string, EngineAgent> | null; sample: MachineResources | null; callers: Map<string, string | null>; update: MachineUpdate | null; restart: MachineRestartState | null; backup: MachineBackupReading | null; foremanWorking: boolean }

const READING_TTL_MS = 5000
const LAST_KNOWN_MS = 60_000
const MAX_READINGS = 5000
const NO_BACKUP_TTL_MS = 30_000
const readings = new Map<string, { at: number; reading: Promise<EngineReading> }>()
const lastKnown = new Map<string, { at: number; statuses: Map<string, EngineAgent> }>()
const noBackupAt = new Map<string, number>()

const runningCommit = (conn: EngineConnection): Promise<string | null> => getEngineHealth(conn).then(health => health.commit ?? null, () => null)

// A machine is backed up once a night: that none runs is held for a while. A failed read is not held, it
// would take the ring of a running backup away for as long.
async function readBackup(key: string, workspaceId: number): Promise<MachineBackupReading | null> {
    if (Date.now() - (noBackupAt.get(key) ?? 0) < NO_BACKUP_TTL_MS) return null
    const backup = await readMachineBackup(workspaceId)
    if (backup) noBackupAt.delete(key)
    else noBackupAt.set(key, Date.now())
    return backup
}

async function readEngine(key: string, workspaceId: number, conn: EngineConnection): Promise<EngineReading> {
    const health = getEngineHealth(conn).catch(() => null)
    const [answer, sample, update, restart, backup, foremanWorking] = await Promise.all([
        fetchEngineStatuses(conn),
        getMachineResources(conn).catch(() => null),
        health.then(read => readMachineUpdate(workspaceId, read?.commit ?? null)).catch(() => null),
        readMachineRestart(workspaceId).catch(() => null),
        readBackup(key, workspaceId).catch(() => null),
        health.then(read => read !== null && read.activeRuns !== 0 && isForemanWorking(conn)),
    ])
    let statuses: Map<string, EngineAgent> | null = null
    if (answer instanceof Map) {
        statuses = answer
        lastKnown.set(key, { at: Date.now(), statuses })
    } else if (answer === 'slow') {
        const known = lastKnown.get(key)
        statuses = known && Date.now() - known.at < LAST_KNOWN_MS ? known.statuses : null
    }
    // An engine that names the caller of each busy coworker spares a round of calls per busy one.
    const callers = new Map<string, string | null>()
    if (answer instanceof Map) {
        await Promise.all(
            [...answer].filter(([, agent]) => agent.status === 'busy').map(async ([engineAgentId, agent]) => {
                callers.set(engineAgentId, agent.calledBy !== undefined ? agent.calledBy : await resolveCaller(conn, engineAgentId))
            })
        )
    }
    return { statuses, sample, callers, update, restart, backup, foremanWorking }
}

const readingKey = (workspaceId: number, conn: EngineConnection) => `${workspaceId} ${conn.baseUrl}`

function engineReading(workspaceId: number, conn: EngineConnection): Promise<EngineReading> {
    const key = readingKey(workspaceId, conn)
    const held = readings.get(key)
    if (held && Date.now() - held.at < READING_TTL_MS) return held.reading
    if (readings.size >= MAX_READINGS) readings.clear()
    if (lastKnown.size >= MAX_READINGS) lastKnown.clear()
    if (noBackupAt.size >= MAX_READINGS) noBackupAt.clear()
    const reading = readEngine(key, workspaceId, conn)
    readings.set(key, { at: Date.now(), reading })
    reading.catch(() => readings.delete(key))
    return reading
}

// The update a person asked for, on the web or on the phone. The reading held from before it is dropped:
// the next poll would offer the update again.
export async function startMachineUpdate(workspaceId: number): Promise<boolean> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return false
    const started = await requestMachineUpdate(workspaceId, await runningCommit(engine.conn))
    readings.delete(readingKey(workspaceId, engine.conn))
    return started
}

// What someone just asked of the machine shows on the next check, not once the held reading expires.
export async function forgetEngineReading(workspaceId: number): Promise<void> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (engine) readings.delete(readingKey(workspaceId, engine.conn))
}

async function runningRun(conn: EngineConnection, engineAgentId: string): Promise<EngineRun | undefined> {
    const runs = await listRuns(conn, engineAgentId, { status: 'running', limit: 5 })
    return runs.find(run => run.status === 'running')
}

// The engine leaves the Chief of Staff out of its agent index: only its runs say it is at work.
const isForemanWorking = (conn: EngineConnection): Promise<boolean> => runningRun(conn, FOREMAN_AGENT_ID).then(run => run !== undefined, () => false)

// For a busy agent, resolve who triggered its current run: the running run pins
// the active session, whose `originAgentId` (engine id) is the caller. null when
// the run was user/schedule-initiated (no origin) or nothing is running.
async function resolveCaller(conn: EngineConnection, engineAgentId: string): Promise<string | null> {
    try {
        const running = await runningRun(conn, engineAgentId)
        if (!running) return null
        const session = (await getSession(conn, engineAgentId, running.sessionId)) ?? (await listSessions(conn, engineAgentId)).find(s => s.id === running.sessionId)
        return session?.originAgentId ?? null
    } catch {
        return null
    }
}

// Only the coworkers in the Boxes the caller reaches: a caller of a hidden one would otherwise show
// up as the source of a link.
export async function checkAllAgentsHealth(actor: Actor): Promise<AgentHealthResult> {
    const { workspaceId } = actor
    const supabase = createServiceRoleClient()

    const [{ data: workspaceAgents }, { data: workspace }, accessBySpace] = await Promise.all([
        selectMany(supabase, 'agents', ['id', 'engine_agent_id', 'space_id'] as const, { workspace_id: workspaceId, kind: 'coworker' }),
        selectMaybeSingle(supabase, 'workspaces', ['boxes_disabled_at', 'boxes_archived_at'] as const, { id: workspaceId }),
        spaceAccessMap(actor),
    ])
    const spaceIds = [...accessBySpace].filter(([, access]) => access !== 'none').map(([id]) => id)
    const agents = (workspaceAgents ?? []).filter(sitsInABox).filter(agent => (accessBySpace.get(agent.space_id) ?? 'none') !== 'none')

    // The teardown powered this machine off or archived it away, so no address answers. Every call
    // below would spend its full timeout to learn what these columns already say, once every ten
    // seconds, for as long as the workspace stays lapsed.
    if (workspace?.boxes_disabled_at || workspace?.boxes_archived_at) {
        return { statuses: Object.fromEntries(agents.map(agent => [agent.id, 'offline' as const])), links: [], spaceIds }
    }

    // engine agent id to Supabase id, to find the calling agent.
    const engineToSupabase = new Map<string, string>()
    for (const a of agents) if (a.engine_agent_id) engineToSupabase.set(a.engine_agent_id, a.id)

    // One machine per workspace, so one /agents call answers for the whole board however many
    // Boxes it is drawn in.
    const engine = await findWorkspaceEngine(workspaceId)
    const reading = engine ? await engineReading(workspaceId, engine.conn) : null
    const engineStatuses = reading?.statuses ?? null
    const sample = reading?.sample ?? null
    const starting = reading?.restart === 'starting'
    // An engine that answers nothing may be alive under a load it cannot get out of: its host knows.
    const saturated = !starting && engine !== null && engineStatuses === null && isMachineSaturated(await readMachinePressure(workspaceId).catch(() => null))
    // The board knows its coworkers by their hub id: the heaviest are named in its terms, and one in a
    // Box the caller does not reach is left out like everything else about it.
    const resources = sample ? { ...sample, top: (sample.top ?? []).flatMap(consumer => (engineToSupabase.has(consumer.agentId) ? [{ ...consumer, agentId: engineToSupabase.get(consumer.agentId)! }] : [])) } : null
    // A saturated machine has its own banner; a silent one that is not says what it is going through. A
    // restart someone asked for shows before the engine goes silent.
    const silent = engine !== null && engineStatuses === null && !saturated
    const transition = starting ? RESTARTING : silent ? await readMachineTransition(workspaceId).catch(() => null) : null
    const machine = {
        resources,
        saturated,
        transition: transition ? transitionView(transition) : null,
        backup: reading?.backup ? backupView(reading.backup) : null,
        update: reading?.update ?? null,
        restart: reading?.restart ?? null,
        foremanWorking: reading?.foremanWorking ?? false,
    }
    const statuses: Record<string, AgentStatus | 'unconfigured'> = {}

    for (const agent of agents) {
        statuses[agent.id] = agent.engine_agent_id ? statusFromEngine(engineStatuses, agent.engine_agent_id) : 'unconfigured'
    }

    // For each busy agent, find the caller: a source-to-target edge.
    const links = agents.flatMap(agent => {
        if (!agent.engine_agent_id || statuses[agent.id] !== 'working') return []
        const originEngineId = reading?.callers.get(agent.engine_agent_id)
        const source = originEngineId ? engineToSupabase.get(originEngineId) : undefined
        return source && source !== agent.id ? [{ source, target: agent.id } satisfies AgentCallLink] : []
    })

    return { statuses, links, spaceIds, machine }
}
