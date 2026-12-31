import { agentKindOfEngineId, CALL_SESSION_TITLE, FOREMAN_AGENT_ID, needsYou, type Conversation } from '@rerun/contracts'
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react'
import { findNodeHandle, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { hangUpCall, joinCall, leaveCall, placeCall, readCalls, useCalls } from '@/call/active-call'
import { rememberCarCall, useCallPrefs } from '@/call/call-prefs'
import type { CallSession, CallState } from '@/call/session'
import { minutesSince } from '@/components/home/board'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { cachedForeman } from '@/data/local-cache'
import { foremanLabel, useChiefOfStaff } from '@/data/useForemanName'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import { useWorkspaceConversations } from '@/data/useWorkspaceConversations'
import { useTimeAgo } from '@/lib/time'

import { carFlowAfter, carFlowOn } from './car-flow'
import { CarPlay, type CarAlert, type CarEntry } from './car-play'
import { carCall, carConversations, carHome, carProblem, carStillWorking, carVoiceStates, carWaitingOnPhone, NEW_CONVERSATION, type CarConversation, type CarCoworker, type CarProblem, type CarTranslate } from './car-screens'

// Drawn at the size CarPlay shows a voice template's picture, at 2x.
const FACE_SIZE = 128

function subscribeToTheCar(onChange: () => void): () => void {
    if (!CarPlay) return () => {}
    const subscriptions = [CarPlay.addListener('connected', onChange), CarPlay.addListener('disconnected', onChange)]
    return () => subscriptions.forEach(subscription => subscription.remove())
}

const carConnected = () => CarPlay?.isConnected() ?? false

function useCarConnected(): boolean {
    return useSyncExternalStore(subscribeToTheCar, carConnected)
}

function useCarTranslate(): CarTranslate {
    const t = useTranslations('mobileChat')
    return (key, values) => t(key as Parameters<typeof t>[0], values)
}

const NO_SESSION = { subscribe: () => () => {}, getSnapshot: () => null }

function useCallState(session: CallSession | null): CallState | null {
    const source = session ?? NO_SESSION
    return useSyncExternalStore(source.subscribe, source.getSnapshot)
}

// The Chief of Staff first, when the workspace has one, then the coworkers that can take a call.
function useCarCoworkers(): CarCoworker[] {
    const { me } = useAuth()
    const hasChiefOfStaff = useChiefOfStaff()
    const agents = useWorkspaceAgents()
    return useMemo(() => {
        if (!me) return []
        const foreman = hasChiefOfStaff ? [{ id: FOREMAN_AGENT_ID, name: foremanLabel(cachedForeman(me.workspace.id).read()?.name ?? null) }] : []
        const others = (agents ?? []).filter(agent => !agent.disabledAt && agent.id !== FOREMAN_AGENT_ID).map(({ id, name }) => ({ id, name }))
        return [...foreman, ...others]
    }, [me, hasChiefOfStaff, agents])
}

const PROBLEM_IN_THE_CAR: Partial<Record<NonNullable<CallState['problem']>, CarProblem>> = { microphoneBlocked: 'microphone', recognitionFailed: 'recognition', sendFailed: 'offline' }

// A coworker's face, drawn out of sight and handed to CarPlay as the picture of its calls.
function CarFace({ coworker }: { coworker: CarCoworker }) {
    const view = useRef<ComponentRef<typeof View>>(null)
    const [handed, setHanded] = useState(false)
    if (handed) return null
    const hand = () =>
        requestAnimationFrame(() => {
            const tag = findNodeHandle(view.current)
            if (!tag || !CarPlay) return
            CarPlay.setFace(coworker.id, tag)
                .catch(error => console.warn('[car] a face was not drawn', error))
                .finally(() => setHanded(true))
        })
    return (
        <View ref={view} collapsable={false} onLayout={hand} style={{ width: FACE_SIZE, height: FACE_SIZE }}>
            <CoworkerFace coworker={{ id: coworker.id, kind: agentKindOfEngineId(coworker.id), status: 'idle' }} size={FACE_SIZE} animated={false} />
        </View>
    )
}

// The conversations a call can go on in, the latest first. General is left out: the whole team shares it.
function useCarConversations(coworkers: CarCoworker[]) {
    const agentIds = useMemo(() => coworkers.filter(each => each.id !== FOREMAN_AGENT_ID).map(each => each.id), [coworkers])
    const list = useWorkspaceConversations(true, agentIds, 'car')
    const open = list.state === 'ready' ? list.conversations.filter((each): each is Conversation & { id: string } => each.id !== null && each.kind !== 'general') : []
    return { open, reload: list.reload, loadOlder: list.loadOlder }
}

// Every past call bears the same title: what was last said in it tells them apart.
const titleInTheCar = ({ title, lastMessage }: Conversation) => (title === CALL_SESSION_TITLE ? lastMessage?.text || title : title)

function CarSession({ onThePhone, coworkers }: { onThePhone: string | null; coworkers: CarCoworker[] }) {
    const t = useCarTranslate()
    const timeAgo = useTimeAgo()
    const { placed, live } = useCalls()
    const { carRecents } = useCallPrefs()
    const conversations = useCarConversations(coworkers)
    const [{ coworkerId, calling }, dispatch] = useReducer(carFlowAfter, onThePhone, carFlowOn)
    const nameOf = (id: string) => coworkers.find(each => each.id === id)?.name ?? ''
    const opened = coworkerId === null ? null : { id: coworkerId, name: nameOf(coworkerId) }

    // The car's own call follows where the person is on its screen, and the screen follows a call hung up
    // elsewhere: the phone's End button, its lock screen.
    const joined = useRef<number | null>(null)
    const [phoneCall] = useState(opened)
    useEffect(() => {
        if (phoneCall) joined.current = joinCall('car', phoneCall.id, phoneCall.name)
        return () => leaveCall('car')
    }, [phoneCall])
    useEffect(() => {
        if (calling) return
        // Only the car's own call: one the phone placed over it goes on.
        if (joined.current !== null && readCalls().placed?.id === joined.current) hangUpCall()
        joined.current = null
    }, [calling])
    useEffect(() => {
        if (joined.current !== null && readCalls().placed?.id !== joined.current) {
            joined.current = null
            dispatch({ type: 'end' })
        }
    }, [placed])

    const ownLive = calling && live && placed?.agentId === coworkerId ? live : null
    const state = useCallState(ownLive?.session ?? null)

    // A coworker quiet for long has nothing in the latest conversations of the workspace: older ones are read.
    const { loadOlder } = conversations
    const nothingYet = coworkerId !== null && !conversations.open.some(each => each.agentId === coworkerId)
    useEffect(() => {
        if (nothingYet) loadOlder()
    }, [nothingYet, loadOlder])

    const home = carHome(coworkers, carRecents, t)
    const entries: CarEntry[] = [{ key: 'home', screen: home as CarEntry['screen'] }]
    if (opened) {
        const rows: CarConversation[] = conversations.open.map(each => ({ id: each.id, coworkerId: each.agentId, title: titleInTheCar(each), ago: timeAgo(minutesSince(each.updatedAt) ?? 0) }))
        entries.push({ key: `conversations:${opened.id}`, screen: carConversations(opened, rows, t) as CarEntry['screen'] })
    }
    if (opened && calling) {
        const phase = !state ? 'ringing' : state.phase === 'blocked' ? 'listening' : state.phase
        entries.push({ key: `call:${opened.id}`, screen: carCall(opened, phase, state?.muted ?? false, t) as CarEntry['screen'] })
    }
    const stack = JSON.stringify(entries)
    const states = JSON.stringify(carVoiceStates(t))
    useEffect(() => {
        CarPlay?.setStack(JSON.parse(stack) as CarEntry[], JSON.parse(states))
    }, [stack, states])

    // Why the conversation just tapped takes no call.
    const [held, setHeld] = useState<{ key: string; screen: CarAlert } | null>(null)
    const pick = (id: string) => {
        if (coworkers.some(each => each.id === id)) {
            dispatch({ type: 'open', coworkerId: id })
            return conversations.reload()
        }
        // A second tap on the same row, its call already placed.
        if (!opened || joined.current !== null) return
        const conversation = conversations.open.find(each => each.id === id)
        if (!conversation && id !== NEW_CONVERSATION) return
        if (conversation && needsYou(conversation.status)) return setHeld({ key: `held:${id}`, screen: carWaitingOnPhone(opened, t) as CarAlert })
        if (conversation?.status === 'working') return setHeld({ key: `held:${id}`, screen: carStillWorking(opened, t) as CarAlert })
        rememberCarCall(opened.id)
        joined.current = placeCall('car', { agentId: opened.id, name: opened.name, sessionId: conversation?.id ?? null })
        dispatch({ type: 'call' })
    }
    const pickRef = useRef(pick)
    useEffect(() => {
        pickRef.current = pick
    })

    const problem = state?.problem ? PROBLEM_IN_THE_CAR[state.problem] : undefined
    const alert: { key: string; screen: CarAlert } | null =
        ownLive && problem
            ? { key: `${ownLive.id}:${problem}`, screen: carProblem(problem, t) as CarAlert }
            : ownLive?.waitingOnPhone && opened
              ? { key: `${ownLive.id}:phone`, screen: carWaitingOnPhone(opened, t) as CarAlert }
              : held
    const [dismissed, setDismissed] = useState<string | null>(null)
    // Gone on its own: the next one of the same call shows again.
    if (!alert && dismissed !== null) setDismissed(null)
    const shown = alert && alert.key !== dismissed ? alert : null
    const shownRef = useRef(shown)
    useEffect(() => {
        shownRef.current = shown
    })
    const shownAlert = shown ? JSON.stringify(shown.screen) : null
    useEffect(() => {
        CarPlay?.showAlert(shownAlert ? (JSON.parse(shownAlert) as CarAlert) : null)
    }, [shownAlert])

    useEffect(() => {
        if (!CarPlay) return
        const subscriptions = [
            CarPlay.addListener('button', ({ id }) => {
                if (id === 'end') dispatch({ type: 'end' })
                else readCalls().live?.session.setMuted(id === 'mute')
            }),
            CarPlay.addListener('pick', ({ id }) => pickRef.current(id)),
            CarPlay.addListener('popped', ({ depth }) => dispatch({ type: 'popped', depth })),
            CarPlay.addListener('alertDone', () => {
                setDismissed(shownRef.current?.key ?? null)
                setHeld(null)
            }),
            CarPlay.addListener('background', () => dispatch({ type: 'end' })),
        ]
        return () => subscriptions.forEach(subscription => subscription.remove())
    }, [])

    // The coworkers the car lists, and the one it is on a call with, each drawn once.
    const listed = home.kind === 'list' ? home.sections.flatMap(section => section.items.map(each => each.id)) : []
    const faces = [...new Set([...(coworkerId ? [coworkerId] : []), ...listed])].map(id => ({ id, name: nameOf(id) }))
    return (
        <View pointerEvents="none" style={{ position: 'absolute', left: -10_000, top: 0 }}>
            {faces.map(coworker => (
                <CarFace key={coworker.id} coworker={coworker} />
            ))}
        </View>
    )
}

function CarConnected() {
    const coworkers = useCarCoworkers()
    const [onThePhone] = useState(() => readCalls().placed?.agentId ?? null)
    return onThePhone || coworkers.length > 0 ? <CarSession onThePhone={onThePhone} coworkers={coworkers} /> : null
}

// What CarPlay shows, for as long as the car is connected: the coworkers, the conversations of the one
// opened, then the call in one of them, or the call the phone was already on. Mounted with the app's
// call host, once the person is in their workspace.
export function CarHost() {
    return useCarConnected() ? <CarConnected /> : null
}

// The car of a phone that cannot call yet (signed out, a second step, a workspace without a plan): one
// sentence, until the app's call host is there.
export function CarSignedOut({ blocked }: { blocked: boolean }) {
    const connected = useCarConnected()
    const t = useCarTranslate()
    const title = t('car.signedOut')
    const action = t('car.ok')
    const shown = connected && blocked
    useEffect(() => {
        const car = CarPlay
        if (!shown || !car) return
        car.setStack([], [])
        car.showAlert({ kind: 'alert', title, action })
        return () => car.showAlert(null)
    }, [shown, title, action])
    return null
}
