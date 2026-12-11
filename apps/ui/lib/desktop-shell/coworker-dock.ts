import { COWORKER_DOCK_FOREMAN_ID, coworkerLine, FOREMAN_AGENT_ID, parseCoworkerLook, type AgentStatus, type CoworkerDockActivity, type CoworkerDockCoworker, type CoworkerDockMood, type CoworkerLineTranslator, type CoworkerLook } from '@rerun/contracts'
import type { OrbActivity } from '@rerun/ui/foreman'

import type { ForemanDockFeed } from '@/lib/foreman/dock-feed'

export function isForemanDockEntry(coworker: { id: string }): boolean {
    return coworker.id === COWORKER_DOCK_FOREMAN_ID
}

// A note names its coworker as the app does, `foreman` for the Chief of Staff, whose entry of the
// rail has an id of its own: this is the entry a note belongs to.
export function dockEntryIdOf(agentId: string): string {
    return agentId === FOREMAN_AGENT_ID ? COWORKER_DOCK_FOREMAN_ID : agentId
}

function foremanMood(feed: ForemanDockFeed, activity: OrbActivity): CoworkerDockMood {
    if (feed.busy || activity === 'thinking' || activity === 'speaking') return 'working'
    if (feed.pending) return 'waiting'
    if (feed.failed) return 'error'
    return 'idle'
}

/** The Chief of Staff as the dock shows it: what it is doing, and a question it is waiting on. */
export function foremanDockEntry({ feed, activity, name }: { feed: ForemanDockFeed; activity: OrbActivity; name: string }): CoworkerDockCoworker {
    return { id: COWORKER_DOCK_FOREMAN_ID, name, mood: foremanMood(feed, activity), pending: feed.pending ? 1 : 0 }
}

/** The orb of the dock: it thinks while the Chief of Staff works, rests otherwise. */
export function foremanDockOrbState(mood: CoworkerDockMood): OrbActivity {
    return mood === 'working' ? 'thinking' : 'idle'
}

// What a coworker at work, waiting on the person or stopped on an error is doing, as the line under its
// name on the Home: the notch island shows it. Nothing for the others, which the island leaves out.
const ACTIVE_STATUSES: ReadonlySet<AgentStatus> = new Set(['working', 'waiting_human', 'error'])

export function dockActivityOf(
    coworker: { status: AgentStatus; paused: boolean; description: string | null; latest: { title: string; updatedAt: string } | null },
    t: CoworkerLineTranslator
): { activity: CoworkerDockActivity } | Record<string, never> {
    if (coworker.paused || !ACTIVE_STATUSES.has(coworker.status)) return {}
    return { activity: { line: coworkerLine(coworker, t).text, since: coworker.latest?.updatedAt ?? null } }
}

const FOREMAN_STATUS: Partial<Record<CoworkerDockMood, AgentStatus>> = { working: 'working', waiting: 'waiting_human', error: 'error' }

// The Chief of Staff has no row on the board: its line follows the mood of its dock entry.
export function foremanDockActivityOf(foreman: CoworkerDockCoworker, t: CoworkerLineTranslator) {
    const status = FOREMAN_STATUS[foreman.mood]
    return status ? dockActivityOf({ status, paused: false, description: null, latest: null }, t) : {}
}

// The dock's and the island's windows have no board: the looks their buddies wear come with the
// coworkers the main window publishes. The shell only bounds them, so one these pages cannot draw
// keeps the hashed look.
export function dockLooksOf(coworkers: readonly CoworkerDockCoworker[] | undefined): ReadonlyMap<string, CoworkerLook> {
    return new Map(
        (coworkers ?? []).flatMap(coworker => {
            const look = parseCoworkerLook(coworker.look)
            return look ? [[coworker.id, look] as const] : []
        })
    )
}
