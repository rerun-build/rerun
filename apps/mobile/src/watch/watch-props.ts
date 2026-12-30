import { crewSnapshotOf, FOREMAN_AGENT_ID, type ConversationDecision } from '@rerun/contracts'

import { buddyColor } from '@/components/buddy/look'
import { foremanLabel, foremanNameValues } from '@/data/useForemanName'
import type { HomeCoworker, HomeTranslator } from '@/components/home/board'
import { waitingRows, type InboxRowItem } from '@/components/inbox/inbox'
import { faceIdOf, faceMarkOf, type FaceLook } from '@/widgets/crew-props'

import type { WatchChief } from './watch-link'

// What the watch lists of « Needs you »: the newest first, as many as a wrist scrolls through.
export const WATCH_ASKS_MAX = 10

// The face the watch shows of a coworker, in points: the largest it draws, the ask's header.
export const WATCH_FACE_SIZE = 40

export type WatchFaceState = 'waiting' | 'working'

// Raised when the drawing of a watch face changes, so the faces already saved are drawn again.
const WATCH_FACE_DRAWING = 'v1'

export const watchFaceFilePrefix = (agentId: string, state: WatchFaceState) => `watch-face-${faceIdOf(agentId)}-${state}-`

// The block seen from the front (`CoworkerFace`), in the look it wears: a new look is a new file.
export const watchFaceFileName = (agentId: string, state: WatchFaceState, look?: FaceLook) => `${watchFaceFilePrefix(agentId, state)}${faceMarkOf(look)}-${WATCH_FACE_DRAWING}-${WATCH_FACE_SIZE}.png`

// `open`: an app to connect, which only the phone does.
type WatchAskKind = 'approval' | 'question' | 'reply' | 'open'

type WatchAsk = {
    // The conversation that waits, which an answer goes to.
    id: string
    agentId: string
    agent: string
    // The Chief of Staff, which the watch draws as its orb: it has no face to draw nor send.
    chief: boolean
    // The name of its face in the watch's faces, empty before it is drawn.
    face: string
    tint: string
    conversation: string
    request: string
    kind: WatchAskKind
    options: string[]
    toolCallId: string | null
    since: string | null
}

type WatchWorker = { id: string; agent: string; chief: boolean; face: string; tint: string; line: string; since: string | null }

// Everything the watch writes, worded here: a watch app has no translations of its own.
type WatchLabels = {
    // The app's language, for the durations the watch words itself.
    locale: string
    appName: string
    needsYou: string
    atWork: string
    askChief: string
    chiefName: string
    approve: string
    decline: string
    reply: string
    thinking: string
    settled: string
    openOnPhone: string
}

// What the watch shows, as WatchSnapshot of watch/WatchModels.swift reads it.
export type WatchSnapshot = {
    // The workspace of this crew: every request the watch sends about it goes back with it.
    workspaceId: number
    labels: WatchLabels
    asks: WatchAsk[]
    workers: WatchWorker[]
    chief: WatchChief
    complication: { headline: string; others: string }
}

type AskKind = Pick<WatchAsk, 'kind' | 'options' | 'toolCallId'>

// The buttons of a row the phone answers in place (`InboxRowDecision`), else a reply in words.
function watchAskKindOf(item: InboxRowItem, decision: ConversationDecision | undefined): AskKind {
    if (item.status === 'awaiting_connector') return { kind: 'open', options: [], toolCallId: null }
    if (decision?.form === 'decide') return { kind: 'approval', options: [], toolCallId: decision.toolCallId }
    if (decision?.form === 'choose' && decision.choices.length > 0) return { kind: 'question', options: decision.choices, toolCallId: decision.toolCallId }
    return { kind: 'reply', options: [], toolCallId: null }
}

// The rows of « Needs you » the watch can show: a teammate's mention is answered in its conversation, and a message of the team opens a screen of the phone.
export function watchRows(items: readonly InboxRowItem[]): InboxRowItem[] {
    return waitingRows(items)
        .filter(item => item.status !== 'mentioned' && item.status !== 'system')
        .slice(0, WATCH_ASKS_MAX)
}

type SnapshotInput = {
    items: readonly InboxRowItem[]
    // The decision each row asks for, by conversation, read for the rows `watchRows` keeps.
    decisions: ReadonlyMap<string, ConversationDecision>
    coworkers: readonly HomeCoworker[]
    t: HomeTranslator
    locale: string
    brandName: string
    // What the workspace named its Chief of Staff, null before it got a name.
    foremanName: string | null
    chief: WatchChief
    workspaceId: number
    // Its face's file once it is on disk, empty before.
    faceOf: (agentId: string, state: WatchFaceState) => string
}

export function watchSnapshotOf({ items, decisions, coworkers, t, locale, brandName, foremanName, chief, workspaceId, faceOf }: SnapshotInput): WatchSnapshot {
    const byId = new Map(coworkers.map(coworker => [coworker.id, coworker]))
    const tintOf = (agentId: string) => buddyColor(agentId, { color: byId.get(agentId)?.look?.color ?? undefined })
    const isChief = (agentId: string) => agentId === FOREMAN_AGENT_ID
    const faceOfAgent = (agentId: string, state: WatchFaceState) => (isChief(agentId) ? '' : faceOf(agentId, state))
    const asks = watchRows(items).map(
        (item): WatchAsk => ({
            id: item.sessionId,
            agentId: item.agentId,
            agent: item.agentName,
            chief: isChief(item.agentId),
            face: faceOfAgent(item.agentId, 'waiting'),
            tint: tintOf(item.agentId),
            conversation: item.title,
            request: item.message?.trim() || item.title,
            ...watchAskKindOf(item, decisions.get(item.sessionId)),
            since: item.updatedAt,
        })
    )
    const crew = crewSnapshotOf(
        coworkers.filter(coworker => coworker.status === 'working'),
        t
    )
    const workers = crew.members.map((member): WatchWorker => ({ id: member.id, agent: member.name, chief: isChief(member.id), face: faceOfAgent(member.id, 'working'), tint: tintOf(member.id), line: member.line, since: member.since }))
    const others = asks.length - 1
    return {
        workspaceId,
        labels: {
            locale,
            appName: brandName,
            needsYou: t('inbox.title'),
            atWork: t('watch.atWork'),
            askChief: t('watch.askChief', foremanNameValues(foremanName)),
            chiefName: foremanLabel(foremanName),
            approve: t('inbox.decision.approve'),
            decline: t('inbox.decision.decline'),
            reply: t('watch.reply'),
            thinking: t('watch.thinking'),
            settled: t('inbox.settled'),
            openOnPhone: t('watch.openOnPhone'),
        },
        asks,
        workers,
        chief,
        complication: {
            headline: asks[0]?.agent ?? (crew.working ? t('widgets.headline.working', { working: crew.working }) : t('widgets.headline.none')),
            others: others > 0 ? t('watch.others', { count: others }) : '',
        },
    }
}
