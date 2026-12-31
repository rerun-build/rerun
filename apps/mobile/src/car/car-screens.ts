// What the car's screen shows, as the templates CarPlay draws itself: the native side only turns these
// descriptions into CPListTemplate, CPVoiceControlTemplate and CPAlertTemplate.
// Kept free of React Native so the admin's lab draws the very same screens.

import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import type { CallPhase } from '../call/call-phase'

export type CarCoworker = { id: string; name: string }

export type CarConversation = { id: string; coworkerId: string; title: string; ago: string }

// A row of a list. `symbol` takes the place of the coworker's face; `opens` draws the arrow of a row that
// leads to another list instead of a call.
type CarRow = CarCoworker & { symbol?: string; detail?: string; opens?: boolean }

// The phases of `CallSession`, plus the microphone cut by the person.
export type CarVoiceStateId = Exclude<CallPhase, 'blocked'> | 'muted'

export type CarProblem = 'signedOut' | 'offline' | 'microphone' | 'recognition'

// Keys of the `mobileChat` namespace.
export type CarTranslate = (key: string, values?: Record<string, string | number>) => string

export type CarBarButton = { id: 'mute' | 'unmute' | 'end'; symbol: string }

export type CarVoiceState = { id: CarVoiceStateId; title: string; repeats: boolean }

export type CarScreen =
    | { kind: 'list'; title: string; sections: { header: string | null; items: CarRow[] }[] }
    | { kind: 'voice'; coworker: CarCoworker; state: CarVoiceState; trailing: CarBarButton[] }
    | { kind: 'alert'; title: string; action: string }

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

// Some cars show 12 rows at most, whatever the list holds.
const LIST_LIMIT = 12

export const NEW_CONVERSATION = 'new'

// The Chief of Staff stays first, then the last called.
function carOrder(coworkers: CarCoworker[], recentIds: readonly string[]): CarCoworker[] {
    const first = [FOREMAN_AGENT_ID, ...recentIds.filter(id => id !== FOREMAN_AGENT_ID)].flatMap(id => coworkers.filter(each => each.id === id))
    return [...first, ...coworkers.filter(each => !first.includes(each))]
}

// What the app opens on: nobody is called until a row is tapped.
export function carHome(coworkers: CarCoworker[], recentIds: readonly string[], t: CarTranslate): CarScreen {
    const items = carOrder(coworkers, recentIds).slice(0, LIST_LIMIT)
    return { kind: 'list', title: t('car.coworkers'), sections: [{ header: null, items: items.map(each => ({ ...each, opens: true })) }] }
}

// `conversations`: those of every coworker, the latest first.
export function carConversations(coworker: CarCoworker, conversations: CarConversation[], t: CarTranslate): CarScreen {
    const fresh: CarRow = { id: NEW_CONVERSATION, name: t('panel.new'), symbol: 'plus' }
    const past = conversations.filter(each => each.coworkerId === coworker.id).slice(0, LIST_LIMIT - 1)
    const recent = past.map(({ id, title, ago }) => ({ id, name: title, detail: ago }))
    return { kind: 'list', title: coworker.name, sections: [{ header: null, items: [fresh] }, ...(recent.length > 0 ? [{ header: t('car.recent'), items: recent }] : [])] }
}

export function carCall(coworker: CarCoworker, phase: Exclude<CallPhase, 'blocked'>, muted: boolean, t: CarTranslate): CarScreen {
    const id: CarVoiceStateId = muted && phase === 'listening' ? 'muted' : phase
    return {
        kind: 'voice',
        coworker,
        state: voiceState(id, t),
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

// A conversation its coworker is still at work in takes no call: it would ring until the work is over.
export function carStillWorking(coworker: CarCoworker, t: CarTranslate): CarScreen {
    return { kind: 'alert', title: t('car.stillWorking', { name: coworker.name }), action: t('car.ok') }
}
