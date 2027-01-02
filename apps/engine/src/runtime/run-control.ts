import type { LiveRun, RunDoing } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { logger } from '../lib/logger.js'

// `chain`: the coworkers whose calls started the run (see `CalledBy`), so deleting one stops it too.
// `detached`: its command runs beside the engine and outlives it (script-units.ts).
type RunHandle = { controller: AbortController; agentId: string; script: boolean; detached: boolean; chain: string[]; cancel?: () => Promise<void>; progress?: () => ModelMessage[]; doing?: () => RunDoing }

const controllers = new Map<string, RunHandle>()

// Coworkers being deleted. A call dispatched just before the deletion registers its run only after a
// round trip to the hub, past the moment the deletion stopped what was live: that run is stopped as it
// registers, whether it runs on the coworker or on a chain of calls it set off.
const leaving = new Set<string>()

export function markAgentLeaving(agentId: string): () => void {
    leaving.add(agentId)
    return () => leaving.delete(agentId)
}

export function agentLeaving(agentId: string): boolean {
    return leaving.has(agentId)
}

const stopsWith = (handle: RunHandle, agentId: string) => handle.agentId === agentId || handle.chain.includes(agentId)

// One live run per conversation. Two runs on the same session read the same history before
// either has written its user message, so they answer past each other and interleave their
// messages into one transcript. Claimed synchronously, before the run row is even inserted,
// so a duplicate request cannot slip through the await.
type SessionClaim = { runId: string; claimedAt: number; authorId?: string }

const sessionClaims = new Map<string, SessionClaim>()
const claimedSessions = new Map<string, string>()

// One run per routine, whether its schedule, Run now or the end of a pause starts it. Claimed before the
// first await of a start, so a tick that comes while the start drags on finds the routine taken, and
// given back with the run (RER-1869).
export type StartedRun = { runId: string; sessionId: string }
type RoutineClaim = { agentId: string; runId: string; script: boolean; started: Promise<StartedRun> }

const routineClaims = new Map<string, RoutineClaim>()

const SLOW_START_MS = 30_000

const routineKey = (agentId: string, slug: string) => `${agentId}/${slug}`

export function claimRoutine(slug: string, claim: RoutineClaim): boolean {
    const key = routineKey(claim.agentId, slug)
    if (routineClaims.has(key)) return false
    routineClaims.set(key, claim)
    warnOfSlowStart(key, slug, claim)
    return true
}

// A start that hangs keeps its routine, and the screen of its coworker, from every later tick: said while
// it lasts, since one that never ends would leave no trace.
function warnOfSlowStart(key: string, slug: string, claim: RoutineClaim): void {
    const timer = setTimeout(() => {
        if (routineClaims.get(key) === claim) logger.warn({ agent: claim.agentId, schedule: slug, runId: claim.runId }, 'routine still starting')
    }, SLOW_START_MS)
    timer.unref()
    const settled = () => clearTimeout(timer)
    claim.started.then(settled, settled)
}

export function routineClaim(agentId: string, slug: string): RoutineClaim | null {
    return routineClaims.get(routineKey(agentId, slug)) ?? null
}

export function releaseRoutine(runId: string): void {
    for (const [key, claim] of routineClaims) if (claim.runId === runId) routineClaims.delete(key)
}

// A routine on its way to a run of the coworker, which `agentHasLiveRun` only sees once it registers.
export function routineStarting(agentId: string, exceptRunId: string): boolean {
    for (const claim of routineClaims.values()) if (claim.agentId === agentId && !claim.script && claim.runId !== exceptRunId && !controllers.has(claim.runId)) return true
    return false
}

// `script`: the run of a script routine. It is live like any other, so a cancel finds it, and an update
// of the engine waits for it unless it is detached, but it runs no model: its coworker stays free. One that
// runs a shown task takes the screen for itself, as `screenInUse` tells.
export function registerRunAbort(runId: string, agentId: string, { script = false, detached = false, chain = [] }: { script?: boolean; detached?: boolean; chain?: string[] } = {}): AbortController {
    const controller = new AbortController()
    const handle: RunHandle = { controller, agentId, script, detached, chain }
    controllers.set(runId, handle)
    if ([...leaving].some(id => stopsWith(handle, id))) controller.abort()
    return controller
}

export function setRunDetached(runId: string): void {
    const handle = controllers.get(runId)
    if (handle) handle.detached = true
}

