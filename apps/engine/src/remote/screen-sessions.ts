import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { activeScreenGrants, bestEffort, findScreenWindow, sameScreenApp, type RemoteComputerView, type RemoteScreenEndReason, type RemoteScreenGrant, type RemoteScreenWindow } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { newId } from '../lib/ids.js'
import type { RunContext } from '../runtime/context.js'
import { liveConnection, onRemoteEvent } from './registry.js'

// The windows coworkers drive on linked computers right now, kept in memory only: a session lives on
// the computer as long as its socket, and an engine that restarts finds none open, as the computer
// ends its own when the socket drops.

export type ScreenSession = {
    computerId: string
    handle: string
    // The id the computer gave the session.
    session: string
    window: RemoteScreenWindow
    // The screen card the person said yes to: its yes is spent once the session ends.
    card: string
    agentId: string
    conversation: string
    run: RunContext
    ended: RemoteScreenEndReason | null
    // The fingerprint of the latest capture, and how many in a row showed the very same window.
    lastCapture: string | null
    sameCaptures: number
}

const sessions = new Map<string, ScreenSession>()

// The yes of a card whose session ended, so the same run does not open a second one on it. Bounded:
// the conversation's history says the same once the run settles.
const spentCards = new Set<string>()
const SPENT_CARDS_KEPT = 500

const keyOf = (agentId: string, conversation: string, computerId: string) => `${agentId}:${conversation}:${computerId}`

function spend(card: string): void {
    spentCards.add(card)
    if (spentCards.size > SPENT_CARDS_KEPT) spentCards.delete(spentCards.values().next().value as string)
}

export const cardSpent = (card: string): boolean => spentCards.has(card)

// A yes the person took back with Stop before the coworker began its session.
export const spendCard = (card: string): void => spend(card)

// When Stop was pressed in a conversation (ms): a yes given before it opens no session.
const stopRequests = new Map<string, number>()
const STOP_REQUESTS_KEPT = 500
const conversationKey = (agentId: string, conversation: string) => `${agentId}:${conversation}`

export function stoppedSince(ctx: RunContext, approvedAt: number | null): boolean {
    const stoppedAt = stopRequests.get(conversationKey(ctx.agent.id, ctx.sessionId))
    return stoppedAt !== undefined && (approvedAt === null || stoppedAt > approvedAt)
}

// Where Codex reads the captures of a run, one folder per run, gone with it: a picture of a person's
// own screen does not outlive the run that took it.
const screensDirs = new WeakMap<RunContext, string>()

export function remoteScreensDir(run: RunContext): string {
    let dir = screensDirs.get(run)
    if (!dir) {
        dir = resolve(tmpdir(), 'rerun-remote-screens', run.agent.id, newId())
        screensDirs.set(run, dir)
    }
    return dir
}

export function screenSessionOf(ctx: RunContext, computerId: string): ScreenSession | null {
    return sessions.get(keyOf(ctx.agent.id, ctx.sessionId, computerId)) ?? null
}

export function openScreenSession(ctx: RunContext, fields: Pick<ScreenSession, 'computerId' | 'handle' | 'session' | 'window' | 'card'>): ScreenSession {
    const session: ScreenSession = { ...fields, agentId: ctx.agent.id, conversation: ctx.sessionId, run: ctx, ended: null, lastCapture: null, sameCaptures: 0 }
    sessions.set(keyOf(ctx.agent.id, ctx.sessionId, fields.computerId), session)
    return session
}

// The computers whose screen the person took back during a run (moved the mouse, pressed Stop): a
// app they kept for longer no longer serves that run without a new yes.
const takenBackByRun = new WeakMap<RunContext, Set<string>>()

export function noteScreenTakenBack(run: RunContext, computerId: string): void {
    const taken = takenBackByRun.get(run) ?? new Set<string>()
    taken.add(computerId)
    takenBackByRun.set(run, taken)
}

export const screenTakenBackInRun = (run: RunContext, computerId: string): boolean => takenBackByRun.get(run)?.has(computerId) ?? false

