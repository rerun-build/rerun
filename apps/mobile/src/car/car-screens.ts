// What the car's screen shows, as the templates CarPlay draws itself: the native side only turns these
// descriptions into CPListTemplate, CPVoiceControlTemplate and CPAlertTemplate.
// Kept free of React Native so the admin's lab draws the very same screens.

import type { CallPhase } from '../call/call-phase'

export type CarCoworker = { id: string; name: string }

// The phases of `CallSession`, plus the microphone cut by the person.
export type CarVoiceStateId = Exclude<CallPhase, 'blocked'> | 'muted'

export type CarProblem = 'signedOut' | 'offline' | 'microphone' | 'recognition'

// Keys of the `mobileChat` namespace.
export type CarTranslate = (key: string, values?: Record<string, string | number>) => string

export type CarBarButton = { id: 'mute' | 'unmute' | 'end' | 'coworkers'; symbol: string }

export type CarVoiceState = { id: CarVoiceStateId; title: string; repeats: boolean }

export type CarScreen =
    | { kind: 'list'; title: string; sections: { header: string | null; items: CarCoworker[] }[] }
    | { kind: 'voice'; coworker: CarCoworker; state: CarVoiceState; leading: CarBarButton[]; trailing: CarBarButton[] }
    | { kind: 'alert'; title: string; action: string }

// A list is cut shorter than CarPlay allows, to be read at a glance.
const LIST_LIMIT = 6
const RECENT_LIMIT = 3

// In this order: CarPlay opens a voice template on its first state, and keeps 5 at most.
const VOICE_STATES: Record<CarVoiceStateId, { key: string; repeats: boolean }> = {
    ringing: { key: 'call.calling', repeats: true },
    listening: { key: 'call.listening', repeats: true },
    muted: { key: 'call.muted', repeats: false },
    thinking: { key: 'call.thinking', repeats: true },
    speaking: { key: 'call.speaking', repeats: true },
}

function voiceState(id: CarVoiceStateId, t: CarTranslate): CarVoiceState {
    const { key, repeats } = VOICE_STATES[id]
    return { id, title: t(key), repeats }
}

// Every state a call goes through, given to CarPlay once when the call's template is made.
export function carVoiceStates(t: CarTranslate): CarVoiceState[] {
    return (Object.keys(VOICE_STATES) as CarVoiceStateId[]).map(id => voiceState(id, t))
}

const PROBLEMS: Record<CarProblem, string> = { signedOut: 'car.signedOut', offline: 'car.offline', microphone: 'car.microphone', recognition: 'call.recognitionFailed' }

// The list the call's bar opens, to call another coworker. `coworkers` comes Chief of Staff first;
// `recentIds`, the last called first.
export function carCoworkerList(coworkers: CarCoworker[], recentIds: readonly string[], t: CarTranslate): CarScreen {
    const recent = recentIds.flatMap(id => coworkers.filter(each => each.id === id)).slice(0, RECENT_LIMIT)
    const rest = coworkers.filter(each => !recent.includes(each)).slice(0, LIST_LIMIT - recent.length)
    const sections = recent.length > 0 ? [{ header: t('car.recent'), items: recent }, { header: t('car.others'), items: rest }] : [{ header: null, items: rest }]
    return { kind: 'list', title: t('car.coworkers'), sections }
}

// `withCoworkers`: the call with the Chief of Staff is the root of the app, so its bar opens the list of the others.
export function carCall(coworker: CarCoworker, phase: Exclude<CallPhase, 'blocked'>, muted: boolean, t: CarTranslate, withCoworkers = false): CarScreen {
    const id: CarVoiceStateId = muted && phase === 'listening' ? 'muted' : phase
    return {
        kind: 'voice',
        coworker,
        state: voiceState(id, t),
        leading: withCoworkers ? [{ id: 'coworkers', symbol: 'person.2.fill' }] : [],
        trailing: [muted ? { id: 'unmute', symbol: 'mic.slash.fill' } : { id: 'mute', symbol: 'mic.fill' }, { id: 'end', symbol: 'phone.down.fill' }],
    }
}

export function carProblem(problem: CarProblem, t: CarTranslate): CarScreen {
    return { kind: 'alert', title: t(PROBLEMS[problem]), action: t('car.ok') }
}

// A coworker that waits for an approval says so out loud; the car only tells where to give it.
export function carWaitingOnPhone(coworker: CarCoworker, t: CarTranslate): CarScreen {
    return { kind: 'alert', title: t('car.waitingOnPhone', { name: coworker.name }), action: t('car.ok') }
}