// The abort signal alone is not enough to stop a hung run: the codex provider ignores it until its
// turn has actually started, which is exactly the case when an expired token wedges the handshake.
// The run loop registers here what it takes to really close itself down.
export function setRunCancel(runId: string, cancel: () => Promise<void>): void {
    const handle = controllers.get(runId)
    if (handle) handle.cancel = cancel
}

// What the run has done so far in its turn, rebuilt from its stream: the transcript only holds it once
// the turn is over. A side question reads it to answer with what the coworker is in the middle of.
export function setRunProgress(runId: string, progress: () => ModelMessage[]): void {
    const handle = controllers.get(runId)
    if (handle) handle.progress = progress
}

export function liveTurnOf(sessionId: string): ModelMessage[] {
    const runId = sessionClaims.get(sessionId)?.runId
    const progress = runId ? controllers.get(runId)?.progress : undefined
    return progress?.() ?? []
}

// What the run is in the middle of, for the lists that show its conversation at work.
export function setRunDoing(runId: string, doing: () => RunDoing): void {
    const handle = controllers.get(runId)
    if (handle) handle.doing = doing
}

// Every agent's when none is named: a session belongs to one agent, so its id is enough to tell them apart.
export function liveRunsOf(agentId?: string): LiveRun[] {
    return [...sessionClaims].flatMap(([sessionId, { runId }]) => {
        const handle = controllers.get(runId)
        return handle?.doing && (agentId === undefined || handle.agentId === agentId) ? [{ sessionId, doing: handle.doing() }] : []
    })
}

export function unregisterRunAbort(runId: string): void {
    controllers.delete(runId)
    releaseRunClaims(runId)
}

export function releaseRunClaims(runId: string): void {
    releaseSession(runId)
    releaseRoutine(runId)
}

export function claimSession(sessionId: string, runId: string, authorId?: string): string | null {
    const holder = sessionClaims.get(sessionId)
    if (holder) return holder.runId
    sessionClaims.set(sessionId, { runId, claimedAt: Date.now(), authorId })
    claimedSessions.set(runId, sessionId)
    return null
}

export function sessionClaim(sessionId: string): SessionClaim | null {
    return sessionClaims.get(sessionId) ?? null
}

export function releaseSession(runId: string): void {
    const sessionId = claimedSessions.get(runId)
    if (!sessionId) return
    claimedSessions.delete(runId)
    if (sessionClaims.get(sessionId)?.runId === runId) sessionClaims.delete(sessionId)
}

export function agentHasLiveRun(agentId: string): boolean {
    for (const handle of controllers.values()) if (handle.agentId === agentId && !handle.script) return true
    return false
}

// The coworker whose call started the live run of this one, null when a person, a schedule or a
// trigger did. The hub draws the link between the two on the board without asking for the run.
export function liveCallerOf(agentId: string): string | null {
    for (const handle of controllers.values()) if (handle.agentId === agentId && !handle.script) return handle.chain.at(-1) ?? null
    return null
}

// What a restart of the engine would cut: a run that goes on without it holds none back.
export function activeRunCount(): number {
    return [...controllers.values()].filter(handle => !handle.detached).length
}

export function sessionClaimCount(): number {
    return sessionClaims.size
}

// Null for a run that is not live here. Resolves once the transcript holds what the stopped run did:
// the conversation is only freed then, or the next message would read a history missing that turn.
export function abortRun(runId: string): Promise<void> | null {
    const handle = controllers.get(runId)
    if (!handle) return null
    controllers.delete(runId)
    handle.controller.abort()
    // Closes the run for good: writes its terminal row, tells the hub, and tears the provider
    // process down. Without it a provider that ignores the abort keeps the conversation "working".
    const stored = handle.cancel?.() ?? Promise.resolve()
    return stored.catch(() => {}).then(() => releaseRunClaims(runId))
}

// Every run of the coworker and every run its calls started on other coworkers, a dispatched call
// included: a coworker that goes away takes the work it set off with it. Goes round again until none is
// left, so a run that registers while the others close is stopped and waited for too.
export async function abortAgentRuns(agentId: string): Promise<void> {
    for (;;) {
        const runIds = [...controllers].filter(([, handle]) => stopsWith(handle, agentId)).map(([runId]) => runId)
        if (runIds.length === 0) return
        await Promise.all(runIds.map(runId => abortRun(runId)))
    }
}
