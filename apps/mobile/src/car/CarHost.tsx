import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react'
import { findNodeHandle, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { hangUpCall, joinCall, leaveCall, readCalls, useCalls } from '@/call/active-call'
import { rememberCarCall, useCallPrefs } from '@/call/call-prefs'
import type { CallSession, CallState } from '@/call/session'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { cachedForeman } from '@/data/local-cache'
import { foremanLabel, useChiefOfStaff } from '@/data/useForemanName'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'

import { carCallee, carFlowAfter, carFlowOn } from './car-flow'
import { CarPlay, type CarAlert, type CarEntry } from './car-play'
import { carCall, carCoworkerList, carProblem, carVoiceStates, carWaitingOnPhone, type CarCoworker, type CarProblem, type CarTranslate } from './car-screens'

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
            <CoworkerFace coworker={{ id: coworker.id, kind: coworker.id === FOREMAN_AGENT_ID ? 'foreman' : 'coworker', status: 'idle' }} size={FACE_SIZE} animated={false} />
        </View>
    )
}

function CarSession({ root, coworkers }: { root: string; coworkers: CarCoworker[] }) {
    const t = useCarTranslate()
    const { placed, live } = useCalls()
    const { carRecents } = useCallPrefs()
    const [flow, dispatch] = useReducer(carFlowAfter, root, carFlowOn)
    const callee = carCallee(flow)
    const nameOf = (id: string) => coworkers.find(each => each.id === id)?.name ?? ''
    const calleeName = callee ? nameOf(callee) : ''

    // The call follows where the person is on the car's screen, and the screen follows a call hung up
    // elsewhere: the phone's End button, its lock screen.
    const joined = useRef<number | null>(null)
    useEffect(() => {
        if (callee) joined.current = joinCall('car', callee, calleeName)
        else {
            // Only the car's own call: one the phone placed over it goes on.
            if (joined.current !== null && readCalls().placed?.id === joined.current) hangUpCall()
            joined.current = null
        }
    }, [callee, calleeName])
    useEffect(() => {
        if (joined.current !== null && readCalls().placed?.id !== joined.current) {
            joined.current = null
            dispatch({ type: 'end' })
        }
    }, [placed])
    useEffect(() => () => leaveCall('car'), [])

    const ownLive = live && placed?.agentId === callee ? live : null
    const state = useCallState(ownLive?.session ?? null)

    const voice = (id: string, withCoworkers: boolean): CarEntry => {
        const current = id === callee ? state : null
        const phase = !current ? 'ringing' : current.phase === 'blocked' ? 'listening' : current.phase
        const screen = carCall({ id, name: nameOf(id) }, phase, current?.muted ?? false, t, withCoworkers)
        return { key: `call:${id}`, screen: screen as CarEntry['screen'] }
    }
    // The call the app opens on carries the list of the others, whoever it is with.
    const list = carCoworkerList(coworkers, carRecents, t)
    const entries: CarEntry[] = [voice(flow.root, true)]
    if (flow.listOpen) entries.push({ key: 'list', screen: list as CarEntry['screen'] })
    if (flow.pushed) entries.push(voice(flow.pushed, false))
    const stack = JSON.stringify(entries)
    const states = JSON.stringify(carVoiceStates(t))
    useEffect(() => {
        CarPlay?.setStack(JSON.parse(stack) as CarEntry[], JSON.parse(states))
    }, [stack, states])

    const problem = state?.problem ? PROBLEM_IN_THE_CAR[state.problem] : undefined
    const alert: { key: string; screen: CarAlert } | null =
        ownLive && problem
            ? { key: `${ownLive.id}:${problem}`, screen: carProblem(problem, t) as CarAlert }
            : ownLive?.waitingOnPhone && callee
              ? { key: `${ownLive.id}:phone`, screen: carWaitingOnPhone({ id: callee, name: calleeName }, t) as CarAlert }
              : null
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
                if (id === 'coworkers') dispatch({ type: 'coworkers' })
                else if (id === 'end') dispatch({ type: 'end' })
                else readCalls().live?.session.setMuted(id === 'mute')
            }),
            CarPlay.addListener('pick', ({ id }) => {
                rememberCarCall(id)
                dispatch({ type: 'pick', id })
            }),
            CarPlay.addListener('popped', ({ depth }) => dispatch({ type: 'popped', depth })),
            CarPlay.addListener('alertDone', () => setDismissed(shownRef.current?.key ?? null)),
            CarPlay.addListener('background', () => dispatch({ type: 'end' })),
        ]
        return () => subscriptions.forEach(subscription => subscription.remove())
    }, [])

    // The calls the car can show and the rows of its list, each drawn once.
    const listed = list.kind === 'list' ? list.sections.flatMap(section => section.items.map(each => each.id)) : []
    const faces = [...new Set([root, ...(flow.pushed ? [flow.pushed] : []), ...listed])].map(id => ({ id, name: nameOf(id) }))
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
    const root = onThePhone ?? coworkers[0]?.id ?? null
    return root ? <CarSession key={root} root={root} coworkers={coworkers} /> : null
}

// What CarPlay shows, for as long as the car is connected: a call from the first screen, with the Chief
// of Staff, or with whom the phone was already on the phone with. Mounted with the app's call host, once
// the person is in their workspace.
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