// A kept app covers every window of it, whatever its title now, and no app whose name holds it. A yes
// kept before RER-1540 holds a title: it still covers only the window that title names.
export function keptCovers(grant: RemoteScreenGrant, window: RemoteScreenWindow, windows: RemoteScreenWindow[]): boolean {
    if (!sameScreenApp(grant.app, window.app)) return false
    return !grant.title || findScreenWindow(windows, grant.app, grant.title)?.id === window.id
}

export const keptScreenApps = (view: Pick<RemoteComputerView, 'settings'>, agentId: string): RemoteScreenGrant[] => activeScreenGrants(view.settings.screenGrants, new Date()).filter(grant => grant.agentId === agentId)

// The session is over for good: its card is spent, and the next call of the coworker reads why.
export function markScreenEnded(session: ScreenSession, reason: RemoteScreenEndReason): void {
    if (session.ended) return
    session.ended = reason
    spend(session.card)
    if (reason === 'taken_back' || reason === 'stopped') noteScreenTakenBack(session.run, session.computerId)
}

export function forgetScreenSession(session: ScreenSession): void {
    const key = keyOf(session.agentId, session.conversation, session.computerId)
    if (sessions.get(key) === session) sessions.delete(key)
}

function endOnComputer(session: ScreenSession, reason: 'done' | 'stopped'): void {
    const connection = liveConnection(session.computerId)
    if (!connection) return
    void connection.call('screen.end', { session: session.session, reason }).catch(err => logger.warn({ err, computerId: session.computerId }, 'screen session not ended on the computer'))
}

// The coworker moves to another window of an app the person kept for it: its session on the first one
// closes without an end the coworker would read, and the next call opens one on the window it asked for.
export function letGoOfScreenSession(session: ScreenSession): void {
    spend(session.card)
    forgetScreenSession(session)
    endOnComputer(session, 'done')
}

// Stop in the chat: every window a coworker drives in that conversation is let go at once, and a yes
// not used yet opens nothing.
export function stopScreenSessions(agentId: string, conversation: string): number {
    stopRequests.delete(conversationKey(agentId, conversation))
    stopRequests.set(conversationKey(agentId, conversation), Date.now())
    if (stopRequests.size > STOP_REQUESTS_KEPT) stopRequests.delete(stopRequests.keys().next().value as string)
    let stopped = 0
    for (const session of sessions.values()) {
        if (session.agentId !== agentId || session.conversation !== conversation || session.ended) continue
        markScreenEnded(session, 'stopped')
        endOnComputer(session, 'stopped')
        stopped++
    }
    return stopped
}

// The run is over: the coworker's hands come off the screen, and the computer drops its banner. The
// card's yes stays good for the run that answering a later card starts in the same task.
export function endRunScreenSessions(run: RunContext): void {
    for (const session of [...sessions.values()]) {
        if (session.run !== run) continue
        if (!session.ended) endOnComputer(session, 'done')
        forgetScreenSession(session)
    }
    const dir = screensDirs.get(run)
    if (dir) bestEffort(rm(dir, { recursive: true, force: true }), 'removing the screens of a run failed', { run: run.runId })
}

onRemoteEvent((computerId, event) => {
    if (event.type !== 'event' || event.event !== 'screen.ended') return
    for (const session of sessions.values()) if (session.computerId === computerId && session.session === event.session) markScreenEnded(session, event.reason)
})

// What the thread shows of a step: the capture of the window, while it is still kept here. Never on
// disk: it is a picture of a person's own screen.
const CAPTURES_KEPT = 40
const captures = new Map<string, { image: Buffer; agentId: string; conversation: string }>()

export function keepScreenCapture(ctx: RunContext, image: Buffer): string {
    const id = newId()
    captures.set(id, { image, agentId: ctx.agent.id, conversation: ctx.sessionId })
    if (captures.size > CAPTURES_KEPT) captures.delete(captures.keys().next().value as string)
    return id
}

export function screenCapture(id: string, agentId: string, conversation: string): Buffer | null {
    const capture = captures.get(id)
    return capture && capture.agentId === agentId && capture.conversation === conversation ? capture.image : null
}
