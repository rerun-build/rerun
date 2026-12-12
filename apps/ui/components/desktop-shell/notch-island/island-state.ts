import type { CoworkerDockCoworker, CoworkerDockNote, CrewMember, CrewState } from '@rerun/contracts'

import type { InboxPeek } from '@/hooks/useInboxPeek'
import { pendingApprovals, pendingQuestions, serializeAnswers, serializeApprovalDecisions } from '@/lib/chat-hitl'

import type { IslandRequest } from './island-model'

// What the island makes of the state the main window publishes for the dock: who is at work or
// waiting, and the one note that opens it on its own.

const CREW_STATE: Partial<Record<CoworkerDockCoworker['mood'], CrewState>> = { waiting: 'waiting', error: 'error', working: 'working' }
const ORDER: Record<CrewState, number> = { waiting: 0, error: 1, working: 2 }

// The shortcuts of a question's options stop at ⌘4 (three variants and "none"): a longer list is answered in the app.
const OPTIONS_MAX = 4

const ISLAND_REQUEST_STATUSES: ReadonlySet<string> = new Set(['awaiting_approval', 'awaiting_question'])

/** Whoever waits first, then whoever stopped, then the longest at work: the order of the iPhone's Live Activity. */
export function islandCrew(coworkers: readonly CoworkerDockCoworker[]): CrewMember[] {
    return coworkers
        .flatMap((coworker): CrewMember[] => {
            const state = CREW_STATE[coworker.mood]
            return state ? [{ id: coworker.id, name: coworker.name, state, line: coworker.activity?.line ?? '', since: coworker.activity?.since ?? null }] : []
        })
        .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.since ?? '').localeCompare(b.since ?? ''))
}

export function noteKey(note: CoworkerDockNote): string {
    return `${note.id}@${note.updatedAt ?? ''}`
}

export function isIslandRequest(note: CoworkerDockNote): boolean {
    return ISLAND_REQUEST_STATUSES.has(note.status)
}

export function opensIsland(note: CoworkerDockNote): boolean {
    return isIslandRequest(note) || note.status === 'done'
}

/**
 * The notes the island has to show, in its order: the requests as they came, then the runs that
 * ended. A request never waits behind a run that ended; a note already queued is updated in place.
 */
export function enqueueAlerts(queue: readonly CoworkerDockNote[], arrivals: readonly CoworkerDockNote[]): CoworkerDockNote[] {
    const next = [...queue]
    const oldestFirst = arrivals.filter(opensIsland).sort((a, b) => (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''))
    for (const note of oldestFirst) {
        const queued = next.findIndex(entry => entry.id === note.id)
        if (queued >= 0) next[queued] = note
        else if (!isIslandRequest(note)) next.push(note)
        else {
            const firstDone = next.findIndex(entry => !isIslandRequest(entry))
            next.splice(firstDone < 0 ? next.length : firstDone, 0, note)
        }
    }
    return next
}

/**
 * What the island shows now: the first queued note still worth it. A run that ended stays until it is
 * let go; a request only while it still waits, in its latest version.
 */
export function currentAlert(queue: readonly CoworkerDockNote[], notes: readonly CoworkerDockNote[]): CoworkerDockNote | null {
    for (const queued of queue) {
        if (!isIslandRequest(queued)) return queued
        const live = notes.find(note => note.id === queued.id && isIslandRequest(note))
        if (live) return live
    }
    return null
}

/**
 * The request as the island shows it. An approval is given or refused as a whole; a question with one
 * choice among a few options is answered on the spot. Anything else (several questions, a secret,
 * an app to connect, a request that could not be read) opens in the app.
 */
export function islandRequestOf(note: CoworkerDockNote, name: string, peek: InboxPeek, sending: boolean): IslandRequest {
    const base: IslandRequest = { id: note.id, agentId: note.agentId, name, status: note.status === 'awaiting_question' ? 'awaiting_question' : 'awaiting_approval', text: note.text ?? note.title }
    if (peek.state === 'loading') return { ...base, busy: true }
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    if (pending?.kind === 'approval') {
        const approvals = pendingApprovals(pending.input)
        return { ...base, status: 'awaiting_approval', text: peek.state === 'ready' && peek.peek.ask ? peek.peek.ask : approvals.map(item => item.action).join('\n'), busy: sending }
    }
    const question = pending?.kind === 'question' ? singleChoice(pending.input) : null
    if (question) return { ...base, status: 'awaiting_question', text: question.question, options: question.options.map(option => option.label), busy: sending }
    return { ...base, open: true }
}

function singleChoice(input: Record<string, unknown>) {
    const questions = pendingQuestions(input)
    const [question] = questions
    if (questions.length !== 1 || question.multiple || question.options.length === 0 || question.options.length > OPTIONS_MAX) return null
    return question
}

/** What goes back to the coworker, written as its chat would: `allow` / `deny`, or the label of an option. */
export function islandAnswerText(peek: InboxPeek, answer: string): string | null {
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    if (pending?.kind === 'approval') {
        const decision = answer === 'allow' ? 'approved' : 'declined'
        return serializeApprovalDecisions(pendingApprovals(pending.input).map(item => ({ ...item, decision })))
    }
    const question = pending?.kind === 'question' ? singleChoice(pending.input) : null
    if (!question || !question.options.some(option => option.label === answer)) return null
    return serializeAnswers([{ question: question.question, answers: [answer] }])
}
