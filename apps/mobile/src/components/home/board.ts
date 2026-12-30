import { byRecency, coworkerDetail, coworkerState, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, sectionsByBox, type AgentConversationsOverview, type AgentStatus, type BoardAgent, type Box, type CoworkerSection, type CoworkerState } from '@rerun/contracts'

import type { SuggestedGroup } from '@/components/home/useGroupMode'
import { translatorFor } from '@/i18n/translator'

export type HomeTranslator = ReturnType<typeof translatorFor<'mobileHome'>>

export type HomeCoworker = {
    id: string
    name: string
    handle: string | null
    description: string | null
    status: AgentStatus
    // Switched off, by hand or because the plan has no room left for it.
    paused: boolean
    spaceId: string
    latest: AgentConversationsOverview[number]['latest']
    pending: number
    // Its conversations waiting on an answer, heads-ups left out; undefined from an older hub.
    needsYou?: number
    // Its conversations that stopped on an error; undefined from an older hub.
    stopped?: number
    // The conversation it waits on you in, which a newer one may hide from `latest`; undefined from an older hub.
    waiting?: AgentConversationsOverview[number]['waiting']
    // Its General, the conversation a tap opens; null before its first message, or from an older hub.
    generalSessionId: string | null
    // The look it was given, for the face the widgets keep of it. Left out or null: the one hashed from its id.
    look?: BoardAgent['look']
}

export type SectionKey = 'needs' | 'working' | 'coworkers'

export function toHomeCoworkers(agents: BoardAgent[], overview: AgentConversationsOverview): HomeCoworker[] {
    const byAgent = new Map(overview.map(entry => [entry.agentId, entry]))
    return agents.map(agent => {
        const entry = byAgent.get(agent.id)
        return { id: agent.id, name: agent.name, handle: agent.handle, description: agent.description, status: agent.status, paused: Boolean(agent.disabledAt), spaceId: agent.spaceId, latest: entry?.latest ?? null, pending: entry?.pending ?? 0, needsYou: entry?.needsYou, stopped: entry?.stopped, waiting: entry?.waiting, generalSessionId: entry?.generalSessionId ?? null, look: agent.look ?? null }
    })
}

export function sectionOf(coworker: HomeCoworker): SectionKey {
    if (coworker.paused) return 'coworkers'
    if (coworker.status === 'waiting_human' || coworker.status === 'error') return 'needs'
    if (coworker.status === 'working') return 'working'
    return 'coworkers'
}

// The avatar's mood: a paused coworker sleeps like one whose machine is off.
export const moodStatus = (coworker: HomeCoworker): AgentStatus => (coworker.paused ? 'offline' : coworker.status)

export const waitsForYou = (coworker: Pick<HomeCoworker, 'status' | 'paused'>): boolean => coworker.status === 'waiting_human' && !coworker.paused

// Where it stands, for the chip at the start of its row, as in the web's list: `unseen`, its finished
// conversations not opened yet, make it Done.
export const coworkerStateOf = (coworker: HomeCoworker, unseen = 0): CoworkerState => coworkerState(coworker.status, coworker.paused, unseen > 0)

// The line after the chip, with the rules the web's list shares: it never says the state again.
export function detailOf(coworker: HomeCoworker, t: HomeTranslator = translatorFor('mobileHome'), unseen = 0): string {
    return coworkerDetail(coworker, coworkerStateOf(coworker, unseen), t)
}

export function minutesSince(iso: string | null | undefined, now = Date.now()): number | null {
    if (!iso) return null
    return Math.max(0, Math.floor((now - Date.parse(iso)) / 60000))
}

// Every coworker in one list, the most recently active first.
export function recentCoworkers(coworkers: HomeCoworker[]): HomeCoworker[] {
    return [...coworkers].sort(byRecency)
}

// How the Home lists the coworkers until the person picks a way in Preferences: by Box once the caller
// reaches two Boxes or more, an empty one included so a Box just made shows, else in one list.
export function suggestedGroup(boxes: readonly { id: string }[]): SuggestedGroup {
    return boxes.length > 1 ? 'box' : 'recent'
}

export type HomeBoxSection = CoworkerSection<HomeCoworker, Box> & { held: number; waiting: number }

// The Home's Boxes, listing the coworkers left once the pinned ones are drawn above, while `held` counts
// every coworker of the Box and `waiting` those of them waiting for you. A Box listed without a row is
// one with no coworker at all: one whose coworkers are all pinned is left out. A coworker waiting for you
// goes up to the top of its Box while it waits, as on the web: only what is shown moves.
export function homeBoxSections(coworkers: readonly HomeCoworker[], unpinned: readonly HomeCoworker[], boxes: readonly Box[], unnamedLabel: string): HomeBoxSection[] {
    return sectionsByBox(unpinned, boxes, unnamedLabel, { keepEmpty: true })
        .map(section => {
            const inBox = coworkers.filter(coworker => coworker.spaceId === section.box.id)
            const members = [...section.members.filter(waitsForYou), ...section.members.filter(coworker => !waitsForYou(coworker))]
            return { ...section, members, held: inBox.length, waiting: inBox.filter(waitsForYou).length }
        })
        .filter(section => section.members.length > 0 || section.held === 0)
}

// The Foreman as a cell of the pinned grid: it can be pinned like a coworker, never listed among them.
export function foremanOnBoard(running: boolean, name: string | null = null): HomeCoworker {
    return { id: FOREMAN_AGENT_ID, name: name ?? FOREMAN_DISPLAY_NAME, handle: null, description: null, status: running ? 'working' : 'idle', paused: false, spaceId: '', latest: null, pending: 0, generalSessionId: null }
}

// The order after a pinned row was dragged from one place to another.
export function moveIn<T>(items: readonly T[], from: number, to: number): T[] {
    const next = [...items]
    const [moved] = next.splice(from, 1)
    next.splice(Math.max(0, Math.min(to, next.length)), 0, moved)
    return next
}
